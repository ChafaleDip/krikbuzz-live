import type {
  AskResponse,
  Ball,
  ChatMessage,
  LeaderboardEntry,
  MatchSummary,
  Prediction,
  PredictionBucket,
  Scorecard,
  User,
} from './types';

const TOKEN_KEY = 'krikbuzz_token';
const SCORECARD_CACHE_PREFIX = 'krikbuzz_scorecard_';
const API_BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '');

export function getApiUrl(path: string): string {
  return API_BASE ? `${API_BASE}${path}` : path;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly data?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage quota errors
  }
}

export function saveCachedScorecard(matchId: string, scorecard: Scorecard): void {
  try {
    localStorage.setItem(
      `${SCORECARD_CACHE_PREFIX}${matchId}`,
      JSON.stringify({ scorecard, savedAt: new Date().toISOString() })
    );
  } catch {
    // ignore
  }
}

export function loadCachedScorecard(
  matchId: string
): { scorecard: Scorecard; savedAt: string } | null {
  try {
    const raw = localStorage.getItem(`${SCORECARD_CACHE_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw) as { scorecard: Scorecard; savedAt: string };
  } catch {
    return null;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(getApiUrl(path), { ...options, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }

  if (!res.ok) {
    throw new ApiError(
      typeof json.error === 'string' ? json.error : `Request failed (${res.status})`,
      res.status,
      json
    );
  }
  return json as T;
}

export const api = {
  health: () =>
    request<{ status: string; llmProvider: string; ws: { totalConnections: number; busMode: string } }>(
      '/api/health'
    ),

  signup: (email: string, password: string, name: string) =>
    request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    }),

  login: (email: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  me: () => request<{ user: User }>('/api/auth/me'),

  getMatches: () => request<{ matches: MatchSummary[] }>('/api/matches'),

  getBalls: (matchId: string, since: number = 0) =>
    request<{ matchId: string; since: number; lastSeq: number; balls: Ball[]; scorecard: Scorecard }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`
    ),

  getLeaderboard: (matchId: string) =>
    request<{ matchId: string; leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
    ),

  getMyPredictions: (matchId: string) =>
    request<{ matchId: string; cycle: number; predictions: Prediction[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`
    ),

  submitPrediction: (
    matchId: string,
    payload: { innings: 1 | 2; over: number; bucket: PredictionBucket }
  ) =>
    request<{ prediction: Prediction }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  getChat: (matchId: string) =>
    request<{ matchId: string; messages: ChatMessage[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`
    ),

  sendChat: (matchId: string, text: string) =>
    request<{ message: ChatMessage; remainingQuota: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      }
    ),

  askMatch: (matchId: string, question: string) =>
    request<AskResponse>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),

  simulate: (
    matchId: string,
    payload: {
      action?: 'ball' | 'over' | 'pause' | 'resume' | 'start' | 'reset';
      outcome?: Record<string, unknown>;
    } = {}
  ) =>
    request<{ ball?: Ball; scorecard?: Scorecard; status?: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
};
