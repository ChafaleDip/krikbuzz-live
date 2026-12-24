import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import {
  Activity,
  ClipboardList,
  MessageSquare,
  Sparkles,
  Target,
  WifiOff,
} from 'lucide-react';
import {
  api,
  getStoredToken,
  loadCachedScorecard,
  saveCachedScorecard,
  setStoredToken,
} from './api';
import { useMatchSocket } from './hooks/useMatchSocket';
import { Header } from './components/Header';
import { Scoreboard } from './components/Scoreboard';
import { BallFeed } from './components/BallFeed';
import { PredictionsPanel } from './components/PredictionsPanel';
import { ChatPanel } from './components/ChatPanel';
import { AskPanel } from './components/AskPanel';
import { ScorecardView } from './components/ScorecardView';
import { AuthModal } from './components/AuthModal';
import { AdminBar } from './components/AdminBar';
import type {
  Ball,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchSummary,
  Prediction,
  Scorecard,
  User,
} from './types';

type TabKey = 'feed' | 'predict' | 'chat' | 'ask' | 'scorecard';

const TABS: Array<{ key: TabKey; label: string; icon: typeof Activity }> = [
  { key: 'feed', label: 'Live Feed', icon: Activity },
  { key: 'predict', label: 'Predict', icon: Target },
  { key: 'chat', label: 'Chat', icon: MessageSquare },
  { key: 'ask', label: 'Ask AI', icon: Sparkles },
  { key: 'scorecard', label: 'Scorecard', icon: ClipboardList },
];

