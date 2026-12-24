import { useEffect, useState } from 'react';
import { Award, MapPin, Sparkles, Trophy, Zap } from 'lucide-react';
import type { InningsSummary, MatchSummary, Scorecard } from '../types';

interface ScoreboardProps {
  match: MatchSummary;
  scorecard: Scorecard;
  inningsSummaries: InningsSummary[];
  replayedCount: number;
  onDismissReplay: () => void;
}

function getBallPillStyle(ball: {
  wicket: boolean;
  isSix: boolean;
  isFour: boolean;
  extraType: string | null;
  totalRuns: number;
}): string {
  if (ball.wicket) {
    return 'bg-red-500 text-white ring-1 ring-red-400 shadow-sm shadow-red-500/30';
  }
  if (ball.isSix) {
    return 'bg-amber-400 text-slate-950 ring-1 ring-amber-300 font-extrabold shadow-sm shadow-amber-400/30';
  }
  if (ball.isFour) {
    return 'bg-emerald-500 text-slate-950 ring-1 ring-emerald-400 font-extrabold';
  }
  if (ball.extraType) {
    return 'bg-violet-500/25 text-violet-200 ring-1 ring-violet-400/40';
  }
  if (ball.totalRuns === 0) {
    return 'bg-slate-800 text-slate-400 ring-1 ring-slate-700';
  }
  return 'bg-slate-700/90 text-slate-100 ring-1 ring-slate-600';
}

