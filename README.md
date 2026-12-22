# Holiday Cup '84 — Corporate Retro Arcade

A clean-room 80s retro-arcade team-building & morale web app built with **Rust (Axum + Tokio + WebSockets)**, **React + TypeScript**, and **Phaser 3**, packaged as a single lightweight container ready for **Fly.io**.

Designed for crisp, low-latency multiplayer sessions—up to **12 active players per room** (**8 for Racing**) plus unlimited **live Spectators**, shareable room links, switchable seasonal/corporate themes, and a live **Session Cup Leaderboard**.

---

## Playable Arcade Cabinets

### 1. Neon Links Golf (Closest-to-the-Pin • 3, 6, or 9 Holes)
- **Format:** Round-robin turns where all players and spectators watch every shot live, with a full scoreboard displayed at the end of every shot.
- **Visuals & Physics:** 3D behind-the-golfer horizon view with directional-lit rolling hills, 4 deterministic 80s parallax backdrops (*Alpine Peaks*, *Sunset Canyon*, *Palm Coast*, *Neon Skyline*), live Wind Compass & drifting wind streaks, and a sideways 3D-shaded golfer with a realistic profile swing.
- **Controls:** Two separate timing meters — **Strength to Pin** → **Aim to Pin** (`Space` or Click to lock, `P` to peek at the green).

### 2. Turbo Bowl 1984 (Classic 10 Frames)
- **Format:** Official 10-frame bowling rules (`0–300`, strike/spare bonuses, 3-ball 10th frame) in round-robin order with a classic 10-frame CRT scoreboard. The host can choose bumpers (on by default) or open gutters in the lobby.
- **Visuals & Physics:** Elevated wide-perspective neon cosmic alley with maple lane sheen, 3D shaded pins & bowling ball, deterministic ball-pin physics where pins pass on their momentum, and a top-right 10-pin rack diagram. Strikes take a pocket hit at the right speed: start wide and hook back beside the head pin.
- **Controls:** 3-step timing challenge — **Lane Position sweep** → **Strength** → **Spin / Hook** (`Space` or Click to lock each step).

### 3. Pole Position GP (2-Lap Sprint • Max 8 Racers + Spectate)
- **Format:** Simultaneous real-time 2-lap Grand Prix with `3… 2… 1… GO!` starting grid, live position chips, and checkered-flag podium Cup points. CPU rivals fill the grid up to 6 cars; they take finishing places but never Cup points. Spectators can click any racer chip to ride along on that car's chase camera.
- **Visuals & Physics:** Pseudo-3D segment-rasterized highway with sweeping curves, hill-shaded elevation crests, **Turbo Speed-Up Pads**, oil slicks, hazard barriers, traffic pace cars, and live coworker rival cars. Tight corners need braking, cars bump, and tucking in behind a rival builds a slipstream.
- **Controls:** `↑`/`W` Gas, `↓`/`S` Brake, `←`/`→` or `A`/`D` Steer.

### 4. Miami Hold'em (No-Limit Texas Hold'em • 10-Hand Sit-and-Go)
- **Format:** Server-authoritative poker (`$1,000` starting stacks, escalating blinds, rotating Dealer button, layered main & side pots, 7-card hand evaluator). Private hole cards are filtered per viewer on the server and stay hidden from opponents and railbird spectators until Showdown. Starting solo automatically seats 3 retro AI bots (`MIAMI BOT`, `SYNTH CPU`, `LASER AI`).
- **Controls:** Bottom betting dock (`FOLD`, `CHECK` / `CALL`, Raise slider, `½ POT`, `POT`, `ALL-IN`).

### Global Platform Features
- **Themeable Cup Skins:** Switch live between **Holiday Cup '84**, **Synthwave Arcade**, and **Farewell Bash**, plus optional **CRT Scanlines** and **SFX Mute** toggles.
- **Player / Golfer Customizer:** Live-synced Jersey/Neon color, Hat style (`Cap`, `Visor`, `Beanie`, `None`), and Skin tone in the Room Lobby.
- **Unified 16:9 Arcade Viewport:** All 4 games render at a locked `1280×720` (`Phaser.Scale.FIT`) inside a framed 16:9 cabinet viewport sized cleanly for `1920×1080` displays and laptops.

---

## Repository Structure

