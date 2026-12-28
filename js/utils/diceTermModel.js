/**
 * Pure dice term parser & evaluator supporting keep-highest/lowest (kh[N]/kl[N])
 * and exploding dice (![N]), with zero DOM or Service dependencies.
 */

export const DICE_TERM_MODS_SRC = '(?:![0-9]*|kh\\d*|kl\\d*)*';
export const DICE_TERM_RE = /(\d*)d(\d+)((?:![0-9]*|kh\d*|kl\d*)*)(?:\[([a-z0-9_áéíóúñ-]+)\])?(?![a-z0-9_])/gi;

const MOD_PART_RE = /(![0-9]*|kh\d*|kl\d*)/gi;
const EXTRACT_TOKEN_RE = /(\d*)(carta|baraja|card|moneda|df|d\d+(?:![0-9]*|kh\d*|kl\d*)*(?:\[[a-z0-9_áéíóúñ-]+\])?)(?![a-z0-9_])/gi;
const PAREN_COUNT_RE = /\((\d+)\)\s*(d\d+(?:![0-9]*|kh\d*|kl\d*)*(?:\[[a-z0-9_áéíóúñ-]+\])?|df|moneda|carta|baraja|card)(?![a-z0-9_])/gi;

/**
 * Parses a single d-dice term with optional keep (`kh`/`kl`), explode (`!`), and `[role]` modifiers.
 * @param {string|number} cntRaw
 * @param {string|number} sidesRaw
 * @param {string} [modStr]
 * @param {string} [roleRaw]
 */
export function parseDiceTerm(cntRaw, sidesRaw, modStr = '', roleRaw = '') {
  const sides = Math.min(100, Math.max(2, Number(sidesRaw) || 20));
  const count = Math.max(1, Number(cntRaw) || 1);
  let keep = null;
  let explode = null;

  const mods = String(modStr || '').match(MOD_PART_RE) || [];
  for (const rawMod of mods) {
    const m = rawMod.toLowerCase();
    if (m.startsWith('kh')) {
      keep = { mode: 'kh', count: Math.max(1, Number(m.slice(2)) || 1) };
    } else if (m.startsWith('kl')) {
      keep = { mode: 'kl', count: Math.max(1, Number(m.slice(2)) || 1) };
    } else if (m.startsWith('!')) {
      const rawT = m.slice(1);
      explode = { threshold: rawT ? Math.max(2, Math.min(sides, Number(rawT))) : sides };
    }
  }
  const roleKey = String(roleRaw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]/g, '');

  return {
    count,
    sides,
    keep,
    explode,
    ...(roleKey ? { roleKey } : {}),
    hasModifiers: Boolean(keep || explode || roleKey)
  };
}

/**
 * Evaluates a parsed d-dice term, handling exploding chains, keep-highest/lowest drops, and role colors.
 * @param {ReturnType<typeof parseDiceTerm>} term
 * @param {{ remainingSlots?: number, colorHex?: string, rng?: () => number, maxExplosionsPerDie?: number, roleMap?: Map }} [opts]
 */
export function evaluateDiceTerm(
  term,
  { remainingSlots = 20, colorHex = '', rng = Math.random, maxExplosionsPerDie = 10, roleMap = null } = {}
) {
  const sides = Math.min(100, Math.max(2, Number(term?.sides) || 20));
  const cost = sides === 100 ? 2 : 1;
  const maxSlots = Math.max(0, Number(remainingSlots) || 0);
  const baseCount = Math.min(Math.floor(maxSlots / cost), Math.max(1, Number(term?.count) || 1));
  const roleDef = term?.roleKey && roleMap ? roleMap.get(term.roleKey) : null;
  const dieColor = roleDef?.color || colorHex;

  const dice = [];
  let physicalUsed = 0;

  const rollOne = (isExplosion = false) => {
    const r = Math.min(0.999999999, Math.max(0, Number(rng())));
    const chosen = Math.floor(r * sides) + 1;
    const die = { sides, chosen, colorHex: dieColor };
    if (isExplosion) die.isExplosion = true;
    if (term?.roleKey) {
      die.roleKey = term.roleKey;
      die.roleLabel = roleDef?.label || term.roleKey;
      die.roleColor = roleDef?.color || '';
    }
    return die;
  };

  for (let i = 0; i < baseCount; i += 1) {
    let cur = rollOne(false);
    dice.push(cur);
    physicalUsed += cost;

    if (term?.explode) {
      let chain = 0;
      while (
        cur.chosen >= term.explode.threshold &&
        chain < maxExplosionsPerDie &&
        physicalUsed + cost <= maxSlots
      ) {
        cur.exploded = true;
        const extra = rollOne(true);
        dice.push(extra);
        physicalUsed += cost;
        cur = extra;
        chain += 1;
      }
    }
  }

  if (term?.keep && dice.length > 0) {
    const keepCount = Math.max(1, Math.min(dice.length, term.keep.count || 1));
    const indexed = dice.map((d, idx) => ({ idx, chosen: d.chosen }));
    indexed.sort((a, b) => {
      if (a.chosen !== b.chosen) {
        return term.keep.mode === 'kl' ? a.chosen - b.chosen : b.chosen - a.chosen;
      }
      return a.idx - b.idx;
    });
    for (let i = keepCount; i < indexed.length; i += 1) {
      dice[indexed[i].idx].dropped = true;
    }
  }

  const subtotal = dice.reduce((acc, d) => acc + (d.dropped ? 0 : d.chosen), 0);
  return { dice, subtotal, physicalUsed };
}