export function Scoreboard({
  match,
  scorecard,
  inningsSummaries,
  replayedCount,
  onDismissReplay,
}: ScoreboardProps) {
  const [pulseClass, setPulseClass] = useState('');
  const [scorePop, setScorePop] = useState(false);

  const lastBall = scorecard.lastBall;
  const active = scorecard.active;
  const firstInnings = scorecard.innings[0];

  useEffect(() => {
    if (!lastBall) return;
    setScorePop(true);
    if (lastBall.wicket) {
      setPulseClass('animate-wicket');
    } else if (lastBall.runs === 4 || lastBall.runs === 6) {
      setPulseClass('animate-boundary');
    }
    const t = setTimeout(() => {
      setScorePop(false);
      setPulseClass('');
    }, 900);
    return () => clearTimeout(t);
  }, [lastBall?.seq]);

  const currentOverSummary =
    active.overSummaries[active.overSummaries.length - 1] ?? null;

  const activeBatters = active.batters.filter((b) => !b.out).slice(-2);
  const activeBowler =
    lastBall
      ? active.bowlers.find((b) => b.name === lastBall.bowler) ?? active.bowlers[active.bowlers.length - 1]
      : active.bowlers[0];

  const lastEventBadge = () => {
    if (!lastBall) return null;
    if (lastBall.wicket) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-500 px-2.5 py-0.5 text-xs font-extrabold tracking-wide text-white animate-slide-in">
          WICKET!
        </span>
      );
    }
    if (lastBall.runs === 6) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-0.5 text-xs font-extrabold tracking-wide text-slate-950 animate-slide-in">
          <Zap className="h-3 w-3" aria-hidden="true" /> SIX!
        </span>
      );
    }
    if (lastBall.runs === 4) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400 px-2.5 py-0.5 text-xs font-extrabold tracking-wide text-slate-950 animate-slide-in">
          FOUR!
        </span>
      );
    }
    if (lastBall.extraType) {
      return (
        <span className="inline-flex items-center rounded-full bg-violet-500/25 px-2.5 py-0.5 text-xs font-bold uppercase text-violet-200 ring-1 ring-violet-400/30">
          {lastBall.extraType}
        </span>
      );
    }
    return null;
  };

  const latestSummary =
    inningsSummaries.length > 0
      ? inningsSummaries[inningsSummaries.length - 1]
      : null;

  return (
    <section
      aria-label="Live scoreboard"
      className={`glass-card overflow-hidden rounded-2xl shadow-xl shadow-black/30 transition-shadow ${pulseClass}`}
    >
      {/* Top match metadata bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/50 px-4 py-2 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="font-semibold text-slate-200">{match.format}</span>
          <span aria-hidden="true" className="text-slate-700">•</span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3 w-3 text-slate-500" aria-hidden="true" />
            {match.venue}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
            Cycle #{scorecard.cycle}
          </span>
          {scorecard.status === 'paused' && (
            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-300">
              Paused
            </span>
          )}
        </div>
      </div>

      {/* Replay recovery banner (M3) */}
      {replayedCount > 0 && (
        <div className="flex items-center justify-between gap-2 border-b border-sky-500/25 bg-sky-500/10 px-4 py-1.5 text-xs text-sky-200">
          <span>
            Caught up seamlessly: replayed <strong>{replayedCount}</strong> missed ball
            {replayedCount === 1 ? '' : 's'} in order before resuming live feed.
          </span>
          <button
            type="button"
            onClick={onDismissReplay}
            className="text-[11px] font-semibold text-sky-300 underline-offset-2 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Scoreboard Body */}
      <div className="p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          {/* Active Team Score */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs font-extrabold tracking-wide text-emerald-300 ring-1 ring-emerald-500/30">
                {active.battingTeamCode}
              </span>
              <span className="text-sm font-semibold text-slate-200">
                {active.battingTeam}
              </span>
              <span className="text-xs text-slate-500">
                vs {active.bowlingTeamCode}
              </span>
              {lastEventBadge()}
            </div>

            <div className="mt-1.5 flex items-baseline gap-3">
              <div
                aria-live="polite"
                aria-atomic="true"
                className={`tabular-nums text-4xl font-extrabold tracking-tight text-white sm:text-5xl ${
                  scorePop ? 'animate-score-pop' : ''
                }`}
              >
                {active.runs}
                <span className="text-slate-500">/</span>
                {active.wickets}
              </div>
              <div className="flex flex-col">
                <span className="tabular-nums text-base font-bold text-slate-200 sm:text-lg">
                  {active.overs}
                  <span className="text-xs font-medium text-slate-500">
                    {' '}
                    / {match.totalOvers}.0 ov
                  </span>
                </span>
                <span className="tabular-nums text-xs font-medium text-emerald-400">
                  CRR {active.runRate.toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          {/* Previous innings / Chase info */}
          <div className="flex flex-col items-start gap-1.5 sm:items-end">
            {scorecard.currentInnings === 2 && firstInnings && (
              <div className="rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-300">
                <span className="font-semibold text-slate-400">
                  {firstInnings.battingTeamCode}:
                </span>{' '}
                <span className="tabular-nums font-bold text-white">
                  {firstInnings.runs}/{firstInnings.wickets}
                </span>{' '}
                <span className="tabular-nums text-slate-500">
                  ({firstInnings.overs})
                </span>
              </div>
            )}

            {scorecard.resultText ? (
              <div className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-300 ring-1 ring-amber-500/35">
                <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                {scorecard.resultText}
              </div>
            ) : scorecard.target !== null &&
              scorecard.runsNeeded !== null &&
              scorecard.ballsRemaining !== null ? (
              <div className="rounded-lg bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200 ring-1 ring-emerald-500/25">
                Need{' '}
                <strong className="tabular-nums text-white">
                  {scorecard.runsNeeded}
                </strong>{' '}
                off{' '}
                <strong className="tabular-nums text-white">
                  {scorecard.ballsRemaining}
                </strong>{' '}
                balls
                {scorecard.requiredRunRate !== null && (
                  <span className="ml-1.5 text-emerald-300/90 tabular-nums">
                    · RRR {scorecard.requiredRunRate.toFixed(2)}
                  </span>
                )}
              </div>
            ) : (
              <div className="text-xs text-slate-400">
                1st Innings · Partnership{' '}
                <span className="tabular-nums font-semibold text-slate-200">
                  {active.currentPartnership.runs}({active.currentPartnership.balls})
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Crease & Bowler Strip */}
        <div className="mt-4 grid grid-cols-1 gap-2 rounded-xl border border-slate-800/80 bg-slate-950/55 p-3 sm:grid-cols-3">
          {activeBatters.length > 0 ? (
            activeBatters.map((batter) => (
              <div key={batter.name} className="flex items-center justify-between gap-2 text-xs">
                <span
                  className={`truncate font-medium ${
                    batter.onStrike ? 'text-white font-semibold' : 'text-slate-300'
                  }`}
                >
                  {batter.name}
                  {batter.onStrike && (
                    <span className="ml-1 text-emerald-400" title="On strike">
                      *
                    </span>
                  )}
                </span>
                <span className="tabular-nums shrink-0 font-mono text-slate-200">
                  <strong>{batter.runs}</strong>
                  <span className="text-slate-500">({batter.balls})</span>
                </span>
              </div>
            ))
          ) : (
            <div className="text-xs text-slate-500 sm:col-span-2">
              Waiting for opening delivery…
            </div>
          )}

          {activeBowler && (
            <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-xs sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
              <span className="truncate font-medium text-sky-300">
                {activeBowler.name}
              </span>
              <span className="tabular-nums shrink-0 font-mono text-slate-200">
                <strong>
                  {activeBowler.wickets}-{activeBowler.runs}
                </strong>
                <span className="text-slate-500"> ({activeBowler.overs})</span>
              </span>
            </div>
          )}
        </div>

        {/* Current Over Ball Pills */}
        {currentOverSummary && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Over {currentOverSummary.over}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {currentOverSummary.balls.map((b) => (
                <span
                  key={b.seq}
                  title={`Seq #${b.seq}`}
                  className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-bold transition-transform ${getBallPillStyle(
                    b
                  )}`}
                >
                  {b.label}
                </span>
              ))}
            </div>
            <span className="ml-auto tabular-nums text-xs font-semibold text-slate-400">
              {currentOverSummary.runs} runs
            </span>
          </div>
        )}

        {/* Latest AI commentary ticker */}
        {lastBall?.commentary && (
          <div
            aria-live={lastBall.wicket ? 'assertive' : 'polite'}
            className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] px-3 py-2 text-xs leading-relaxed text-slate-200"
          >
            <Sparkles
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400"
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">{lastBall.commentary}</span>
          </div>
        )}
      </div>

      {/* G2: Innings Summary Card (3 AI Highlights) */}
      {latestSummary && latestSummary.cycle === scorecard.cycle && (
        <div className="border-t border-amber-500/25 bg-gradient-to-r from-amber-500/10 via-slate-900/90 to-emerald-500/10 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
            <Award className="h-4 w-4" aria-hidden="true" />
            Innings {latestSummary.innings} Summary · {latestSummary.battingTeam} {latestSummary.score}
          </div>
          <p className="mt-1 text-xs text-slate-200">{latestSummary.summary}</p>
          <ul className="mt-2 space-y-1">
            {latestSummary.highlights.slice(0, 3).map((h, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-slate-300">
                <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-[10px] font-bold text-amber-300">
                  {i + 1}
                </span>
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
