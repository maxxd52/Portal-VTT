# Theme-Anchored Sound Packs (`assets/audio/packs/`)

Portal-VTT resolves sound effects automatically from the active UI theme (`slate`, `parchment`, `fantasy`, `scifi`, `horror`). If a clip is missing, it falls back to `slate` and then to the built-in procedural Web Audio synth (`TabletopAudio`), with zero runtime errors.

## Folder Structure

```text
assets/audio/packs/
├── slate/        # Default & fallback pack
├── parchment/    # Also used for `light` theme
├── fantasy/      # Heavy wood, iron latches, parchment
├── scifi/        # Pressurized doors, clean UI pings
└── horror/       # Slow creaking hinges, dull thuds
```

## Supported Event Filenames (`.ogg` preferred, `.mp3` fallback)

- `door_open.ogg` / `door_open.mp3` — Door or airlock opened
- `door_close.ogg` / `door_close.mp3` — Door or airlock closed
- `door_locked.ogg` / `door_locked.mp3` — Locked door rattle / error buzz
- `token_pickup.ogg` / `token_pickup.mp3` — Lifting a token off the board
- `token_drop.ogg` / `token_drop.mp3` — Dropping a token onto the board
- `dice_impact.ogg` / `dice_impact.mp3` — 3D dice impact on tabletop
- `turn_ping.ogg` / `turn_ping.mp3` — Combat turn notification
- `handout_reveal.ogg` / `handout_reveal.mp3` — Journal / handout reveal

## Recommended CC0 Sources (Commercial-Safe, No Attribution Required)

1. **Kenney.nl** — *RPG Audio*, *Sci-Fi Sounds*, *Interface Sounds*, *Impact Sounds* (CC0)
2. **Freesound.org** — Filter strictly by **Creative Commons 0 (CC0)**
3. **OpenGameArt.org** — Filter by **CC0**

## Export Specs

- **Channels:** Mono
- **Loudness:** Normalized to `-14 LUFS`
- **Format & Bitrate:** `.ogg` Opus (`48 kbps`) or `.mp3` (`64 kbps`)
- **Duration & Size:** Trim leading/trailing silence, `< 1.5s`, `< 30 KB` per clip
