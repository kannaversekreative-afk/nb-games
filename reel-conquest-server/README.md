# Reel Conquest game server

Online lobbies for Reel Conquest. Node + `ws`, one process, no database, no accounts.

How it works: deterministic lockstep (same idea as OpenFront). The server owns lobbies and the 10 ticks/s clock,
validates every player intent (ownership, costs, phase) against its own copy of the simulation, and broadcasts
one batch of intents per tick. Every client runs the identical simulation from the match seed (bots included),
sends a state hash every 50 ticks, and the server compares it to its own. Reconnecting players get the intent
log and fast-forward to the live tick.

## Run locally
```
npm ci
npm start                 # listens on PORT (default 8787)
curl localhost:8787/health
```
Open the game with `?server=ws://localhost:8787` to point it at a local server.

## Deploy on Render (US East)
1. Put this folder at the root of a Git repo (it contains `render.yaml`, `Dockerfile`, `game/`).
2. Render → New → Blueprint → pick the repo. The Blueprint creates ONE Docker web service in Virginia (US East),
   health check `/health`, `maxShutdownDelaySeconds: 300`, `MAX_MATCHES=12`, `ALLOWED_ORIGINS=https://nbaldwin098.github.io`
   and a generated `ADMIN_TOKEN` (dashboard → Environment). Use a paid plan: free instances sleep and drop matches.
3. The public URL is `https://<name>.onrender.com`; the game address is `wss://<name>.onrender.com` (same host, `wss://`).
4. Check `curl https://<name>.onrender.com/health` → `{"ok":true,"sim":"<version>",...}`.
5. Send that `wss://` address back to the game team; it is baked into the client (`js/config.js`, field `server`).

Other hosts: Fly.io (`fly launch --no-deploy`, internal port 8787, region `iad`, `auto_stop_machines = false`, one machine only)
or a VPS (`docker build -t reel-conquest-server . && docker run -d --restart=always -p 8787:8787 reel-conquest-server`
behind Caddy/nginx for TLS: `game.example.com { reverse_proxy 127.0.0.1:8787 }`). Browsers on https need `wss://`.

Run exactly ONE instance. Lobbies and matches are in memory. A 1-CPU / 2 GB instance handles ~8-12 simultaneous matches
(load test: 8 matches x 10 players used about half of a full core and ~380 MB, so use a 1-CPU plan, not 0.5 CPU, for MAX_MATCHES=12).

## Environment
| var | default | meaning |
|---|---|---|
| `PORT` | 8787 | listen port (Render sets it) |
| `HOST` | 0.0.0.0 | bind address |
| `ALLOWED_ORIGINS` | (any) | comma list, e.g. `https://nbaldwin098.github.io`. Set it in production |
| `MAX_MATCHES` | 12 | concurrent matches before new ones get "server full" |
| `MAX_CLIENTS` | 600 | connection cap |
| `LOBBY_SECS` | 45 | public lobby countdown; empty slots become bots when it ends |
| `REGION` | us-east | label shown in the game |
| `ADMIN_TOKEN` | (none) | enables `/stats` and `/admin/*`. Send as `X-Admin-Token: <token>` or `Authorization: Bearer <token>` |
| `STATS_PUBLIC` | 0 | `1` = `/stats` readable without a token (tests, private networks) |
| `DRAIN_TIMEOUT` | 1800 | seconds a `POST /admin/drain` waits for live matches before ending them |
| `SIGTERM_DRAIN_TIMEOUT` | 280 | same, but when the drain was started by SIGTERM. Keep it below the host's shutdown delay (Render max 300) |
| `SIM_VERSION` | (none) | optional sanity check: exit if the bundled `game/` has a different version |
| `PREV_SIM_VERSION` | (none) | optional sanity check for `game_prev/` (see "Previous version") |

## Endpoints
- `GET /health` (public) → `{ok, sim, prevSim, proto, region, draining, clients, lobbies, matches, uptime}`
- `GET /stats` (token or `STATS_PUBLIC=1`) → see schema below. 403 if neither is configured, 401 on a bad token.
- `POST /admin/drain` (token) → start drain mode. `POST /admin/undrain` (token) cancels an admin-started drain.
- WebSocket on the same port, any path.

### Drain mode
Draining = stop taking new work, let running matches finish, then exit with code 0.
- Starts on `SIGTERM` (what Render sends on every deploy/restart) or `POST /admin/drain`.
- While draining: no lobbies are created or joinable (clients get "The server is updating. Try again shortly." and an empty
  lobby list; their lobby/start buttons show "server updating"), `/health` shows `"draining":true`. Players already in a match keep
  playing and can reconnect. When the last match ends (15 s after a winner is decided) the process exits 0.
