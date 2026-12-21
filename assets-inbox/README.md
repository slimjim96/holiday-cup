# Raw Audio Drop-Box (`assets-inbox`)

Drop your raw **Adobe Firefly** audio exports (`.wav`, `.mp3`, `.m4a`, `.aiff`) into:

- `assets-inbox/sfx/` — Sound effects (match filenames in `docs/FIREFLY_AUDIO_PROMPTS.md`)
- `assets-inbox/music/` — Looping background music tracks (`lobby.mp3`, `golf.mp3`, `bowling.mp3`, `racing.mp3`, `poker.mp3`, `podium.mp3`, or seasonal `lobby_<theme>.mp3`)

Then ask your AI assistant to **"optimize audio from assets-inbox"** — raw files here are gitignored so the repo stays lightweight while optimized web `.mp3` assets are written into `client/public/assets/`.
