import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import { fileURLToPath } from 'node:url';
import { loadConfig, getActiveLlmProvider, type Config } from './config.js';
import { KrikbuzzDB } from './db.js';
import { createEventBus } from './eventBus.js';
import { WsHub } from './wsHub.js';
import { MatchSimulator } from './simulator.js';
import {
  hashPassword,
  verifyPassword,
  signToken,
  createAuthMiddleware,
  requireAdmin,
  type AuthedRequest,
} from './auth.js';
import {
  computeScorecard,
  generateFactSheet,
  isValidBucket,
} from './cricket.js';
import { SlidingWindowRateLimiter, moderateChatMessage } from './moderation.js';
import { askTheMatch } from './ai.js';
import type { ExtraType, WicketType } from './types.js';

export interface AppInstance {
  app: express.Express;
  server: http.Server;
  db: KrikbuzzDB;
  wsHub: WsHub;
  simulator: MatchSimulator;
  port: number;
  close(): Promise<void>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function createApp(overrides: Partial<Config> = {}): Promise<AppInstance> {
  const config = loadConfig(overrides);
  const { requireAuth, optionalAuth } = createAuthMiddleware(config.jwtSecret);
  const db = new KrikbuzzDB(config.dbPath);
  db.seedDefaults(config.adminEmail, config.adminPassword, config.adminName);

  const eventBus = await createEventBus(config.redisUrl);
  const app = express();
  const server = http.createServer(app);
  const wsHub = new WsHub(server, db, eventBus);
  const simulator = new MatchSimulator(db, wsHub, config);
  const chatRateLimiter = new SlidingWindowRateLimiter(5, 10_000);

  app.use(
    cors({
      origin: config.corsOrigin ? config.corsOrigin.split(',').map((s) => s.trim()) : true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  // Basic security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // ============================================================
  // Health & Status (Required Contract)
  // ============================================================
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'krikbuzz-live',
      llmProvider: getActiveLlmProvider(config),
      ws: wsHub.getStats(),
      timestamp: new Date().toISOString(),
    });
  });

  // ============================================================
  // Auth (M1: fan & admin roles enforced on server)
  // ============================================================
  app.post('/api/auth/signup', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      email?: unknown;
      password?: unknown;
      name?: unknown;
    };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';

    if (!EMAIL_RE.test(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (name.length < 2 || name.length > 60) {
      res.status(400).json({ error: 'Name must be between 2 and 60 characters.' });
      return;
    }

    if (db.getUserByEmail(email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    // Security: signup ALWAYS assigns role "fan" (ignores any client-sent role field)
    const user = db.createUser({
      email,
      name,
      passwordHash: hashPassword(password),
      role: 'fan',
    });

    const token = signToken(user, config.jwtSecret);
    res.status(201).json({ token, user });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { email?: unknown; password?: unknown };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const userRow = db.getUserByEmail(email);
    if (!userRow || !verifyPassword(password, userRow.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = {
      id: userRow.id,
      email: userRow.email,
      name: userRow.name,
      role: userRow.role,
      createdAt: userRow.createdAt,
    };
    const token = signToken(user, config.jwtSecret);
    res.json({ token, user });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = db.getUserById(req.user!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user });
  });

  // ============================================================
  // Matches & Sequenced Ball Feed (M2, M3)
  // ============================================================
  app.get('/api/matches', (_req: Request, res: Response) => {
    const matches = db.listMatches().map((m) => {
      const cycleBalls = db.getCycleBalls(m.id, m.currentCycle);
      const scorecard = computeScorecard(m, cycleBalls);
      const inningsSummaries = db.getInningsSummaries(m.id, m.currentCycle);
      return {
        id: m.id,
        title: m.title,
        venue: m.venue,
        format: m.format,
        totalOvers: m.totalOvers,
        status: simulator.isPaused(m.id) ? 'paused' : scorecard.status,
        teamA: m.teamA,
        teamB: m.teamB,
        tossWinner: m.tossWinner,
        tossDecision: m.tossDecision,
        currentCycle: m.currentCycle,
        lastSeq: m.lastSeq,
        scorecard,
        inningsSummaries,
      };
    });
    res.json({ matches });
  });

  app.get('/api/matches/:id', (req: Request, res: Response) => {
    const matchId = String(req.params.id);
    const match = db.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match "${matchId}" not found` });
      return;
    }
    const cycleBalls = db.getCycleBalls(match.id, match.currentCycle);
    const scorecard = computeScorecard(match, cycleBalls);
    const inningsSummaries = db.getInningsSummaries(match.id, match.currentCycle);
    res.json({
      match: {
        ...match,
        status: simulator.isPaused(match.id) ? 'paused' : scorecard.status,
      },
      scorecard,
      inningsSummaries,
      paused: simulator.isPaused(match.id),
    });
  });

  app.get('/api/matches/:id/balls', (req: Request, res: Response) => {
    const matchId = String(req.params.id);
    const match = db.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match "${matchId}" not found` });
      return;
    }

    const sinceRaw = req.query.since;
    const since =
      typeof sinceRaw === 'string' && sinceRaw.trim() !== ''
        ? Math.max(0, Math.floor(Number(sinceRaw)))
        : 0;
    const safeSince = Number.isFinite(since) ? since : 0;

    const balls = db.getBallsSince(matchId, safeSince);
    const cycleBalls = db.getCycleBalls(matchId, match.currentCycle);
    const scorecard = computeScorecard(match, cycleBalls);

    res.json({
      matchId,
      since: safeSince,
      lastSeq: match.lastSeq,
      balls,
      scorecard,
    });
  });

