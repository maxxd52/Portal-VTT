# RattleVTT Product Tiers & Monetization Architecture

**Core Principle:** *100% playable and adaptable for free; **2 simple tiers only (Free vs. Pro)**. Pro (`$20/yr` Founder · `$25/yr` Standard) uses a JetBrains-style fallback license: your first annual payment permanently unlocks all audiovisual & production upgrades forever, plus 1 full year of Cloud services.*

---

## Tier 1 — Free (Forever)
Everything required to play, run campaigns, and build or share systems without friction:
- **Full Tabletop (Tactical & Narrative):** Dynamic lighting, darkvision, walls, doors, and night mode.
- **No-Code System Engine:** Full System Editor, 5 1-click System Archetypes, `capabilities` toggles, `.rattle-system.json` / `.rattle-pack.json` import & export, and UVTT (`.dd2vtt`) map importer.
- **Reliable P2P Data Sync:** Data-only TURN relay for strict NATs (low-bandwidth game state, tokens, dice, and chat).
- **Core Play Tools:** Base 3D dice, combat tracker (`numeric`, `cards`, `popcorn`), GM Screen, rollable tables, and local `.portal` save/load.

## Tier 2 — Pro (`$20/year` Founder Offer · `$25/year` Standard)

### 1. Permanent Fallback Upgrades (Kept Forever, Even After Canceling)
Paying once permanently unlocks all audiovisual and table-production features on the account:
- **Weather & Atmosphere (`weatherEngine`):** Animated rain, snow, mist, and embers.
- **AFX / VFX:** Spell, hit, and zone visual effects.
- **Audio & Synced Music (`TabletopAudio` & `MusicDeck`):** Ambient SFX and synchronized table playlists.
- **Premium 3D Dice & Tabletop Materials:** Custom dice materials/skins, crit/fumble FX, tapetes (`tabletopMaterial`), room themes, and token frames.

### 2. Active Annual Cloud Services (Included for 1 Year, Renewable)
Covers recurring server bandwidth and storage costs while the subscription is active:
- **Cloud Sync (Cloudflare R2):** Automatic campaign, map, and asset sync across devices (**2 GB** fair-use storage) without manual `.portal` transfers.
- **Integrated Voice (`voiceMesh`):** Unlimited session hours under standard Fair Use (no artificial hour caps; P2P-first with media TURN fallback).
- **Cloud GM Utilities:** Automated backups and 1-link sharing for custom systems and content packs.

---

## Engineering Guardrails
- **Split TURN planes:** Keep **data-only TURN** (Free, low bandwidth) strictly separated from **media/voice TURN** (Pro, high bandwidth).
- **Voice bandwidth efficiency:** Force Opus mono `24–32 kbps` with DTX (silence suppression) in `voiceMesh` and prefer direct P2P before falling back to TURN.
- **Minimal Firebase footprint:** Use Firebase strictly for Auth and Pro license/entitlement metadata—never for token movement or map sync (handled by P2P and R2).
