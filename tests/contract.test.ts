import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createApp, type AppInstance } from '../server/index.js';

let instance: AppInstance;
let baseUrl: string;
let wsUrl: string;
let fanToken: string;
let fan2Token: string;
let adminToken: string;

async function req(
  path: string,
  options: { method?: string; body?: unknown; token?: string } = {}
): Promise<{ status: number; data: Record<string, unknown> }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
}

function connectWs(
  url: string
): Promise<{ ws: WebSocket; messages: Array<Record<string, unknown>> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: Array<Record<string, unknown>> = [];
    ws.on('message', (raw) => {
      messages.push(JSON.parse(raw.toString()) as Record<string, unknown>);
    });
    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', reject);
  });
}

describe('Krikbuzz Live Contract & Realtime Tests', () => {
  before(async () => {
    instance = await createApp({
      port: 0,
      dbPath: ':memory:',
      simulatorEnabled: false,
      jwtSecret: 'contract-test-secret',
      adminEmail: 'admin@test.local',
      adminPassword: 'adminpassword',
      geminiApiKey: null,
      groqApiKey: null,
      openaiApiKey: null,
      redisUrl: null,
    });
    baseUrl = `http://127.0.0.1:${instance.port}`;
    wsUrl = `ws://127.0.0.1:${instance.port}/ws`;
  });

  after(async () => {
    await instance.close();
  });

  it('GET /api/health returns { status: "ok" }', async () => {
    const { status, data } = await req('/api/health');
    assert.equal(status, 200);
    assert.equal(data.status, 'ok');
  });

  it('M1: Auth signup/login enforces fan role and protects admin simulate', async () => {
    // Attempt role escalation via signup -> must still receive role: "fan"
    const s1 = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        email: 'rohitfan@test.local',
        password: 'password123',
        name: 'Rohit Fan',
        role: 'admin',
      },
    });
    assert.equal(s1.status, 201);
    assert.equal(typeof s1.data.token, 'string');
    assert.equal((s1.data.user as { role: string }).role, 'fan');
    fanToken = s1.data.token as string;

    // Duplicate email -> 409
    const dup = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        email: 'rohitfan@test.local',
        password: 'password123',
        name: 'Dup Fan',
      },
    });
    assert.equal(dup.status, 409);

    // Second fan for leaderboard test
    const s2 = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        email: 'viratfan@test.local',
        password: 'password123',
        name: 'Virat Fan',
      },
    });
    assert.equal(s2.status, 201);
    fan2Token = s2.data.token as string;

    // Login admin
    const adminLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@test.local', password: 'adminpassword' },
    });
    assert.equal(adminLogin.status, 200);
    assert.equal((adminLogin.data.user as { role: string }).role, 'admin');
    adminToken = adminLogin.data.token as string;

    // POST /api/matches/demo/simulate: unauth -> 401, fan -> 403
    const unauth = await req('/api/matches/demo/simulate', { method: 'POST' });
    assert.equal(unauth.status, 401);

    const forbidden = await req('/api/matches/demo/simulate', {
      method: 'POST',
      token: fanToken,
    });
    assert.equal(forbidden.status, 403);
  });

  it('M4: Predictions open before over, prevent duplicates, lock once started, score 10/3/0', async () => {
    // Before over 1 starts, both fans predict
    const p1 = await req('/api/matches/demo/predictions', {
      method: 'POST',
      token: fanToken,
      body: { innings: 1, over: 1, bucket: '6-10' },
    });
    assert.equal(p1.status, 201);

    // Duplicate prediction -> 409
    const pDup = await req('/api/matches/demo/predictions', {
      method: 'POST',
      token: fanToken,
      body: { innings: 1, over: 1, bucket: '0-5' },
    });
    assert.equal(pDup.status, 409);

    // Second fan picks adjacent bucket
    const p2 = await req('/api/matches/demo/predictions', {
      method: 'POST',
      token: fan2Token,
      body: { innings: 1, over: 1, bucket: '11+' },
    });
    assert.equal(p2.status, 201);

    // Bowl ball 1 of over 1 (4 runs) -> locks over 1
    const b1 = await req('/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: {
        action: 'ball',
        outcome: { runs: 4, extras: 0, extraType: null, legalBall: true, wicket: false },
      },
    });
    assert.equal(b1.status, 201);

    // Prediction after over 1 started -> 409 Locked
    const locked = await req('/api/matches/demo/predictions', {
      method: 'POST',
      token: fanToken,
      body: { innings: 1, over: 2, bucket: 'bad-bucket' },
    });
    assert.equal(locked.status, 400);

    const lateFan = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: 'late@test.local', password: 'password123', name: 'Late Fan' },
    });
    const latePred = await req('/api/matches/demo/predictions', {
      method: 'POST',
      token: lateFan.data.token as string,
      body: { innings: 1, over: 1, bucket: '6-10' },
    });
    assert.equal(latePred.status, 409);

    // Finish over 1 with 5 more 1-run balls -> total 9 runs (bucket "6-10")
    for (let i = 0; i < 5; i++) {
      const r = await req('/api/matches/demo/simulate', {
        method: 'POST',
        token: adminToken,
        body: {
          action: 'ball',
          outcome: { runs: 1, extras: 0, extraType: null, legalBall: true, wicket: false },
        },
      });
      assert.equal(r.status, 201);
    }

    // Verify leaderboard: Rohit Fan (6-10 exact = 10 pts), Virat Fan (11+ adjacent = 3 pts)
    const lb = await req('/api/matches/demo/leaderboard');
    assert.equal(lb.status, 200);
    const rows = lb.data.leaderboard as Array<{ name: string; points: number; rank: number }>;
    assert.equal(rows[0].name, 'Rohit Fan');
    assert.equal(rows[0].points, 10);
    assert.equal(rows[1].name, 'Virat Fan');
    assert.equal(rows[1].points, 3);
  });

  it('M2 & M3: GET /balls?since= and WS reconnect replay in strict order before live', async () => {
    const ballsRes = await req('/api/matches/demo/balls?since=2');
    assert.equal(ballsRes.status, 200);
    const balls = ballsRes.data.balls as Array<{ seq: number }>;
    assert.equal(balls.length, 4); // seqs 3, 4, 5, 6
    assert.deepEqual(
      balls.map((b) => b.seq),
      [3, 4, 5, 6]
    );

    // Reconnect WebSocket with since=2 -> should replay seq 3,4,5,6 before receiving live seq 7
    const { ws, messages } = await connectWs(`${wsUrl}?matchId=demo&since=2`);
    await new Promise((r) => setTimeout(r, 80));

    // Trigger live ball seq 7
    await req('/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: {
        action: 'ball',
        outcome: { runs: 6, extras: 0, extraType: null, legalBall: true, wicket: false },
      },
    });
    await new Promise((r) => setTimeout(r, 120));
    ws.close();

    const ballMsgs = messages.filter((m) => m.type === 'ball');
    assert.deepEqual(
      ballMsgs.map((m) => m.seq),
      [3, 4, 5, 6, 7]
    );
  });

  it('M3 Load Test: 50 concurrent WebSocket clients receive a ball within 1 second', async () => {
    const clients = await Promise.all(
      Array.from({ length: 50 }, () => connectWs(`${wsUrl}?matchId=demo`))
    );
    try {
      await new Promise((r) => setTimeout(r, 100));

      const t0 = Date.now();
      await req('/api/matches/demo/simulate', {
        method: 'POST',
        token: adminToken,
        body: {
          action: 'ball',
          outcome: { runs: 2, extras: 0, extraType: null, legalBall: true, wicket: false },
        },
      });

      // Wait until all 50 clients receive seq 8
      await new Promise<void>((resolve, reject) => {
        const deadline = setTimeout(
          () => reject(new Error('Not all 50 WS clients received seq 8 within 1s')),
          1000
        );
        const check = () => {
          const received = clients.filter((c) =>
            c.messages.some((m) => m.type === 'ball' && m.seq === 8)
          ).length;
          if (received === 50) {
            clearTimeout(deadline);
            resolve();
          } else {
            setTimeout(check, 15);
          }
        };
        check();
      });

      const elapsedMs = Date.now() - t0;
      assert.ok(elapsedMs < 1000, `Expected <1000ms fan-out, got ${elapsedMs}ms`);
    } finally {
      for (const c of clients) c.ws.close();
    }
  });

  it('M5: Fan chat blocks abuse (422) and enforces 5 msgs / 10s rate limit (429)', async () => {
    // Abuse blocked -> 422
    const abuse = await req('/api/matches/demo/chat', {
      method: 'POST',
      token: fanToken,
      body: { text: 'You are a fucking idiot' },
    });
    assert.equal(abuse.status, 422);

    // Send 4 more valid messages (note: blocked abuse consumed 1 slot? check fresh user for clean 5/10s test)
    const chatUser = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: 'chatter@test.local', password: 'password123', name: 'Chatter' },
    });
    const chatToken = chatUser.data.token as string;

    for (let i = 1; i <= 5; i++) {
      const ok = await req('/api/matches/demo/chat', {
        method: 'POST',
        token: chatToken,
        body: { text: `Great shot #${i}!` },
      });
      assert.equal(ok.status, 201);
    }

    const sixth = await req('/api/matches/demo/chat', {
      method: 'POST',
      token: chatToken,
      body: { text: 'Message 6 too fast!' },
    });
    assert.equal(sixth.status, 429);
  });

  it('M6: Ask the match returns grounded stats and refuses out-of-scope questions', async () => {
    const scoreQ = await req('/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'What is the current score?' },
    });
    assert.equal(scoreQ.status, 200);
    assert.equal(scoreQ.data.grounded, true);
    assert.equal(scoreQ.data.refused, false);
    assert.equal(typeof scoreQ.data.answer, 'string');
    assert.ok((scoreQ.data.answer as string).includes('17/0')); // 4+1+1+1+1+1+6+2 = 17/0

    const topQ = await req('/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'Who is the top scorer?' },
    });
    assert.equal(topQ.status, 200);
    assert.equal(topQ.data.grounded, true);
    assert.equal(topQ.data.refused, false);
    assert.match(topQ.data.answer as string, /Top scorer:/i);

    const weatherQ = await req('/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'What is the weather forecast at Wankhede?' },
    });
    assert.equal(weatherQ.status, 200);
    assert.equal(weatherQ.data.refused, true);
  });
});
