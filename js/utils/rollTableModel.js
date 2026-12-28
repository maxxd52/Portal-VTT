/**
 * Pure helpers for GM Screen rollable tables with optional dice formulas
 * and per-row numeric ranges (e.g. "1-50: Nada", "51-85 | 2d6 oro").
 */

const RANGE_ENTRY_RE = /^\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*[:|\t]\s*(.+)$/;

/**
 * Parses a single rollable table entry line.
 * @param {string} rawLine
 */
export function parseRollTableEntry(rawLine) {
  const clean = String(rawLine || '').trim();
  const m = clean.match(RANGE_ENTRY_RE);
  if (!m) {
    return { min: null, max: null, text: clean, hasRange: false };
  }
  const a = Number(m[1]);
  const b = m[2] !== undefined ? Number(m[2]) : a;
  const min = Math.min(a, b);
  const max = Math.max(a, b);
  return {
    min,
    max,
    text: String(m[3] || '').trim(),
    hasRange: true
  };
}

/**
 * Parses an array or newline-separated string of roll table entries.
 * @param {string|string[]} rawEntries
 */
export function parseRollTableEntries(rawEntries) {
  const lines = (Array.isArray(rawEntries) ? rawEntries : String(rawEntries || '').split('\n'))
    .map((e) => String(e || '').trim())
    .filter(Boolean);

  const rows = lines.map((line) => parseRollTableEntry(line));
  const rangedRows = rows.filter((r) => r.hasRange);
  const hasRanges = rangedRows.length > 0;
  const minRange = hasRanges ? Math.min(...rangedRows.map((r) => r.min)) : 1;
  const maxRange = hasRanges ? Math.max(...rangedRows.map((r) => r.max)) : rows.length;

  return { rows, hasRanges, minRange, maxRange };
}

/**
 * Resolves a rollable table outcome given optional dice formula, pre-rolled total, and RNG.
 * @param {string|string[]} rawEntries
 * @param {{ formula?: string, rollTotal?: number|null, rng?: () => number }} [opts]
 */
export function resolveRollTableOutcome(rawEntries, { formula = '', rollTotal = null, rng = Math.random } = {}) {
  const { rows, hasRanges, minRange, maxRange } = parseRollTableEntries(rawEntries);
  if (rows.length === 0) return null;

  const cleanFormula = String(formula || '').trim();
  const r = Math.min(0.9999999, Math.max(0, Number(rng())));

  if (!hasRanges && !cleanFormula) {
    const idx = Math.floor(r * rows.length);
    return {
      index: idx + 1,
      total: rows.length,
      text: rows[idx].text
    };
  }

  const hasExplicitRoll = rollTotal !== null && rollTotal !== undefined && Number.isFinite(Number(rollTotal));
  let rolled;
  if (hasExplicitRoll) {
    rolled = Math.round(Number(rollTotal));
  } else if (hasRanges) {
    const span = Math.max(1, maxRange - minRange + 1);
    rolled = minRange + Math.floor(r * span);
  } else {
    rolled = 1 + Math.floor(r * rows.length);
  }

  if (hasRanges) {
    let matchIdx = rows.findIndex((row) => row.hasRange && rolled >= row.min && rolled <= row.max);
    if (matchIdx === -1) {
      let bestDist = Infinity;
      rows.forEach((row, idx) => {
        if (!row.hasRange) return;
        const dist = rolled < row.min ? row.min - rolled : rolled - row.max;
        if (dist < bestDist) {
          bestDist = dist;
          matchIdx = idx;
        }
      });
    }
    if (matchIdx === -1) matchIdx = 0;
    const matched = rows[matchIdx];
    const rangeLabel = matched.hasRange
      ? (matched.min === matched.max ? String(matched.min) : `${matched.min}-${matched.max}`)
      : '';
    return {
      index: matchIdx + 1,
      total: rows.length,
      text: matched.text,
      rolled,
      formula: cleanFormula,
      rangeLabel
    };
  }

  const clampedIdx = Math.max(0, Math.min(rows.length - 1, rolled - 1));
  return {
    index: clampedIdx + 1,
    total: rows.length,
    text: rows[clampedIdx].text,
    rolled,
    formula: cleanFormula,
    rangeLabel: ''
  };
}
