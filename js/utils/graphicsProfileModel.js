/* ==========================================================================
   GRAPHICS PROFILE MODEL: PURE UNIFIED QUALITY PRESETS & HARDWARE DETECTION
   ========================================================================== */

export const GRAPHICS_QUALITIES = ['auto', 'high', 'balanced', 'low'];

export const GRAPHICS_QUALITY_LABELS = {
  high: 'Alto',
  balanced: 'Equilibrado',
  low: 'Ligero'
};

const TIER_PRESETS = {
  high: {
    label: 'Alto',
    dynamicShadows: true,
    backdropBlur: 'full',
    weatherDensityScale: 1,
    weatherFpsScale: 1,
    lightAnimMinFrameMs: 62,
    fogScale: 1,
    fogSoftMaskScale: 0,
    diceMaxDpr: 2,
    diceShadows: true,
    diceMinFrameMs: 0
  },
  balanced: {
    label: 'Equilibrado',
    dynamicShadows: true,
    backdropBlur: 'reduced',
    weatherDensityScale: 0.65,
    weatherFpsScale: 0.8,
    lightAnimMinFrameMs: 84,
    fogScale: 0.75,
    fogSoftMaskScale: 0.375,
    diceMaxDpr: 1.25,
    diceShadows: true,
    diceMinFrameMs: 0
  },
  low: {
    label: 'Ligero',
    dynamicShadows: false,
    backdropBlur: 'none',
    weatherDensityScale: 0.35,
    weatherFpsScale: 0.6,
    lightAnimMinFrameMs: 125,
    fogScale: 0.5,
    fogSoftMaskScale: 0.25,
    diceMaxDpr: 1,
    diceShadows: false,
    diceMinFrameMs: 33
  }
};

export function normalizeGraphicsQuality(raw) {
  const key = String(raw || '').trim().toLowerCase();
  return GRAPHICS_QUALITIES.includes(key) ? key : 'auto';
}

export function migrateLegacyShadowMode(legacyShadowMode) {
  const key = String(legacyShadowMode || '').trim().toLowerCase();
  if (key === 'off') return 'low';
  if (key === 'on') return 'high';
  return 'auto';
}

export function detectAutoGraphicsTier(env = {}) {
  const cores = Number(env.hardwareConcurrency) || 0;
  const mem = Number(env.deviceMemory) || 0;
  const coarse = Boolean(env.isCoarsePointer);

  if (env.prefersReducedMotion) return 'low';
  if (mem > 0 && mem <= 2) return 'low';
  if (cores > 0 && cores <= 2) return 'low';
  if (cores > 0 && cores <= 4 && coarse) return 'low';

  if (mem > 0 && mem <= 4) return 'balanced';
  if (cores > 0 && cores <= 4) return 'balanced';
  if (coarse) return 'balanced';

  return 'high';
}

export function resolveGraphicsProfile(pref = 'auto', env = {}) {
  const cleanPref = normalizeGraphicsQuality(pref);
  const tier = cleanPref === 'auto' ? detectAutoGraphicsTier(env) : cleanPref;
  const preset = TIER_PRESETS[tier] || TIER_PRESETS.high;
  return {
    pref: cleanPref,
    tier,
    ...preset
  };
}
