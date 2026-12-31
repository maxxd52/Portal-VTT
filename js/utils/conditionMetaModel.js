/**
 * Pure helpers for optional per-condition duration (rounds) and levels (stacks)
 * stored in `tok.conditionMeta`, keeping `tok.conditions: string[]` backward-compatible.
 */

export function clampConditionCounter(val) {
  const n = Math.round(Number(val) || 0);
  return Math.max(0, Math.min(99, n));
}

export function normalizeConditionMeta(rawMeta, activeConditions = []) {
  if (!rawMeta || typeof rawMeta !== 'object') return {};
  const activeSet = new Set(Array.isArray(activeConditions) ? activeConditions : []);
  const out = {};
  for (const key of activeSet) {
    const entry = rawMeta[key];
    if (!entry || typeof entry !== 'object') continue;
    const rounds = clampConditionCounter(entry.rounds);
    const stacks = clampConditionCounter(entry.stacks);
    if (rounds > 0 || stacks > 0) {
      out[key] = {
        ...(rounds > 0 ? { rounds } : {}),
        ...(stacks > 0 ? { stacks } : {})
      };
    }
  }
  return out;
}

export function formatConditionPipLabel(meta) {
  if (!meta || typeof meta !== 'object') return '';
  const stacks = clampConditionCounter(meta.stacks);
  if (stacks > 0) return String(stacks);
  const rounds = clampConditionCounter(meta.rounds);
  if (rounds > 0) return `${rounds}r`;
  return '';
}

export function formatConditionMetaSummary(meta) {
  if (!meta || typeof meta !== 'object') return '';
  const parts = [];
  const stacks = clampConditionCounter(meta.stacks);
  const rounds = clampConditionCounter(meta.rounds);
  if (stacks > 0) parts.push(`Nv.${stacks}`);
  if (rounds > 0) parts.push(`${rounds}r`);
  return parts.join(' · ');
}

export function tickTokenConditionsOnRoundAdvance(tokens, deltaRounds = 1) {
  const step = Math.max(0, Math.trunc(Number(deltaRounds) || 0));
  if (!Array.isArray(tokens) || step <= 0) return { changed: false, expired: [] };

  let changed = false;
  const expired = [];

  for (const tok of tokens) {
    if (!tok || !tok.conditionMeta || typeof tok.conditionMeta !== 'object') continue;
    const conds = Array.isArray(tok.conditions) ? tok.conditions : [];
    const nextMeta = { ...tok.conditionMeta };
    const expiredKeys = [];

    for (const key of Object.keys(nextMeta)) {
      if (!conds.includes(key)) {
        delete nextMeta[key];
        changed = true;
        continue;
      }
      const entry = nextMeta[key];
      const curRounds = clampConditionCounter(entry?.rounds);
      if (curRounds <= 0) continue;
      const nextRounds = Math.max(0, curRounds - step);
      changed = true;
      if (nextRounds <= 0) {
        delete nextMeta[key];
        expiredKeys.push(key);
        expired.push({ tokenId: tok.id, tokenName: tok.name || '', condKey: key });
      } else {
        nextMeta[key] = { ...entry, rounds: nextRounds };
      }
    }

    if (expiredKeys.length > 0) {
      const expSet = new Set(expiredKeys);
      tok.conditions = conds.filter((c) => !expSet.has(c));
    }
    if (Object.keys(nextMeta).length > 0) {
      tok.conditionMeta = nextMeta;
    } else if (tok.conditionMeta) {
      delete tok.conditionMeta;
    }
  }

  return { changed, expired };
}

/**
 * Builds a concise turn-start reminder from active conditions and optional conditionMeta
 * across one or more tokens in a combat entry. Pure, zero DOM access.
 * @param {object|Array<object>} tokens
 * @param {Array<{ key: string, label?: string }>} [statusDefs]
 * @param {{ entryLabel?: string, includeHidden?: boolean }} [opts]
 * @returns {{ tokenLabel: string, items: Array<{ key: string, label: string, summary: string }>, message: string }|null}
 */
export function buildTurnConditionReminder(tokens, statusDefs = [], opts = {}) {
  const list = (Array.isArray(tokens) ? tokens : [tokens]).filter(Boolean);
  const includeHidden = opts.includeHidden !== false;
  const visible = includeHidden ? list : list.filter((t) => !t.hidden);
  const aliveTokens = visible.filter(
    (t) => !(t._redacted ? Boolean(t.defeated) : (Number(t.maxHp) > 0 && (Number(t.hp) || 0) <= 0))
  );
  if (!aliveTokens.length) return null;

  const labelByKey = new Map();
  if (Array.isArray(statusDefs)) {
    for (const def of statusDefs) {
      if (def?.key) labelByKey.set(def.key, String(def.label || def.key));
    }
  }

  const mergedMeta = new Map();
  const order = [];
  for (const tok of aliveTokens) {
    const conds = Array.isArray(tok.conditions) ? tok.conditions : [];
    const metaObj = tok.conditionMeta && typeof tok.conditionMeta === 'object' ? tok.conditionMeta : {};
    for (const key of conds) {
      if (!key) continue;
      if (!mergedMeta.has(key)) {
        mergedMeta.set(key, { rounds: 0, stacks: 0 });
        order.push(key);
      }
      const acc = mergedMeta.get(key);
      const entry = metaObj[key];
      if (entry && typeof entry === 'object') {
        acc.rounds = Math.max(acc.rounds, clampConditionCounter(entry.rounds));
        acc.stacks = Math.max(acc.stacks, clampConditionCounter(entry.stacks));
      }
    }
  }

  if (!order.length) return null;

  const items = order.map((key) => {
    const label = labelByKey.get(key) || key;
    const summary = formatConditionMetaSummary(mergedMeta.get(key));
    return { key, label, summary };
  });

  const tokenLabel = String(opts.entryLabel || aliveTokens[0]?.name || 'Ficha').trim() || 'Ficha';
  const formatted = items.map((it) => (it.summary ? `${it.label} (${it.summary})` : it.label));
  return {
    tokenLabel,
    items,
    message: `Turno de ${tokenLabel} · Estados: ${formatted.join(', ')}`
  };
}
