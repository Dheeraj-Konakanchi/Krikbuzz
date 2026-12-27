# Krikbuzz Live

A live cricket match centre featuring ball-by-ball scores over WebSocket, over predictions with a leaderboard, moderated fan chat, AI commentary, and an "Ask the Match" feature that answers questions only using stored match data.

**Tech Stack:** MERN (MongoDB, Express 5, React 19, Node.js), Vite, Mongoose, and WebSockets (`ws`).

**Live Demo:** https://krikbuzz-live-e5tt.onrender.com/

## Features

- **Authentication & Authorization:** Secure signup and login using bcrypt and JWT, with separate fan and admin roles.
- **Live Cricket Updates:** Real-time ball-by-ball scores with gapless sequence numbers.
- **WebSocket Communication:** Instant score updates, automatic reconnection, and missed-ball replay.
- **Over Predictions:** Predict the runs scored in the next over and earn points based on accuracy.
- **Leaderboard:** Live ranking system based on prediction scores.
- **Fan Chat:** Real-time chat with rate limiting and content moderation.
- **AI Commentary:** Ball-by-ball commentary generated using AI services.
- **Ask the Match:** Ask questions about the match and receive answers based only on stored match data.
- **Innings Summaries:** AI-generated innings summaries with three key highlights.
- **Win Probability:** Match win-chance visualization and run graphs.
- **Push Notifications:** Wicket alerts through browser notifications.
- **Progressive Web App:** Offline scorecard support.
- **Voice Interaction:** Ask match-related questions using voice input and listen to answers.
- **Responsive UI:** Mobile-friendly layout with loading, empty, and error states, along with keyboard and screen-reader accessibility.

## Run It Locally

### Requirements

- Node.js 22 or newer
- npm
- MongoDB (can be downloaded and started automatically using the provided script)

MongoDB does not need to be installed separately. The `npm run db` command downloads and runs a local MongoDB instance (approximately 900 MB on the first run).

### Installation

```bash
npm install
```

### Start MongoDB

Open a terminal and run:

```bash
npm run db
```

MongoDB starts on port `27017`. Database files are stored in `.data/`.

### Start the Application

Open another terminal and run:

```bash
npm run dev
```

The API runs on port `4000`, and the React application runs on:

```text
http://localhost:5173
```

### Production Mode

To build and run the application in production mode:

```bash
npm run build
npm start
```

Open:

```text
http://localhost:4000
```

Application settings are described in `.env.example`.

For real AI-generated output, configure either `GROQ_API_KEY` or `GEMINI_API_KEY` in your `.env` file.

## Test Logins

| Role | Email | Password |
|---|---|---|
| Fan | `fan@krikbuzz.live` | `Fan@12345` |
| Admin | `admin@krikbuzz.live` | `Admin@12345` |

**Admin permissions:** An admin can start, pause, or manually step the match simulator. The demo match cannot be paused.

## API Documentation

Send the following header for endpoints that require authentication:

```http
Authorization: Bearer <token>
```

API errors follow this format:

```json
{
  "error": "...",
  "code": "..."
}
```

### Available Endpoints

| Endpoint | Authentication | Description |
|---|---|---|
| `GET /api/health` | None | Checks server health. |
| `POST /api/auth/signup` | None | Registers a new user using `{ email, password, name }`. |
| `POST /api/auth/login` | None | Authenticates a user and returns a JWT token. |
| `GET /api/matches` | None | Returns available matches. |
| `GET /api/matches/:id` | None | Returns the scorecard and the over open for predictions. |
| `GET /api/matches/:id/balls?since=<seq>` | None | Returns every ball after the given sequence number, in order. |
| `WS /ws?matchId=<id>&since=<seq>` | None | Sends missed balls first, followed by live ball updates. |
| `POST /api/matches/:id/predictions` | Fan | Submits a prediction using `{ innings, over, bucket }`. |
| `GET /api/matches/:id/predictions` | Fan | Returns personal predictions and the currently open over. |
| `GET /api/matches/:id/leaderboard` | None | Returns the live prediction leaderboard. |
| `POST /api/matches/:id/chat` | Fan | Sends a chat message using `{ text }`. |
| `GET /api/matches/:id/chat` | None | Returns the last 50 chat messages. |
| `POST /api/matches/:id/ask` | None | Answers match-related questions using `{ question }`. |
| `GET /api/matches/:id/summaries` | None | Returns innings summaries with three highlights. |
| `POST /api/matches/:id/simulate` | Admin | Starts, pauses, or manually advances the match simulator. |

### Important API Behaviour

**Predictions**
- Prediction buckets: `0-5`, `6-10`, and `11+`.
- Predictions are submitted for the next over, counted from 1.
- Predictions are locked when the first ball of the over is delivered.
- Duplicate predictions are prevented using a unique database index.
- Returns `409` if a prediction is locked or already submitted.
- Points: 10 for an exact prediction, 3 for a nearby prediction, and 0 otherwise.

**Fan Chat**
- Maximum of 5 messages within 10 seconds.
- Returns `429` when the rate limit is exceeded.
- Returns `422` when a message is identified as abusive.

**WebSocket**
- Uses sequence numbers to maintain the correct order of deliveries.
- Automatically replays missed balls after reconnection.
- Supports real-time updates across multiple server instances using Redis pub/sub.

**Match Simulator**

