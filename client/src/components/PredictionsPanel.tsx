import { useState } from 'react';
import { CheckCircle2, Lock, Medal, Target, Trophy } from 'lucide-react';
import { api, ApiError } from '../api';
import type {
  LeaderboardEntry,
  Prediction,
  PredictionBucket,
  Scorecard,
  User,
} from '../types';

interface PredictionsPanelProps {
  matchId: string;
  scorecard: Scorecard;
  user: User | null;
  predictions: Prediction[];
  leaderboard: LeaderboardEntry[];
  onPredictionCreated: (pred: Prediction) => void;
  onOpenAuth: () => void;
}

const BUCKET_OPTIONS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0–5 runs', hint: 'Tight over' },
  { value: '6-10', label: '6–10 runs', hint: 'Balanced over' },
  { value: '11+', label: '11+ runs', hint: 'Big over!' },
];

export function PredictionsPanel({
  matchId,
  scorecard,
  user,
  predictions,
  leaderboard,
  onPredictionCreated,
  onOpenAuth,
}: PredictionsPanelProps) {
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const target = scorecard.nextPredictableOver;
  const existingForTarget = target
    ? predictions.find(
        (p) =>
          p.cycle === scorecard.cycle &&
          p.innings === target.innings &&
          p.over === target.over
      )
    : undefined;

  const handlePredict = async (bucket: PredictionBucket) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!target) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await api.submitPrediction(matchId, {
        innings: target.innings,
        over: target.over,
        bucket,
      });
      onPredictionCreated(res.prediction);
      setFeedback({
        type: 'ok',
        text: `Locked in "${bucket}" for Innings ${target.innings}, Over ${target.over}!`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to submit prediction.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Prediction Card */}
      <section aria-label="Over predictions" className="glass-card rounded-2xl p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <h2 className="text-sm font-bold text-white">Predict the Next Over</h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Exact bucket: <strong className="text-emerald-300">+10 pts</strong> · Adjacent:{' '}
              <strong className="text-amber-300">+3 pts</strong> · Locks on first ball
            </p>
          </div>
          {target ? (
            <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300 ring-1 ring-emerald-500/30">
              Inn {target.innings} · Over {target.over}
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-400">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Closed
            </span>
          )}
        </div>

        {!target ? (
          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-center text-xs text-slate-400">
            No upcoming over open right now — the next window opens automatically when the next innings or cycle begins.
          </div>
        ) : existingForTarget ? (
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
            <div className="min-w-0 text-xs">
              <p className="font-bold text-emerald-200">
                Prediction locked: {existingForTarget.bucket} runs
              </p>
              <p className="text-emerald-300/80">
                Scoring automatically when Innings {target.innings}, Over {target.over} finishes.
              </p>
            </div>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-3 gap-2">
            {BUCKET_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={submitting}
                onClick={() => handlePredict(opt.value)}
                className="flex flex-col items-center justify-center rounded-xl border border-slate-700/90 bg-slate-900/90 px-2 py-3 text-center transition hover:border-emerald-500/60 hover:bg-emerald-500/10 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-50"
              >
                <span className="tabular-nums text-sm font-extrabold text-white">
                  {opt.label}
                </span>
                <span className="mt-0.5 text-[10px] text-slate-400">{opt.hint}</span>
              </button>
            ))}
          </div>
        )}

        {!user && target && (
          <p className="mt-2.5 text-center text-[11px] text-slate-400">
            <button
              type="button"
              onClick={onOpenAuth}
              className="font-semibold text-emerald-400 hover:underline"
            >
              Sign in
            </button>{' '}
            to save your prediction and appear on the leaderboard.
          </p>
        )}

        {feedback && (
          <div
            role="status"
            className={`mt-3 rounded-xl px-3 py-2 text-xs ${
              feedback.type === 'ok'
                ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border border-red-500/30 bg-red-500/10 text-red-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Recent personal predictions */}
        {predictions.length > 0 && (
          <div className="mt-4 border-t border-slate-800/80 pt-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Your Recent Picks
            </h3>
            <div className="mt-2 space-y-1.5">
              {predictions.slice(0, 5).map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-lg bg-slate-950/60 px-2.5 py-1.5 text-xs"
                >
                  <span className="text-slate-300">
                    C{p.cycle} · Inn {p.innings}, Ov {p.over} —{' '}
                    <strong className="text-white">{p.bucket}</strong>
                  </span>
                  {p.status === 'scored' ? (
                    <span
                      className={`tabular-nums rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        p.points === 10
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : p.points === 3
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {p.actualRuns}r ({p.actualBucket}) · +{p.points}
                    </span>
                  ) : (
                    <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                      Pending
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Live Leaderboard */}
      <section aria-label="Prediction leaderboard" className="glass-card rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <h2 className="text-sm font-bold text-white">Live Leaderboard</h2>
          </div>
          <span className="text-[11px] text-slate-500">
            {leaderboard.length} fan{leaderboard.length === 1 ? '' : 's'}
          </span>
        </div>

        {leaderboard.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
            No predictions scored yet. Make the first pick above to claim #1!
          </div>
        ) : (
          <div className="mt-3 divide-y divide-slate-800/70">
            {leaderboard.map((entry) => {
              const isMe = user?.id === entry.userId;
              return (
                <div
                  key={entry.userId}
                  className={`flex items-center justify-between gap-2 py-2.5 text-xs ${
                    isMe ? 'rounded-lg bg-emerald-500/10 px-2 -mx-2' : ''
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ${
                        entry.rank === 1
                          ? 'bg-amber-400 text-slate-950'
                          : entry.rank === 2
                            ? 'bg-slate-300 text-slate-950'
                            : entry.rank === 3
                              ? 'bg-amber-700 text-amber-100'
                              : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {entry.rank <= 3 ? (
                        <Medal className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        entry.rank
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-100">
                        {entry.name} {isMe && <span className="text-emerald-400">(you)</span>}
                      </p>
                      <p className="text-[10px] text-slate-500 tabular-nums">
                        {entry.exactHits} exact · {entry.closeHits} close · {entry.totalPredictions} picks
                      </p>
                    </div>
                  </div>
                  <span className="tabular-nums font-mono text-sm font-extrabold text-emerald-300">
                    {entry.points}
                    <span className="ml-0.5 text-[10px] font-medium text-slate-500">pts</span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
