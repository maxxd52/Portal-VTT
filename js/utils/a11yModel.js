/* ==========================================================================
   A11Y MODEL: PURE CONTRAST & KEYBOARD FOCUS NAVIGATION HELPERS
   Zero DOM access, zero side effects — safe for Node unit tests.
   ========================================================================== */

/**
 * Parse a 3-digit or 6-digit hex color string into RGB channels [0..255].
 * @param {string} hex
 * @returns {{ r: number, g: number, b: number } | null}
 */
export function parseHexColor(hex) {
  const raw = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(raw)) {
    return {
      r: parseInt(raw[0] + raw[0], 16),
      g: parseInt(raw[1] + raw[1], 16),
      b: parseInt(raw[2] + raw[2], 16)
    };
  }
  if (/^[0-9a-f]{6}$/i.test(raw)) {
    return {
      r: parseInt(raw.slice(0, 2), 16),
      g: parseInt(raw.slice(2, 4), 16),
      b: parseInt(raw.slice(4, 6), 16)
    };
  }
  return null;
}

function linearizeChannel(channel255) {
  const c = channel255 / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Compute WCAG 2.x relative luminance in [0, 1]. Returns null for invalid hex.
 * @param {string} hex
 * @returns {number | null}
 */
export function relativeLuminance(hex) {
  const rgb = parseHexColor(hex);
  if (!rgb) return null;
  const r = linearizeChannel(rgb.r);
  const g = linearizeChannel(rgb.g);
  const b = linearizeChannel(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Compute WCAG 2.x contrast ratio between two hex colors in [1, 21].
 * @param {string} hexA
 * @param {string} hexB
 * @returns {number}
 */
export function contrastRatio(hexA, hexB) {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  if (lumA === null || lumB === null) return 1;
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Pick whichever ink color (darkInk or lightInk) yields higher WCAG contrast
 * against the provided hex background. Falls back to lightInk on invalid input.
 * @param {string} bgHex
 * @param {{ darkInk?: string, lightInk?: string }} [options]
 * @returns {string}
 */
export function pickContrastInk(bgHex, { darkInk = '#0c1015', lightInk = '#ffffff' } = {}) {
  if (!parseHexColor(bgHex)) return lightInk;
  const darkContrast = contrastRatio(bgHex, darkInk);
  const lightContrast = contrastRatio(bgHex, lightInk);
  return darkContrast > lightContrast ? darkInk : lightInk;
}

/**
 * Compute next focus index for roving tabindex / focus-trap lists.
 * @param {number} currentIndex
 * @param {number} total
 * @param {'next' | 'prev' | 'home' | 'end'} direction
 * @returns {number}
 */
export function computeNextFocusIndex(currentIndex, total, direction = 'next') {
  const count = Math.trunc(Number(total) || 0);
  if (count <= 0) return -1;
  if (direction === 'home') return 0;
  if (direction === 'end') return count - 1;
  const idx = Math.trunc(Number(currentIndex));
  if (direction === 'prev') {
    if (!Number.isFinite(idx) || idx <= 0 || idx >= count) return count - 1;
    return idx - 1;
  }
  if (!Number.isFinite(idx) || idx < 0 || idx >= count - 1) return 0;
  return idx + 1;
}
