/* ==========================================================================
   SOUND PACK MODEL: THEME-ANCHORED SFX RESOLUTION & PROCEDURAL DOOR PROFILES
   100% pure — zero DOM, fetch, or AudioContext dependencies.
   ========================================================================== */

export const SUPPORTED_SOUND_THEMES = Object.freeze([
  'slate',
  'parchment',
  'fantasy',
  'scifi',
  'horror'
]);

export const SOUND_EVENT_KEYS = Object.freeze([
  'door_open',
  'door_close',
  'door_locked',
  'token_pickup',
  'token_drop',
  'dice_impact',
  'turn_ping',
  'handout_reveal'
]);

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Normalizes UI theme IDs into a supported Sound Pack theme key.
 */
export function normalizeSoundTheme(themeId) {
  const raw = String(themeId || '').trim().toLowerCase();
  if (raw === 'light') return 'parchment';
  if (SUPPORTED_SOUND_THEMES.includes(raw)) return raw;
  return 'slate';
}

/**
 * Resolves ordered sample URLs for a given theme + sound event, falling back to `slate`.
 */
export function resolveSoundAssetCandidates(themeId, eventKey, basePath = 'assets/audio/packs') {
  const key = String(eventKey || '').trim();
  if (!SOUND_EVENT_KEYS.includes(key)) return [];
  const theme = normalizeSoundTheme(themeId);
  const cleanBase = String(basePath || 'assets/audio/packs').replace(/\/+$/, '');
  const urls = [
    `${cleanBase}/${theme}/${key}.ogg`,
    `${cleanBase}/${theme}/${key}.mp3`
  ];
  if (theme !== 'slate') {
    urls.push(`${cleanBase}/slate/${key}.ogg`, `${cleanBase}/slate/${key}.mp3`);
  }
  return urls;
}

/**
 * Computes subtle playbackRate pitch jitter to prevent ear fatigue on repeated SFX.
 */
export function computeSamplePlaybackRate(randVal = Math.random(), spread = 0.06) {
  const r = clamp(Number.isFinite(Number(randVal)) ? Number(randVal) : 0.5, 0, 1);
  const s = clamp(Number.isFinite(Number(spread)) ? Number(spread) : 0.06, 0, 0.15);
  return Number(clamp(1 + (r * 2 - 1) * s, 0.85, 1.15).toFixed(4));
}

/**
 * Returns theme-anchored procedural synthesis parameters for door open/close/locked SFX.
 */
export function getThemeProceduralDoorProfile(themeId, action = 'open') {
  const theme = normalizeSoundTheme(themeId);
  const act = action === 'close' ? 'close' : action === 'locked' ? 'locked' : 'open';
  const isLocked = act === 'locked';
  const isClose = act === 'close';

  if (theme === 'horror') {
    if (isLocked) {
      return {
        theme,
        action: act,
        style: 'creak',
        locked: true,
        baseFreqHz: 145,
        endFreqHz: 95,
        noiseFreqHz: 420,
        durationSec: 0.16,
        gain: 0.34
      };
    }
    return {
      theme,
      action: act,
      style: 'creak',
      locked: false,
      baseFreqHz: isClose ? 340 : 210,
      endFreqHz: isClose ? 135 : 460,
      noiseFreqHz: isClose ? 520 : 680,
      durationSec: isClose ? 0.34 : 0.42,
      gain: 0.28
    };
  }

  if (theme === 'scifi') {
    if (isLocked) {
      return {
        theme,
        action: act,
        style: 'pneumatic',
        locked: true,
        baseFreqHz: 540,
        endFreqHz: 260,
        noiseFreqHz: 2600,
        durationSec: 0.14,
        gain: 0.26
      };
    }
    return {
      theme,
      action: act,
      style: 'pneumatic',
      locked: false,
      baseFreqHz: isClose ? 920 : 620,
      endFreqHz: isClose ? 380 : 1280,
      noiseFreqHz: isClose ? 2400 : 3400,
      durationSec: isClose ? 0.22 : 0.26,
      gain: 0.24
    };
  }

  if (theme === 'fantasy' || theme === 'parchment') {
    if (isLocked) {
      return {
        theme,
        action: act,
        style: 'heavy_wood',
        locked: true,
        baseFreqHz: 190,
        endFreqHz: 110,
        noiseFreqHz: 780,
        durationSec: 0.14,
        gain: 0.35
      };
    }
    return {
      theme,
      action: act,
      style: 'heavy_wood',
      locked: false,
      baseFreqHz: isClose ? 150 : 220,
      endFreqHz: isClose ? 72 : 130,
      noiseFreqHz: isClose ? 480 : 880,
      durationSec: isClose ? 0.20 : 0.24,
      gain: 0.32
    };
  }

  // Default 'slate' neutral minimal wood/latch
  if (isLocked) {
    return {
      theme: 'slate',
      action: act,
      style: 'neutral',
      locked: true,
      baseFreqHz: 280,
      endFreqHz: 170,
      noiseFreqHz: 1150,
      durationSec: 0.11,
      gain: 0.28
    };
  }
  return {
    theme: 'slate',
    action: act,
    style: 'neutral',
    locked: false,
    baseFreqHz: isClose ? 210 : 310,
    endFreqHz: isClose ? 120 : 210,
    noiseFreqHz: isClose ? 740 : 1240,
    durationSec: isClose ? 0.14 : 0.16,
    gain: 0.24
  };
}
