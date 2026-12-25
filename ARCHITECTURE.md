# Architecture — Krikbuzz Live

This document explains the system design, data model, realtime replay protocol, AI grounding guardrails, key engineering trade-offs, and scaling bottlenecks at 100,000 concurrent fans.

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
  subgraph Client["React 19 + Vite PWA Client"]
    UI["Scoreboard · Feed · Predict · Chat · Ask AI · Scorecard"]
    WSClient["useMatchSocket (since=lastSeq reconnect)"]
    SW["Service Worker + localStorage (Offline Scorecard & Wicket Alerts)"]
  end

  subgraph Edge["Edge / Load Balancer (G1)"]
    LB["Nginx (ip_hash + WS Upgrade)"]
  end

  subgraph Backend["Node.js 22 + Express + ws"]
    A1["Instance 1: REST API + WS Hub + Ball Simulator"]
    A2["Instance 2: REST API + WS Hub"]
    AI["AI Layer (Gemini / Groq / OpenAI + Grounded Fallback)"]
  end

  subgraph Storage["State & Messaging"]
    DB[("SQLite WAL (ACID, UNIQUE constraints, seq index)")]
    RD[("Redis Pub/Sub (krikbuzz:match:*)")]
  end

  UI <-->|"HTTPS /api/*"| LB
  WSClient <-->|"WSS /ws?matchId=<id>&since=<seq>"| LB
  LB --> A1
  LB --> A2
  A1 <--> DB
  A2 <--> DB
  A1 <--> RD
  A2 <--> RD
  A1 -.->|"Async (non-blocking)"| AI