/**
 * Extracts ordered dice terms from a resolved formula while respecting the 20-physical-dice cap.
 * @param {string} resolvedFormula
 */
export function extractFormulaDiceTerms(resolvedFormula) {
  const normalized = String(resolvedFormula || '')
    .trim()
    .replace(PAREN_COUNT_RE, '$1$2');

  const terms = [];
  let physicalCount = 0;
  let hasAdvanced = false;

  for (const match of normalized.matchAll(EXTRACT_TOKEN_RE)) {
    const cntRaw = match[1];
    const kindRaw = String(match[2] || '').toLowerCase();
    if (kindRaw === 'carta' || kindRaw === 'baraja' || kindRaw === 'card') {
      const remaining = Math.max(0, 20 - physicalCount);
      const count = Math.min(remaining, Math.max(1, Number(cntRaw) || 1));
      if (count > 0) {
        terms.push({ kind: 'card', count, sides: 54, keep: null, explode: null, hasModifiers: false });
        physicalCount += count;
      }
    } else if (kindRaw === 'moneda') {
      const remaining = Math.max(0, 20 - physicalCount);
      const count = Math.min(remaining, Math.max(1, Number(cntRaw) || 1));
      if (count > 0) {
        terms.push({ kind: 'coin', count, sides: 2, keep: null, explode: null, hasModifiers: false });
        physicalCount += count;
      }
    } else if (kindRaw === 'df') {
      const remaining = Math.max(0, 20 - physicalCount);
      const count = Math.min(remaining, Math.max(1, Number(cntRaw) || 4));
      if (count > 0) {
        terms.push({ kind: 'fudge', count, sides: 3, keep: null, explode: null, hasModifiers: false });
        physicalCount += count;
      }
    } else {
      const m = kindRaw.match(/^d(\d+)((?:![0-9]*|kh\d*|kl\d*)*)(?:\[([a-z0-9_áéíóúñ-]+)\])?$/i);
      if (!m) continue;
      const parsed = parseDiceTerm(cntRaw, m[1], m[2], m[3] || '');
      const cost = parsed.sides === 100 ? 2 : 1;
      const remaining = Math.max(0, 20 - physicalCount);
      const allowed = Math.min(Math.floor(remaining / cost), parsed.count);
      if (allowed > 0) {
        if (parsed.hasModifiers) hasAdvanced = true;
        terms.push({
          kind: 'die',
          count: allowed,
          sides: parsed.sides,
          keep: parsed.keep,
          explode: parsed.explode,
          roleKey: parsed.roleKey || '',
          hasModifiers: parsed.hasModifiers
        });
        physicalCount += allowed * cost;
      }
    }
  }

  return { terms, hasAdvanced };
}

/**
 * Summarizes kept, dropped, and exploded counts for roll chip rendering.
 * @param {Array<{ dropped?: boolean, exploded?: boolean, isExplosion?: boolean }>} diceList
 */
export function summarizeDiceModifiers(diceList) {
  const list = Array.isArray(diceList) ? diceList : [];
  const totalCount = list.length;
  const droppedCount = list.filter((d) => Boolean(d?.dropped)).length;
  const keptCount = totalCount - droppedCount;
  const explosionCount = list.filter((d) => Boolean(d?.isExplosion)).length;
  const hasDropped = droppedCount > 0;
  const hasExploded = explosionCount > 0 || list.some((d) => Boolean(d?.exploded));

  return {
    totalCount,
    keptCount,
    droppedCount,
    explosionCount,
    hasDropped,
    hasExploded
  };
}
