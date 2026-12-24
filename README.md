![Realmz.io — Floating Islands Adventure](documentation/readme/banner.png)

## Multiplayer development

The legacy WebSocket server/client have been replaced with a Colyseus-backed local development transport. On localhost, the game shell connects to `ws://127.0.0.1:2567`, joins `my_room`, and sends movement input to its authoritative room. Static assets and existing HTTP API requests are unchanged.

Run `npm install` and `npm start` from [`colyseus-server/`](./colyseus-server/), then open the game shell at `http://127.0.0.1:5500/`. The Colyseus SDK is loaded from that package's local `node_modules`; the browser Playground is at `http://localhost:2567`.

The browser bridge sends map collision data as soon as the map is ready, forwards attacks and upgrade choices, and builds the in-game leaderboard from active room players. The room equips the selected weapon, spawns PvE slimes, awards XP for kills, and offers stat upgrades and weapon evolutions at the existing level milestones.

For a free online test, connect this repository to Render using the included `render.yaml`. Render supports [secure WebSockets](https://render.com/docs/websocket), but its [free service sleeps](https://render.com/docs/free) after 15 minutes without traffic and can take about a minute to wake. For an always-on service, Render currently lists a 512 MB plan at [$7/month](https://render.com/pricing); Colyseus Cloud currently shows $18/month for 1 vCPU and 1 GB. After deployment, set `realmzConfiguredColyseusEndpoint` in `index.html` to the host's `wss://` address. The server runs as one process, and player progress is currently room-memory-only, so it resets when the server restarts.
