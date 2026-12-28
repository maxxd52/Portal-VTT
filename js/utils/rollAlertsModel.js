/* ==========================================================================
   ROLL ALERTS MODEL: PURE PASSIVE & STATUS REMINDERS FOR ARMED ROLLS
   Zero DOM access, zero side effects — safe for Node unit tests.
   ========================================================================== */

import { formatConditionMetaSummary } from './conditionMetaModel.js?v=20261227a1';
import {
  findCompatibleComposeCandidate,
  formatComposePreview
} from './sequenceComposeModel.js?v=20261227a1';
import { normalizeItemUsage } from './tokenTemplateSync.js?v=20261227a1';

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const TAG_CANONICAL_ALIASES = {
  dano: 'damage',
  damage: 'damage',
  ataque: 'attack',
  attack: 'attack',
  curacion: 'heal',
  cura: 'heal',
  heal: 'heal',
  salvacion: 'saves',
  salvaciones: 'saves',
  save: 'saves',
  saves: 'saves',
  iniciativa: 'init',
  init: 'init'
};

/**
 * Normalize a single mechanical tag key (lowercase, no `#`, no diacritics, canonical aliases).
 * @param {string} raw
 * @returns {string}
 */
export function normalizeTagKey(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9:_-]/g, '');
  if (!cleaned) return '';
  return TAG_CANONICAL_ALIASES[cleaned] || cleaned;
}

/**
 * Normalize an array or comma/semicolon-separated string of mechanical tags.
 * @param {Array<string>|string} raw
 * @returns {Array<string>}
 */
