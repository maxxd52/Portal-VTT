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
