import {
  Bell,
  BellOff,
  LogIn,
  LogOut,
  Radio,
  RefreshCw,
  Shield,
  WifiOff,
} from 'lucide-react';
import type { MatchSummary, User } from '../types';
import type { ConnectionState } from '../hooks/useMatchSocket';

interface HeaderProps {
  matches: MatchSummary[];
  selectedMatchId: string;
  onSelectMatch: (matchId: string) => void;
  connectionStatus: ConnectionState;
  lastSeq: number;
  user: User | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  notificationsEnabled: boolean;
  onToggleNotifications: () => void;
  isOffline: boolean;
}

export function Header({
  matches,
  selectedMatchId,
  onSelectMatch,
  connectionStatus,
  lastSeq,
  user,
  onOpenAuth,
  onLogout,
  notificationsEnabled,
  onToggleNotifications,
  isOffline,
}: HeaderProps) {
  const statusChip = () => {
    if (isOffline || connectionStatus === 'offline') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/30">
          <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
          Offline
        </span>
      );
    }
    if (connectionStatus === 'live') {
      return (
        <span
          className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/35"
          title={`Connected live · last seq #${lastSeq}`}
        >
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          </span>
          LIVE
          <span className="hidden font-mono text-[10px] text-emerald-200/80 sm:inline">
            #{lastSeq}
          </span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/15 px-2.5 py-1 text-xs font-semibold text-sky-300 ring-1 ring-sky-500/30">
        <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        Syncing
      </span>
    );
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#070b14]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
        {/* Brand */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500/20 to-emerald-600/10 ring-1 ring-emerald-500/35">
            <Radio className="h-5 w-5 text-emerald-400" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-base font-extrabold tracking-tight text-white">
                Krikbuzz<span className="text-emerald-400"> Live</span>
              </span>
              {statusChip()}
            </div>
            <p className="hidden text-[11px] text-slate-400 sm:block">
              Sub-second match centre · AI commentary & grounded Q&amp;A
            </p>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Match switcher */}
          {matches.length > 0 && (
            <label className="sr-only" htmlFor="match-selector">
              Select match
            </label>
          )}
          {matches.length > 0 && (
            <select
              id="match-selector"
              value={selectedMatchId}
              onChange={(e) => onSelectMatch(e.target.value)}
              className="hidden max-w-[180px] rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1.5 text-xs font-medium text-slate-200 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 md:block"
            >
              {matches.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.teamA.code} vs {m.teamB.code} {m.id === 'demo' ? '· Live' : ''}
                </option>
              ))}
            </select>
          )}

          {/* Wicket Push Notification Toggle (Bonus) */}
          <button
            type="button"
            onClick={onToggleNotifications}
            aria-label={
              notificationsEnabled
                ? 'Disable wicket notifications'
                : 'Enable wicket notifications'
            }
            aria-pressed={notificationsEnabled}
            title={
              notificationsEnabled
                ? 'Wicket alerts ON'
                : 'Enable wicket push alerts'
            }
            className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border transition focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
              notificationsEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700/80 bg-slate-900/80 text-slate-400 hover:border-slate-600 hover:text-slate-200'
            }`}
          >
            {notificationsEnabled ? (
              <Bell className="h-4 w-4" aria-hidden="true" />
            ) : (
              <BellOff className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          {/* Auth */}
          {user ? (
            <div className="flex items-center gap-1.5">
              <div className="hidden items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 text-xs sm:flex">
                {user.role === 'admin' && (
                  <Shield className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                )}
                <span className="max-w-[110px] truncate font-medium text-slate-200">
                  {user.name}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                    user.role === 'admin'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {user.role}
                </span>
              </div>
              <button
                type="button"
                onClick={onLogout}
                aria-label="Log out"
                title="Log out"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 text-xs font-medium text-slate-300 transition hover:border-red-500/40 hover:text-red-300 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Exit</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-300"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Sign in</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile match selector pill bar */}
      {matches.length > 1 && (
        <div className="flex gap-2 overflow-x-auto border-t border-slate-800/60 px-3 py-1.5 md:hidden slim-scroll">
          {matches.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelectMatch(m.id)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                m.id === selectedMatchId
                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                  : 'bg-slate-900 text-slate-400 ring-1 ring-slate-800'
              }`}
            >
              {m.teamA.code} vs {m.teamB.code}
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
