# Krikbuzz Live 🏏

A real-time, mobile-first cricket match centre with sub-second WebSocket fan-out, gap-free sequence replay, over predictions with live leaderboard, AI-moderated fan chat, grounded AI commentary & Q&A, offline PWA scorecard, wicket push notifications, and voice "Ask the match".

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Mobile-First React PWA"]
    UI["Scoreboard · Feed · Predict · Chat · Ask AI · Scorecard"]
    SW["Service Worker (Offline Scorecard + Wicket Alerts)"]
  end

  subgraph Edge["Nginx Load Balancer (G1)"]
    LB["/api & /ws"]
  end

  subgraph Hub["Node.js 22 + Express + ws"]
    A1["App Instance 1 (API + WS Hub + Ball Simulator)"]
    A2["App Instance 2 (API + WS Hub)"]
  end

  subgraph Data["Persistence & Pub/Sub"]
    DB[("SQLite WAL (ACID, UNIQUE constraints, seq index)")]
    RD[("Redis Pub/Sub (krikbuzz:match:*)")]
  end

  LLM["Optional LLM (Gemini / Groq / OpenAI) + Grounded Fallback"]

  UI <-->|"HTTP + WS /ws?matchId=demo&since=seq"| LB
  LB --> A1
  LB --> A2
  A1 <--> RD
  A2 <--> RD
  A1 <--> DB
  A2 <--> DB
  A1 -.->|"Async (never blocks live feed)"| LLM
```

---

## Feature Checklist

### Mandatory
- **M1 Auth & Roles:** Signup/login with `scrypt` salted password hashing + HMAC-SHA256 Bearer JWTs. Signup **always** forces role `fan`. `POST /api/matches/:id/simulate` strictly enforces `admin` on the server (`401` unauth / `403` fan).
- **M2 Live Feed & Scorecard:** Every delivery stored transactionally with a strictly increasing `seq` integer. Scorecard computes runs, wickets, **legal-balls-only overs (`X.Y`)**, CRR, target/RRR, batter SR, bowler economy (byes/leg-byes excluded from bowler runs), extras breakdown, fall of wickets, and partnerships.
- **M3 Realtime + Replay:** Native `ws` WebSocket hub pre-serializes every broadcast once for sub-millisecond fan-out to 50+ concurrent clients. Reconnecting clients pass `?since=<seq>` and receive **every missed ball in ascending `seq` order before live frames** using a race-free replay buffer.
- **M4 Predictions & Leaderboard:** Predict next over runs bucket (`0-5`, `6-10`, `11+`). Locked automatically when the over starts (`409`), enforced unique per fan per over at the DB level (`409`). Scored automatically on legal ball 6 (`10` exact, `3` adjacent, `0` miss) with live WS leaderboard updates.
- **M5 Fan Chat:** Realtime match chat persisted in SQLite, sliding-window rate limit (**5 messages / 10 seconds** → `429`), and defense-in-depth AI moderation (instant English/Hinglish/scam filter + optional LLM pass → **`422`**).
- **M6 AI Features:**
  - **(a) Commentary:** One-line grounded commentary generated per ball without ever blocking the live WebSocket broadcast.
  - **(b) Ask the Match:** Strictly grounded in a computed JSON fact sheet from stored deliveries. Refuses out-of-scope questions (weather, salaries, DRS speed, career stats). Includes a **post-generation numeric verifier** that rejects any LLM output containing a number absent from the fact sheet!
- **M7 Product Quality:** Mobile-first responsive dark broadcast UI, loading skeletons, empty/offline/error states, `aria-live` score & wicket announcers, keyboard-navigable tabs (`ArrowLeft`/`ArrowRight`), Escape modal close, tabular numerals.

### Good to Have
- **G1 Multi-Instance Scaling:** `EventBus` abstraction (`LocalEventBus` default, `RedisEventBus` when `REDIS_URL` is set) with ready-to-run `docker-compose.yml` (2 instances + Redis + Nginx).
- **G2 Innings Summary:** Automatic summary with **3 highlights** when each innings finishes, saved in DB, exposed in API, and broadcast over WS.

### Bonus
- **Offline PWA Scorecard:** `manifest.webmanifest`, vector app icon, and Service Worker caching the app shell + last known scorecard snapshot.
- **Wicket Push Notifications:** One-click bell toggle using Web Notifications / Service Worker `showNotification`.
- **Voice "Ask the Match":** Microphone button powered by Web Speech API (`SpeechRecognition`) + optional read-aloud (`SpeechSynthesis`).

---

## Required API Contract

| Endpoint | Auth | Response |
| --- | --- | --- |
| `GET /api/health` | Public | `{ "status": "ok", ... }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (role always `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET /api/matches` | Public | `{ matches: [...] }` |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...] }` every ball with `seq > since` |
| `WS /ws?matchId=<id>&since=<seq>` | Public | JSON frames with `"type": "ball"` & increasing integer `"seq"` |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET /api/matches/:id/leaderboard` | Public | `{ matchId, leaderboard: [...] }` |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` → `201` / `429` (rate limit) / `422` (moderation) |
| `POST /api/matches/:id/ask` | Optional | `{ question }` → `{ answer, grounded, refused, sources }` |
| `POST /api/matches/:id/simulate` | **Admin** | Bowls 1 ball (or `over`, `pause`, `resume`, `reset`, custom outcome) |

Default seeded admin credentials (override via `.env`):
- Email: `admin@krikbuzz.live`
- Password: `admin12345`

---

## Local Setup

```bash
cp .env.example .env
npm install
npm run build
npm start
```

Open `http://localhost:3000`.

