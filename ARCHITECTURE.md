# Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React app] --- SW[Service worker]
  end
  subgraph Node["Node.js service"]
    REST[Express API] --> ENG
    HUB[WebSocket hub] --- ENG
    SIM[Simulator] --> ENG[Match engine]
    ENG --> COM[Commentary and summaries]
    REST --> MOD[Moderation and Ask]
  end
  UI -- "HTTP + Bearer token" --> REST
  UI <-- "/ws?matchId&since" --> HUB
  ENG -- "1. store ball" --> DB[(MongoDB)]
  ENG -- "2. broadcast" --> HUB
  HUB <-- "pub/sub" --> R[(Redis)] <--> OTHER[Other instances]
  REST --> DB
  COM --> LLM[Groq / Gemini / OpenRouter]
  MOD --> LLM
  ENG -- wickets --> PUSH[Web Push] --> SW
```

## The central idea

A match is an append-only list of deliveries, numbered `seq` = 1, 2, 3... The scorecard is never stored. It is
`balls.reduce(applyBall)`, and `shared/scorecard.js` runs unchanged on the server and in the browser. That gives:

- one place where cricket rules live, tested on 500 simulated games;
- a restart that rebuilds the exact state from MongoDB and carries on with the same over;
- a reconnect that only needs the missing balls.

## One ball, start to finish

1. `simulator.js` picks the outcome. It is pure: no clock, no database.
2. `matchEngine.js` locks predictions for that ball's over, then **stores** the ball. The unique index on `(matchId, seq)` rejects duplicates.
3. It applies the ball in memory, serialises it **once**, and sends that string to every socket.
4. Only then come the slow jobs, none of which the next ball waits for: scoring predictions, push alerts, AI.

Balls are timed from the start of the previous one (2.5 s), so a slow write does not stretch the gap beyond the required 3 s.

## Data model

| Collection | Key fields | Indexes |
|---|---|---|
| `users` | email, name, passwordHash, role | unique email |
| `matches` | _id (`demo`), teams, loops, running | |
| `balls` | matchId, seq, game, innings, over, ball, batters, bowler, runs, extras, wicket, commentary | unique (matchId, seq); (matchId, game, seq) |
| `predictions` | matchId, userId, game, innings, over, bucket, status, points | unique (matchId, userId, game, innings, over) |
| `chatmessages` | matchId, userId, text | (matchId, createdAt); deleted after 30 days |
| `summaries` | matchId, game, innings, summary, highlights | unique (matchId, game, innings) |
| `pushsubscriptions` | endpoint, matchId, expiresAt | unique endpoint; expires by itself |
| `chatallowances` | hits (times of recent messages) | expires by itself |
| `leases` | owner, expiresAt | which instance is bowling |

`game` counts the repeats of a looping match. `seq` never resets, so a client's position stays valid when a new game begins.

## Two or more instances (G1)

Every instance keeps the full scorecard and serves its own sockets. A lease in MongoDB picks the one that bowls.

- **Balls:** the bowling instance stores a ball, sends it to its own fans and publishes it on one Redis channel. The others apply it and pass it on.
- **Redis pub/sub can drop messages, so it is never the record.** Each instance checks `seq`. If one is missing, it reads the gap from MongoDB.
  If Redis is down, instances read new balls from MongoDB every 400 ms, still inside the 1 second target.
- **Also shared through Redis:** chat, settled overs, AI lines, summaries and viewer counts.
- **Rules that must hold everywhere are in MongoDB, not in memory:** one prediction per over (unique index) and 5 chat messages per 10 seconds
  (one atomic update).
- A fan can lose one instance and resume on the other with the same `since`. If the bowling instance dies, another takes over in about 10 seconds.

## Questions worth asking

### How does a reconnecting fan get missed balls?

The client reconnects to `/ws?matchId=demo&since=<last seq>`. `Hub.replay` keeps a cursor per socket:

1. Send balls after the cursor in pages of 200, from memory (last 3,000) or MongoDB, moving the cursor along.
2. When the cursor reaches the newest `seq`, mark the socket live **in the same synchronous step** as that check.

Broadcasts skip sockets that are not live. A ball bowled during the replay is simply found by the next pass, so it cannot be lost,
repeated or sent out of order. The browser checks too: if a `seq` skips ahead, it reconnects from the last ball it has.
`realtime.test.js` proves it with 25 random disconnections at 40 times normal speed.

### How is the AI stopped from inventing stats?

- **Ask the match: the model never writes the answer.** It may only choose one of about 20 queries and a player from the squad list.
  Its reply is validated against those lists, then ordinary code computes the sentence from the scorecard. Common questions are understood
  without AI, but only when every word is recognised; otherwise the model decides, and `none` or anything invalid becomes a refusal.
- **Commentary and summaries: checked after writing.** The model sees only that ball's (or innings') facts. `grounding.js` drops text
  containing any number, digit or word, that is not in those facts; commentary claiming a wicket or boundary that did not happen is dropped too.
  The line built from data then stays. The remaining risk is a wrong adjective, not a wrong number.
- User text is passed as a JSON value and labelled untrusted. A successful prompt injection could at most pick a different read-only query.

### What breaks first at 100,000 fans?

1. **Chat.** Each message goes to every fan, so traffic grows with fans × messages. At 100,000 fans, 20 messages a second is two million sends a second.
   Fix: batch chat every 250–500 ms and split fans into rooms.
2. **Fan-out from one process.** A ball is about 600 bytes, so 100,000 copies are 60 MB every 2.5 s (around 190 Mbit/s), plus memory for each
   socket and a send loop that blocks the event loop. Fix: more instances. The Redis fan-out above already does this; around 10,000
   sockets each is a sensible first target to load-test.
3. **Reconnect storms.** A restart brings everyone back at once. Clients already back off with jitter, and replays come from memory. Next: serve replay
   pages from a CDN, since a range of stored balls hardly changes.
4. **Leaderboard.** It is an aggregation after each over. Fix: running totals per fan, or a Redis sorted set.

MongoDB writes do not break first: a match is one small insert every 2.5 seconds, however many fans watch.

## Trade-offs

| Choice | Why | Cost |
|---|---|---|
| One Node service for API, sockets and web app | One URL, no cross-origin setup, simple to host | Sockets and the API scale together, not separately |
| `ws`, not Socket.IO | The contract asks for plain JSON WebSockets | Heartbeat and reconnect are written here |
| Store the ball, then broadcast | A fan never sees a ball that a replay would not have | Adds one database round trip (milliseconds) |
| Lease in MongoDB | During a deploy two instances overlap; only one may bowl. The other follows | Up to 10 s without balls if the bowling instance crashes |
| Commentary in two steps | The feed never waits for a model | The AI line appears a few seconds after the ball |
| AI commentary only while someone watches | A nonstop match bowls about 34,000 balls a day, far beyond free quotas | Balls nobody watched keep the plain line |
| Moderation allows a message when the LLM is down | Chat keeps working, and the word list still applies | Subtle abuse can pass during an outage |
| Token in `localStorage` | Simple Bearer auth as the contract asks, no CSRF | Readable by injected scripts; reduced by a strict CSP and React's escaping |
| Demo balls kept for 6 hours | Fits the free 512 MB database | Older positions restart from a full snapshot |

## Security

bcrypt hashes; the same reply and timing for an unknown email and a wrong password; login and signup limits; roles taken from the database on
each request; every input validated by zod, which also blocks query-operator injection; helmet with a strict CSP; 16 KB bodies and 4 KB socket
messages; push endpoints limited to real push services, so the server cannot be made to call internal addresses.