```json
{}
```

Starts the simulator.

```json
{
  "action": "pause"
}
```

Pauses the simulator.

```json
{
  "balls": 6
}
```

Delivers six balls at once.

## Feature Implementation Status

| Requirement | Status | Implementation |
|---|---|---|
| M1 Authentication & Roles | Done | bcrypt, 7-day JWT, role verification from the database on every request. |
| M2 Live Feed | Done | Gapless sequence numbers and scorecard calculation from stored balls. |
| M3 Real-time Updates | Done | WebSocket fan-out and gap-free replay after reconnection. |
| M4 Predictions | Done | Over locking, unique indexes, 10/3/0 scoring, and live leaderboard. |
| M5 Fan Chat | Done | Real-time messaging, rate limiting, word-list and LLM moderation. |
| M6 AI Features | Done | Ball-by-ball commentary and Ask the Match with refusal handling. |
| M7 Product Quality | Done | Responsive UI, loading/empty/error states, keyboard and screen-reader support. |
| G1 Multi-instance WebSocket Hub | Done | Redis pub/sub; tested using two server processes. |
| G2 Innings Summary | Done | Innings summaries with three highlights. |
| Win Probability & Run Graphs | Done | Match win-chance and scoring visualizations. |
| Wicket Push Alerts | Done | Browser push notifications, requiring HTTPS or localhost, login, and permission. |
| Offline PWA Scorecard | Done | Offline scorecard support. |
| Voice Ask the Match | Done | Browser speech recognition and spoken answers. |

## Known Limitations

- AI rewrites a ball's commentary only while someone is watching, helping stay within free AI quotas. Other balls use commentary generated from their own match data.
- Ball history for the endless demo match is retained for 6 hours.
- Browser voice recognition depends on browser support and permissions.

## Testing

Run the complete test suite:

```bash
npm test
```

This includes unit, contract, real-time, and two-instance tests using a real MongoDB instance.

### Load Testing

Run a 50-client load test against any running server:

```bash
npm run test:load -- https://your-app 50 30
```

### Offline Mode Testing

```bash
node server/scripts/offline-check.js
```

Tests offline functionality in headless Chrome or Edge.

### Bonus Feature Testing

```bash
node server/scripts/bonus-check.js
```

Tests wicket alerts and voice functionality. Refer to the script for additional notes.

## Running Two Server Instances with Redis

The application supports horizontal scaling using Redis pub/sub.

Start the complete setup using Docker Compose:

```bash
docker compose up --build
```

This starts:
- MongoDB
- Redis
- Two application server instances

The servers are available at:

```text
http://localhost:4001
http://localhost:4002
```

Open the demo match on both ports. The same ball updates, chat messages, and leaderboard data should appear on both instances.

Alternatively, start two servers manually using the same `MONGODB_URI`, `JWT_SECRET`, and `REDIS_URL`, but different `PORT` values.

The multi-instance test is available at:

```text
server/test/scale.test.js
```

It validates communication between two real server processes. It uses a small Redis-protocol stand-in or a real Redis instance when `TEST_REDIS_URL` is configured, as in CI.

## Deployment (Render + MongoDB Atlas)

### 1. MongoDB Atlas

1. Create a free M0 cluster.
2. Choose a nearby region such as Mumbai or Singapore.
3. Create a database user.
4. Configure network access.
5. Copy the MongoDB connection string.
6. Add the database name `krikbuzz` to the connection string.

Example:

```text
mongodb+srv://<username>:<password>@<cluster>.mongodb.net/krikbuzz?...
```

For production, restrict network access to trusted sources wherever possible.

### 2. Configure AI API Keys

Create an API key from either:

- Groq: https://console.groq.com
- Google AI Studio: https://aistudio.google.com

Add the required keys to your deployment environment variables.

### 3. Deploy Using Render

1. Open Render.
2. Select **New → Blueprint**.
3. Connect your GitHub repository.
4. Select the repository containing Krikbuzz Live.
5. Configure `MONGODB_URI` and the required AI API keys.
6. Deploy the application.

### 4. Verify Deployment

After deployment, check the health endpoint:

```text
https://krikbuzz-live-e5tt.onrender.com/api/health
```

Run the load test:

```bash
npm run test:load -- https://krikbuzz-live-e5tt.onrender.com 50 30
```

**Note:** The free Render plan may sleep when idle. The server requests its own public address every 10 minutes to help keep the service awake. An uptime monitor on `/api/health` can also be configured as an additional safeguard.

## Runtime AI Services

The application can use the following AI services at runtime:

| Service | Usage |
|---|---|
| Groq | AI commentary, chat moderation, question understanding, and innings summaries. |
| Gemini | AI commentary, chat moderation, question understanding, and innings summaries. |
| OpenRouter | Access to supported AI models for runtime AI features. |

The application is designed to use stored match data as the source of truth for the Ask the Match feature.

## Problems Identified and Fixed During Testing

Several issues were identified during development and testing, including:

- A moderation bypass involving the word `a$$hole`.
- An incorrect default import from `web-push` v4.
- A React effect issue caused by newer Chrome returning a promise from `scrollTo`.
- `HEAD` requests returning 404 on certain pages.

These issues were addressed to improve reliability and application behaviour.

---

**Krikbuzz Live** — Real-time cricket, predictions, fan engagement, and AI-powered match insights.
