export type UserRole = 'fan' | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface UserWithPassword extends User {
  passwordHash: string;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye' | null;

export type WicketType =
  | 'caught'
  | 'bowled'
  | 'lbw'
  | 'run out'
  | 'stumped'
  | 'caught & bowled'
  | null;

export interface TeamInfo {
  code: string;
  name: string;
  color: string;
  players: string[];
  bowlers: string[];
}

export interface Match {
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
  createdAt: string;
}

export interface Ball {
  id: number;
  matchId: string;
  cycle: number;
  seq: number;
  innings: 1 | 2;
  /** 1-indexed over number (e.g. 1..6) */
  over: number;
  /** 1-indexed ball number within the over (legal balls count 1..6; extras keep current slot) */
  ballInOver: number;
  /** Whether this delivery counts as a legal ball toward the 6-ball over */
  legalBall: boolean;
  /** Runs scored off the bat */
  runs: number;
  /** Extra runs (wide/noball penalty + any extra runs, or byes/legbyes) */
  extras: number;
  /** Total runs added to team score on this ball (runs + extras) */
  totalRuns: number;
  extraType: ExtraType;
  wicket: boolean;
  wicketType: WicketType;
  dismissedBatter: string | null;
  batter: string;
  nonStriker: string;
  bowler: string;
  commentary: string | null;
  commentarySource: string | null;
  timestamp: string;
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

export interface FallOfWicket {
  wicketNumber: number;
  batter: string;
  score: number;
  overs: string;
  wicketType: string;
  bowler: string;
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
  fallOfWickets: FallOfWicket[];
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

export type WsEvent =
  | ({
      type: 'ball';
      matchId: string;
      seq: number;
      replayed?: boolean;
      scorecard: Scorecard;
    } & Omit<Ball, 'id'>)
  | {
      type: 'commentary';
      matchId: string;
      seq: number;
      text: string;
      source: string;
    }
  | {
      type: 'chat';
      matchId: string;
      message: ChatMessage;
    }
  | {
      type: 'prediction_scored';
      matchId: string;
      cycle: number;
      innings: 1 | 2;
      over: number;
      actualRuns: number;
      actualBucket: PredictionBucket;
      leaderboard: LeaderboardEntry[];
    }
  | {
      type: 'innings_summary';
      matchId: string;
      summary: InningsSummary;
    }
  | {
      type: 'match_reset';
      matchId: string;
      cycle: number;
      lastSeq: number;
      scorecard: Scorecard;
      message: string;
    }
  | {
      type: 'connected';
      matchId: string;
      since: number;
      serverTime: string;
      instanceId: string;
    };

export interface MatchFactSheet {
  matchId: string;
  title: string;
  venue: string;
  format: string;
  totalOvers: number;
  status: string;
  cycle: number;
  toss: string;
  teams: { teamA: string; teamB: string };
  currentInnings: number;
  currentOver: number;
  scoreSummary: string;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  resultText: string | null;
  innings: Array<{
    innings: number;
    battingTeam: string;
    bowlingTeam: string;
    runs: number;
    wickets: number;
    overs: string;
    legalBalls: number;
    runRate: number;
    fours: number;
    sixes: number;
    dotBalls: number;
    extras: {
      total: number;
      wides: number;
      noBalls: number;
      byes: number;
      legByes: number;
    };
    completed: boolean;
    batters: Array<{
      name: string;
      runs: number;
      balls: number;
      fours: number;
      sixes: number;
      strikeRate: number;
      out: boolean;
      dismissal: string | null;
    }>;
    bowlers: Array<{
      name: string;
      overs: string;
      maidens: number;
      runs: number;
      wickets: number;
      economy: number;
    }>;
    fallOfWickets: FallOfWicket[];
    overRuns: Array<{ over: number; runs: number; wickets: number }>;
    currentPartnership: {
      runs: number;
      balls: number;
      batter1: string;
      batter2: string;
    };
  }>;
  topScorer: {
    name: string;
    team: string;
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    strikeRate: number;
  } | null;
  bestBowler: {
    name: string;
    team: string;
    wickets: number;
    runs: number;
    overs: string;
    economy: number;
  } | null;
  totalFours: number;
  totalSixes: number;
  totalWickets: number;
  totalBallsBowled: number;
  totalLegalBalls: number;
  lastBall: {
    seq: number;
    innings: number;
    over: number;
    ballInOver: number;
    batter: string;
    bowler: string;
    runs: number;
    totalRuns: number;
    extras: number;
    extraType: ExtraType;
    wicket: boolean;
    wicketType: WicketType;
    commentary: string | null;
  } | null;
  last5Balls: Array<{
    innings: number;
    over: string;
    batter: string;
    bowler: string;
    totalRuns: number;
    extraType: ExtraType;
    wicket: boolean;
  }>;
  highestOver: { innings: number; over: number; runs: number } | null;
  lowestCompletedOver: { innings: number; over: number; runs: number } | null;
  inningsSummaries: Array<{
    innings: number;
    summary: string;
    highlights: string[];
  }>;
}