  // ============================================================
  // Predictions & Leaderboard (M4)
  // ============================================================
  app.get('/api/matches/:id/predictions', requireAuth, (req: AuthedRequest, res: Response) => {
    const matchId = String(req.params.id);
    const match = db.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match "${matchId}" not found` });
      return;
    }
    const predictions = db.getUserPredictions(matchId, req.user!.id);
    res.json({ matchId, cycle: match.currentCycle, predictions });
  });

  app.post('/api/matches/:id/predictions', requireAuth, (req: AuthedRequest, res: Response) => {
    const matchId = String(req.params.id);
    const match = db.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match "${matchId}" not found` });
      return;
    }

    const body = (req.body ?? {}) as {
      innings?: unknown;
      over?: unknown;
      bucket?: unknown;
    };

    const innings = Number(body.innings);
    const over = Number(body.over);
    const bucket = body.bucket;

    if (innings !== 1 && innings !== 2) {
      res.status(400).json({ error: 'innings must be 1 or 2.' });
      return;
    }
    if (!Number.isInteger(over) || over < 1 || over > match.totalOvers) {
      res.status(400).json({
        error: `over must be an integer between 1 and ${match.totalOvers}.`,
      });
      return;
    }
    if (!isValidBucket(bucket)) {
      res.status(400).json({
        error: 'bucket must be one of "0-5", "6-10", or "11+".',
      });
      return;
    }

    // Lock check (M4): once the over has started (or innings passed), predictions are locked
    const cycleBalls = db.getCycleBalls(matchId, match.currentCycle);
    const scorecard = computeScorecard(match, cycleBalls);
    const overStarted = db.hasOverStarted(matchId, match.currentCycle, innings, over);
    const inningsPassed = scorecard.currentInnings > innings;

    if (overStarted || inningsPassed || scorecard.status === 'completed') {
      res.status(409).json({
        error: `Predictions for innings ${innings}, over ${over} are locked because the over has already started.`,
      });
      return;
    }

    try {
      const prediction = db.createPrediction({
        matchId,
        cycle: match.currentCycle,
        userId: req.user!.id,
        userName: req.user!.name,
        innings,
        over,
        bucket,
      });
      res.status(201).json({ prediction });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE constraint')) {
        res.status(409).json({
          error: `You already submitted a prediction for innings ${innings}, over ${over}.`,
        });
        return;
      }
      throw err;
    }
  });

  app.get('/api/matches/:id/leaderboard', (req: Request, res: Response) => {
    const matchId = String(req.params.id);
    const match = db.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match "${matchId}" not found` });
      return;
    }
    const leaderboard = db.getLeaderboard(matchId);
    res.json({ matchId, leaderboard });
  });

  // ============================================================
  // Fan Chat (M5: realtime, 5 msgs / 10s rate limit, AI moderation 422)
  // ============================================================
  app.get('/api/matches/:id/chat', (req: Request, res: Response) => {
    const matchId = String(req.params.id);
    const match = db.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match "${matchId}" not found` });
      return;
    }
    const messages = db.getRecentChat(matchId, 60);
    res.json({ matchId, messages });
  });

  app.post('/api/matches/:id/chat', requireAuth, async (req: AuthedRequest, res: Response) => {
    const matchId = String(req.params.id);
    const match = db.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match "${matchId}" not found` });
      return;
    }

    const body = (req.body ?? {}) as { text?: unknown };
    const text = typeof body.text === 'string' ? body.text.trim() : '';

    if (!text) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }
    if (text.length > 280) {
      res.status(400).json({ error: 'Message must be 280 characters or fewer.' });
      return;
    }

    // M5 Rate limit: 5 messages per 10 seconds per user
    const rate = chatRateLimiter.check(req.user!.id);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        error: `Rate limit exceeded: max 5 messages per 10 seconds. Try again in ${rate.retryAfterSec}s.`,
        retryAfterSec: rate.retryAfterSec,
      });
      return;
    }

    // M5 AI Moderation: HTTP 422 on abusive content
    const moderation = await moderateChatMessage(text, config);
    if (!moderation.allowed) {
      res.status(422).json({
        error: moderation.reason ?? 'Message blocked by AI moderation.',
        moderated: true,
        source: moderation.source,
      });
      return;
    }

    const message = db.createChatMessage({
      matchId,
      userId: req.user!.id,
      userName: req.user!.name,
      userRole: req.user!.role,
      text,
    });

    await wsHub.broadcast(matchId, {
      type: 'chat',
      matchId,
      message,
    });

    res.status(201).json({ message, remainingQuota: rate.remaining });
  });

  // ============================================================
  // AI "Ask the Match" (M6b: strictly grounded, never invents stats)
  // ============================================================
  app.post('/api/matches/:id/ask', optionalAuth, async (req: AuthedRequest, res: Response) => {
    const matchId = String(req.params.id);
    const match = db.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match "${matchId}" not found` });
      return;
    }

    const body = (req.body ?? {}) as { question?: unknown };
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'Please provide a question.' });
      return;
    }
    if (question.length > 400) {
      res.status(400).json({ error: 'Question must be 400 characters or fewer.' });
      return;
    }

    const cycleBalls = db.getCycleBalls(matchId, match.currentCycle);
    const scorecard = computeScorecard(match, cycleBalls);
    const summaries = db.getInningsSummaries(matchId, match.currentCycle);
    const factSheet = generateFactSheet(match, cycleBalls, scorecard, summaries);

    const result = await askTheMatch(question, factSheet, config);
    res.json({
      matchId,
      question,
      answer: result.answer,
      grounded: result.grounded,
      refused: result.refused,
      source: result.source,
      sources: result.sources,
    });
  });

  // ============================================================
  // Admin Simulation Control (M1: Admin Only!)
  // ============================================================
  app.post(
    '/api/matches/:id/simulate',
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const matchId = String(req.params.id);
      const match = db.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: `Match "${matchId}" not found` });
        return;
      }

      const body = (req.body ?? {}) as {
        action?: 'ball' | 'over' | 'pause' | 'resume' | 'start' | 'reset';
        outcome?: {
          runs?: number;
          extras?: number;
          extraType?: ExtraType;
          legalBall?: boolean;
          wicket?: boolean;
          wicketType?: WicketType;
        };
      };
      const action = body.action ?? 'ball';

      if (action === 'pause') {
        simulator.pause(matchId);
        res.json({ status: 'paused', matchId });
        return;
      }

      if (action === 'resume' || action === 'start') {
        simulator.resume(matchId);
        const step = await simulator.bowlBall(matchId, body.outcome);
        res.json({ status: 'live', matchId, ...step });
        return;
      }

      if (action === 'reset') {
        const scorecard = await simulator.resetMatchCycle(matchId);
        res.json({ status: 'reset', matchId, scorecard });
        return;
      }

      if (action === 'over') {
        const balls = [];
        let lastResult = null;
        for (let i = 0; i < 6; i++) {
          const step = await simulator.bowlBall(matchId);
          balls.push(step.ball);
          lastResult = step;
          if (step.ball.legalBall && step.overScored) break;
          if (step.scorecard.status === 'completed') break;
        }
        res.status(201).json({
          balls,
          scorecard: lastResult?.scorecard ?? null,
          overScored: lastResult?.overScored ?? null,
        });
        return;
      }

      // Default: bowl 1 ball immediately
      const result = await simulator.bowlBall(matchId, body.outcome);
      res.status(201).json(result);
    }
  );

  // ============================================================
  // Serve compiled React client (Single-Link Deployment)
  // ============================================================
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(__dirname, '../client'),
    path.resolve(process.cwd(), 'dist/client'),
  ];
  const staticDir = candidates.find((p) => fs.existsSync(path.join(p, 'index.html')));

  if (staticDir) {
    app.use(express.static(staticDir));
    app.get(/^(?!\/api\/|\/ws).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  } else {
    app.get('/', (_req: Request, res: Response) => {
      res.json({
        service: 'Krikbuzz Live API',
        status: 'ok',
        message: 'Run `npm run build:client` to serve the web UI.',
      });
    });
  }

  // Express error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[Server Error]', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  // Start listening
  await new Promise<void>((resolve) => {
    server.listen(config.port, '0.0.0.0', () => resolve());
  });
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : config.port;

  // Start ball simulator for always-live demo match
  if (config.simulatorEnabled) {
    // Seed a couple of initial balls immediately if demo is completely fresh
    const demo = db.getMatch('demo');
    if (demo && demo.lastSeq === 0) {
      await simulator.bowlBall('demo');
      await simulator.bowlBall('demo');
    }
    simulator.start();
  }

  return {
    app,
    server,
    db,
    wsHub,
    simulator,
    port: actualPort,
    async close() {
      simulator.stop();
      await wsHub.close();
      await eventBus.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    },
  };
}

// Start directly when executed as main entry
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const cfg = loadConfig();
  createApp(cfg)
    .then((instance) => {
      console.log(
        `🏏 Krikbuzz Live listening on http://localhost:${instance.port} (WS: /ws, LLM: ${getActiveLlmProvider(cfg)})`
      );
      const shutdown = async () => {
        console.log('\nShutting down Krikbuzz Live...');
        await instance.close();
        process.exit(0);
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Failed to start Krikbuzz Live:', err);
      process.exit(1);
    });
}