- Deadline: after `DRAIN_TIMEOUT` (admin) or `SIGTERM_DRAIN_TIMEOUT` (SIGTERM) seconds, remaining matches are ended: every client gets
  `end` with reason `update` ("This match was ended by a server update") and the process exits 0. Nothing is snapshotted.
- A second SIGTERM, or SIGINT, ends everything immediately.
- Render caps `maxShutdownDelaySeconds` at 300, and matches last 6 to 30 minutes. A plain deploy therefore cuts long matches
  (players see the update message). For a clean rollout drain first, see below.

### Rollout (no match is cut)
1. Check the new build locally (`npm test`).
2. `curl -X POST -H "X-Admin-Token: $TOKEN" https://<host>/admin/drain` on the OLD server (up to `DRAIN_TIMEOUT`, default 30 min).
   Players already playing finish; new players see "server updating, try again shortly".
3. Poll `GET /stats` until `matches` is empty (or `totals.matchesActive` is 0). The process then exits by itself and Render restarts it,
   so you may simply let the restart bring up the new build: set the new image/commit first (manual deploy) and the old instance drains
   within Render's 300 s delay. If matches may still be running at that point, wait for step 3 before deploying.
4. Deploy the new server build (it keeps the previous simulation, see below), check `/health`, then publish the new client.

### Previous version (changeover)
A match must run on the exact simulation its players' browsers run. The server can host two versions at once:
- `game/` = current simulation, `game_prev/` = previous one (optional). Each version has its own lobbies and matches; players are only
  matched with players on the same version; old-version players can start, play and finish matches normally.
- Clients on the previous version get `outdated: true` in the welcome message and the game shows "New version available • reload after
  this match" (with a Reload button between matches). Any other version is refused with "Reload the page to update".
- To roll forward: copy the new simulation files from the game repo (`KEEP_PREV=1 node tools/sync.js`, or `npm run sync:keep-prev`, in the game
  repo's server folder). That moves the old `game/` to `game_prev/` and installs the new one. Deploy server first, then the client.
  Remove `game_prev/` (delete the folder) once nobody is on the old version (watch `/stats` → `matches[].version`).
- `/health` and `/stats` show `sim` (current) and the previous version; the client's `js/config.js` must carry the current one.

### /stats schema
```
{ ok, time (ISO), uptimeSec, draining, drain: null | {reason:'admin'|'SIGTERM', sinceSec, deadlineInSec, matchesLeft},
  region, proto, sim:{current, previous}, limits:{maxMatches, maxClients},
  matches: [{ id, version, label, private, humans, connected, clients, bots, tick, over, ageSec,
              avgTickMs, p95TickMs, maxTickMs,                 // lifetime of the match
              last60sTickMs:{n, avg, p95, max},                // last 60 s only: spot a heavy match now
              desyncs }],
  totals: { connections, connectionsTotal, lobbies, matchesActive, matchesPlayed, desyncs, resyncs, rejoins, intents,
            rejectedIntents, versionRejects, forcedEnds, drainRefusals },
  process: { cpuPct (last 5 s), cpuPct60s, cpuUserMs, cpuSystemMs, rssMB, heapUsedMB, node,
             eventLoopLagMs:{mean, p99, max} } }              // lag over the last minute, timer resolution removed
```
Healthy numbers: `avgTickMs` ~2-5 ms per match, `eventLoopLagMs.p99` well under 50 ms, `desyncs` 0.
A match whose `last60sTickMs.p95` is far above the others is the heavy one.

## Keep the server and the game in sync
`/health.sim` must equal `sim` in the game's `js/config.js` (or be the previous version while `game_prev/` is present).
The `game/` folder is a copy of the client's simulation files; the game team ships a new `game/` folder with each simulation change.

## Connecting the game
Once the server is live, send the `wss://` URL back. It gets baked into the client build (`js/config.js`, field `server`).
Until then the game shows "server not set up yet" and Solo/offline play works as before. Players can also paste a URL in
Settings → Game server (useful for testing a server before it is baked in).

## Tests (all spawn or expect a server on `ws://127.0.0.1:8787`, `SERVER=` to override)
- `npm test`: 3 headless clients, private lobby, drop + rejoin, hash comparison
- `npm run loadtest`: 8 lobbies x 10 clients (set `ADMIN_TOKEN` to match the server, or run it with `STATS_PUBLIC=1`)
- `node test/drain.js`: graceful drain, forced drain (timeout), SIGTERM, idle SIGTERM (starts its own servers)
- `node test/mixed.js`: previous + current sim versions at once (starts its own server)
For quick tests start the server with `LOBBY_SECS=20 ALLOW_SHORT=1`.
