import { useMemo, useState } from 'react';
import { Activity, Filter, Sparkles } from 'lucide-react';
import type { Ball } from '../types';

interface BallFeedProps {
  balls: Ball[];
  loading: boolean;
}

type FeedFilter = 'all' | 'boundaries' | 'wickets';

function badgeForBall(ball: Ball): { label: string; className: string } {
  if (ball.wicket) {
    return {
      label: 'W',
      className: 'bg-red-500 text-white ring-1 ring-red-400 shadow shadow-red-500/30',
    };
  }
  if (ball.runs === 6 && ball.extraType !== 'bye' && ball.extraType !== 'legbye') {
    return {
      label: '6',
      className: 'bg-amber-400 text-slate-950 font-extrabold ring-1 ring-amber-300',
    };
  }
  if (ball.runs === 4 && ball.extraType !== 'bye' && ball.extraType !== 'legbye') {
    return {
      label: '4',
      className: 'bg-emerald-500 text-slate-950 font-extrabold ring-1 ring-emerald-400',
    };
  }
  if (ball.extraType === 'wide') {
    return {
      label: ball.extras > 1 ? `${ball.extras}Wd` : 'Wd',
      className: 'bg-violet-500/25 text-violet-200 ring-1 ring-violet-400/40',
    };
  }
  if (ball.extraType === 'noball') {
    return {
      label: 'Nb',
      className: 'bg-violet-500/25 text-violet-200 ring-1 ring-violet-400/40',
    };
  }
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    return {
      label: `${ball.extras}${ball.extraType === 'bye' ? 'B' : 'Lb'}`,
      className: 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/30',
    };
  }
  if (ball.runs === 0) {
    return {
      label: '0',
      className: 'bg-slate-800 text-slate-400 ring-1 ring-slate-700',
    };
  }
  return {
    label: String(ball.runs),
    className: 'bg-slate-700 text-white ring-1 ring-slate-600',
  };
}

export function BallFeed({ balls, loading }: BallFeedProps) {
  const [filter, setFilter] = useState<FeedFilter>('all');

  const filtered = useMemo(() => {
    const sorted = [...balls].sort((a, b) => b.seq - a.seq);
    if (filter === 'wickets') return sorted.filter((b) => b.wicket);
    if (filter === 'boundaries') {
      return sorted.filter(
        (b) =>
          (b.runs === 4 || b.runs === 6) &&
          b.extraType !== 'bye' &&
          b.extraType !== 'legbye'
      );
    }
    return sorted;
  }, [balls, filter]);

  return (
    <section
      aria-label="Ball-by-ball commentary feed"
      className="glass-card flex flex-col overflow-hidden rounded-2xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Ball-by-Ball Feed</h2>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-400">
            {balls.length}
          </span>
        </div>

        <div className="flex items-center gap-1" role="group" aria-label="Filter deliveries">
          <Filter className="mr-1 h-3 w-3 text-slate-500" aria-hidden="true" />
          {(['all', 'boundaries', 'wickets'] as FeedFilter[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              aria-pressed={filter === key}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize transition ${
                filter === key
                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      <div className="slim-scroll max-h-[540px] divide-y divide-slate-800/60 overflow-y-auto">
        {loading ? (
          <div className="space-y-3 p-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex gap-3 animate-pulse">
                <div className="h-9 w-9 shrink-0 rounded-full bg-slate-800" />
                <div className="flex-1 space-y-2 py-1">
                  <div className="h-3 w-1/3 rounded bg-slate-800" />
                  <div className="h-3 w-5/6 rounded bg-slate-800/80" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-medium text-slate-300">
              {filter === 'all'
                ? 'No deliveries recorded yet.'
                : `No ${filter} in this match yet.`}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {filter === 'all'
                ? 'Balls will stream live here as soon as the bowler runs in.'
                : 'Switch back to All to see every delivery.'}
            </p>
          </div>
        ) : (
          filtered.map((ball) => {
            const badge = badgeForBall(ball);
            return (
              <article
                key={ball.seq}
                className="flex items-start gap-3 px-4 py-3 transition hover:bg-slate-800/35 animate-slide-in"
              >
                <div className="flex shrink-0 flex-col items-center gap-1 pt-0.5">
                  <span
                    className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-1.5 font-mono text-xs font-bold ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                  <span className="tabular-nums font-mono text-[10px] font-medium text-slate-500">
                    {ball.over - 1}.{ball.ballInOver}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-xs font-semibold text-white">
                      {ball.bowler} <span className="font-normal text-slate-500">to</span>{' '}
                      {ball.batter}
                    </span>
                    <span className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                      Inn {ball.innings} · #{ball.seq}
                    </span>
                    {ball.replayed && (
                      <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                        replayed
                      </span>
                    )}
                    {ball.commentarySource && ball.commentarySource !== 'grounded-engine' && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                        <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                        AI
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    {ball.commentary ??
                      `${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'}${
                        ball.wicket ? ` · WICKET (${ball.wicketType})` : ''
                      }`}
                  </p>
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
