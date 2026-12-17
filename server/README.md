# Kingdoms of the Desert — Authoritative Multiplayer Backend (Server 0.9.0)

Pure Node.js (v20+/v22+) WebSocket + HTTP authoritative game server for real-time 1v1 matches in **Kingdoms of the Desert**.

## Features
- **Zero External Dependencies**: Uses built-in `node:http`, `node:crypto`, and a custom RFC 6455 WebSocket server with ping/pong heartbeats and token-bucket rate limiting.
- **Server-Authoritative v0.9 Simulation**:
  - Owns match clock, 10 Hz combat/movement tick, 2.0s economy tick (`WHEAT_FARM` -> `WINDMILL` -> `BAKERY` chain), 41 building types, 11 unit types (including `BALLISTA`, `BATTERING_RAM`, `SIEGE_TOWER` with docking & stormer deployment), 20 weapons & L1–L5 tiers, 3 ammo types, supply priority/auto-supply/reservations, garrison defense & multi-arrow volleys, smooth gate transitions, fire ignition & spread, `WELL` firefighting, hospital healing (`HOSPITAL`), and victory/defeat evaluation.
  - Validates every v0.7, v0.8, and v0.9 player command (`PLACE_BUILDING`, `UPGRADE_BUILDING`, `TOGGLE_BUILDING`, `DEMOLISH_BUILDING`, `REPAIR_BUILDING`, `CANCEL_CONSTRUCTION`, `TOGGLE_GATE`, `GARRISON_BUILDING`, `UNGARRISON_BUILDING`, `FORGE_WEAPON`, `UPGRADE_WEAPON_TIER`, `EQUIP_UNIT`, `SET_AMMO_TYPE`, `SET_SUPPLY_PRIORITY`, `SET_AUTO_SUPPLY`, `RESERVE_WEAPON`, `RECRUIT_UNIT`, `MOVE_UNITS`, `ATTACK_TARGET`, `HOLD_UNITS`, `SET_FORMATION`, `SET_POLICY`, `SET_RATIONS`, `SURRENDER`), rejecting unauthorized actions, unaffordable requests, full storage/queues, and duplicate `cmdId` retries.
- **Rooms & Matchmaking**:
  - 6-character uppercase invite codes for Private Rooms (with expiration & 2-player max).
  - FIFO Quick Match queue.
  - Lobby settings (map preset, match duration, faction color, kingdom title, Ready toggle, host Start).
- **Disconnect Grace & Reconnect**:
  - Configurable `DISCONNECT_GRACE_MS` (default `45000` ms).
  - Notifies opponent immediately, preserves match state, restores full `MATCH_SNAPSHOT` on reconnect, or awards forfeit victory if grace expires.

## Running Locally

```bash
cd server
cp .env.example .env
# Edit .env and set SESSION_SECRET to a long random string
npm start
```

Server endpoints:
- WebSocket: `ws://127.0.0.1:8787` (use `ws://10.0.2.2:8787` from the Android Emulator)
- Health check: `GET http://127.0.0.1:8787/healthz` (and `/health` alias)

## Running Backend Tests

```bash
cd server
npm test
```

## DEPLOY (Cloud Run / Fly.io behind TLS `wss://`)

1. Build and deploy `server/Dockerfile`:
   - **Cloud Run**:
     ```bash
     gcloud run deploy kingdoms-mp --source ./server --port 8787 \
       --set-env-vars "NODE_ENV=production,SESSION_SECRET=<32+ char secret>,ALLOWED_ORIGINS=https://your-app.example"
     ```
   - **Fly.io**:
     ```bash
     fly launch --dockerfile server/Dockerfile --no-deploy
     fly secrets set NODE_ENV=production SESSION_SECRET=<32+ char secret> ALLOWED_ORIGINS=https://your-app.example
     fly deploy
     ```
2. Both platforms automatically terminate TLS and expose `wss://<your-service-host>`, forwarding WebSockets cleanly over port `8787` with `/healthz` readiness checks.
3. Configure `MULTIPLAYER_WS_URL=wss://<your-service-host>` in the Android Secrets panel / `.env`, or enter it in the **Multiplayer** screen.

