import { useState } from 'react';
import { FastForward, Pause, Play, RotateCcw, Shield, Zap } from 'lucide-react';
import { api } from '../api';

interface AdminBarProps {
  matchId: string;
  isPaused: boolean;
  onStatusChange: (msg: string) => void;
}

export function AdminBar({ matchId, isPaused, onStatusChange }: AdminBarProps) {
  const [busy, setBusy] = useState(false);

  const runAction = async (
    label: string,
    payload: { action?: 'ball' | 'over' | 'pause' | 'resume' | 'reset'; outcome?: Record<string, unknown> }
  ) => {
    setBusy(true);
    try {
      await api.simulate(matchId, payload);
      onStatusChange(label);
    } catch (err) {
      onStatusChange(err instanceof Error ? err.message : 'Admin action failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      aria-label="Admin simulator controls"
      className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.07] px-3 py-2 text-xs"
    >
      <span className="inline-flex items-center gap-1.5 font-bold text-amber-300">
        <Shield className="h-3.5 w-3.5" aria-hidden="true" />
        Admin Controls
      </span>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => runAction('Bowled 1 ball', { action: 'ball' })}
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-slate-200 ring-1 ring-slate-700 hover:bg-slate-800 disabled:opacity-50"
        >
          <Zap className="h-3 w-3 text-emerald-400" aria-hidden="true" />
          +1 Ball
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => runAction('Bowled 6! 🎉', { action: 'ball', outcome: { runs: 6, extras: 0, extraType: null, legalBall: true, wicket: false } })}
          className="rounded-lg bg-amber-500/20 px-2 py-1 font-bold text-amber-200 ring-1 ring-amber-500/35 hover:bg-amber-500/30 disabled:opacity-50"
        >
          6
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => runAction('Bowled 4!', { action: 'ball', outcome: { runs: 4, extras: 0, extraType: null, legalBall: true, wicket: false } })}
          className="rounded-lg bg-emerald-500/20 px-2 py-1 font-bold text-emerald-200 ring-1 ring-emerald-500/35 hover:bg-emerald-500/30 disabled:opacity-50"
        >
          4
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => runAction('Wicket triggered!', { action: 'ball', outcome: { runs: 0, extras: 0, extraType: null, legalBall: true, wicket: true, wicketType: 'caught' } })}
          className="rounded-lg bg-red-500/20 px-2 py-1 font-bold text-red-200 ring-1 ring-red-500/35 hover:bg-red-500/30 disabled:opacity-50"
        >
          W
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => runAction('Completed over', { action: 'over' })}
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-slate-200 ring-1 ring-slate-700 hover:bg-slate-800 disabled:opacity-50"
        >
          <FastForward className="h-3 w-3 text-sky-400" aria-hidden="true" />
          +Over
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() =>
            runAction(isPaused ? 'Simulator resumed' : 'Simulator paused', {
              action: isPaused ? 'resume' : 'pause',
            })
          }
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-slate-200 ring-1 ring-slate-700 hover:bg-slate-800 disabled:opacity-50"
        >
          {isPaused ? (
            <>
              <Play className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              Resume
            </>
          ) : (
            <>
              <Pause className="h-3 w-3 text-amber-400" aria-hidden="true" />
              Pause
            </>
          )}
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => runAction('Started new match cycle', { action: 'reset' })}
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-slate-300 ring-1 ring-slate-700 hover:bg-slate-800 disabled:opacity-50"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          New Cycle
        </button>
      </div>
    </div>
  );
}
