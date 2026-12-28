/* ==========================================================================
   FORMULA HUMANIZER MODEL: READABLE SPANISH PREVIEW & TYPO WARNINGS
   Zero DOM access, zero side effects — safe for Node unit tests.
   ========================================================================== */

const VALID_MOD_TAIL_RE = /^(?:!\d*|kh\d*|kl\d*)+$/i;
const SINGLE_MOD_RE = /(![0-9]*|kh\d*|kl\d*)/gi;

function foldToken(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function buildStatLookup(stats) {
  const map = new Map();
  const list = [];
  if (!Array.isArray(stats)) return { map, list };
  for (const st of stats) {
    if (!st || typeof st !== 'object') continue;
    const label = String(st.label || st.alias || st.key || '').trim();
    const alias = String(st.alias || st.key || '').trim();
    const entry = { key: st.key || alias, alias, label };
    list.push(entry);
    [st.key, st.alias, st.label].forEach((cand) => {
      const folded = foldToken(cand);
      if (folded && !map.has(folded)) map.set(folded, entry);
    });
  }
  return { map, list };
}

function findClosestStatToken(foldedTok, statList) {
  if (!foldedTok || !statList.length) return '';
  for (const st of statList) {
    const candidates = [st.alias, st.key, st.label].map(foldToken).filter(Boolean);
    if (candidates.some((c) => c.startsWith(foldedTok) || foldedTok.startsWith(c))) {
      return st.alias || st.key;
    }
  }
  const prefix = foldedTok.slice(0, 2);
  if (prefix.length === 2) {
    for (const st of statList) {
      const candidates = [st.alias, st.key, st.label].map(foldToken).filter(Boolean);
      if (candidates.some((c) => c.startsWith(prefix))) {
        return st.alias || st.key;
      }
    }
  }
  return '';
}

function describeDiceMods(modStr) {
  const parts = [];
  const mods = String(modStr || '').match(SINGLE_MOD_RE) || [];
  for (const raw of mods) {
    const m = raw.toLowerCase();
    if (m === '!') {
      parts.push('explosivo');
    } else if (m.startsWith('!')) {
      parts.push(`explosivo ≥${m.slice(1)}`);
    } else if (m.startsWith('kh')) {
      const n = Math.max(1, Number(m.slice(2)) || 1);
      parts.push(n === 1 ? 'queda el mayor' : `quedan los ${n} mayores`);
    } else if (m.startsWith('kl')) {
      const n = Math.max(1, Number(m.slice(2)) || 1);
      parts.push(n === 1 ? 'queda el menor' : `quedan los ${n} menores`);
    }
  }
  return parts;
}

/**
 * Translate a dice/stat formula into a natural Spanish summary and detect common typos.
 * @param {string} rawFormula
 * @param {Array<{ key?: string, alias?: string, label?: string }>} [stats]
 * @returns {{ summary: string, warnings: Array<string> }}
 */
export function humanizeFormula(rawFormula, stats = [], opts = {}) {
  const raw = String(rawFormula || '').trim();
  if (!raw || /^[+-]?\d+(?:\.\d+)?$/.test(raw)) {
    return { summary: '', warnings: [] };
  }

  const warnings = [];
  const { map: statMap, list: statList } = buildStatLookup(stats);

  // 1. Parentheses balance
  let openParens = 0;
  let closeParens = 0;
  for (const ch of raw) {
    if (ch === '(') openParens += 1;
    else if (ch === ')') closeParens += 1;
  }
  if (openParens > closeParens) warnings.push('Falta cerrar un paréntesis en la fórmula.');
  else if (closeParens > openParens) warnings.push('Sobra un paréntesis de cierre en la fórmula.');

  // 2. Dice modifier typos
  raw.replace(/(\d*d\d+)([a-z!][a-z0-9!]*)/gi, (full, _dice, tail) => {
    if (!VALID_MOD_TAIL_RE.test(tail)) {
      if (/^hk\d*$/i.test(tail)) {
        warnings.push(`Modificador "${tail}" no reconocido — ¿quisiste kh1 (Mayor)?`);
      } else if (/^lk\d*$/i.test(tail)) {
        warnings.push(`Modificador "${tail}" no reconocido — ¿quisiste kl1 (Menor)?`);
      } else {
        warnings.push(`Modificador "${tail}" en "${full}" no reconocido (usa Mayor: kh1, Menor: kl1 o Explosivo: !).`);
      }
    }
    return full;
  });

  // 3. Unknown @stat references
  if (statList.length > 0) {
    const seenUnknown = new Set();
    raw.replace(/@([a-zA-Z0-9_áéíóúñÁÉÍÓÚÑ]+)/g, (full, tok) => {
      const folded = foldToken(tok);
      if (folded && !statMap.has(folded) && !seenUnknown.has(folded)) {
        seenUnknown.add(folded);
        const suggestion = findClosestStatToken(folded, statList);
        warnings.push(
          suggestion
            ? `Atributo "@${tok}" no encontrado — ¿quisiste @${suggestion}?`
            : `Atributo "@${tok}" no encontrado en la ficha.`
        );
      }
      return full;
    });
  }

  const mode = String(opts?.resultMode || '').trim();
  if (mode === 'max' || mode === 'min') {
    if (/\d*d\d+(?:![0-9]*|kh\d*|kl\d*)*k[hl]\d*/i.test(raw)) {
      warnings.push('La fórmula ya usa Mayor/Menor (kh/kl): usa modo "Total (suma)" para evitar conflictos.');
    } else if ((raw.match(/\d*d\d+/gi) || []).length >= 2) {
      warnings.push('En modo Máx/Mín solo cuenta un dado: los dados extra no se sumarán.');
    }
  }

  // 4. Readable summary
  let summary = raw.replace(
    /step\(\s*@?([a-zA-Z0-9_áéíóúñÁÉÍÓÚÑ]+)\s*,[^)]*\)(d\d+(?:![0-9]*|kh\d*|kl\d*)*|dF)?/gi,
    (_full, statTok, suffix) => {
      const found = statMap.get(foldToken(statTok));
      const label = found ? found.label : statTok;
      return `escala según ${label}${suffix ? ` (${suffix})` : ''}`;
    }
  );

  summary = summary.replace(
    /(\d*)d(\d+)((?:!\d*|kh\d*|kl\d*)*)(?:\[([a-z0-9_áéíóúñ-]+)\])?(?![a-z0-9_])/gi,
    (full, cnt, sides, modStr, roleName) => {
      const parts = describeDiceMods(modStr);
      if (roleName) parts.push(roleName);
      if (parts.length === 0) return full;
      const base = `${cnt || '1'}d${sides}`;
      return `${base} (${parts.join(', ')})`;
    }
  );

  summary = summary.replace(/@([a-zA-Z0-9_áéíóúñÁÉÍÓÚÑ]+)/g, (full, tok) => {
    const found = statMap.get(foldToken(tok));
    return found ? found.label : full;
  });

  summary = summary
    .replace(/\s*\*\s*/g, ' × ')
    .replace(/\s*\/\s*/g, ' ÷ ')
    .replace(/\s*\+\s*/g, ' + ')
    .replace(/(^|[(×÷+\s])\s*-\s*/g, '$1−')
    .replace(/\s*-\s*/g, ' − ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return { summary, warnings };
}

const STEP_EXPR_RE = /step\(\s*@?([a-zA-Z0-9_áéíóúñÁÉÍÓÚÑ]+)\s*,([^)]*)\)(d\d+(?:![0-9]*|kh\d*|kl\d*)*|dF)?/i;

/**
 * Parse the first step(@Stat, min:val, ...)dX expression from a formula.
 * @param {string} rawFormula
 * @returns {{ fullMatch: string, index: number, statKey: string, tiers: Array<{ min: number, val: string }>, suffix: string } | null}
 */
export function parseStepExpr(rawFormula) {
  const m = String(rawFormula || '').match(STEP_EXPR_RE);
  if (!m) return null;
  const tiers = String(m[2] || '')
    .split(',')
    .map((part) => {
      const colonIdx = part.indexOf(':');
      if (colonIdx <= 0) return null;
      const min = Number(part.slice(0, colonIdx).trim());
      const val = part.slice(colonIdx + 1).trim();
      if (!Number.isFinite(min) || !val) return null;
      return { min, val };
    })
    .filter(Boolean);
  return {
    fullMatch: m[0],
    index: m.index || 0,
    statKey: m[1],
    tiers,
    suffix: m[3] || ''
  };
}

/**
 * Build a normalized step(@Stat, min:val, ...)suffix expression sorted by threshold.
 * @param {{ statKey?: string, tiers?: Array<{ min: number, val: string }>, suffix?: string }} [spec]
 * @returns {string}
 */
export function buildStepExpr({ statKey = 'Nivel', tiers = [], suffix = '' } = {}) {
  const cleanStat = String(statKey || 'Nivel').trim().replace(/^@/, '') || 'Nivel';
  const validTiers = (Array.isArray(tiers) ? tiers : [])
    .map((t) => ({ min: Number(t?.min), val: String(t?.val ?? '').trim() }))
    .filter((t) => Number.isFinite(t.min) && t.val !== '')
    .sort((a, b) => a.min - b.min);
  if (validTiers.length === 0) return '';
  const body = validTiers.map((t) => `${t.min}:${t.val}`).join(', ');
  const cleanSuffix = String(suffix || '').trim();
  return `step(@${cleanStat}, ${body})${cleanSuffix}`;
}

/**
 * Replace an existing step(...) expression in rawFormula, or append a new one with op.
 * @param {string} rawFormula
 * @param {{ statKey?: string, tiers?: Array<{ min: number, val: string }>, suffix?: string }} stepObj
 * @param {'+'|'-'} [op]
 * @returns {string}
 */
export function replaceOrAppendStepExpr(rawFormula, stepObj, op = '+') {
  const cur = String(rawFormula || '').trim();
  const expr = buildStepExpr(stepObj);
  if (!expr) return cur;
  const parsed = parseStepExpr(cur);
  if (parsed) {
    return `${cur.slice(0, parsed.index)}${expr}${cur.slice(parsed.index + parsed.fullMatch.length)}`;
  }
  const sign = op === '-' ? '-' : '+';
  if (!cur) return sign === '-' ? `-${expr}` : expr;
  return `${cur}${sign}${expr}`;
}

/**
 * Format a compact 1-line sandbox roll test summary.
 * @param {{ total?: number, dice?: Array<{ chosen?: number, exploded?: boolean, dropped?: boolean }> }} rollRes
 * @returns {string}
 */
export function formatFormulaTestSummary(rollRes) {
  if (!rollRes || typeof rollRes !== 'object') return '';
  const total = Number(rollRes.total) || 0;
  const dice = Array.isArray(rollRes.dice) ? rollRes.dice : [];
  if (dice.length === 0) return `Ejemplo: Total ${total}`;
  const chips = dice.map((d) => `${d.chosen}${d.exploded ? '!' : ''}${d.dropped ? '✗' : ''}`).join(', ');
  return `Ejemplo: [${chips}] → Total ${total}`;
}
