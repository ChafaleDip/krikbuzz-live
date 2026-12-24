import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatOvers,
  calculateRunRate,
  getBucketForRuns,
  scorePredictionBucket,
  computeScorecard,
  generateFactSheet,
} from '../server/cricket.js';
import {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
} from '../server/auth.js';
import {
  SlidingWindowRateLimiter,
  checkLocalModeration,
} from '../server/moderation.js';
import {
  extractAllowedNumbers,
  areNumbersGrounded,
  answerFromFactSheet,
} from '../server/ai.js';
import { DEMO_TEAMS } from '../server/db.js';
import type { Ball, Match } from '../server/types.js';

function makeMatch(): Match {
  return {
    id: 'demo',
    title: 'IND vs AUS · Test',
    venue: 'Wankhede Stadium',
    format: 'T6 Live',
    totalOvers: 6,
    status: 'live',
    teamA: DEMO_TEAMS.teamA,
    teamB: DEMO_TEAMS.teamB,
    tossWinner: 'IND',
    tossDecision: 'bat',
    currentCycle: 1,
    lastSeq: 0,
    createdAt: new Date().toISOString(),
  };
}

function makeBall(overrides: Partial<Ball> & { seq: number }): Ball {
  return {
    id: overrides.seq,
    matchId: 'demo',
    cycle: 1,
    innings: 1,
    over: 1,
    ballInOver: 1,
    legalBall: true,
    runs: 0,
    extras: 0,
    totalRuns: (overrides.runs ?? 0) + (overrides.extras ?? 0),
    extraType: null,
    wicket: false,
    wicketType: null,
    dismissedBatter: null,
    batter: 'Rohit Sharma',
    nonStriker: 'Shubman Gill',
    bowler: 'Mitchell Starc',
    commentary: null,
    commentarySource: null,
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

describe('Cricket Engine Unit Tests', () => {
  it('formats overs strictly from legal balls only', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(1), '0.1');
    assert.equal(formatOvers(5), '0.5');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(14), '2.2');
    assert.equal(formatOvers(36), '6.0');
  });

  it('calculates run rate correctly', () => {
    assert.equal(calculateRunRate(10, 0), 0);
    assert.equal(calculateRunRate(12, 6), 12);
    assert.equal(calculateRunRate(15, 12), 7.5);
    assert.equal(calculateRunRate(10, 4), 15);
  });

  it('computes scorecard ignoring wides/no-balls in overs & charging bowler properly', () => {
    const match = makeMatch();
    const balls: Ball[] = [
      makeBall({ seq: 1, over: 1, ballInOver: 1, runs: 4, totalRuns: 4 }),
      makeBall({ seq: 2, over: 1, ballInOver: 2, runs: 0, extras: 1, totalRuns: 1, extraType: 'wide', legalBall: false }),
      makeBall({ seq: 3, over: 1, ballInOver: 2, runs: 6, totalRuns: 6 }),
      makeBall({ seq: 4, over: 1, ballInOver: 3, runs: 0, extras: 2, totalRuns: 2, extraType: 'bye', legalBall: true }),
      makeBall({ seq: 5, over: 1, ballInOver: 4, runs: 1, extras: 1, totalRuns: 2, extraType: 'noball', legalBall: false }),
      makeBall({ seq: 6, over: 1, ballInOver: 4, runs: 0, totalRuns: 0, wicket: true, wicketType: 'bowled', dismissedBatter: 'Rohit Sharma' }),
    ];

    const sc = computeScorecard(match, balls);
    assert.equal(sc.active.runs, 15);
    assert.equal(sc.active.wickets, 1);
    assert.equal(sc.active.legalBalls, 4); // wide & noball do NOT count!
    assert.equal(sc.active.overs, '0.4');
    assert.equal(sc.active.extras.total, 4);
    assert.equal(sc.active.extras.wides, 1);
    assert.equal(sc.active.extras.noBalls, 1);
    assert.equal(sc.active.extras.byes, 2);
    assert.equal(sc.active.fours, 1);
    assert.equal(sc.active.sixes, 1);

    const rohit = sc.active.batters.find((b) => b.name === 'Rohit Sharma')!;
    assert.equal(rohit.runs, 11); // 4 + 6 + 1 (bye not credited)
    assert.equal(rohit.balls, 5); // wide not counted as ball faced
    assert.equal(rohit.out, true);

    const starc = sc.active.bowlers.find((b) => b.name === 'Mitchell Starc')!;
    assert.equal(starc.legalBalls, 4);
    assert.equal(starc.runs, 13); // 2 byes NOT charged to bowler
    assert.equal(starc.wickets, 1);
  });

  it('buckets runs and scores predictions (10 exact, 3 adjacent, 0 miss)', () => {
    assert.equal(getBucketForRuns(0), '0-5');
    assert.equal(getBucketForRuns(5), '0-5');
    assert.equal(getBucketForRuns(6), '6-10');
    assert.equal(getBucketForRuns(10), '6-10');
    assert.equal(getBucketForRuns(11), '11+');
    assert.equal(getBucketForRuns(24), '11+');

    assert.equal(scorePredictionBucket('6-10', '6-10'), 10);
    assert.equal(scorePredictionBucket('0-5', '6-10'), 3);
    assert.equal(scorePredictionBucket('11+', '6-10'), 3);
    assert.equal(scorePredictionBucket('0-5', '11+'), 0);
    assert.equal(scorePredictionBucket('11+', '0-5'), 0);
  });
});

