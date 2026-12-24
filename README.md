![Realmz.io — Floating Islands Adventure](documentation/readme/banner.png)

## Multiplayer development

The legacy WebSocket server/client have been replaced with a Colyseus-backed local development transport. On localhost, the game shell connects to `ws://127.0.0.1:2567`, joins `my_room`, and sends movement input to its authoritative room. Static assets and existing HTTP API requests are unchanged.

Run `npm install` and `npm start` from [`colyseus-server/`](./colyseus-server/), then open the game shell at `http://127.0.0.1:5500/`. The Colyseus SDK is loaded from that package's local `node_modules`; the browser Playground is at `http://localhost:2567`.

The browser bridge sends map collision data as soon as the map is ready, forwards attacks and upgrade choices, and builds the in-game leaderboard from active room players. The room equips the selected weapon, spawns PvE slimes, awards XP for kills, and offers stat upgrades and weapon evolutions at the existing level milestones.

For an always-on server, connect this GitHub repository to Colyseus Cloud with the root directory set to `colyseus-server`. After deployment, set `realmzConfiguredColyseusEndpoint` in `index.html` to the Cloud `wss://` address. The server needs Node.js 22 or newer and should start as a single process for now. Cloud's guide expects an `ecosystem.config.js` file; this project uses `ecosystem.config.cjs` because its package is ESM, so confirm Cloud accepts that filename before deploying. See [`colyseus-server/README.md`](./colyseus-server/README.md#host-the-server-continuously) for details. Player progress is currently room-memory-only and is not saved across server restarts.
