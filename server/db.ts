import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  Ball,
  ChatMessage,
  ExtraType,
  InningsSummary,
  LeaderboardEntry,
  Match,
  Prediction,
  PredictionBucket,
  TeamInfo,
  User,
  UserRole,
  UserWithPassword,
  WicketType,
} from './types.js';
import { hashPassword } from './auth.js';
import { getBucketForRuns, scorePredictionBucket } from './cricket.js';

export const DEMO_TEAMS: { teamA: TeamInfo; teamB: TeamInfo } = {
  teamA: {
    code: 'IND',
    name: 'India',
    color: '#0ea5e9',
    players: [
      'Rohit Sharma',
      'Shubman Gill',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Mohammed Siraj',
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Mohammed Siraj',
      'Hardik Pandya',
      'Axar Patel',
      'Ravindra Jadeja',
    ],
  },
  teamB: {
    code: 'AUS',
    name: 'Australia',
    color: '#f59e0b',
    players: [
      'Travis Head',
      'David Warner',
      'Mitchell Marsh',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Tim David',
      'Matthew Wade',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
    bowlers: [
      'Mitchell Starc',
      'Pat Cummins',
      'Josh Hazlewood',
      'Adam Zampa',
      'Glenn Maxwell',
      'Marcus Stoinis',
    ],
  },
};

export const SECONDARY_TEAMS: { teamA: TeamInfo; teamB: TeamInfo } = {
  teamA: {
    code: 'MUM',
    name: 'Mumbai Mavericks',
    color: '#3b82f6',
    players: [
      'Aarav Mehta',
      'Ishan Verma',
      'Rohan Kapoor',
      'Kabir Nair',
      'Siddharth Rao',
      'Dev Patel',
      'Kunal Joshi',
      'Vikram Desai',
      'Neeraj Kulkarni',
      'Pranav Shah',
      'Tanmay Iyer',
    ],
    bowlers: [
      'Neeraj Kulkarni',
      'Pranav Shah',
      'Tanmay Iyer',
      'Vikram Desai',
      'Kunal Joshi',
    ],
  },
  teamB: {
    code: 'BLR',
    name: 'Bengaluru Blazers',
    color: '#ef4444',
    players: [
      'Karthik Reddy',
      'Nikhil Shetty',
      'Arjun Menon',
      'Shreyas Gowda',
      'Raghav Bhat',
      'Surya Krishnan',
      'Manish Hegde',
      'Yash Murthy',
      'Harshavardhan R',
      'Varun Nayak',
      'Deepak Kumar',
    ],
    bowlers: [
      'Harshavardhan R',
      'Varun Nayak',
      'Deepak Kumar',
      'Yash Murthy',
      'Manish Hegde',
    ],
  },
};

export class KrikbuzzDB {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA synchronous = NORMAL;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        venue TEXT NOT NULL,
        format TEXT NOT NULL,
        total_overs INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('live', 'completed', 'paused', 'upcoming')),
        team_a_json TEXT NOT NULL,
        team_b_json TEXT NOT NULL,
        toss_winner TEXT NOT NULL,
        toss_decision TEXT NOT NULL CHECK (toss_decision IN ('bat', 'bowl')),
        current_cycle INTEGER NOT NULL DEFAULT 1,
        last_seq INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS balls (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        seq INTEGER NOT NULL,
        innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
        over_num INTEGER NOT NULL,
        ball_in_over INTEGER NOT NULL,
        legal_ball INTEGER NOT NULL,
        runs INTEGER NOT NULL,
        extras INTEGER NOT NULL,
        total_runs INTEGER NOT NULL,
        extra_type TEXT,
        wicket INTEGER NOT NULL,
        wicket_type TEXT,
        dismissed_batter TEXT,
        batter TEXT NOT NULL,
        non_striker TEXT NOT NULL,
        bowler TEXT NOT NULL,
        commentary TEXT,
        commentary_source TEXT,
        timestamp TEXT NOT NULL,
        UNIQUE (match_id, seq),
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq);
      CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_seq ON balls (match_id, cycle, seq);

      CREATE TABLE IF NOT EXISTS predictions (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
        over_num INTEGER NOT NULL,
        bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
        actual_runs INTEGER,
        actual_bucket TEXT,
        points INTEGER,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'scored')),
        created_at TEXT NOT NULL,
        UNIQUE (match_id, cycle, innings, over_num, user_id),
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON predictions (match_id, cycle, innings, over_num);
      CREATE INDEX IF NOT EXISTS idx_predictions_user ON predictions (match_id, user_id);

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_role TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages (match_id, created_at);

      CREATE TABLE IF NOT EXISTS innings_summaries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
        batting_team TEXT NOT NULL,
        score TEXT NOT NULL,
        run_rate REAL NOT NULL,
        summary TEXT NOT NULL,
        highlights_json TEXT NOT NULL,
        source TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (match_id, cycle, innings),
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
      );
    `);
  }

  seedDefaults(adminEmail: string, adminPassword: string, adminName: string): void {
    // Seed admin user idempotently
    const existingAdmin = this.getUserByEmail(adminEmail);
    if (!existingAdmin) {
      this.createUser({
        email: adminEmail,
        name: adminName,
        passwordHash: hashPassword(adminPassword),
        role: 'admin',
      });
    }

    // Seed primary always-live "demo" match
    if (!this.getMatch('demo')) {
      this.db
        .prepare(
          `INSERT INTO matches (
            id, title, venue, format, total_overs, status,
            team_a_json, team_b_json, toss_winner, toss_decision,
            current_cycle, last_seq, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`
        )
        .run(
          'demo',
          'IND vs AUS · Live T6 Blitz',
          'Wankhede Stadium, Mumbai',
          'T6 Live',
          6,
          'live',
          JSON.stringify(DEMO_TEAMS.teamA),
          JSON.stringify(DEMO_TEAMS.teamB),
          'IND',
          'bat',
          new Date().toISOString()
        );
    }

    // Seed a secondary showcase match for multi-match selector
    if (!this.getMatch('mumbai-blr')) {
      this.db
        .prepare(
          `INSERT INTO matches (
            id, title, venue, format, total_overs, status,
            team_a_json, team_b_json, toss_winner, toss_decision,
            current_cycle, last_seq, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`
        )
        .run(
          'mumbai-blr',
          'MUM vs BLR · Super Over Cup',
          'M. Chinnaswamy Stadium, Bengaluru',
          'T6 Cup',
          6,
          'upcoming',
          JSON.stringify(SECONDARY_TEAMS.teamA),
          JSON.stringify(SECONDARY_TEAMS.teamB),
          'BLR',
          'bowl',
          new Date().toISOString()
        );
    }
  }

  // ---- Users ----
  createUser(input: {
    email: string;
    name: string;
    passwordHash: string;
    role: UserRole;
  }): User {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const email = input.email.toLowerCase().trim();
    this.db
      .prepare(
        `INSERT INTO users (id, email, name, password_hash, role, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, email, input.name.trim(), input.passwordHash, input.role, createdAt);
    return { id, email, name: input.name.trim(), role: input.role, createdAt };
  }

  getUserByEmail(email: string): UserWithPassword | null {
    const row = this.db
      .prepare(`SELECT id, email, name, password_hash, role, created_at FROM users WHERE email = ?`)
      .get(email.toLowerCase().trim()) as
      | {
          id: string;
          email: string;
          name: string;
          password_hash: string;
          role: UserRole;
          created_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      passwordHash: row.password_hash,
      role: row.role,
      createdAt: row.created_at,
    };
  }

  getUserById(id: string): User | null {
    const row = this.db
      .prepare(`SELECT id, email, name, role, created_at FROM users WHERE id = ?`)
      .get(id) as
      | { id: string; email: string; name: string; role: UserRole; created_at: string }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      createdAt: row.created_at,
    };
  }

  // ---- Matches ----
  private mapMatch(row: Record<string, unknown>): Match {
    return {
      id: row.id as string,
      title: row.title as string,
      venue: row.venue as string,
      format: row.format as string,
      totalOvers: Number(row.total_overs),
      status: row.status as Match['status'],
      teamA: JSON.parse(row.team_a_json as string) as TeamInfo,
      teamB: JSON.parse(row.team_b_json as string) as TeamInfo,
      tossWinner: row.toss_winner as string,
      tossDecision: row.toss_decision as 'bat' | 'bowl',
      currentCycle: Number(row.current_cycle),
      lastSeq: Number(row.last_seq),
      createdAt: row.created_at as string,
    };
  }

  listMatches(): Match[] {
    const rows = this.db
      .prepare(`SELECT * FROM matches ORDER BY CASE WHEN id = 'demo' THEN 0 ELSE 1 END, created_at ASC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapMatch(r));
  }

  getMatch(id: string): Match | null {
    const row = this.db
      .prepare(`SELECT * FROM matches WHERE id = ?`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapMatch(row) : null;
  }

  updateMatchStatus(id: string, status: Match['status']): void {
    this.db.prepare(`UPDATE matches SET status = ? WHERE id = ?`).run(status, id);
  }

  startNewCycle(id: string): Match {
    const match = this.getMatch(id);
    if (!match) throw new Error(`Match ${id} not found`);
    const nextCycle = match.currentCycle + 1;
    const nextToss = match.tossDecision === 'bat' ? 'bowl' : 'bat';
    this.db
      .prepare(
        `UPDATE matches SET current_cycle = ?, status = 'live', toss_decision = ? WHERE id = ?`
      )
      .run(nextCycle, nextToss, id);
    return this.getMatch(id)!;
  }

  // ---- Balls ----
  private mapBall(row: Record<string, unknown>): Ball {
    return {
      id: Number(row.id),
      matchId: row.match_id as string,
      cycle: Number(row.cycle),
      seq: Number(row.seq),
      innings: Number(row.innings) as 1 | 2,
      over: Number(row.over_num),
      ballInOver: Number(row.ball_in_over),
      legalBall: Number(row.legal_ball) === 1,
      runs: Number(row.runs),
      extras: Number(row.extras),
      totalRuns: Number(row.total_runs),
      extraType: (row.extra_type as ExtraType) ?? null,
      wicket: Number(row.wicket) === 1,
      wicketType: (row.wicket_type as WicketType) ?? null,
      dismissedBatter: (row.dismissed_batter as string | null) ?? null,
      batter: row.batter as string,
      nonStriker: row.non_striker as string,
      bowler: row.bowler as string,
      commentary: (row.commentary as string | null) ?? null,
      commentarySource: (row.commentary_source as string | null) ?? null,
      timestamp: row.timestamp as string,
    };
  }

  appendBall(
    input: Omit<Ball, 'id' | 'seq' | 'timestamp'> & { timestamp?: string }
  ): Ball {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const matchRow = this.db
        .prepare(`SELECT last_seq FROM matches WHERE id = ?`)
        .get(input.matchId) as { last_seq: number } | undefined;
      if (!matchRow) throw new Error(`Match ${input.matchId} not found`);

      const nextSeq = Number(matchRow.last_seq) + 1;
      const timestamp = input.timestamp ?? new Date().toISOString();

      const info = this.db
        .prepare(
          `INSERT INTO balls (
            match_id, cycle, seq, innings, over_num, ball_in_over, legal_ball,
            runs, extras, total_runs, extra_type, wicket, wicket_type,
            dismissed_batter, batter, non_striker, bowler,
            commentary, commentary_source, timestamp
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          input.matchId,
          input.cycle,
          nextSeq,
          input.innings,
          input.over,
          input.ballInOver,
          input.legalBall ? 1 : 0,
          input.runs,
          input.extras,
          input.totalRuns,
          input.extraType,
          input.wicket ? 1 : 0,
          input.wicketType,
          input.dismissedBatter,
          input.batter,
          input.nonStriker,
          input.bowler,
          input.commentary,
          input.commentarySource,
          timestamp
        );

      this.db
        .prepare(`UPDATE matches SET last_seq = ?, status = 'live' WHERE id = ?`)
        .run(nextSeq, input.matchId);

      this.db.exec('COMMIT');

      return {
        id: Number(info.lastInsertRowid),
        seq: nextSeq,
        timestamp,
        ...input,
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: string
  ): void {
    this.db
      .prepare(
        `UPDATE balls SET commentary = ?, commentary_source = ? WHERE match_id = ? AND seq = ?`
      )
      .run(commentary, source, matchId, seq);
  }

  getBallsSince(matchId: string, sinceSeq: number = 0): Ball[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC`
      )
      .all(matchId, sinceSeq) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapBall(r));
  }

  getCycleBalls(matchId: string, cycle: number): Ball[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC`
      )
      .all(matchId, cycle) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapBall(r));
  }

  hasOverStarted(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number
  ): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? LIMIT 1`
      )
      .get(matchId, cycle, innings, over);
    return Boolean(row);
  }

  getOverRuns(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number
  ): { runs: number; legalBalls: number } {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(total_runs), 0) AS runs,
                COALESCE(SUM(legal_ball), 0) AS legal_balls
         FROM balls
         WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ?`
      )
      .get(matchId, cycle, innings, over) as { runs: number; legal_balls: number };
    return { runs: Number(row.runs), legalBalls: Number(row.legal_balls) };
  }

  // ---- Predictions ----
  private mapPrediction(row: Record<string, unknown>): Prediction {
    return {
      id: row.id as string,
      matchId: row.match_id as string,
      cycle: Number(row.cycle),
      userId: row.user_id as string,
      userName: row.user_name as string,
      innings: Number(row.innings) as 1 | 2,
      over: Number(row.over_num),
      bucket: row.bucket as PredictionBucket,
      actualRuns: row.actual_runs === null ? null : Number(row.actual_runs),
      actualBucket: (row.actual_bucket as PredictionBucket | null) ?? null,
      points: row.points === null ? null : Number(row.points),
      status: row.status as 'pending' | 'scored',
      createdAt: row.created_at as string,
    };
  }

  createPrediction(input: {
    matchId: string;
    cycle: number;
    userId: string;
    userName: string;
    innings: 1 | 2;
    over: number;
    bucket: PredictionBucket;
  }): Prediction {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO predictions (
          id, match_id, cycle, user_id, user_name, innings, over_num, bucket, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
      .run(
        id,
        input.matchId,
        input.cycle,
        input.userId,
        input.userName,
        input.innings,
        input.over,
        input.bucket,
        createdAt
      );
    return {
      id,
      ...input,
      actualRuns: null,
      actualBucket: null,
      points: null,
      status: 'pending',
      createdAt,
    };
  }

  getUserPredictions(matchId: string, userId: string, cycle?: number): Prediction[] {
    const rows =
      cycle !== undefined
        ? (this.db
            .prepare(
              `SELECT * FROM predictions
               WHERE match_id = ? AND user_id = ? AND cycle = ?
               ORDER BY innings DESC, over_num DESC`
            )
            .all(matchId, userId, cycle) as Array<Record<string, unknown>>)
        : (this.db
            .prepare(
              `SELECT * FROM predictions
               WHERE match_id = ? AND user_id = ?
               ORDER BY created_at DESC LIMIT 50`
            )
            .all(matchId, userId) as Array<Record<string, unknown>>);
    return rows.map((r) => this.mapPrediction(r));
  }

  scorePredictionsForOver(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number,
    actualRuns: number
  ): { actualBucket: PredictionBucket; scoredCount: number } {
    const actualBucket = getBucketForRuns(actualRuns);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const pending = this.db
        .prepare(
          `SELECT id, bucket FROM predictions
           WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND status = 'pending'`
        )
        .all(matchId, cycle, innings, over) as Array<{ id: string; bucket: PredictionBucket }>;

      const updateStmt = this.db.prepare(
        `UPDATE predictions
         SET actual_runs = ?, actual_bucket = ?, points = ?, status = 'scored'
         WHERE id = ?`
      );
      for (const row of pending) {
        const pts = scorePredictionBucket(row.bucket, actualBucket);
        updateStmt.run(actualRuns, actualBucket, pts, row.id);
      }
      this.db.exec('COMMIT');
      return { actualBucket, scoredCount: pending.length };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  getLeaderboard(matchId: string): LeaderboardEntry[] {
    const rows = this.db
      .prepare(
        `SELECT
           user_id,
           MAX(user_name) AS name,
           COALESCE(SUM(CASE WHEN status = 'scored' THEN points ELSE 0 END), 0) AS points,
           SUM(CASE WHEN status = 'scored' AND points = 10 THEN 1 ELSE 0 END) AS exact_hits,
           SUM(CASE WHEN status = 'scored' AND points = 3 THEN 1 ELSE 0 END) AS close_hits,
           SUM(CASE WHEN status = 'scored' THEN 1 ELSE 0 END) AS scored_count,
           COUNT(*) AS total_predictions
         FROM predictions
         WHERE match_id = ?
         GROUP BY user_id
         ORDER BY points DESC, exact_hits DESC, close_hits DESC, name ASC
         LIMIT 100`
      )
      .all(matchId) as Array<{
      user_id: string;
      name: string;
      points: number;
      exact_hits: number;
      close_hits: number;
      scored_count: number;
      total_predictions: number;
    }>;

    return rows.map((r, idx) => {
      const scored = Number(r.scored_count);
      const exact = Number(r.exact_hits);
      return {
        rank: idx + 1,
        userId: r.user_id,
        name: r.name,
        points: Number(r.points),
        exactHits: exact,
        closeHits: Number(r.close_hits),
        totalPredictions: Number(r.total_predictions),
        accuracy: scored > 0 ? Math.round((exact / scored) * 100) : 0,
      };
    });
  }

  // ---- Chat ----
  createChatMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    userRole: UserRole;
    text: string;
  }): ChatMessage {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO chat_messages (id, match_id, user_id, user_name, user_role, text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, input.matchId, input.userId, input.userName, input.userRole, input.text, createdAt);
    return { id, ...input, createdAt };
  }

  getRecentChat(matchId: string, limit: number = 60): ChatMessage[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM chat_messages
         WHERE match_id = ?
         ORDER BY created_at DESC LIMIT ?`
      )
      .all(matchId, limit) as Array<Record<string, unknown>>;
    return rows.reverse().map((r) => ({
      id: r.id as string,
      matchId: r.match_id as string,
      userId: r.user_id as string,
      userName: r.user_name as string,
      userRole: r.user_role as UserRole,
      text: r.text as string,
      createdAt: r.created_at as string,
    }));
  }

  // ---- Innings Summaries (G2) ----
  saveInningsSummary(input: Omit<InningsSummary, 'id' | 'createdAt'>): InningsSummary {
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO innings_summaries (
          match_id, cycle, innings, batting_team, score, run_rate, summary, highlights_json, source, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (match_id, cycle, innings) DO UPDATE SET
          score = excluded.score,
          run_rate = excluded.run_rate,
          summary = excluded.summary,
          highlights_json = excluded.highlights_json,
          source = excluded.source`
      )
      .run(
        input.matchId,
        input.cycle,
        input.innings,
        input.battingTeam,
        input.score,
        input.runRate,
        input.summary,
        JSON.stringify(input.highlights),
        input.source,
        createdAt
      );
    const row = this.db
      .prepare(
        `SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? AND innings = ?`
      )
      .get(input.matchId, input.cycle, input.innings) as Record<string, unknown>;
    return this.mapInningsSummary(row);
  }

  getInningsSummaries(matchId: string, cycle: number): InningsSummary[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM innings_summaries
         WHERE match_id = ? AND cycle = ?
         ORDER BY innings ASC`
      )
      .all(matchId, cycle) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapInningsSummary(r));
  }

  private mapInningsSummary(row: Record<string, unknown>): InningsSummary {
    return {
      id: Number(row.id),
      matchId: row.match_id as string,
      cycle: Number(row.cycle),
      innings: Number(row.innings) as 1 | 2,
      battingTeam: row.batting_team as string,
      score: row.score as string,
      runRate: Number(row.run_rate),
      summary: row.summary as string,
      highlights: JSON.parse(row.highlights_json as string) as string[],
      source: row.source as string,
      createdAt: row.created_at as string,
    };
  }

  close(): void {
    this.db.close();
  }
}