export function normalizeTagList(raw) {
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;]+/)
      : [];
  const out = [];
  const seen = new Set();
  for (const item of items) {
    const key = normalizeTagKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

/**
 * Collect all active mechanical tags for a roll context (auto + item + step).
 * @param {object} [context]
 * @returns {Set<string>}
 */
export function collectActiveRollTags(context = {}) {
  const tags = new Set();
  const phase = normalizeTagKey(context?.stepPhase || '');
  if (phase) tags.add(phase);

  const kind = normalizeTagKey(context?.itemKind || '');
  if (kind) {
    tags.add(kind);
    tags.add(`kind:${kind}`);
  }

  const source = String(context?.source || '').trim().toLowerCase();
  const label = String(context?.label || '');
  if (source === 'initiative' || /\biniciativa\b/i.test(label)) {
    tags.add('init');
  }
  if (Boolean(context?.isSave) || source === 'request' || /\bsalv/i.test(label)) {
    tags.add('saves');
  }

  const statKey = normalizeTagKey(context?.statKey || '');
  if (statKey) tags.add(statKey);

  const formula = String(context?.formula || '');
  if (formula) {
    for (const m of formula.matchAll(/@([a-z0-9_]+)/gi)) {
      const k = normalizeTagKey(m[1]);
      if (k) tags.add(k);
    }
  }

  for (const t of normalizeTagList(context?.itemTags)) tags.add(t);
  for (const t of normalizeTagList(context?.stepTags)) tags.add(t);
  return tags;
}

/**
 * Determine whether an alert passive scope matches the current roll context.
 * @param {string} scope
 * @param {{ source?: string, statKey?: string, isSave?: boolean, formula?: string, label?: string, stepPhase?: string, itemTags?: Array<string>, stepTags?: Array<string> }} [context]
 * @returns {boolean}
 */
export function matchesAlertScope(scope, context = {}) {
  const cleanScope = String(scope || 'all').trim().toLowerCase() || 'all';
  if (cleanScope === 'all') return true;
  if (cleanScope.startsWith('phase:')) {
    const wantPhase = normalizeTagKey(cleanScope.slice(6));
    if (!wantPhase) return false;
    return collectActiveRollTags(context).has(wantPhase);
  }
  if (cleanScope.startsWith('tag:')) {
    const wantTag = normalizeTagKey(cleanScope.slice(4));
    if (!wantTag) return false;
    return collectActiveRollTags(context).has(wantTag);
  }
  if (cleanScope.startsWith('kind:')) {
    const wantKind = cleanScope.slice(5).trim();
    return Boolean(wantKind && String(context?.itemKind || '').trim().toLowerCase() === wantKind);
  }

  const source = String(context?.source || '').trim().toLowerCase();
  const label = String(context?.label || '');
  if (cleanScope === 'init') {
    return source === 'initiative' || /\biniciativa\b/i.test(label);
  }
  if (cleanScope === 'saves') {
    return Boolean(context?.isSave) || source === 'request' || /\bsalv/i.test(label);
  }

  const statKey = String(context?.statKey || '').trim().toLowerCase();
  if (statKey && statKey === cleanScope) return true;

  const formula = String(context?.formula || '');
  if (!formula) return false;
  const re = new RegExp(`@${escapeRegex(cleanScope)}(?![a-z0-9_])`, 'i');
  return re.test(formula);
}

/**
 * Match an alert passive against scope AND optional requireTags (AND semantics).
 * @param {object} passive
 * @param {object} [context]
 * @returns {boolean}
 */
export function matchesAlertPassive(passive, context = {}) {
  if (!passive || passive.mode !== 'alert') return false;
  if (!matchesAlertScope(passive.scope, context)) return false;
  const reqTags = normalizeTagList(passive.requireTags);
  if (reqTags.length === 0) return true;
  const activeTags = collectActiveRollTags(context);
  return reqTags.every((t) => activeTags.has(t));
}

/**
 * Collect status and passive alert reminders for a token's armed roll.
 * @param {{
 *   tok: object,
 *   statusDefs?: Array<object>,
 *   normalizeItem: (item: object) => object,
 *   resolveFormula?: (formula: string) => string,
 *   formatHandSummary?: (hand: Array, mod?: number) => string,
 *   parseFormula?: (resolved: string) => { hand: Array, modifier: number, hasDice: boolean }
 * }} deps
 * @param {{ source?: string, statKey?: string, isSave?: boolean, formula?: string, label?: string, activeInvUid?: string }} [context]
 * @returns {Array<object>}
 */
export function collectRollAlerts(deps = {}, context = {}) {
  const tok = deps?.tok;
  if (!tok || typeof tok !== 'object') return [];

  const alerts = [];
  const statusDefs = Array.isArray(deps.statusDefs) ? deps.statusDefs : [];
  const statusMap = new Map(statusDefs.map((s) => [String(s?.key || '').trim(), s]));

  const conditions = Array.isArray(tok.conditions) ? tok.conditions : [];
  for (const rawKey of conditions) {
    const key = String(rawKey || '').trim();
    if (!key) continue;
    const def = statusMap.get(key) || { key, label: key, color: '#8b5cf6', icon: 'mark', note: '' };
    const baseLabel = String(def.label || key).trim() || key;
    const metaTxt = formatConditionMetaSummary(tok.conditionMeta?.[key]);
    alerts.push({
      kind: 'status',
      key,
      label: metaTxt ? `${baseLabel} (${metaTxt})` : baseLabel,
      color: String(def.color || '#8b5cf6'),
      icon: String(def.icon || 'mark'),
      note: String(def.note || '').trim()
    });
  }

  const normalizeItem = typeof deps.normalizeItem === 'function'
    ? deps.normalizeItem
    : (it) => ({ passives: Array.isArray(it?.passives) ? it.passives : [], steps: Array.isArray(it?.steps) ? it.steps : [] });
  const activeInvUid = String(context?.activeInvUid || '').trim();
  const inventory = Array.isArray(tok.inventory) ? tok.inventory : [];

  for (const inv of inventory) {
    if (!inv || inv.active === false) continue;
    const invUid = String(inv.uid || '').trim();
    if (activeInvUid && invUid && invUid === activeInvUid) continue;

    const norm = normalizeItem(inv);
    const matchingPassives = (norm.passives || []).filter(
      (p) => p && p.mode === 'alert' && String(p.note || '').trim() && matchesAlertPassive(p, context)
    );
    if (matchingPassives.length === 0) continue;

    const match = findCompatibleComposeCandidate({ mode: 'roll_armed', hasDiceInHand: true }, inv, norm);
    const { usageMode } = normalizeItemUsage(inv);
    const hasUses = usageMode === 'permanent' || (Number(inv.uses) || 0) > 0;
    const buildCompose = (formulaStr) => {
      if (!formulaStr || !hasUses) return null;
      let previewText = '';
      if (typeof deps.resolveFormula === 'function') {
        const resolved = deps.resolveFormula(formulaStr);
        if (typeof deps.parseFormula === 'function' && typeof deps.formatHandSummary === 'function') {
          const parsed = deps.parseFormula(resolved);
          if (parsed?.hasDice) previewText = deps.formatHandSummary(parsed.hand, parsed.modifier);
          else if (resolved) previewText = resolved;
        } else if (resolved) {
          previewText = resolved;
        }
      }
      return {
        tokenId: String(tok.id || ''),
        invUid,
        itemName: String(inv.name || 'Complemento').trim() || 'Complemento',
        itemColor: String(inv.color || '#8b5cf6').trim() || '#8b5cf6',
        formula: formulaStr,
        preview: formatComposePreview({ kind: 'roll', formula: formulaStr }, previewText),
        usageMode,
        lightMeters: Boolean(inv.lightMeters)
      };
    };

    for (const p of matchingPassives) {
      const bonusFormula = String(p.bonusFormula || '').trim() || (match?.kind === 'roll' ? match.formula : '');
      alerts.push({
        kind: 'passive',
        invUid,
        sourceName: String(inv.name || 'Pasivo').trim() || 'Pasivo',
        note: String(p.note || '').trim(),
        scope: String(p.scope || 'all').trim() || 'all',
        color: String(inv.color || '#8b5cf6').trim() || '#8b5cf6',
        compose: buildCompose(bonusFormula)
      });
    }
  }

  return alerts;
}

/**
 * Collects unique normalized mechanical tags from systemConfig.tagsSchema, compendium items, and token inventories.
 * @param {object} state
 * @returns {string[]}
 */
export function collectSystemTagSuggestions(state) {
  const set = new Set();
  const addAll = (raw) => {
    for (const tag of normalizeTagList(raw)) {
      if (tag) set.add(tag);
    }
  };
  const scanItem = (it) => {
    if (!it || typeof it !== 'object') return;
    addAll(it.tags);
    if (Array.isArray(it.steps)) {
      for (const st of it.steps) addAll(st?.tags);
    }
    if (Array.isArray(it.passives)) {
      for (const p of it.passives) addAll(p?.requireTags);
    }
  };

  addAll(state?.systemConfig?.tagsSchema);
  const compItems = state?.compendium?.items;
  if (Array.isArray(compItems)) {
    for (const it of compItems) scanItem(it);
  }
  const tokens = state?.tokens;
  if (Array.isArray(tokens)) {
    for (const tok of tokens) {
      if (Array.isArray(tok?.inventory)) {
        for (const it of tok.inventory) scanItem(it);
      }
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/**
 * Appends a mechanical tag to a comma-separated tag string without duplicates.
 * @param {string} rawCsv
 * @param {string} tag
 * @returns {string}
 */
export function appendTagToCsv(rawCsv, tag) {
  const existing = normalizeTagList(rawCsv);
  const next = normalizeTagList([...existing, tag]);
  return next.join(', ');
}

/**
 * Find indices of alert passive creator blocks that are missing a non-empty passiveNote.
 * @param {Array<object>} blocks
 * @returns {Array<number>}
 */
export function findEmptyAlertBlockIndices(blocks) {
  if (!Array.isArray(blocks)) return [];
  const empty = [];
  blocks.forEach((b, idx) => {
    if (b && b.type === 'modify' && b.effectMode === 'passive' && b.passiveMode === 'alert') {
      if (!String(b.passiveNote || '').trim()) empty.push(idx);
    }
  });
  return empty;
}
