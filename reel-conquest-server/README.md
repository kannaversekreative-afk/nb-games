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

## Deploy (any host that runs a Docker container or Node 18+)
The server needs: one public HTTPS/WSS endpoint, a long-lived process (no serverless), WebSockets allowed.
Single region: US East. 1 shared vCPU / 512 MB handles roughly 8-12 simultaneous matches.

- **Render**: New → Web Service → this folder (Docker). Region: Ohio or Virginia (US East). Health check path `/health`.
  Render gives you `https://<name>.onrender.com`; the game URL is `wss://<name>.onrender.com`. Use a paid instance:
  free instances sleep and drop live matches.
- **Fly.io**: `fly launch --no-deploy` (internal port 8787, region `iad`), then `fly deploy`. Keep at least one machine
  running (`min_machines_running = 1`, `auto_stop_machines = false`) and only ONE machine: lobbies live in memory.
- **VPS**: `docker build -t reel-conquest-server . && docker run -d --restart=always -p 8787:8787 reel-conquest-server`,
  then put Caddy/nginx in front for TLS (the game is served over https, so browsers require `wss://`). Caddy:
  `game.example.com { reverse_proxy 127.0.0.1:8787 }`.

Run exactly one instance (no horizontal scaling; matches are in memory). Restarting ends running matches.

## Environment
| var | default | meaning |
|---|---|---|
| `PORT` | 8787 | listen port (hosts usually set this) |
| `HOST` | 0.0.0.0 | bind address |
| `ALLOWED_ORIGINS` | (any) | comma list, e.g. `https://nbaldwin098.github.io` — recommended in production |
| `LOBBY_SECS` | 45 | public lobby countdown; empty slots become bots when it ends |
| `MAX_MATCHES` | 12 | concurrent matches before new ones get "server full" |
| `MAX_CLIENTS` | 600 | connection cap |
| `REGION` | us-east | label shown in the game |

## Endpoints
- `GET /health` → `{"ok":true,"sim":"<version>",...}` (use for health checks)
- `GET /stats` → load numbers (tick time, CPU, memory, desyncs)
- WebSocket on the same port, any path.

## Keep the server and the game in sync
The server rejects clients whose simulation version differs (`sim` in `/health` must equal `sim` in the game's `js/config.js`).
The `game/` folder is a copy of the client's simulation files. Whenever the game's simulation changes, the game team
ships a new `game/` folder: redeploy the server with it at the same time as the client.

## Connecting the game
Once the server is live, send the `wss://` URL back. It gets baked into the client build (`js/config.js`, field `server`).
Until then the game shows "server not set up yet" and Solo/offline play works as before. Players can also paste a URL in
Settings → Game server (useful for testing a server before it is baked in).

## Tests
`npm test` (3 headless clients, private lobby, drop + rejoin, hash comparison) and `npm run loadtest`
(default 8 lobbies × 10 clients). Both expect a server on `ws://127.0.0.1:8787` (`SERVER=` to override).
For quick tests start the server with `LOBBY_SECS=20 ALLOW_SHORT=1`.
