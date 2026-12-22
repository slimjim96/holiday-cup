# Adobe Firefly Audio Prompt Guide & Optimization Workflow

This document is the single centralized reference for generating **all Sound Effects (SFX)** and **Background Music (BGM)** for the Arcade Cup platform using **Adobe Firefly**.

---

## How the Drop-Box Workflow Works

1. Generate audio in **Adobe Firefly** using the exact prompts below.
2. Export your raw `.wav` or `.mp3` files and drop them into the matching inbox folder using the target filename (any extension `.wav`, `.mp3`, `.m4a`, `.aiff` works):
   - **Sound Effects:** `assets-inbox/sfx/<filename>`
   - **Background Music:** `assets-inbox/music/<filename>`
3. Tell your AI assistant: **"Optimize audio from assets-inbox"** — it will automatically:
   - Trim leading/trailing silence (so SFX trigger with zero latency)
   - Loudness-normalize (`-14 LUFS` for SFX, `-20 LUFS` for BGM so music never drowns out SFX)
   - Encode clean web-optimized `.mp3` files (`44.1 kHz`, `128 kbps` mono/stereo) into `client/public/assets/sfx/` and `client/public/assets/music/`
   - Verify seamless loop points for BGM tracks

> **Note:** Until custom `.mp3` files are placed in `client/public/assets/`, the built-in [SoundManager](../client/src/services/sound.ts) automatically plays retro Web Audio synthesized fallbacks—and switches instantly to your Firefly `.mp3` files the moment they exist.

---

## Part 1 — Global & UI Sound Effects (`assets-inbox/sfx/`)

| Target Filename | Duration | Adobe Firefly Prompt |
| --- | --- | --- |
| `click.mp3` | ~0.15s | `Crisp 1980s retro arcade button click, tactile micro-switch pop with subtle bright synth blip, clean dry studio sound, no reverb tail, instant attack` |
| `meter_lock.mp3` | ~0.25s | `Punchy 80s arcade power meter lock-in chime, rising dual-tone retro synth confirmation ping, crisp and satisfying, short decay, dry mix` |
| `turn_chime.mp3` | ~0.45s | `Upbeat 1980s game show two-note synth chime signaling your turn, warm FM electric bell tones, bright and friendly, clean short tail` |
| `fanfare.mp3` | ~1.5s | `Short 1980s arcade game start brass-synth fanfare, triumphant retro synthwave chord stab, crisp energetic corporate tournament intro` |
| `crowd_cheer.mp3` | ~2.0s | `Warm indoor arcade crowd cheer and applause burst with subtle retro synth sparkle, joyful office celebration energy, clean fade out` |
| `podium_fanfare.mp3` | ~3.0s | `Triumphant 1980s Olympic arcade trophy ceremony synth brass fanfare with sparkling arpeggio flourish and celebratory applause, bright and victorious` |

---

## Part 2 — Neon Links Golf SFX (`assets-inbox/sfx/`)

| Target Filename | Duration | Adobe Firefly Prompt |
| --- | --- | --- |
| `swing.mp3` | ~0.4s | `Crisp iron golf club whoosh followed immediately by a clean solid golf ball strike click, punchy arcade sports realism, dry outdoor air` |
| `bounce.mp3` | ~0.25s | `Soft golf ball landing thump and light turf hop on crisp grass green, clean subtle impact, dry sound` |
| `bunker.mp3` | ~0.45s | `Golf ball thudding into dry fine sand bunker with a short granular sand spray whoosh, crisp sports foley` |
| `water.mp3` | ~0.75s | `Golf ball plopping into a pond with a clean splash and bright bubbly water droplets, playful arcade golf hazard splash` |
| `tree.mp3` | ~0.35s | `Golf ball knocking sharply off a pine tree trunk with a brief rustle of leaves, crisp comedic sports impact` |
| `hole_in_one.mp3` | ~2.2s | `Golf ball rattling into metal cup followed immediately by an ecstatic 1980s arcade victory synth arpeggio and crowd cheer, exhilarating` |

---

## Part 3 — Turbo Bowl 1984 SFX (`assets-inbox/sfx/`)

| Target Filename | Duration | Adobe Firefly Prompt |
| --- | --- | --- |
| `bowl_roll.mp3` | ~1.4s | `Heavy bowling ball thudding gently onto polished maple wood lane and rolling smoothly down the alley, warm woody rumble, clean indoor acoustics` |
| `pin_crash.mp3` | ~0.85s | `Explosive satisfying strike of heavy bowling ball crashing through ten wooden bowling pins scattering loudly, crisp resonant wood clatter` |
| `gutter.mp3` | ~0.6s | `Comedic hollow bowling ball dropping into a plastic gutter channel with a light playful 80s retro descending synth womp` |
| `strike.mp3` | ~1.8s | `Classic 1980s bowling alley cosmic strike celebration synth jingle, bright energetic laser-brass chord progression with sparkle chime` |
| `spare.mp3` | ~1.0s | `Upbeat 1980s retro arcade spare conversion chime, cheerful rising two-chord FM synth flourish, clean and punchy` |

---

## Part 4 — Pole Position GP Racing SFX (`assets-inbox/sfx/`)

