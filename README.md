# Krikbuzz Live

A live cricket match centre: ball-by-ball scores over WebSocket, over predictions with a leaderboard, moderated
fan chat, AI commentary, and an "Ask the match" that answers only from stored data.

**Stack (MERN):** MongoDB (Mongoose), Express 5, React 19 (Vite), Node.js, with `ws` for WebSockets. One service serves everything.

Live link: _add after deploying_

## Run it

Needs Node 22 or newer. MongoDB does not have to be installed: `npm run db` downloads and runs one (about 900 MB, first time only).

```bash
npm install
npm run db        # terminal 1: MongoDB on port 27017, data kept in .data/
npm run dev       # terminal 2: API on 4000, web app on http://localhost:5173
```

To run it as in production: `npm run build && npm start`, then open http://localhost:4000.
Settings are described in [.env.example](.env.example). For real AI output, put a `GROQ_API_KEY` or `GEMINI_API_KEY` in `.env`.

## Test logins

| Role | Email | Password |
|---|---|---|
| Fan | `fan@krikbuzz.live` | `Fan@12345` |
| Admin | `admin@krikbuzz.live` | `Admin@12345` |

An admin can only start, pause or step the simulator. The demo match cannot be paused.

## API

Send `Authorization: Bearer <token>` where a login is needed. Errors are `{ "error": "...", "code": "..." }`.

| Endpoint | Login | Notes |
|---|---|---|
| `GET /api/health` | | `{ "status": "ok" }` |
| `POST /api/auth/signup` | | `{ email, password, name }` → `{ token, user }` |
| `POST /api/auth/login` | | `{ email, password }` → `{ token, user }` |
| `GET /api/matches` | | `{ matches: [...] }` |
| `GET /api/matches/:id` | | Scorecard and the over open for predictions |
| `GET /api/matches/:id/balls?since=<seq>` | | `{ balls: [...] }`, every ball after `seq`, in order |
| `WS /ws?matchId=<id>&since=<seq>` | | Missed balls first, then live. Each is `{ "type": "ball", "seq": n, ... }` |
| `POST /api/matches/:id/predictions` | fan | `{ over, bucket }`, bucket `0-5`, `6-10`, `11-15` or `16+`. `409` if locked or repeated |
| `GET /api/matches/:id/predictions` | fan | Your predictions and the open over |
| `GET /api/matches/:id/leaderboard` | | |
| `POST /api/matches/:id/chat` | fan | `{ text }`. `429` after 5 in 10 s, `422` if abusive |
| `GET /api/matches/:id/chat` | | Last 50 messages |
| `POST /api/matches/:id/ask` | | `{ question }` → `{ answer, answerable }` |
| `GET /api/matches/:id/summaries` | | Innings summaries with 3 highlights |
| `POST /api/matches/:id/simulate` | admin | `{}` starts; `{ "action": "pause" }`; `{ "balls": 6 }` bowls at once |

## Feature status

| Requirement | Status |
|---|---|
| M1 Auth and roles | Done. bcrypt, 7-day JWT, role read from the database on every request |
| M2 Live feed | Done. Gapless `seq`, scorecard folded from stored balls |
| M3 Realtime | Done. Fan-out and gap-free replay on reconnect |
| M4 Predictions | Done. Locked at the first ball, unique index stops doubles, 10/3/0 points, live leaderboard |
| M5 Fan chat | Done. Realtime, 5 per 10 s, word list plus LLM moderation |
| M6 AI | Done. A line for every ball, and Ask the match with refusals |
| M7 Product quality | Done. Mobile layout, loading/empty/error states, keyboard and screen-reader support |
| Innings summary with 3 highlights | Done |
| Win chance and run graphs | Done |
| Bonus: wicket push alerts | Built. Needs HTTPS (or localhost) and permission; subscriptions last 6 hours |
| Bonus: offline PWA scorecard | Done |
| Bonus: voice Ask the match | Built. Uses the browser's speech recognition (Chrome, Edge, Safari) |

**Known limits.** AI rewrites a ball's commentary only while someone is watching, to stay inside free AI quotas; other balls keep
the line built from their own data. Ball history of the endless demo is kept for 6 hours. Chat and rate limits assume one server
instance (see ARCHITECTURE.md).

## Tests

```bash
npm test                                      # unit, contract and realtime tests on a real MongoDB
npm run test:load -- https://your-app 50 30   # the 50-client test against any running server
node server/scripts/offline-check.js          # offline mode in headless Chrome or Edge
```

## Deploy (Render + MongoDB Atlas)

1. **Atlas:** create a free M0 cluster (Mumbai or Singapore), add a database user, allow access from `0.0.0.0/0`, copy the connection
   string and add the database name: `...mongodb.net/krikbuzz?...`.
2. **AI key:** create one at console.groq.com or aistudio.google.com.
3. **Render:** New → Blueprint → pick this repository. Fill in `MONGODB_URI` and the AI key(s).
4. Check it with `npm run test:load -- https://<your-app>.onrender.com`.

The free Render plan sleeps when idle. The server requests its own public address every 10 minutes to stay awake; add an uptime monitor on
`/api/health` as a second safeguard.

## AI usage log

| Tool | Used for |
|---|---|
| Claude Code (Claude Opus 5.6) | Wrote the first version of the server, web app, tests and these documents from the problem statement |
| Groq / Gemini / OpenRouter (at runtime) | Commentary lines, chat moderation, understanding questions, innings summaries |

Problems found by testing and then fixed: `a$$hole` passed the word list; `web-push` v4 has no default export; newer Chrome returns
a promise from `scrollTo`, which broke a React effect after navigation; `HEAD` requests to pages returned 404.
