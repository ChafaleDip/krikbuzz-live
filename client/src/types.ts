export type UserRole = 'fan' | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt?: string;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';
export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye' | null;

export interface TeamInfo {
  code: string;
  name: string;
  color: string;
  players: string[];
  bowlers: string[];
}

export interface Ball {
  seq: number;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  legalBall: boolean;
  runs: number;
  extras: number;
  totalRuns: number;
  extraType: ExtraType;
  wicket: boolean;
  wicketType: string | null;
  dismissedBatter: string | null;
  batter: string;
  nonStriker: string;
  bowler: string;
  commentary: string | null;
  commentarySource: string | null;
  timestamp: string;
  replayed?: boolean;
}

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  out: boolean;
  dismissal: string | null;
  onStrike: boolean;
}

export interface BowlerStat {
  name: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy: number;
}

export interface OverSummary {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  completed: boolean;
  balls: Array<{
    seq: number;
    label: string;
    totalRuns: number;
    wicket: boolean;
    legalBall: boolean;
    extraType: ExtraType;
    isFour: boolean;
    isSix: boolean;
  }>;
}

export interface InningsScorecard {
  innings: 1 | 2;
  battingTeam: string;
  battingTeamCode: string;
  bowlingTeam: string;
  bowlingTeamCode: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  fours: number;
  sixes: number;
  dotBalls: number;
  batters: BatterStat[];
  bowlers: BowlerStat[];
  fallOfWickets: Array<{
    wicketNumber: number;
    batter: string;
    score: number;
    overs: string;
    wicketType: string;
    bowler: string;
  }>;
  overSummaries: OverSummary[];
  currentPartnership: {
    runs: number;
    balls: number;
    batter1: string;
    batter2: string;
  };
  completed: boolean;
}

export interface Scorecard {
  matchId: string;
  cycle: number;
  status: 'live' | 'completed' | 'paused';
  currentInnings: 1 | 2;
  currentOver: number;
  nextPredictableOver: { innings: 1 | 2; over: number } | null;
  innings: InningsScorecard[];
  active: InningsScorecard;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  resultText: string | null;
  lastSeq: number;
  lastBall: Ball | null;
  recentBalls: Ball[];
  updatedAt: string;
}

export interface InningsSummary {
  id: number;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  battingTeam: string;
  score: string;
  runRate: number;
  summary: string;
  highlights: string[];
  source: string;
  createdAt: string;
}

export interface MatchSummary {
  id: string;
  title: string;
  venue: string;
  format: string;
  totalOvers: number;
  status: 'live' | 'completed' | 'paused' | 'upcoming';
  teamA: TeamInfo;
  teamB: TeamInfo;
  tossWinner: string;
  tossDecision: 'bat' | 'bowl';
  currentCycle: number;
  lastSeq: number;
  scorecard: Scorecard;
  inningsSummaries: InningsSummary[];
}

export interface Prediction {
  id: string;
  matchId: string;
  cycle: number;
  userId: string;
  userName: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number | null;
  status: 'pending' | 'scored';
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactHits: number;
  closeHits: number;
  totalPredictions: number;
  accuracy: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
  createdAt: string;
}

export interface AskResponse {
  matchId: string;
  question: string;
  answer: string;
  grounded: boolean;
  refused: boolean;
  source: string;
  sources: string[];
}