export function App() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('demo');
  const [scorecard, setScorecard] = useState<Scorecard | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [inningsSummaries, setInningsSummaries] = useState<InningsSummary[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [initialSeq, setInitialSeq] = useState<number>(0);

  const [user, setUser] = useState<User | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('feed');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [toast, setToast] = useState<string | null>(null);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  // Online/offline listeners
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Restore session
  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => {
        setStoredToken(null);
      });
  }, []);

  // Load match list & initial selected match state
  const loadMatchData = useCallback(async (matchId: string) => {
    setLoading(true);
    setError(null);
    try {
      const [matchListRes, ballsRes, lbRes, chatRes] = await Promise.all([
        api.getMatches(),
        api.getBalls(matchId, 0),
        api.getLeaderboard(matchId),
        api.getChat(matchId),
      ]);

      setMatches(matchListRes.matches);
      const selected = matchListRes.matches.find((m) => m.id === matchId);
      setInningsSummaries(selected?.inningsSummaries ?? []);
      setScorecard(ballsRes.scorecard);
      saveCachedScorecard(matchId, ballsRes.scorecard);
      setBalls(ballsRes.balls.slice(-120));
      setInitialSeq(ballsRes.lastSeq);
      setLeaderboard(lbRes.leaderboard);
      setChatMessages(chatRes.messages);

      if (getStoredToken()) {
        api
          .getMyPredictions(matchId)
          .then((r) => setPredictions(r.predictions))
          .catch(() => {});
      } else {
        setPredictions([]);
      }
    } catch {
      const cached = loadCachedScorecard(matchId);
      if (cached) {
        setScorecard(cached.scorecard);
        setError(
          `Offline mode: showing cached scorecard saved at ${new Date(
            cached.savedAt
          ).toLocaleTimeString()}.`
        );
      } else {
        setError('Unable to load live match data. Please check your connection and retry.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatchData(selectedMatchId);
  }, [selectedMatchId, loadMatchData]);

  // Reload personal predictions when user logs in
  useEffect(() => {
    if (!user) {
      setPredictions([]);
      return;
    }
    api
      .getMyPredictions(selectedMatchId)
      .then((res) => setPredictions(res.predictions))
      .catch(() => {});
  }, [user, selectedMatchId]);

  const fireWicketNotification = useCallback(
    (ball: Ball, sc: Scorecard) => {
      if (!notificationsEnabled || !ball.wicket) return;
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      const title = `WICKET! ${sc.active.battingTeamCode} ${sc.active.runs}/${sc.active.wickets}`;
      const body = `${ball.dismissedBatter ?? ball.batter} (${ball.wicketType ?? 'out'}) b ${ball.bowler}`;
      if (navigator.serviceWorker?.controller) {
        navigator.serviceWorker.ready
          .then((reg) =>
            reg.showNotification(title, {
              body,
              icon: '/icon.svg',
              tag: `wicket-${ball.seq}`,
            })
          )
          .catch(() => {
            new Notification(title, { body, icon: '/icon.svg' });
          });
      } else {
        new Notification(title, { body, icon: '/icon.svg' });
      }
    },
    [notificationsEnabled]
  );

  const handleToggleNotifications = async () => {
    if (notificationsEnabled) {
      setNotificationsEnabled(false);
      showToast('Wicket push notifications muted');
      return;
    }
    if (!('Notification' in window)) {
      showToast('Browser notifications are not supported on this device');
      return;
    }
    const perm =
      Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();
    if (perm === 'granted') {
      setNotificationsEnabled(true);
      showToast('Wicket alerts enabled!');
    } else {
      showToast('Notification permission denied in browser settings');
    }
  };

  // Realtime WebSocket hub with seq-based replay recovery
  const { status: wsStatus, lastSeq, replayedCount, clearReplayedCount } =
    useMatchSocket({
      matchId: selectedMatchId,
      initialSeq,
      enabled: !loading && scorecard !== null,
      onBall: (ball, nextScorecard, replayed) => {
        setScorecard(nextScorecard);
        saveCachedScorecard(selectedMatchId, nextScorecard);
        setBalls((prev) => {
          if (prev.some((b) => b.seq === ball.seq)) return prev;
          return [...prev, ball].slice(-150);
        });
        if (!replayed && ball.wicket) {
          fireWicketNotification(ball, nextScorecard);
        }
      },
      onCommentary: (seq, text, source) => {
        setBalls((prev) =>
          prev.map((b) =>
            b.seq === seq ? { ...b, commentary: text, commentarySource: source } : b
          )
        );
        setScorecard((prev) => {
          if (!prev || prev.lastBall?.seq !== seq) return prev;
          return {
            ...prev,
            lastBall: { ...prev.lastBall, commentary: text, commentarySource: source },
          };
        });
      },
      onChat: (message) => {
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === message.id)) return prev;
          return [...prev, message].slice(-100);
        });
      },
      onPredictionScored: (payload) => {
        setLeaderboard(payload.leaderboard);
        showToast(
          `Over ${payload.over} scored: ${payload.actualRuns} runs (${payload.actualBucket})!`
        );
        if (user) {
          api
            .getMyPredictions(selectedMatchId)
            .then((r) => setPredictions(r.predictions))
            .catch(() => {});
        }
      },
      onInningsSummary: (summary) => {
        setInningsSummaries((prev) => {
          const filtered = prev.filter(
            (s) => !(s.cycle === summary.cycle && s.innings === summary.innings)
          );
          return [...filtered, summary];
        });
        showToast(`Innings ${summary.innings} summary & 3 highlights ready!`);
      },
      onMatchReset: (newScorecard, message) => {
        setScorecard(newScorecard);
        saveCachedScorecard(selectedMatchId, newScorecard);
        setInningsSummaries([]);
        showToast(message);
      },
    });

  const handleAuthSuccess = (token: string, loggedInUser: User) => {
    setStoredToken(token);
    setUser(loggedInUser);
    showToast(`Welcome, ${loggedInUser.name}!`);
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setPredictions([]);
    showToast('Signed out');
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = TABS.findIndex((t) => t.key === activeTab);
    if (e.key === 'ArrowRight') {
      setActiveTab(TABS[(idx + 1) % TABS.length].key);
    } else if (e.key === 'ArrowLeft') {
      setActiveTab(TABS[(idx - 1 + TABS.length) % TABS.length].key);
    }
  };

  const currentMatch =
    matches.find((m) => m.id === selectedMatchId) ??
    (scorecard
      ? {
          id: selectedMatchId,
          title: 'Live Match',
          venue: 'Live Stadium',
          format: 'T6 Live',
          totalOvers: 6,
          status: scorecard.status,
          teamA: {
            code: scorecard.active.battingTeamCode,
            name: scorecard.active.battingTeam,
            color: '#10b981',
            players: [],
            bowlers: [],
          },
          teamB: {
            code: scorecard.active.bowlingTeamCode,
            name: scorecard.active.bowlingTeam,
            color: '#f59e0b',
            players: [],
            bowlers: [],
          },
          tossWinner: '',
          tossDecision: 'bat' as const,
          currentCycle: scorecard.cycle,
          lastSeq: scorecard.lastSeq,
          scorecard,
          inningsSummaries,
        }
      : null);

  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100">
      <a href="#main-content" className="sr-only sr-only-focusable">
        Skip to live scoreboard
      </a>

      <Header
        matches={matches}
        selectedMatchId={selectedMatchId}
        onSelectMatch={(id) => {
          setSelectedMatchId(id);
          clearReplayedCount();
        }}
        connectionStatus={wsStatus}
        lastSeq={lastSeq}
        user={user}
        onOpenAuth={() => setAuthOpen(true)}
        onLogout={handleLogout}
        notificationsEnabled={notificationsEnabled}
        onToggleNotifications={() => void handleToggleNotifications()}
        isOffline={isOffline}
      />

      <main
        id="main-content"
        className="mx-auto max-w-7xl px-3 pb-24 pt-4 sm:px-5 lg:pb-10"
      >
        {/* Offline / Error Banner */}
        {(error || isOffline) && (
          <div
            role="status"
            className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
          >
            <div className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {error ?? 'You are offline. Showing the last cached scorecard.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loadMatchData(selectedMatchId)}
              className="shrink-0 font-bold text-amber-300 underline-offset-2 hover:underline"
            >
              Retry
            </button>
          </div>
        )}

        {/* Admin Simulator Bar (shown only to server-verified admin role) */}
        {user?.role === 'admin' && (
          <div className="mb-3">
            <AdminBar
              matchId={selectedMatchId}
              isPaused={scorecard?.status === 'paused'}
              onStatusChange={(msg) => showToast(msg)}
            />
          </div>
        )}

        {loading && !scorecard ? (
          <div className="space-y-4">
            <div className="glass-card h-48 animate-pulse rounded-2xl p-5" />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="glass-card h-80 animate-pulse rounded-2xl lg:col-span-7" />
              <div className="glass-card h-80 animate-pulse rounded-2xl lg:col-span-5" />
            </div>
          </div>
        ) : scorecard && currentMatch ? (
          <div className="space-y-4">
            {/* Hero Scoreboard */}
            <Scoreboard
              match={currentMatch}
              scorecard={scorecard}
              inningsSummaries={inningsSummaries}
              replayedCount={replayedCount}
              onDismissReplay={clearReplayedCount}
            />

            {/* Desktop Tab Bar (Mobile uses sticky bottom nav) */}
            <div
              role="tablist"
              aria-label="Match centre sections"
              onKeyDown={handleTabKeyDown}
              className="hidden gap-1.5 rounded-2xl border border-slate-800/80 bg-slate-950/60 p-1.5 lg:inline-flex"
            >
              {TABS.map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === key}
                  onClick={() => setActiveTab(key)}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                    activeTab === key
                      ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/30'
                      : 'text-slate-400 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>

            {/* Responsive Content Grid */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Primary column on desktop always shows active tab; feed is visible alongside interactive panel on wide screens */}
              <div
                className={
                  activeTab === 'feed' || activeTab === 'scorecard'
                    ? 'lg:col-span-7'
                    : 'hidden lg:block lg:col-span-7'
                }
              >
                {activeTab === 'scorecard' ? (
                  <ScorecardView scorecard={scorecard} />
                ) : (
                  <BallFeed balls={balls} loading={loading} />
                )}
              </div>

              {/* Right Rail on Desktop (Interactive panel always accessible!) */}
              <div
                className={
                  activeTab === 'feed' || activeTab === 'scorecard'
                    ? 'hidden lg:block lg:col-span-5'
                    : 'lg:col-span-5'
                }
              >
                {activeTab === 'chat' ? (
                  <ChatPanel
                    matchId={selectedMatchId}
                    messages={chatMessages}
                    user={user}
                    onMessageSent={(m) =>
                      setChatMessages((prev) =>
                        prev.some((x) => x.id === m.id) ? prev : [...prev, m]
                      )
                    }
                    onOpenAuth={() => setAuthOpen(true)}
                  />
                ) : activeTab === 'ask' ? (
                  <AskPanel matchId={selectedMatchId} />
                ) : (
                  <PredictionsPanel
                    matchId={selectedMatchId}
                    scorecard={scorecard}
                    user={user}
                    predictions={predictions}
                    leaderboard={leaderboard}
                    onPredictionCreated={(p) =>
                      setPredictions((prev) => [p, ...prev])
                    }
                    onOpenAuth={() => setAuthOpen(true)}
                  />
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="glass-card rounded-2xl p-10 text-center">
            <p className="text-sm font-semibold text-slate-200">
              No live match available right now.
            </p>
            <button
              type="button"
              onClick={() => void loadMatchData(selectedMatchId)}
              className="mt-3 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
            >
              Reload
            </button>
          </div>
        )}
      </main>

      {/* Mobile Sticky Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-800/90 bg-[#070b14]/95 px-2 pt-1.5 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="grid grid-cols-5 gap-1">
          {TABS.map(({ key, label, icon: Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{label.replace('Live ', '')}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full border border-emerald-500/35 bg-slate-900/95 px-4 py-2 text-xs font-semibold text-emerald-200 shadow-xl backdrop-blur-md lg:bottom-6 animate-slide-in"
        >
          {toast}
        </div>
      )}

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}