describe('Auth Helpers', () => {
  it('hashes and verifies passwords with unique salts', () => {
    const h1 = hashPassword('supersecret');
    const h2 = hashPassword('supersecret');
    assert.notEqual(h1, h2);
    assert.equal(verifyPassword('supersecret', h1), true);
    assert.equal(verifyPassword('wrongpass', h1), false);
  });

  it('signs and verifies JWTs and rejects tampering', () => {
    const token = signToken(
      { id: 'u1', email: 'fan@test.com', name: 'Fan', role: 'fan' },
      'unit-secret',
      60
    );
    const payload = verifyToken(token, 'unit-secret');
    assert.equal(payload?.sub, 'u1');
    assert.equal(payload?.role, 'fan');
    assert.equal(verifyToken(token, 'wrong-secret'), null);
    assert.equal(verifyToken(`${token}x`, 'unit-secret'), null);
  });
});

describe('Chat Rate Limiter & Moderation', () => {
  it('enforces 5 messages per 10 seconds sliding window', () => {
    const limiter = new SlidingWindowRateLimiter(5, 10_000);
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) {
      assert.equal(limiter.check('user-1', t0 + i * 1000).allowed, true);
    }
    const blocked = limiter.check('user-1', t0 + 5000);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSec >= 1);

    // After 10s from the first message, slot frees up
    assert.equal(limiter.check('user-1', t0 + 10_001).allowed, true);
  });

  it('blocks abuse and allows enthusiastic cricket banter', () => {
    assert.equal(checkLocalModeration('What a massive six by Rohit!').allowed, true);
    assert.equal(checkLocalModeration('Come on India, need a wicket here!').allowed, true);
    assert.equal(checkLocalModeration('You are a fucking idiot').allowed, false);
    assert.equal(checkLocalModeration('f*ck this bowler').allowed, false);
    assert.equal(checkLocalModeration('bhenchod ump').allowed, false);
    assert.equal(checkLocalModeration('free crypto send money now').allowed, false);
  });
});

describe('AI Grounding Guardrails', () => {
  it('detects hallucinated numbers not present in fact sheet', () => {
    const allowed = extractAllowedNumbers({ runs: 45, wickets: 2, strikeRate: 150 });
    assert.equal(areNumbersGrounded('Score is 45/2 with SR 150.', allowed), true);
    assert.equal(areNumbersGrounded('The bowler bowled at 148 kmph for 99 runs!', allowed), false);
  });

  it('answers top scorer accurately and refuses unanswerable weather questions', () => {
    const match = makeMatch();
    const balls = [
      makeBall({ seq: 1, batter: 'Rohit Sharma', runs: 6, totalRuns: 6 }),
      makeBall({ seq: 2, batter: 'Shubman Gill', runs: 4, totalRuns: 4 }),
      makeBall({ seq: 3, batter: 'Rohit Sharma', runs: 4, totalRuns: 4 }),
    ];
    const sc = computeScorecard(match, balls);
    const fact = generateFactSheet(match, balls, sc, []);

    const scorerRes = answerFromFactSheet('Who is the top scorer?', fact);
    assert.equal(scorerRes.refused, false);
    assert.match(scorerRes.answer, /Rohit Sharma/);
    assert.match(scorerRes.answer, /10 runs/);

    const weatherRes = answerFromFactSheet('What is the weather forecast tomorrow?', fact);
    assert.equal(weatherRes.refused, true);
    assert.match(weatherRes.answer, /cannot answer/i);

    const speedRes = answerFromFactSheet('How fast was that delivery in kmph?', fact);
    assert.equal(speedRes.refused, true);
  });
});