| Target Filename | Duration | Adobe Firefly Prompt |
| --- | --- | --- |
| `race_beep.mp3` | ~0.25s | `Classic 1980s arcade racing starting-grid countdown tone, sharp clean electronic synth beep, instant attack, zero reverb` |
| `race_go.mp3` | ~0.65s | `High-pitched 1980s arcade racing green-light GO signal combined with a brief revving race car launch burst, thrilling` |
| `turbo_boost.mp3` | ~0.85s | `Futuristic 1980s synthwave afterburner turbo speed-pad whoosh, rising jet-turbine synth sweep with electric shimmer` |
| `crash.mp3` | ~0.65s | `Punchy 1980s arcade race car tire screech and metallic bumper crunch, snappy retro game collision impact` |
| `oil_spin.mp3` | ~0.8s | `Playful cartoon-arcade tire skid and dizzying slippery spin-out synth warble, comedic retro racing hazard sound` |
| `lap_chime.mp3` | ~0.9s | `Crisp 1980s arcade checkpoint lap-complete chime, fast ascending synthwave triad arpeggio, bright and motivating` |

---

## Part 5 — Miami Hold'em Poker SFX (`assets-inbox/sfx/`)

| Target Filename | Duration | Adobe Firefly Prompt |
| --- | --- | --- |
| `card_deal.mp3` | ~0.2s | `Crisp casino playing card flick sliding smoothly across felt poker table, clean dry foley, instant attack` |
| `chip_bet.mp3` | ~0.35s | `Authentic heavy clay casino poker chips clinking cleanly together into a stack on felt, crisp tactile sound` |
| `check_tap.mp3` | ~0.25s | `Two quick polite knuckle taps on a wooden-rimmed felt poker table signaling check, crisp clean dry sound` |
| `fold_whoosh.mp3` | ~0.25s | `Quick soft paper swish of two playing cards tossed face-down across felt, subtle and clean` |
| `pot_win.mp3` | ~1.8s | `Cascade of poker chips raked across felt paired with a smooth 1980s Miami synthwave neon victory chord flourish` |

---

## Part 6 — Looping Background Music (`assets-inbox/music/`)

Keep BGM tracks **instrumental, medium-energy, seamlessly loopable (30–60s)**, and mixed smoothly so they sit comfortably beneath SFX and voice calls (Zoom/Teams/Slack huddle).

| Target Filename | Used When | Adobe Firefly Prompt |
| --- | --- | --- |
| `lobby.mp3` | Landing & Room Lobby | `Chill upbeat 1980s synthwave arcade lobby music loop, warm analog synth pads, light funky bassline, soft neon arpeggios, welcoming corporate party vibe, instrumental, seamless loop, 108 BPM` |
| `golf.mp3` | Neon Links Golf | `Relaxed breezy 1980s coastal synth-pop arcade golf music loop, shimmering Rhodes electric piano, light crisp percussion, uplifting sunlit retro melody, instrumental, seamless loop, 102 BPM` |
| `bowling.mp3` | Turbo Bowl 1984 | `Groovy 1980s cosmic bowling alley synth-funk music loop, bouncy slap synth bass, crisp retro drum machine groove, playful neon leads, upbeat fun energy, instrumental, seamless loop, 116 BPM` |
| `racing.mp3` | Pole Position GP | `High-energy 1980s OutRun synthwave driving music loop, driving pulsing bassline, bright nostalgic synth brass lead, crisp retro drums, exhilarating arcade highway feel, instrumental, seamless loop, 132 BPM` |
| `poker.mp3` | Miami Hold'em | `Cool sleek 1980s Miami lounge synthwave music loop, smooth nocturnal analog chords, subtle jazzy electric piano accents, classy relaxed retro casino vibe, instrumental, seamless loop, 96 BPM` |
| `party.mp3` | Scatterblitz '84 & Apples to Arcade | `Playful upbeat 1980s TV game-show synth-funk thinking music loop, bouncy marimba-synth groove, lighthearted quirky retro keyboard chords, fun party lounge atmosphere, instrumental, seamless loop, 112 BPM` |
| `podium.mp3` | Cup Champion Podium | `Celebratory 1980s arcade victory credits synth-pop music loop, bright triumphant brass synths, uplifting chords, joyful awards ceremony groove, instrumental, seamless loop, 118 BPM` |

### Optional Seasonal Lobby Music Overrides (`assets-inbox/music/`)
Drop any of these in if you want the Lobby music to shift seasonally (falls back to `lobby.mp3` automatically if absent):
- `lobby_winter.mp3` — `Cozy sparkling 1980s winter synthwave lounge loop with subtle glassy bell arpeggios, crisp snowy aurora atmosphere, instrumental, seamless loop, 104 BPM`
- `lobby_st_patricks.mp3` — `Upbeat playful 1980s retro arcade synth loop with subtle cheerful Celtic flute-synth melody accents, bright emerald party groove, instrumental, seamless loop, 112 BPM`
- `lobby_summer.mp3` — `Sunny 1980s Miami beach tropic-synth arcade lounge loop, steel-drum FM synth accents, breezy palm coast bassline, instrumental, seamless loop, 110 BPM`
- `lobby_autumn.mp3` — `Warm nostalgic 1980s autumn lo-fi synthwave lounge loop, golden analog electric piano, crisp mellow groove, instrumental, seamless loop, 100 BPM`
- `lobby_halloween.mp3` — `Playful spooky 1980s retro arcade synthwave loop, quirky theremin-style synth accent and funky haunted bassline, fun party vibe not scary, instrumental, seamless loop, 114 BPM`
- `lobby_holiday84.mp3` — `Festive upbeat 1980s holiday retro arcade synth-pop loop, sparkling sleigh-bell percussion and joyful warm synth chords, office holiday party energy, instrumental, seamless loop, 114 BPM`
