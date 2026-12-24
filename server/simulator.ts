import type { KrikbuzzDB } from './db.js';
import type { WsHub } from './wsHub.js';
import type { Config } from './config.js';
import {
  computeScorecard,
  generateRealisticOutcome,
  getNextDeliveryState,
  type SimulatedOutcome,
} from './cricket.js';
import {
  buildDeterministicCommentary,
  generateBallCommentary,
  generateInningsSummary,
} from './ai.js';
import type { Ball, ExtraType, InningsSummary, Scorecard, WicketType } from './types.js';

export interface StepResult {
  ball: Ball;
  scorecard: Scorecard;
  resetOccurred?: boolean;
  overScored?: {
    innings: 1 | 2;
    over: number;
    actualRuns: number;
    actualBucket: string;
    scoredCount: number;
  };
  inningsSummary?: InningsSummary;
}

export class MatchSimulator {
  private timer: ReturnType<typeof setInterval> | null = null;
  private isStepping = false;
  private postMatchCooldownTicks = 0;
  private pausedMatches = new Set<string>();

  constructor(
    private readonly db: KrikbuzzDB,
    private readonly wsHub: WsHub,
    private readonly config: Config
  ) {}

  start(): void {
    if (this.timer || !this.config.simulatorEnabled) return;
    console.log(
      `[Simulator] Driving match "demo" every ${this.config.simulatorIntervalMs}ms`
    );
    this.timer = setInterval(() => {
      void this.tickDemo();
    }, this.config.simulatorIntervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  pause(matchId: string): void {
    this.pausedMatches.add(matchId);
    this.db.updateMatchStatus(matchId, 'paused');
  }

  resume(matchId: string): void {
    this.pausedMatches.delete(matchId);
    this.db.updateMatchStatus(matchId, 'live');
  }

  isPaused(matchId: string): boolean {
    return this.pausedMatches.has(matchId);
  }

  private async tickDemo(): Promise<void> {
    if (this.isStepping || this.pausedMatches.has('demo')) return;
    this.isStepping = true;
    try {
      const match = this.db.getMatch('demo');
      if (!match) return;
      const cycleBalls = this.db.getCycleBalls('demo', match.currentCycle);
      const sc = computeScorecard(match, cycleBalls);

      if (sc.status === 'completed') {
        // Pause briefly (~2 ticks) so fans can read the match result before looping forever
        this.postMatchCooldownTicks += 1;
        if (this.postMatchCooldownTicks >= 2) {
          this.postMatchCooldownTicks = 0;
          await this.resetMatchCycle('demo');
        }
        return;
      }

      this.postMatchCooldownTicks = 0;
      await this.bowlBall('demo');
    } catch (err) {
      console.error('[Simulator tick error]', err);
    } finally {
      this.isStepping = false;
    }
  }

  /**
   * Starts a fresh match cycle for infinite demo looping while keeping `seq`
   * strictly monotonically increasing so reconnecting clients with ?since=<seq>
   * never miss or collide with historical sequence numbers!
   */
  async resetMatchCycle(matchId: string): Promise<Scorecard> {
    const updated = this.db.startNewCycle(matchId);
    this.pausedMatches.delete(matchId);
    const scorecard = computeScorecard(updated, []);
    await this.wsHub.broadcast(matchId, {
      type: 'match_reset',
      matchId,
      cycle: updated.currentCycle,
      lastSeq: updated.lastSeq,
      scorecard,
      message: `New match started! Cycle #${updated.currentCycle} — ${updated.title}`,
    });
    return scorecard;
  }

  /**
   * Bowls a single delivery (random realistic or admin-specified outcome):
   * 1. Persists ball with strictly increasing seq inside a DB transaction.
   * 2. Computes updated scorecard immediately.
   * 3. Broadcasts { type: "ball", seq, ... } over WS BEFORE calling any LLM (never blocks live feed!).
   * 4. Scores predictions if the over just completed (6 legal balls).
   * 5. Generates AI innings summary (G2) if the innings just ended.
   * 6. Fires async AI commentary update (M6a) in the background.
   */
  async bowlBall(
    matchId: string,
    customOutcome?: Partial<{
      runs: number;
      extras: number;
      extraType: ExtraType;
      legalBall: boolean;
      wicket: boolean;
      wicketType: WicketType;
    }>
  ): Promise<StepResult> {
    let match = this.db.getMatch(matchId);
    if (!match) throw new Error(`Match ${matchId} not found`);

    let cycleBalls = this.db.getCycleBalls(matchId, match.currentCycle);
    let currentSc = computeScorecard(match, cycleBalls);
    let resetOccurred = false;

    // If match was already completed, seamlessly loop to next cycle so admin simulate works too
    if (currentSc.status === 'completed') {
      await this.resetMatchCycle(matchId);
      match = this.db.getMatch(matchId)!;
      cycleBalls = [];
      currentSc = computeScorecard(match, cycleBalls);
      resetOccurred = true;
    }

    const delivery = getNextDeliveryState(match, cycleBalls);
    const outcome: SimulatedOutcome = {
      ...generateRealisticOutcome(),
      ...customOutcome,
    };

    if (customOutcome?.extraType === 'wide' || customOutcome?.extraType === 'noball') {
      outcome.legalBall = false;
      outcome.extras = customOutcome.extras ?? 1;
    } else if (customOutcome?.extraType === 'bye' || customOutcome?.extraType === 'legbye') {
      outcome.legalBall = true;
      outcome.extras = customOutcome.extras ?? Math.max(1, customOutcome.runs ?? 1);
      outcome.runs = 0;
    }

    const totalRuns = outcome.runs + outcome.extras;
    const dismissedBatter = outcome.wicket ? delivery.batter : null;

    // 1. Persist ball atomically with strictly increasing seq
    const savedBall = this.db.appendBall({
      matchId,
      cycle: match.currentCycle,
      innings: delivery.innings,
      over: delivery.over,
      ballInOver: delivery.ballInOver,
      legalBall: outcome.legalBall,
      runs: outcome.runs,
      extras: outcome.extras,
      totalRuns,
      extraType: outcome.extraType,
      wicket: outcome.wicket,
      wicketType: outcome.wicket ? outcome.wicketType ?? 'caught' : null,
      dismissedBatter,
      batter: delivery.batter,
      nonStriker: delivery.nonStriker,
      bowler: delivery.bowler,
      commentary: null,
      commentarySource: null,
    });

    // 2. Refresh match & scorecard
    const updatedMatch = this.db.getMatch(matchId)!;
    const updatedCycleBalls = [...cycleBalls, savedBall];
    const scorecard = computeScorecard(updatedMatch, updatedCycleBalls);

    // Attach instant grounded one-liner so UI feels immediate even before LLM returns
    const instantCommentary = buildDeterministicCommentary(savedBall, scorecard);
    savedBall.commentary = instantCommentary;
    savedBall.commentarySource = 'grounded-engine';
    this.db.updateBallCommentary(
      matchId,
      savedBall.seq,
      instantCommentary,
      'grounded-engine'
    );

    // 3. Broadcast ball IMMEDIATELY (M3: <1s, never blocked by AI!)
    const { id: _id, ...ballPayload } = savedBall;
    await this.wsHub.broadcast(matchId, {
      type: 'ball',
      ...ballPayload,
      scorecard,
    });

    // 4. Score predictions if this delivery completed an over (6 legal balls)
    let overScored: StepResult['overScored'];
    const overStats = this.db.getOverRuns(
      matchId,
      match.currentCycle,
      savedBall.innings,
      savedBall.over
    );
    if (savedBall.legalBall && overStats.legalBalls === 6) {
      const scored = this.db.scorePredictionsForOver(
        matchId,
        match.currentCycle,
        savedBall.innings,
        savedBall.over,
        overStats.runs
      );
      const leaderboard = this.db.getLeaderboard(matchId);
      overScored = {
        innings: savedBall.innings,
        over: savedBall.over,
        actualRuns: overStats.runs,
        actualBucket: scored.actualBucket,
        scoredCount: scored.scoredCount,
      };
      await this.wsHub.broadcast(matchId, {
        type: 'prediction_scored',
        matchId,
        cycle: match.currentCycle,
        innings: savedBall.innings,
        over: savedBall.over,
        actualRuns: overStats.runs,
        actualBucket: scored.actualBucket,
        leaderboard,
      });
    }

    // 5. G2: Check if this delivery ended an innings -> generate AI summary with 3 highlights
    let inningsSummary: InningsSummary | undefined;
    const endedInnings = scorecard.innings.find(
      (inn) => inn.innings === savedBall.innings && inn.completed
    );
    if (endedInnings) {
      const existing = this.db
        .getInningsSummaries(matchId, match.currentCycle)
        .find((s) => s.innings === savedBall.innings);
      if (!existing) {
        void this.generateAndBroadcastSummary(
          updatedMatch,
          savedBall.innings,
          endedInnings
        );
      }
    }

    // 6. M6(a): Fire-and-forget LLM commentary upgrade if an external LLM key is configured
    const hasLlm = Boolean(
      this.config.geminiApiKey || this.config.groqApiKey || this.config.openaiApiKey
    );
    if (hasLlm) {
      void this.enrichCommentaryAsync(savedBall, scorecard, updatedMatch);
    }

    return {
      ball: savedBall,
      scorecard,
      resetOccurred,
      overScored,
      inningsSummary,
    };
  }

  private async enrichCommentaryAsync(
    ball: Ball,
    scorecard: Scorecard,
    match: ReturnType<KrikbuzzDB['getMatch']> & object
  ): Promise<void> {
    try {
      const result = await generateBallCommentary(ball, scorecard, match, this.config);
      if (result.source === 'grounded-engine') return;
      this.db.updateBallCommentary(match.id, ball.seq, result.text, result.source);
      await this.wsHub.broadcast(match.id, {
        type: 'commentary',
        matchId: match.id,
        seq: ball.seq,
        text: result.text,
        source: result.source,
      });
    } catch (err) {
      console.error('[Async commentary error]', err);
    }
  }

  private async generateAndBroadcastSummary(
    match: NonNullable<ReturnType<KrikbuzzDB['getMatch']>>,
    innings: 1 | 2,
    inningsScorecard: Scorecard['active']
  ): Promise<void> {
    try {
      const generated = await generateInningsSummary(match, inningsScorecard, this.config);
      const saved = this.db.saveInningsSummary({
        matchId: match.id,
        cycle: match.currentCycle,
        innings,
        battingTeam: inningsScorecard.battingTeam,
        score: `${inningsScorecard.runs}/${inningsScorecard.wickets} (${inningsScorecard.overs})`,
        runRate: inningsScorecard.runRate,
        summary: generated.summary,
        highlights: generated.highlights,
        source: generated.source,
      });
      await this.wsHub.broadcast(match.id, {
        type: 'innings_summary',
        matchId: match.id,
        summary: saved,
      });
    } catch (err) {
      console.error('[Innings summary error]', err);
    }
  }
}