```text
holiday-cup/
├── server/                       # Rust backend (Axum + Tokio + WebSockets + game engines)
│   ├── Cargo.toml
│   └── src/
│       ├── main.rs               # HTTP/WS router, static SPA serving, instant graceful shutdown
│       ├── protocol.rs           # Shared WebSocket message & state schemas
│       ├── room.rs               # Room lifecycle, 12/8 caps, spectate, Cup standings, per-viewer Poker filter
│       └── games/
│           ├── golf.rs           # Deterministic 3D-terrain Golf simulation
│           ├── bowling.rs        # Classic 10-frame Bowling & pin chain-reaction physics
│           ├── racing.rs         # Pole Position GP track generator & telemetry sync
│           └── poker.rs          # Server-authoritative Texas Hold'em & 7-card evaluator
├── client/                       # React 19 + TypeScript + Vite + Phaser 3 frontend
│   ├── public/assets/sfx/        # Drop-in Adobe Firefly .mp3 sound overrides
│   └── src/
│       ├── components/           # Landing, Lobby, HeaderBar, CupLeaderboard, per-game HUDs
│       ├── games/                # Phaser 3 scenes (golf, bowling, racing, poker)
│       ├── services/             # WebSocket client & Firefly-ready SoundManager
│       └── themes/               # Theme palettes & arcade cabinet metadata
├── docs/ARCHITECTURE.md          # Detailed architecture & protocol reference
├── .github/workflows/
│   ├── ci.yml                    # Runs client build & Rust tests on PRs and main
│   └── fly-deploy.yml            # Optional GitHub Actions Fly.io deployment runner
├── Dockerfile                    # Multi-stage Node + Rust -> slim Debian runtime image
└── fly.toml                      # Fly.io configuration (auto-stop, WebSockets, 512 MB VM)
```

---

## Local Development

### Option 1 — Single-Port Full App (`http://localhost:8080`)
Builds the React + Phaser production bundle and serves both frontend and WebSockets from Rust:

```bash
cd client && npm install && npm run build
cd ../server && cargo run
```

Open **`http://localhost:8080`** (open a second tab and join the room code as a Player or Spectator to test multiplayer). Press `Ctrl+C` in the server terminal to cleanly close active WebSockets and exit immediately.

### Option 2 — Hot-Reload Dev Mode (`http://localhost:5173`)
Run Rust and Vite in separate terminals (Vite proxies `/api` and `/ws` to `127.0.0.1:8080`):

```bash
# Terminal 1
cd server && cargo run

# Terminal 2
cd client && npm run dev
```

### Running Tests
```bash
cd server && cargo test
cd client && npm run build
```

---

## Sound Assets (Adobe Firefly Ready)

The built-in [SoundManager](client/src/services/sound.ts) synthesizes 80s Web Audio arcade effects out of the box and automatically plays custom `.mp3` files whenever matching filenames are dropped into `client/public/assets/sfx/`:

- **UI / Global:** `click.mp3`, `meter_lock.mp3`, `turn_chime.mp3`, `fanfare.mp3`
- **Golf:** `swing.mp3`, `bounce.mp3`, `bunker.mp3`, `water.mp3`, `tree.mp3`, `hole_in_one.mp3`
- **Bowling:** `bowl_roll.mp3`, `pin_crash.mp3`, `gutter.mp3`, `strike.mp3`, `spare.mp3`
- **Racing:** `race_beep.mp3`, `race_go.mp3`, `turbo_boost.mp3`, `crash.mp3`, `oil_spin.mp3`, `car_bump.mp3`, `tire_squeal.mp3`, `lap_chime.mp3`
- **Poker:** `card_deal.mp3`, `chip_bet.mp3`, `check_tap.mp3`, `fold_whoosh.mp3`, `pot_win.mp3`

---

## Deploying to Fly.io

The repository includes a multi-stage `Dockerfile` and `fly.toml` configured for a single `512 MB` shared VM with `auto_stop_machines = "stop"` and `auto_start_machines = true`.

> **Important:** Make sure `app = "..."` in `fly.toml` matches your globally unique Fly.io app name before deploying.

Choose **one** of the two GitHub auto-deploy methods below (do not enable both simultaneously or merges will deploy twice):

### Option A — Fly.io Native GitHub Auto-Deploy (Recommended if Fly already has GitHub access)
1. In the **Fly.io Dashboard**, create/launch the app from this GitHub repository (using the root `Dockerfile` and `fly.toml`).
2. Enable **Deploy on push to `main`** in Fly's GitHub integration settings.
3. Leave the `FLY_API_TOKEN` GitHub Actions secret unset—`.github/workflows/fly-deploy.yml` will cleanly skip so Fly's native integration handles deploys automatically after each merged PR, while `.github/workflows/ci.yml` still verifies every PR.

### Option B — GitHub Actions Deployment Runner (`.github/workflows/fly-deploy.yml`)
1. Generate a scoped Fly deploy token locally:
   ```bash
   fly tokens create deploy -x 999999h
   ```
2. In GitHub → **Settings → Secrets and variables → Actions**, add a repository secret named **`FLY_API_TOKEN`** with that token.
3. Every merge to `main` (or manual click of **Run workflow** in the Actions tab) will build and deploy via `flyctl deploy --remote-only`.

---

## First Pull Request Quickstart

```bash
git init -b main
git add .
git commit -m "Initial Holiday Cup '84 arcade platform (Golf, Bowling, Racing, Hold'em)"

# Create a feature branch or push main + open your first PR
git remote add origin <YOUR_GITHUB_REPO_URL>
git push -u origin main
```

---

## Next Roadmap (Phase 5 — Commercial & Polish)
- Persistent company accounts, event recaps, and optional global 3-letter-initials leaderboards (SQLite on a Fly Volume or Postgres)
- Custom company logo uploads & event pass / subscription billing (Stripe)
- Custom Adobe Firefly sound & music pack mixing
- Additional gameplay tuning & visual refinements across all 4 cabinets
