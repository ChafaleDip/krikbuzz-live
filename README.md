# Krikbuzz Live 🏏

A real-time, mobile-first cricket match centre with sub-second WebSocket fan-out, race-free sequence replay, over predictions with live leaderboard, AI-moderated fan chat, grounded AI commentary & Q&A, offline PWA scorecard, wicket push notifications, and voice "Ask the match".

- **Architecture Deep Dive:** see [ARCHITECTURE.md](ARCHITECTURE.md)
- **Live Backend + Full-Stack URL (Submit this link):** `https://<your-render-service>.onrender.com`
- **Optional Vercel Frontend Mirror:** configure `VITE_API_BASE=https://<your-render-service>.onrender.com` in Vercel (uses [vercel.json](vercel.json))

---

## Feature Status Matrix

| ID | Requirement | Status | Key Implementation |
| --- | --- | --- | --- |
| **M1** | Auth & server-enforced roles (`fan`, `admin`) | ✅ Live & Tested | `scrypt` salted hash + HMAC-SHA256 JWT in [server/auth.ts](server/auth.ts). Signup forces `fan`. |
| **M2** | Sequenced ball feed & exact scorecard | ✅ Live & Tested | Transactional `seq` per match; overs count **legal balls only** ([server/cricket.ts](server/cricket.ts)). |
| **M3** | Realtime WS (<1 s for 50 clients) + replay | ✅ Live & Tested | Race-free replay buffer in [server/wsHub.ts](server/wsHub.ts). **50-client load test passes in ~226 ms.** |
| **M4** | Predictions locking, uniqueness, `10/3/0` scoring, leaderboard | ✅ Live & Tested | DB `UNIQUE` constraint + auto-lock on over start + auto-score on legal ball 6. |
| **M5** | Realtime chat, `5/10s` rate limit (`429`), AI moderation (`422`) | ✅ Live & Tested | Sliding-window limiter + English/Hinglish/spam filter + optional LLM pass ([server/moderation.ts](server/moderation.ts)). |
| **M6** | (a) Non-blocking ball commentary & (b) Grounded "Ask the match" | ✅ Live & Tested | Fact Sheet JSON + out-of-scope refusal + **post-generation numeric verifier** ([server/ai.ts](server/ai.ts)). |
| **M7** | Mobile-first UI, loading/empty/error states, a11y | ✅ Live & Tested | Dark broadcast UI, skeletons, `aria-live` score/wicket announcer, keyboard tabs. |
| **G1** | Scale WS hub across 2 instances via Redis pub/sub | ✅ Included | [server/eventBus.ts](server/eventBus.ts) + [docker-compose.yml](docker-compose.yml) (2 apps + Redis + Nginx). |
| **G2** | AI innings summary with 3 highlights | ✅ Live & Tested | Auto-generated & broadcast when each innings finishes. |
| **Bonus 1** | Offline PWA scorecard | ✅ Live | [manifest.webmanifest](client/public/manifest.webmanifest), [sw.js](client/public/sw.js), `localStorage` fallback. |
| **Bonus 2** | Push notifications for wickets | ✅ Live | Header bell toggle using Web Notifications / Service Worker `showNotification`. |
| **Bonus 3** | Voice "Ask the match" | ✅ Live | Web Speech API mic input + SpeechSynthesis read-aloud in [AskPanel.tsx](client/src/components/AskPanel.tsx). |

---

## Test Logins

| Role | Email | Password | Capabilities |
| --- | --- | --- | --- |
| **Admin** (seeded via env) | `admin@krikbuzz.live` | `admin12345` | Full access + **Admin Controls** bar (`POST /api/matches/:id/simulate`) |
| **Fan** | *Sign up via UI or `POST /api/auth/signup`* | *(min 6 chars)* | Predictions, leaderboard, live chat, Ask AI |

*(Override seeded admin credentials anytime using `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`.)*

---

## Required API Contract

| Endpoint | Auth | Behavior / Response |
| --- | --- | --- |
| `GET /api/health` | Public | `{ "status": "ok", ... }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (role always `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET /api/matches` | Public | `{ matches: [...] }` |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...] }` every ball with `seq > since` |
| `WS /ws?matchId=<id>&since=<seq>` | Public | JSON frames with `"type": "ball"` & increasing integer `"seq"` |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) → `201` / `409` locked or duplicate |
| `GET /api/matches/:id/leaderboard` | Public | `{ matchId, leaderboard: [...] }` |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` → `201` / `429` (rate limit) / `422` (moderation) |
| `POST /api/matches/:id/ask` | Optional | `{ question }` → `{ answer, grounded, refused, sources }` |
| `POST /api/matches/:id/simulate` | **Admin** | Bowls 1 ball (or `over`, `pause`, `resume`, `reset`, custom outcome) |

---

## Local Setup

Requires **Node.js ≥ 22.5** (uses built-in `node:sqlite`).

```bash
cp .env.example .env
npm install
npm run build
npm start
```

Open `http://localhost:3000`.

### Environment Variables (`.env.example`)
See [.env.example](.env.example) for every variable (`PORT`, `JWT_SECRET`, `DB_PATH`, `ADMIN_*`, `SIMULATOR_*`, optional `REDIS_URL`, optional `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENAI_API_KEY`).

### Run Unit, Contract & 50-Client WS Load Tests
```bash
npm test
```

### Run Multi-Instance Scaled Stack (G1: 2 Apps + Redis + Nginx)
```bash
docker compose up --build
```
Open `http://localhost:8080`.

---

## Deployment

### Render (Single Full-Stack Live Link — Recommended for Grader)
1. Push this repo to GitHub.
2. In Render Dashboard → **New +** → **Blueprint** → select this repo ([render.yaml](render.yaml)).
3. Click **Apply** and wait ~2–4 minutes.
4. Submit the resulting `https://<service>.onrender.com` URL as your **Live link**.

### Vercel (Optional Frontend Mirror)
1. Import the same GitHub repo in Vercel ([vercel.json](vercel.json) is pre-configured).
2. Add Environment Variable: `VITE_API_BASE` = `https://<your-render-service>.onrender.com`
3. Deploy! The Vercel frontend will connect over HTTPS + `wss://` to your live Render backend.

---

## AI Usage Log

Built solo with AI coding assistance (Antigravity / Gemini) for scaffolding, TypeScript boilerplate, UI layout, and automated test generation. All architectural decisions, cricket scoring edge cases (legal-ball overs, wides/no-balls/byes/leg-byes, monotonic `seq` across demo cycles), race-free WebSocket replay buffering, JWT secret binding fixes, Windows `:memory:` path fixes, and Render `--include=dev` build fixes were reviewed, tested, and verified directly against the 17 automated tests and production smoke test.

- **Runtime AI:** Optional provider-agnostic integration (Gemini / Groq / OpenAI) for ball commentary, innings highlights, chat moderation, and grounded Q&A — paired with a deterministic grounded engine and numeric verification guardrail so live features never hallucinate or block even without external API keys.
