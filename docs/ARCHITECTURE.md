# Architecture Overview — Holiday Cup '84

## System Topology

Holiday Cup runs as a **single compiled Rust binary** serving both the static React/Phaser SPA bundle and the real-time WebSocket game hub (`/ws`).

```text
Browser Clients (up to 12 Players + Spectators)
        │  HTTPS / WSS
        ▼
┌───────────────────────────────────────────┐
│  Fly.io Edge Proxy (TLS + WebSockets)     │
└────────────────────┬──────────────────────┘
                     ▼
┌───────────────────────────────────────────┐
│  Rust Axum Server (PORT=8080)             │
│  ├─ Static SPA (client/dist)              │
│  ├─ GET /api/health                       │
│  ├─ GET /ws (WebSocket upgrade)           │
│  ├─ 80ms Ticker (timers & Racing sync)    │
│  └─ RoomManager (in-memory session rooms) │
│     ├─ GolfMatch (deterministic 3D sim)   │
│     ├─ BowlingMatch (10-frame pin sim)    │
│     ├─ RacingMatch (8-car live sprint)    │
│     └─ PokerMatch (per-viewer filtered)   │
└───────────────────────────────────────────┘
```

## Key Design Decisions

### 1. Performance Caps & Spectate Mode
- Rooms cap active players at **12** globally and **8** for **Pole Position GP** to keep network payloads tiny and frame rates locked at 60 FPS on corporate laptops.
- Anyone joining past the player cap or mid-game enters automatically as a **Spectator** (read-only WebSocket receiver). Spectators can switch chase cameras live during Racing and railbird Texas Hold'em without seeing private cards.

### 2. Server Authority & Determinism
- **Golf (`server/src/games/golf.rs`):** Courses and 3D hill terrain (`terrain_height`) are generated deterministically from a room/hole seed. The server simulates the entire 3D ball trajectory (wind drift, hill elevation, bounce/roll slope gravity, bunkers, water, trees, hole-in-one) and broadcasts sampled trajectory points so all 12 players and spectators animate the exact same shot.
- **Bowling (`server/src/games/bowling.rs`):** The server simulates oiled-to-dry lane hook, gutters, ball-pin impacts, and tumbling pin-to-pin chain reactions, plus official 10-frame scoring (`0–300`).
- **Racing (`server/src/games/racing.rs`):** The server generates the deterministic circuit (curves, hills, turbo pads, oil slicks, barriers, traffic) and aggregates bounded racer telemetry at ~12.5 Hz (`80ms` tick) for smooth client-side interpolation.
- **Texas Hold'em (`server/src/games/poker.rs`):** The server owns the shuffled deck, chip stacks, blinds, side pots, and 7-card hand evaluation. `Room::broadcast_state` generates a **per-recipient snapshot** (`snapshot_for(viewer_id)`) so private hole cards are never serialized to other clients or spectators prior to Showdown.

### 3. Unified 16:9 Phaser Arcade Viewport
- All four Phaser 3 scenes (`GolfScene`, `BowlingScene`, `RacingScene`, `PokerScene`) render at a fixed internal resolution of **`1280×720`** using `Phaser.Scale.FIT` inside a centered `.arcade-viewport-frame` (`max-width: 1440px`, 16:9).
- React handles all chrome, lobbies, customizer controls, scoreboards, and Poker betting docks around the Phaser canvas.

### 4. Graceful WebSocket Shutdown
- `server/src/main.rs` wires a `tokio::sync::watch` shutdown signal into `SIGINT`/`SIGTERM`, the background tick loop, and every active WebSocket send/receive task. Stopping the server sends clean WebSocket Close frames and frees the listening port immediately even when browser tabs remain open.

### 5. Scaling Path on Fly.io
- A single 512 MB shared VM comfortably hosts dozens of concurrent 12-player rooms.
- When scaling horizontally to multiple Fly machines in the future, route WebSocket upgrades by `room_code` using Fly's `fly-replay` response header so all members of a room land on the same machine, and back company/Cup persistence with SQLite on a Fly Volume or Managed Postgres.
