import { useEffect, useRef, useState } from 'react';
import type {
  Ball,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  Scorecard,
} from '../types';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

interface UseMatchSocketOptions {
  matchId: string;
  initialSeq: number;
  enabled: boolean;
  onBall: (ball: Ball, scorecard: Scorecard, replayed: boolean) => void;
  onCommentary: (seq: number, text: string, source: string) => void;
  onChat: (message: ChatMessage) => void;
  onPredictionScored: (payload: {
    innings: 1 | 2;
    over: number;
    actualRuns: number;
    actualBucket: string;
    leaderboard: LeaderboardEntry[];
  }) => void;
  onInningsSummary: (summary: InningsSummary) => void;
  onMatchReset: (scorecard: Scorecard, message: string) => void;
}

export function useMatchSocket(options: UseMatchSocketOptions) {
  const { matchId, initialSeq, enabled } = options;
  const [status, setStatus] = useState<ConnectionState>('connecting');
  const [lastSeq, setLastSeq] = useState<number>(initialSeq);
  const [replayedCount, setReplayedCount] = useState<number>(0);

  const lastSeqRef = useRef<number>(initialSeq);
  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  useEffect(() => {
    lastSeqRef.current = initialSeq;
    setLastSeq(initialSeq);
  }, [matchId, initialSeq]);

  useEffect(() => {
    if (!enabled) return;

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let disposed = false;

    const connect = () => {
      if (disposed) return;

      if (!navigator.onLine) {
        setStatus('offline');
        return;
      }

      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const configuredWs = (import.meta.env.VITE_WS_BASE ?? '').replace(/\/$/, '');
      const configuredApi = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '');
      let wsBase: string;
      if (configuredWs) {
        wsBase = configuredWs;
      } else if (configuredApi) {
        wsBase = configuredApi.replace(/^http/i, 'ws');
      } else {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        wsBase = `${proto}//${window.location.host}`;
      }
      const since = Math.max(0, lastSeqRef.current);
      const url = `${wsBase}/ws?matchId=${encodeURIComponent(
        matchId
      )}&since=${since}`;

      try {
        ws = new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }

      let localReplayBatch = 0;

      ws.onopen = () => {
        attempt = 0;
        setStatus('live');
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as Record<string, unknown>;
          const type = data.type;

          if (type === 'ball') {
            const seq = Number(data.seq);
            const replayed = Boolean(data.replayed);
            if (seq <= lastSeqRef.current) return;
            lastSeqRef.current = seq;
            setLastSeq(seq);
            if (replayed) {
              localReplayBatch += 1;
              setReplayedCount(localReplayBatch);
            }
            const scorecard = data.scorecard as Scorecard;
            const ball: Ball = {
              seq,
              matchId: String(data.matchId),
              cycle: Number(data.cycle),
              innings: Number(data.innings) as 1 | 2,
              over: Number(data.over),
              ballInOver: Number(data.ballInOver),
              legalBall: Boolean(data.legalBall),
              runs: Number(data.runs),
              extras: Number(data.extras),
              totalRuns: Number(data.totalRuns),
              extraType: (data.extraType as Ball['extraType']) ?? null,
              wicket: Boolean(data.wicket),
              wicketType: (data.wicketType as string | null) ?? null,
              dismissedBatter: (data.dismissedBatter as string | null) ?? null,
              batter: String(data.batter),
              nonStriker: String(data.nonStriker),
              bowler: String(data.bowler),
              commentary: (data.commentary as string | null) ?? null,
              commentarySource: (data.commentarySource as string | null) ?? null,
              timestamp: String(data.timestamp),
              replayed,
            };
            callbacksRef.current.onBall(ball, scorecard, replayed);
          } else if (type === 'commentary') {
            callbacksRef.current.onCommentary(
              Number(data.seq),
              String(data.text),
              String(data.source)
            );
          } else if (type === 'chat') {
            callbacksRef.current.onChat(data.message as ChatMessage);
          } else if (type === 'prediction_scored') {
            callbacksRef.current.onPredictionScored({
              innings: Number(data.innings) as 1 | 2,
              over: Number(data.over),
              actualRuns: Number(data.actualRuns),
              actualBucket: String(data.actualBucket),
              leaderboard: (data.leaderboard as LeaderboardEntry[]) ?? [],
            });
          } else if (type === 'innings_summary') {
            callbacksRef.current.onInningsSummary(data.summary as InningsSummary);
          } else if (type === 'match_reset') {
            callbacksRef.current.onMatchReset(
              data.scorecard as Scorecard,
              String(data.message ?? 'New match started')
            );
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (!disposed) {
          scheduleReconnect();
        }
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      attempt += 1;
      const delayMs = Math.min(8000, 600 * Math.pow(1.6, attempt));
      setStatus(navigator.onLine ? 'reconnecting' : 'offline');
      reconnectTimer = setTimeout(connect, delayMs);
    };

    const handleOnline = () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      attempt = 0;
      connect();
    };
    const handleOffline = () => {
      setStatus('offline');
      ws?.close();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [matchId, enabled]);

  return { status, lastSeq, replayedCount, clearReplayedCount: () => setReplayedCount(0) };
}
