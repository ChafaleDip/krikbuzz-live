import { useState } from 'react';
import { BarChart3 } from 'lucide-react';
import type { Scorecard } from '../types';

interface ScorecardViewProps {
  scorecard: Scorecard;
}

export function ScorecardView({ scorecard }: ScorecardViewProps) {
  const [selectedIdx, setSelectedIdx] = useState(
    Math.max(0, scorecard.innings.length - 1)
  );
  const inn =
    scorecard.innings[selectedIdx] ?? scorecard.innings[scorecard.innings.length - 1];

  if (!inn) return null;

  const maxOverRuns = Math.max(
    12,
    ...inn.overSummaries.map((o) => o.runs)
  );

  return (
    <section aria-label="Detailed scorecard" className="space-y-4">
      {/* Innings switcher */}
      {scorecard.innings.length > 1 && (
        <div className="flex gap-2">
          {scorecard.innings.map((i, idx) => (
            <button
              key={i.innings}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                selectedIdx === idx
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-900 text-slate-300 ring-1 ring-slate-800 hover:bg-slate-800'
              }`}
            >
              {i.battingTeamCode} {i.runs}/{i.wickets} ({i.overs})
            </button>
          ))}
        </div>
      )}

      {/* Batting Table */}
      <div className="glass-card overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            {inn.battingTeam} Batting
          </h3>
          <span className="tabular-nums font-mono text-xs font-bold text-emerald-300">
            {inn.runs}/{inn.wickets} ({inn.overs} ov)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800/70 bg-slate-950/40 text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2 font-semibold">Batter</th>
                <th className="px-2 py-2 text-right font-semibold">R</th>
                <th className="px-2 py-2 text-right font-semibold">B</th>
                <th className="px-2 py-2 text-right font-semibold">4s</th>
                <th className="px-2 py-2 text-right font-semibold">6s</th>
                <th className="px-4 py-2 text-right font-semibold">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {inn.batters.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    Innings has not started yet.
                  </td>
                </tr>
              ) : (
                inn.batters.map((b) => (
                  <tr key={b.name} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2">
                      <div className="font-semibold text-slate-100">
                        {b.name}
                        {b.onStrike && <span className="ml-1 text-emerald-400">*</span>}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {b.out ? b.dismissal : 'not out'}
                      </div>
                    </td>
                    <td className="tabular-nums px-2 py-2 text-right font-bold text-white">
                      {b.runs}
                    </td>
                    <td className="tabular-nums px-2 py-2 text-right text-slate-400">
                      {b.balls}
                    </td>
                    <td className="tabular-nums px-2 py-2 text-right text-slate-400">
                      {b.fours}
                    </td>
                    <td className="tabular-nums px-2 py-2 text-right text-slate-400">
                      {b.sixes}
                    </td>
                    <td className="tabular-nums px-4 py-2 text-right font-mono text-slate-300">
                      {b.strikeRate.toFixed(1)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 bg-slate-950/40 px-4 py-2 text-[11px] text-slate-400">
          <span>
            Extras: <strong className="text-slate-200">{inn.extras.total}</strong>{' '}
            (wd {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb {inn.extras.legByes})
          </span>
          <span className="tabular-nums">
            {inn.fours}×4 · {inn.sixes}×6 · {inn.dotBalls} dots
          </span>
        </div>
      </div>

      {/* Bowling Table */}
      <div className="glass-card overflow-hidden rounded-2xl">
        <div className="border-b border-slate-800/80 px-4 py-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            {inn.bowlingTeam} Bowling
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800/70 bg-slate-950/40 text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2 font-semibold">Bowler</th>
                <th className="px-2 py-2 text-right font-semibold">O</th>
                <th className="px-2 py-2 text-right font-semibold">M</th>
                <th className="px-2 py-2 text-right font-semibold">R</th>
                <th className="px-2 py-2 text-right font-semibold">W</th>
                <th className="px-4 py-2 text-right font-semibold">ECON</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {inn.bowlers.map((bw) => (
                <tr key={bw.name} className="hover:bg-slate-800/30">
                  <td className="px-4 py-2 font-semibold text-slate-100">{bw.name}</td>
                  <td className="tabular-nums px-2 py-2 text-right text-slate-300">{bw.overs}</td>
                  <td className="tabular-nums px-2 py-2 text-right text-slate-400">{bw.maidens}</td>
                  <td className="tabular-nums px-2 py-2 text-right text-slate-300">{bw.runs}</td>
                  <td className="tabular-nums px-2 py-2 text-right font-bold text-emerald-300">
                    {bw.wickets}
                  </td>
                  <td className="tabular-nums px-4 py-2 text-right font-mono text-slate-300">
                    {bw.economy.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Over-by-over Momentum Bars */}
      {inn.overSummaries.length > 0 && (
        <div className="glass-card rounded-2xl p-4">
          <div className="mb-3 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Over-by-Over Runs
            </h3>
          </div>
          <div className="flex h-28 items-end gap-2">
            {inn.overSummaries.map((ov) => {
              const pct = Math.max(8, Math.round((ov.runs / maxOverRuns) * 100));
              return (
                <div key={ov.over} className="flex flex-1 flex-col items-center gap-1">
                  <span className="tabular-nums font-mono text-[10px] font-bold text-slate-300">
                    {ov.runs}
                  </span>
                  <div className="relative flex h-20 w-full max-w-[42px] items-end overflow-hidden rounded-t-lg bg-slate-900">
                    <div
                      style={{ height: `${pct}%` }}
                      className={`w-full rounded-t-lg transition-all duration-300 ${
                        ov.wickets > 0
                          ? 'bg-gradient-to-t from-red-600 to-red-400'
                          : ov.runs >= 11
                            ? 'bg-gradient-to-t from-amber-500 to-amber-300'
                            : 'bg-gradient-to-t from-emerald-600 to-emerald-400'
                      }`}
                    />
                  </div>
                  <span className="font-mono text-[10px] text-slate-500">Ov {ov.over}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Fall of Wickets */}
      {inn.fallOfWickets.length > 0 && (
        <div className="glass-card rounded-2xl p-4">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-200">
            Fall of Wickets
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {inn.fallOfWickets.map((f) => (
              <span
                key={`${f.wicketNumber}-${f.batter}`}
                className="rounded-lg border border-red-500/25 bg-red-500/10 px-2.5 py-1 text-[11px] text-red-100"
              >
                <strong className="tabular-nums">
                  {f.wicketNumber}-{f.score}
                </strong>{' '}
                {f.batter} <span className="text-red-300/75">({f.overs} ov)</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