### Run Unit + Contract + 50-Client Load Tests
```bash
npm test
```

### Run Multi-Instance Scaled Stack (G1: 2 Apps + Redis + Nginx)
```bash
docker compose up --build
```
Open `http://localhost:8080`.

---

## Walkthrough Prep Notes

### 1. How does a reconnecting fan get missed balls without gaps or duplicates?
In [`server/wsHub.ts`](server/wsHub.ts), every ball is stored transactionally with a strictly increasing `seq` integer (which **never resets**, even when `demo` loops into a new match cycle). When a client reconnects to `/ws?matchId=demo&since=42`:
1. The socket joins in `state: "replaying"` with a `buffer: []` array.
2. Live broadcasts emitted during the DB read are appended to `buffer` instead of sent immediately.
3. All DB balls with `seq > 42` are sent in ascending `seq` order, advancing `lastSentSeq`.
4. The `buffer` is flushed, skipping any ball where `seq <= lastSentSeq`.
5. The client switches to `state: "live"` (still deduplicating by `seq > lastSentSeq`).

### 2. How do we stop the AI from inventing stats?
Three-layer defense in [`server/ai.ts`](server/ai.ts):
1. **Deterministic Fact Sheet:** All numbers (runs, wickets, SR, economy, extras, top scorer, best bowler, boundaries, over totals) are computed directly from stored balls in code.
2. **Pre-LLM Out-of-Scope Refusal:** Questions asking about weather, salaries, ticket prices, DRS ball speed, or career stats outside the match are refused immediately without calling the LLM.
3. **Post-Generation Numeric Verifier:** Every numeric token in the LLM's response is extracted with regex and checked against the set of numbers present in the Fact Sheet JSON. If an ungrounded number appears, the response is discarded and replaced with the verified deterministic engine output.

### 3. What breaks first at 100,000 concurrent fans?
1. **Single-node SQLite write lock & local memory:** Replace SQLite with **PostgreSQL** (read replicas for `/balls?since=` & `/leaderboard`, connection pooler like PgBouncer) and **Redis Cluster** for pub/sub fan-out + distributed chat rate limiting.
2. **WebSocket fan-out CPU & egress:** Shard fans across N stateless WS gateway nodes (e.g., 10–20 nodes × 5k–10k sockets each) behind L4/L7 load balancers. Each node receives a single Redis/Kafka message per ball, pre-serializes it once, and fans out with backpressure (`bufferedAmount` drops slow sockets to reconnect via `?since=`).
3. **Thundering herd reconnect storm (e.g., after a wicket or brief CDN blip):** Add jittered exponential backoff on the client, cache `GET /api/matches/:id/balls?since=<bucket>` at a CDN edge layer for recent sequence ranges, and separate the ball-ingest pipeline from the fan-out tier.
4. **LLM API rate limits / cost:** Generate commentary **once per ball** on the ingest worker and fan out the cached text to all 100k fans. Cache common `"Ask the match"` questions by `(matchId, lastSeq, normalizedQuestion)`.
"# krikbuzz-live" 
