import type {
  Ball,
  BatterStat,
  BowlerStat,
  ExtraType,
  FallOfWicket,
  InningsScorecard,
  InningsSummary,
  Match,
  MatchFactSheet,
  OverSummary,
  PredictionBucket,
  Scorecard,
  TeamInfo,
  WicketType,
} from './types.js';

export const BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

export function isValidBucket(value: unknown): value is PredictionBucket {
  return value === '0-5' || value === '6-10' || value === '11+';
}

export function getBucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/**
 * Scoring rule (M4):
 * - 10 points for the exact bucket
 * - 3 points for the adjacent bucket
 * - 0 points otherwise
 */
export function scorePredictionBucket(
  predicted: PredictionBucket,
  actual: PredictionBucket
): number {
  const p = BUCKETS.indexOf(predicted);
  const a = BUCKETS.indexOf(actual);
  const diff = Math.abs(p - a);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

/** Formats legal balls count as standard cricket overs notation (e.g., 14 legal balls -> "2.2") */
export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const remainingBalls = legalBalls % 6;
  return `${completedOvers}.${remainingBalls}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Math.round((runs / (legalBalls / 6)) * 100) / 100;
}

export function formatBallLabel(
  ball: Pick<Ball, 'runs' | 'extras' | 'totalRuns' | 'extraType' | 'wicket'>
): string {
  if (ball.wicket) {
    return ball.totalRuns > 0 ? `W+${ball.totalRuns}` : 'W';
  }
  if (ball.extraType === 'wide') {
    return ball.extras > 1 ? `${ball.extras}Wd` : 'Wd';
  }
  if (ball.extraType === 'noball') {
    const extraRun = ball.runs;
    return extraRun > 0 ? `Nb+${extraRun}` : 'Nb';
  }
  if (ball.extraType === 'bye') return `${ball.extras}B`;
  if (ball.extraType === 'legbye') return `${ball.extras}Lb`;
  return `${ball.runs}`;
}

export function getTeamsForInnings(
  match: Match,
  innings: 1 | 2
): { batting: TeamInfo; bowling: TeamInfo } {
  const teamABatsFirst =
    (match.tossWinner === match.teamA.code && match.tossDecision === 'bat') ||
    (match.tossWinner === match.teamB.code && match.tossDecision === 'bowl');

  if (innings === 1) {
    return teamABatsFirst
      ? { batting: match.teamA, bowling: match.teamB }
      : { batting: match.teamB, bowling: match.teamA };
  }
  return teamABatsFirst
    ? { batting: match.teamB, bowling: match.teamA }
    : { batting: match.teamA, bowling: match.teamB };
}

function buildDismissalText(ball: Ball): string {
  const type = ball.wicketType ?? 'out';
  if (type === 'bowled') return `b ${ball.bowler}`;
  if (type === 'lbw') return `lbw b ${ball.bowler}`;
  if (type === 'run out') return `run out`;
  if (type === 'stumped') return `st † b ${ball.bowler}`;
  if (type === 'caught & bowled') return `c & b ${ball.bowler}`;
  return `c sub b ${ball.bowler}`;
}

export function computeInningsScorecard(
  match: Match,
  innings: 1 | 2,
  allCycleBalls: Ball[],
  target: number | null = null
): InningsScorecard {
  const { batting, bowling } = getTeamsForInnings(match, innings);
  const balls = allCycleBalls
    .filter((b) => b.innings === innings)
    .sort((a, b) => a.seq - b.seq);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  let dotBalls = 0;
  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };

  const batterMap = new Map<string, BatterStat>();
  const ensureBatter = (name: string): BatterStat => {
    let stat = batterMap.get(name);
    if (!stat) {
      stat = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        out: false,
        dismissal: null,
        onStrike: false,
      };
      batterMap.set(name, stat);
    }
    return stat;
  };

  const bowlerMap = new Map<string, BowlerStat>();
  const ensureBowler = (name: string): BowlerStat => {
    let stat = bowlerMap.get(name);
    if (!stat) {
      stat = {
        name,
        legalBalls: 0,
        overs: '0.0',
        maidens: 0,
        runs: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        economy: 0,
      };
      bowlerMap.set(name, stat);
    }
    return stat;
  };

  const fallOfWickets: FallOfWicket[] = [];
  const overMap = new Map<number, OverSummary>();
  const overBowlerRuns = new Map<number, { bowler: string; runs: number; legalBalls: number }>();

  let partnershipRuns = 0;
  let partnershipBalls = 0;
  let currentBatter1 = batting.players[0] ?? 'Batter 1';
  let currentBatter2 = batting.players[1] ?? 'Batter 2';
  let lastStriker = currentBatter1;

  for (const ball of balls) {
    runs += ball.totalRuns;
    extras.total += ball.extras;
    if (ball.extraType === 'wide') extras.wides += ball.extras;
    if (ball.extraType === 'noball') extras.noBalls += ball.extras;
    if (ball.extraType === 'bye') extras.byes += ball.extras;
    if (ball.extraType === 'legbye') extras.legByes += ball.extras;

    if (ball.legalBall) {
      legalBalls += 1;
    }

    if (ball.runs === 4 && ball.extraType !== 'bye' && ball.extraType !== 'legbye') {
      fours += 1;
    }
    if (ball.runs === 6 && ball.extraType !== 'bye' && ball.extraType !== 'legbye') {
      sixes += 1;
    }
    if (ball.legalBall && ball.totalRuns === 0 && !ball.wicket) {
      dotBalls += 1;
    }

    // Batter stats (wides do not count as a ball faced)
    const batter = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    currentBatter1 = ball.batter;
    currentBatter2 = ball.nonStriker;
    lastStriker = ball.batter;

    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    batter.runs += ball.runs;
    if (ball.runs === 4) batter.fours += 1;
    if (ball.runs === 6) batter.sixes += 1;
    batter.strikeRate =
      batter.balls > 0 ? Math.round((batter.runs / batter.balls) * 1000) / 10 : 0;

    // Bowler stats (byes & leg-byes are NOT charged to the bowler)
    const bowler = ensureBowler(ball.bowler);
    if (ball.legalBall) {
      bowler.legalBalls += 1;
      bowler.overs = formatOvers(bowler.legalBalls);
    }
    if (ball.extraType === 'wide') bowler.wides += ball.extras;
    if (ball.extraType === 'noball') bowler.noBalls += 1;
    const bowlerConceded =
      ball.extraType === 'bye' || ball.extraType === 'legbye'
        ? 0
        : ball.totalRuns;
    bowler.runs += bowlerConceded;

    const ob = overBowlerRuns.get(ball.over) ?? {
      bowler: ball.bowler,
      runs: 0,
      legalBalls: 0,
    };
    ob.runs += bowlerConceded;
    if (ball.legalBall) ob.legalBalls += 1;
    overBowlerRuns.set(ball.over, ob);

    if (ball.wicket) {
      wickets += 1;
      const outName = ball.dismissedBatter ?? ball.batter;
      const outStat = ensureBatter(outName);
      outStat.out = true;
      outStat.dismissal = buildDismissalText(ball);
      if (ball.wicketType !== 'run out') {
        bowler.wickets += 1;
      }
      fallOfWickets.push({
        wicketNumber: wickets,
        batter: outName,
        score: runs,
        overs: formatOvers(legalBalls),
        wicketType: ball.wicketType ?? 'out',
        bowler: ball.bowler,
      });
      partnershipRuns = 0;
      partnershipBalls = 0;
    } else {
      partnershipRuns += ball.totalRuns;
      if (ball.legalBall) partnershipBalls += 1;
    }

    bowler.economy = calculateRunRate(bowler.runs, bowler.legalBalls);

    // Over summary
    let overSummary = overMap.get(ball.over);
    if (!overSummary) {
      overSummary = {
        over: ball.over,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        completed: false,
        balls: [],
      };
      overMap.set(ball.over, overSummary);
    }
    overSummary.runs += ball.totalRuns;
    if (ball.wicket) overSummary.wickets += 1;
    if (ball.legalBall) overSummary.legalBalls += 1;
    overSummary.completed = overSummary.legalBalls >= 6;
    overSummary.balls.push({
      seq: ball.seq,
      label: formatBallLabel(ball),
      totalRuns: ball.totalRuns,
      wicket: ball.wicket,
      legalBall: ball.legalBall,
      extraType: ball.extraType,
      isFour: ball.runs === 4,
      isSix: ball.runs === 6,
    });
  }

  // Count maidens (completed overs with 0 runs conceded by bowler)
  for (const ob of overBowlerRuns.values()) {
    if (ob.legalBalls >= 6 && ob.runs === 0) {
      const b = bowlerMap.get(ob.bowler);
      if (b) b.maidens += 1;
    }
  }

  // Mark striker
  for (const b of batterMap.values()) {
    b.onStrike = !b.out && b.name === lastStriker;
  }

  const maxLegalBalls = match.totalOvers * 6;
  const maxWickets = Math.max(1, batting.players.length - 1);
  const targetReached = target !== null && runs >= target;
  const completed =
    legalBalls >= maxLegalBalls || wickets >= maxWickets || targetReached;

  return {
    innings,
    battingTeam: batting.name,
    battingTeamCode: batting.code,
    bowlingTeam: bowling.name,
    bowlingTeamCode: bowling.code,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extras,
    fours,
    sixes,
    dotBalls,
    batters: Array.from(batterMap.values()),
    bowlers: Array.from(bowlerMap.values()),
    fallOfWickets,
    overSummaries: Array.from(overMap.values()).sort((a, b) => a.over - b.over),
    currentPartnership: {
      runs: partnershipRuns,
      balls: partnershipBalls,
      batter1: currentBatter1,
      batter2: currentBatter2,
    },
    completed,
  };
}

export function computeScorecard(match: Match, cycleBalls: Ball[]): Scorecard {
  const sorted = [...cycleBalls].sort((a, b) => a.seq - b.seq);
  const inn1 = computeInningsScorecard(match, 1, sorted, null);
  const hasInn2Balls = sorted.some((b) => b.innings === 2);
  const target = inn1.completed ? inn1.runs + 1 : null;
  const inn2 =
    inn1.completed || hasInn2Balls
      ? computeInningsScorecard(match, 2, sorted, target)
      : null;

  const currentInnings: 1 | 2 = inn2 ? 2 : 1;
  const active = inn2 ?? inn1;
  const maxLegalBalls = match.totalOvers * 6;

  let status: Scorecard['status'] =
    match.status === 'paused' ? 'paused' : 'live';
  let resultText: string | null = null;
  let runsNeeded: number | null = null;
  let ballsRemaining: number | null = null;
  let requiredRunRate: number | null = null;

  if (inn2 && target !== null) {
    runsNeeded = Math.max(0, target - inn2.runs);
    ballsRemaining = Math.max(0, maxLegalBalls - inn2.legalBalls);
    requiredRunRate =
      ballsRemaining > 0 && runsNeeded > 0
        ? calculateRunRate(runsNeeded, ballsRemaining)
        : 0;

    if (inn2.runs >= target) {
      status = 'completed';
      const wicketsLeft = Math.max(
        1,
        getTeamsForInnings(match, 2).batting.players.length - 1 - inn2.wickets
      );
      resultText = `${inn2.battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
    } else if (inn2.completed) {
      status = 'completed';
      if (inn2.runs === inn1.runs) {
        resultText = 'Match tied!';
      } else {
        const margin = inn1.runs - inn2.runs;
        resultText = `${inn1.battingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
      }
    }
  }

  // Current over: if 6 legal balls just finished, active over is completedOver; next predictable over is next one
  const currentOver =
    active.legalBalls === 0
      ? 1
      : Math.min(match.totalOvers, Math.floor((active.legalBalls - 1) / 6) + 1);

  let nextPredictableOver: { innings: 1 | 2; over: number } | null = null;
  if (status !== 'completed') {
    const completedOvers = Math.floor(active.legalBalls / 6);
    if (active.legalBalls === 0) {
      nextPredictableOver = { innings: currentInnings, over: 1 };
    } else if (completedOvers + 1 <= match.totalOvers && !active.completed) {
      const candidateOver = completedOvers + 2 <= match.totalOvers
        ? completedOvers + 2
        : null;
      // If active over has started (legalBalls % 6 > 0 or extras in over), lock active over and offer next unstarted over
      const overStarted = sorted.some(
        (b) => b.innings === currentInnings && b.over === completedOvers + 1
      );
      if (overStarted && candidateOver !== null) {
        nextPredictableOver = { innings: currentInnings, over: candidateOver };
      } else if (!overStarted) {
        nextPredictableOver = { innings: currentInnings, over: completedOvers + 1 };
      } else if (currentInnings === 1) {
        nextPredictableOver = { innings: 2, over: 1 };
      }
    } else if (currentInnings === 1 && active.completed) {
      nextPredictableOver = { innings: 2, over: 1 };
    }
  }

  const lastBall = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  const recentBalls = sorted.slice(-12).reverse();

  return {
    matchId: match.id,
    cycle: match.currentCycle,
    status,
    currentInnings,
    currentOver,
    nextPredictableOver,
    innings: inn2 ? [inn1, inn2] : [inn1],
    active,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    resultText,
    lastSeq: match.lastSeq,
    lastBall,
    recentBalls,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Determine which batter/non-striker/bowler should feature on the next delivery
 * given the current innings' balls.
 */
export function getNextDeliveryState(
  match: Match,
  cycleBalls: Ball[],
  forcedInnings?: 1 | 2
): {
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  inningsEnded: boolean;
  matchEnded: boolean;
} {
  const scorecard = computeScorecard(match, cycleBalls);
  const inn1 = scorecard.innings[0];
  const inn2 = scorecard.innings[1] ?? null;

  if (scorecard.status === 'completed') {
    return {
      innings: 2,
      over: match.totalOvers,
      ballInOver: 6,
      batter: '',
      nonStriker: '',
      bowler: '',
      inningsEnded: true,
      matchEnded: true,
    };
  }

  const innings: 1 | 2 = forcedInnings ?? (inn1.completed ? 2 : 1);
  const { batting, bowling } = getTeamsForInnings(match, innings);
  const innBalls = cycleBalls
    .filter((b) => b.innings === innings)
    .sort((a, b) => a.seq - b.seq);

  if (innBalls.length === 0) {
    return {
      innings,
      over: 1,
      ballInOver: 1,
      batter: batting.players[0],
      nonStriker: batting.players[1],
      bowler: bowling.bowlers[0],
      inningsEnded: false,
      matchEnded: false,
    };
  }

  const legalBalls = innBalls.filter((b) => b.legalBall).length;
  const over = Math.floor(legalBalls / 6) + 1;
  const ballInOver = (legalBalls % 6) + 1;

  const last = innBalls[innBalls.length - 1];
  let striker = last.batter;
  let nonStriker = last.nonStriker;

  // Determine next unused batter index if wicket fell
  const usedBatters = new Set<string>();
  const outBatters = new Set<string>();
  for (const b of innBalls) {
    usedBatters.add(b.batter);
    usedBatters.add(b.nonStriker);
    if (b.wicket) {
      outBatters.add(b.dismissedBatter ?? b.batter);
    }
  }

  const nextBatter =
    batting.players.find((p) => !usedBatters.has(p)) ??
    batting.players[batting.players.length - 1];

  if (last.wicket) {
    const outName = last.dismissedBatter ?? last.batter;
    if (outName === striker) {
      striker = nextBatter;
    } else {
      nonStriker = nextBatter;
    }
  } else {
    // Rotate strike on odd physical runs
    const physicalRuns =
      last.extraType === 'wide'
        ? Math.max(0, last.extras - 1)
        : last.extraType === 'noball'
          ? last.runs
          : last.totalRuns;
    if (physicalRuns % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  // Rotate strike at the end of a completed over
  const isNewOver = last.legalBall && legalBalls % 6 === 0;
  if (isNewOver) {
    [striker, nonStriker] = [nonStriker, striker];
  }

  // Select bowler (avoid repeating the previous over's bowler)
  const bowlerIdx = (over - 1) % bowling.bowlers.length;
  const bowler = bowling.bowlers[bowlerIdx];

  const activeScorecard = innings === 1 ? inn1 : inn2;
  const inningsEnded = activeScorecard ? activeScorecard.completed : false;

  return {
    innings,
    over,
    ballInOver,
    batter: striker,
    nonStriker,
    bowler,
    inningsEnded,
    matchEnded: false,
  };
}

export interface SimulatedOutcome {
  runs: number;
  extras: number;
  extraType: ExtraType;
  legalBall: boolean;
  wicket: boolean;
  wicketType: WicketType;
}

export function generateRealisticOutcome(rng: () => number = Math.random): SimulatedOutcome {
  const r = rng();
  if (r < 0.24) {
    return { runs: 0, extras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
  }
  if (r < 0.56) {
    return { runs: 1, extras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
  }
  if (r < 0.67) {
    return { runs: 2, extras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
  }
  if (r < 0.69) {
    return { runs: 3, extras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
  }
  if (r < 0.82) {
    return { runs: 4, extras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
  }
  if (r < 0.89) {
    return { runs: 6, extras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
  }
  if (r < 0.945) {
    const types: NonNullable<WicketType>[] = ['caught', 'bowled', 'lbw', 'caught', 'run out', 'stumped', 'caught & bowled'];
    const wicketType = types[Math.floor(rng() * types.length)] ?? 'caught';
    return { runs: 0, extras: 0, extraType: null, legalBall: true, wicket: true, wicketType };
  }
  if (r < 0.97) {
    return { runs: 0, extras: 1, extraType: 'wide', legalBall: false, wicket: false, wicketType: null };
  }
  if (r < 0.985) {
    const nbRuns = rng() < 0.4 ? 1 : rng() < 0.75 ? 4 : 0;
    return { runs: nbRuns, extras: 1, extraType: 'noball', legalBall: false, wicket: false, wicketType: null };
  }
  return { runs: 0, extras: 1, extraType: rng() < 0.5 ? 'bye' : 'legbye', legalBall: true, wicket: false, wicketType: null };
}

export function generateFactSheet(
  match: Match,
  cycleBalls: Ball[],
  scorecard: Scorecard,
  summaries: InningsSummary[]
): MatchFactSheet {
  const sorted = [...cycleBalls].sort((a, b) => a.seq - b.seq);
  let topScorer: MatchFactSheet['topScorer'] = null;
  let bestBowler: MatchFactSheet['bestBowler'] = null;
  let highestOver: MatchFactSheet['highestOver'] = null;
  let lowestCompletedOver: MatchFactSheet['lowestCompletedOver'] = null;

  for (const inn of scorecard.innings) {
    for (const b of inn.batters) {
      if (
        !topScorer ||
        b.runs > topScorer.runs ||
        (b.runs === topScorer.runs && b.strikeRate > topScorer.strikeRate)
      ) {
        topScorer = {
          name: b.name,
          team: inn.battingTeam,
          runs: b.runs,
          balls: b.balls,
          fours: b.fours,
          sixes: b.sixes,
          strikeRate: b.strikeRate,
        };
      }
    }
    for (const bw of inn.bowlers) {
      if (
        !bestBowler ||
        bw.wickets > bestBowler.wickets ||
        (bw.wickets === bestBowler.wickets && bw.economy < bestBowler.economy)
      ) {
        bestBowler = {
          name: bw.name,
          team: inn.bowlingTeam,
          wickets: bw.wickets,
          runs: bw.runs,
          overs: bw.overs,
          economy: bw.economy,
        };
      }
    }
    for (const ov of inn.overSummaries) {
      if (!highestOver || ov.runs > highestOver.runs) {
        highestOver = { innings: inn.innings, over: ov.over, runs: ov.runs };
      }
      if (ov.completed && (!lowestCompletedOver || ov.runs < lowestCompletedOver.runs)) {
        lowestCompletedOver = { innings: inn.innings, over: ov.over, runs: ov.runs };
      }
    }
  }

  const totalFours = scorecard.innings.reduce((acc, i) => acc + i.fours, 0);
  const totalSixes = scorecard.innings.reduce((acc, i) => acc + i.sixes, 0);
  const totalWickets = scorecard.innings.reduce((acc, i) => acc + i.wickets, 0);
  const totalLegalBalls = scorecard.innings.reduce((acc, i) => acc + i.legalBalls, 0);

  const scoreParts = scorecard.innings.map(
    (i) => `${i.battingTeamCode} ${i.runs}/${i.wickets} (${i.overs} ov, RR ${i.runRate})`
  );

  const tossTeam =
    match.tossWinner === match.teamA.code ? match.teamA.name : match.teamB.name;

  return {
    matchId: match.id,
    title: match.title,
    venue: match.venue,
    format: match.format,
    totalOvers: match.totalOvers,
    status: scorecard.status,
    cycle: match.currentCycle,
    toss: `${tossTeam} won the toss and elected to ${match.tossDecision}`,
    teams: { teamA: match.teamA.name, teamB: match.teamB.name },
    currentInnings: scorecard.currentInnings,
    currentOver: scorecard.currentOver,
    scoreSummary: scoreParts.join(' | '),
    target: scorecard.target,
    runsNeeded: scorecard.runsNeeded,
    ballsRemaining: scorecard.ballsRemaining,
    requiredRunRate: scorecard.requiredRunRate,
    resultText: scorecard.resultText,
    innings: scorecard.innings.map((i) => ({
      innings: i.innings,
      battingTeam: i.battingTeam,
      bowlingTeam: i.bowlingTeam,
      runs: i.runs,
      wickets: i.wickets,
      overs: i.overs,
      legalBalls: i.legalBalls,
      runRate: i.runRate,
      fours: i.fours,
      sixes: i.sixes,
      dotBalls: i.dotBalls,
      extras: i.extras,
      completed: i.completed,
      batters: i.batters.map((b) => ({
        name: b.name,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        strikeRate: b.strikeRate,
        out: b.out,
        dismissal: b.dismissal,
      })),
      bowlers: i.bowlers.map((b) => ({
        name: b.name,
        overs: b.overs,
        maidens: b.maidens,
        runs: b.runs,
        wickets: b.wickets,
        economy: b.economy,
      })),
      fallOfWickets: i.fallOfWickets,
      overRuns: i.overSummaries.map((o) => ({
        over: o.over,
        runs: o.runs,
        wickets: o.wickets,
      })),
      currentPartnership: i.currentPartnership,
    })),
    topScorer,
    bestBowler,
    totalFours,
    totalSixes,
    totalWickets,
    totalBallsBowled: sorted.length,
    totalLegalBalls,
    lastBall: scorecard.lastBall
      ? {
          seq: scorecard.lastBall.seq,
          innings: scorecard.lastBall.innings,
          over: scorecard.lastBall.over,
          ballInOver: scorecard.lastBall.ballInOver,
          batter: scorecard.lastBall.batter,
          bowler: scorecard.lastBall.bowler,
          runs: scorecard.lastBall.runs,
          totalRuns: scorecard.lastBall.totalRuns,
          extras: scorecard.lastBall.extras,
          extraType: scorecard.lastBall.extraType,
          wicket: scorecard.lastBall.wicket,
          wicketType: scorecard.lastBall.wicketType,
          commentary: scorecard.lastBall.commentary,
        }
      : null,
    last5Balls: sorted.slice(-5).map((b) => ({
      innings: b.innings,
      over: `${b.over - 1}.${b.ballInOver}`,
      batter: b.batter,
      bowler: b.bowler,
      totalRuns: b.totalRuns,
      extraType: b.extraType,
      wicket: b.wicket,
    })),
    highestOver,
    lowestCompletedOver,
    inningsSummaries: summaries.map((s) => ({
      innings: s.innings,
      summary: s.summary,
      highlights: s.highlights,
    })),
  };
}
