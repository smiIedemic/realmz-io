# Local Colyseus server

This server was created with the [Colyseus server generator](https://docs.colyseus.io/getting-started/server). It exposes `my_room`, synchronizes player positions and facing, applies server-side gravity and map collisions, and runs a basic PvE progression loop. Green slimes spawn near the safe start area; aimed attacks damage them, kills award XP, and level milestones offer the existing stat upgrades and weapon evolutions. The browser sends the static collision grid as a compact bitset (rather than a large tile array); each room caches it once, rejects different layouts from later clients, and only spawns players where their body clears the tiles. The shell's in-game leaderboard lists active room members.

## Run locally

```powershell
npm install
npm start
```

The server listens on `http://localhost:2567`. Open that URL to use the development Playground. Serve the repository root at `http://127.0.0.1:5500/` (for example with VS Code Live Server); the game shell automatically connects to the local `my_room` endpoint. Install this package first so the browser SDK file under `node_modules` is available.

## Host the server continuously

The local server only runs while its process is running. For a server players can reach when your PC is off, deploy `colyseus-server/` as a persistent Node.js web service (for example, Colyseus Cloud or an always-on VPS). The host must support WebSocket upgrades and keep the service awake; sleeping/free web services can disconnect players.

Set the runtime to Node.js 22 or newer and use:

```text
Build command: npm ci && npm run build
Start command: npm run start:prod
```

The server listens on the host-provided `PORT` (2567 locally). Set `NODE_ENV=production`; the Playground and monitor routes are disabled in production. Configure the provider's health check to `GET /healthz`, and use its WebSocket-enabled public endpoint.

### Container deployment

The included Dockerfile can be built from `colyseus-server/`:

```powershell
docker build -t realmz-colyseus .
docker run -d --name realmz-colyseus --restart unless-stopped -p 2567:2567 -e NODE_ENV=production -e ROOM_MAX_CLIENTS=4 realmz-colyseus
```

For a cloud host, deploy this image as a persistent WebSocket-capable service and let the platform provide `PORT` and TLS. For a VPS, put a TLS reverse proxy in front of the container and point the browser at its `wss://` hostname. `--restart unless-stopped` restarts the container after a host reboot if Docker itself is enabled at startup; it does not replace hosting on an always-on machine.

`ROOM_MAX_CLIENTS` controls the capacity of each room (integer 1–100, default 4). This is per room, not a global concurrent-user limit; increasing it does not automatically provide multi-process room scaling.

For a deployed game page, set `realmzConfiguredColyseusEndpoint` in `index.html` to the server's secure WebSocket URL, for example `wss://your-service.example.com`. Do not use `localhost` or `127.0.0.1` for a public game: those addresses point to each player's own computer. Leave it empty for local development. The browser uses the pinned Colyseus SDK browser build from jsDelivr for a configured non-local endpoint, so the deployed site needs outbound access to that CDN.

Keep TLS enabled (`wss://`) for an HTTPS game page. Do not expose the development Playground or monitor publicly. Player progression currently lives only in the room's memory and is lost when that room/server shuts down; persistent accounts and saved progress need a database and authenticated player identity. Before launch, also review room capacity, provider scaling, origin restrictions, and production abuse/rate-limit protections. Movement is server-driven; the room does not accept client-supplied position updates.

## Structure

- `src/index.ts`: server entry point
- `src/app.config.ts`: room registration and development tools
- `src/rooms/MyRoom.ts`: authoritative movement, collisions, PvE combat, and XP rewards
- `src/rooms/progression.ts`: weapon evolution trees and level-up upgrade choices
- `src/rooms/schema/MyRoomState.ts`: synchronized player state
- `test/MyRoom.test.ts`: connects a client and verifies state synchronization

## Scripts

- `npm start`: run the server in watch mode
- `npm run start:prod`: run the built production server (after `npm run build`)
- `docker build -t realmz-colyseus .`: build the production container image
- `npm test`: run the room synchronization test
- `npm run build`: compile the server