```

**Request/Broadcast separation:** Every live delivery is written transactionally to SQLite, scored, and broadcast over WebSockets **before** any external LLM commentary call runs. An LLM outage or latency spike can never stall the live ball feed.

---

## 2. Data Model

All state is stored in SQLite (WAL mode, `PRAGMA foreign_keys = ON`) defined in [`server/db.ts`](server/db.ts):

```mermaid
erDiagram
  users ||--o{ predictions : submits
  users ||--o{ chat_messages : posts
  matches ||--o{ balls : records
  matches ||--o{ predictions : tracks
  matches ||--o{ chat_messages : hosts
  matches ||--o{ innings_summaries : generates

  users {
    text id PK
    text email UK
    text name
    text password_hash "scrypt salt:key"
    text role "fan | admin"
    text created_at
  }

  matches {
    text id PK "demo, mumbai-blr"
    text title
    text venue
    text format
    int total_overs
    text status "live | completed | paused | upcoming"
    text team_a_json
    text team_b_json
    text toss_winner
    text toss_decision "bat | bowl"
    int current_cycle "increments on loop reset"
    int last_seq "strictly monotonic per match"
    text created_at
  }

  balls {
    int id PK
    text match_id FK
    int cycle
    int seq "UNIQUE(match_id, seq)"
    int innings "1 | 2"
    int over_num
    int ball_in_over
    int legal_ball "0 for wide/noball"
    int runs
    int extras
    int total_runs
    text extra_type
    int wicket
    text wicket_type
    text dismissed_batter
    text batter
    text non_striker
    text bowler
    text commentary
    text commentary_source
    text timestamp
  }

  predictions {
    text id PK
    text match_id FK
    int cycle
    text user_id FK
    text user_name
    int innings
    int over_num
    text bucket "0-5 | 6-10 | 11+"
    int actual_runs
    text actual_bucket
    int points "10 | 3 | 0"
    text status "pending | scored"
    text created_at
  }

  chat_messages {
    text id PK
    text match_id FK
    text user_id FK
    text user_name
    text user_role
    text text
    text created_at
  }

  innings_summaries {
    int id PK
    text match_id FK
    int cycle
    int innings "UNIQUE(match_id, cycle, innings)"
    text batting_team
    text score
    real run_rate
    text summary
    text highlights_json "3 highlights"
    text source
    text created_at
  }
```

### Critical Integrity Constraints
- **`UNIQUE (match_id, seq)`** + `idx_balls_match_seq`: guarantees ordered, gap-free replay queries for `GET /api/matches/:id/balls?since=<seq>` and WebSocket catch-up.
- **`UNIQUE (match_id, cycle, innings, over_num, user_id)`**: enforces **one prediction per fan per over** at the database level so concurrent double-submissions return HTTP `409 Conflict`.
- **Monotonic `seq` across infinite demo loops:** When the `demo` match completes 2 innings, `current_cycle` increments and a fresh scoreboard starts — while `last_seq` **never resets**. Reconnecting clients with `?since=50` will never skip or collide with recycled sequence numbers.

---

## 3. Race-Free WebSocket Replay Protocol (M3)

```mermaid
sequenceDiagram
  participant C as Client (lastSeq=42)
  participant H as WsHub (server/wsHub.ts)
  participant DB as SQLite Store

  C->>H: Connect /ws?matchId=demo&since=42
  Note over H: State = "replaying", buffer = []
  H-->>C: { type: "connected", since: 42 }
  H->>DB: SELECT * FROM balls WHERE match_id='demo' AND seq > 42 ORDER BY seq ASC
  Note over H: Live ball seq=45 arrives mid-read -> pushed to buffer[]
  DB-->>H: Returns seq 43, 44
  H-->>C: { type: "ball", seq: 43, replayed: true }
  H-->>C: { type: "ball", seq: 44, replayed: true }
  Note over H: Flush buffer[] where seq > lastSentSeq (44)
  H-->>C: { type: "ball", seq: 45 }
  Note over H: State = "live" (subsequent balls deduped by seq > lastSentSeq)
```

**Fan-out efficiency:** For every live broadcast, `WsHub.fanOutLocal()` calls `JSON.stringify(event)` **once** and writes that single string buffer to every open socket subscribed to `matchId`. In our automated test suite, 50 concurrent WebSocket clients connect and receive live `seq 8` in ~226 ms total (broadcast itself is sub-millisecond locally).

---

## 4. Three-Layer AI Grounding Guardrail (M6)

Implemented in [`server/ai.ts`](server/ai.ts):

1. **Deterministic Fact Sheet:** Every statistic (runs, wickets, legal-ball overs, CRR/RRR, batter strike rate, bowler economy, extras, top scorer, best bowler, boundaries, fall of wickets, partnerships, over totals) is computed in pure TypeScript directly from stored balls in [`server/cricket.ts`](server/cricket.ts).
2. **Pre-LLM Out-of-Scope Refusal:** Questions about weather, ticket prices, salaries, umpires, ball speed/DRS telemetry, or historical career stats outside the live match are immediately refused (`refused: true`) without invoking any LLM.
3. **Post-Generation Numeric Verifier:** When an external LLM answers, every numeric token (`\d+(?:\.\d+)?`) is extracted and checked against the exact set of numbers inside the Fact Sheet JSON. If an ungrounded number is detected, the LLM response is discarded and replaced with the verified deterministic answer (`source: "verified-engine-guardrail"`).

---

## 5. Security, Moderation & Rate Limiting

- **Auth (M1):** Passwords hashed with Node `crypto.scryptSync` + 16-byte random salt, verified via `crypto.timingSafeEqual`. Bearer JWTs signed with HMAC-SHA256. Signup explicitly ignores any client-supplied `role` field and always assigns `'fan'`.
- **RBAC:** `POST /api/matches/:id/simulate` requires a valid Bearer token (`401`) AND `user.role === 'admin'` (`403` for fans).
- **Chat Protection (M5):**
  - Per-user **sliding-window rate limiter** (5 messages / 10 seconds → HTTP `429` with `Retry-After`).
  - Defense-in-depth moderation: instant deterministic filter (English profanity/slurs/leetspeak, Hinglish abuse, threats, spam/scam links) + optional LLM classifier → HTTP **`422 Unprocessable Entity`**.

---

## 6. Key Design Trade-Offs

| Decision | Chosen | Alternative | Why |
| --- | --- | --- | --- |
| Primary DB | Node 22 built-in `node:sqlite` (WAL) | Postgres / MongoDB | Zero external service or C++ build toolchain needed; instant local & free-tier startup with full ACID transactions & `UNIQUE` constraints. Repo layer is isolated in `db.ts` for easy Postgres migration. |
| WebSocket lib | Native `ws` | Socket.IO | Lower framing overhead, direct standard `/ws?matchId=<id>&since=<seq>` URL contract, single-pass `JSON.stringify` broadcast across 50–1,000+ sockets. |
| Auth / JWT | Node `crypto` (scrypt + HMAC) | `bcrypt` / `jsonwebtoken` | Zero native compilation risk on Windows/Alpine, timing-safe comparisons, smaller supply-chain surface. |
| LLM Layer | Multi-provider `fetch` + deterministic fallback | Single SDK | Works with Gemini, Groq, or OpenAI via env vars; never blocks live feed; zero-failure fallback when keys are absent or rate-limited. |
| Deployment | Single Node server (Render) + optional Vercel UI | Vercel serverless only | Serverless functions cannot hold persistent WebSockets, run a 2.5 s background ball simulator, or keep SQLite on disk. Single Render URL satisfies the full evaluation contract. |

---

## 7. What Breaks First at 100,000 Concurrent Fans?

1. **Single-node SQLite write lock & local state:** Move to **PostgreSQL** (with read replicas for `/balls?since=` and `/leaderboard` + PgBouncer pooling) and **Redis Cluster** for cross-node pub/sub fan-out and distributed sliding-window rate limiting (`ZREMRANGEBYSCORE` / Lua scripts).
2. **Single-process WS memory & egress:** 100k concurrent TLS WebSockets exceed one container's file descriptors/CPU. Shard fans horizontally across **10–20 stateless WS gateway nodes** (~5k–10k sockets each) behind an L4/L7 load balancer, subscribing to a single Redis/Kafka ball stream per match. Add backpressure checks (`ws.bufferedAmount`) to drop slow sockets so they reconnect via `?since=`.
3. **Reconnect thundering herd:** After a wicket or network blip, 100k phones reconnecting simultaneously with `?since=<seq>` will hammer the DB. Mitigate with **jittered exponential backoff** on the client, **in-memory ring buffer** (last 200 balls) on each WS gateway node to serve replays without hitting the DB, and CDN caching for historical `balls?since=` ranges.
4. **LLM cost & rate limits:** Generate commentary **once per ball** on the ingest worker (never per fan) and cache common `"Ask the match"` responses keyed by `(matchId, lastSeq, normalizedQuestion)`.
