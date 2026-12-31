/* ==========================================================================
   SHEET SCHEMA SELECTOR: PURE STAT, TAB, BLOCK, STATUS & ITEM NORMALIZATION
   ========================================================================== */

import { DEFAULT_SHEET_SCHEMA, DEFAULT_STATUS_DEFS } from '../core/model.js?v=20261227a1';
import { BAND_LAYOUT_SPANS, normalizeBandLayout } from './sheetLayoutModel.js?v=20261227a1';
import { normalizeAlertTiming, normalizeTagList } from './rollAlertsModel.js?v=20261227a1';
import { normalizeItemVariants, normalizeVariantMode } from './sequenceVariantsModel.js?v=20261227a1';

export const DEFAULT_ITEM_TYPES = [
  { key: 'weapon', label: 'Arma', icon: 'sword' },
  { key: 'armor', label: 'Armadura', icon: 'shield' },
  { key: 'equipment', label: 'Equipo', icon: 'backpack' },
  { key: 'spell', label: 'Conjuro', icon: 'wand' },
  { key: 'ability', label: 'Rasgo', icon: 'sparkle' },
  { key: 'consumable', label: 'Consumible', icon: 'potion' }
];

export function sanitizeItemPassives(rawPassives) {
  if (!Array.isArray(rawPassives)) return [];
  return rawPassives
    .map((p) => {
      if (!p || typeof p !== 'object') return null;
      if (p.mode === 'alert') {
        const rawNote = String(p.note || '').trim();
        const bonusFormula = String(p.bonusFormula || '').trim();
        const note = rawNote || (bonusFormula ? `Bono ${bonusFormula}` : '');
        if (!note) return null;
        const requireTags = normalizeTagList(p.requireTags);
        const tags = normalizeTagList(p.tags);
        const timing = normalizeAlertTiming(p.timing);
        return {
          mode: 'alert',
          scope: String(p.scope || 'all').trim() || 'all',
          note,
          ...(bonusFormula ? { bonusFormula } : {}),
          ...(requireTags.length > 0 ? { requireTags } : {}),
          ...(tags.length > 0 ? { tags } : {}),
          ...(timing !== 'before' ? { timing } : {})
        };
      }
      const target = String(p.target || '').trim();
      const rawF = String(p.formula || '').trim();
      const val = Number(p.value) || 0;
      if (!target || (!rawF && val === 0)) return null;
      return {
        target,
        value: rawF ? 0 : val,
        ...(rawF ? { formula: rawF } : {})
      };
    })
    .filter(Boolean);
}

/**
 * Compute passive bonus breakdown for a token's target stat/key from active inventory items.
 * @param {object} tok
 * @param {string} targetKey
 * @param {((expr: string) => number) | null} [evalFormula]
 * @returns {{ total: number, sources: Array<{ name: string, value: number }> }}
 */
export function getTokenPassiveBonusBreakdown(tok, targetKey, evalFormula = null) {
  const key = String(targetKey || '').trim();
  if (!tok || !key || !Array.isArray(tok.inventory)) return { total: 0, sources: [] };
  let total = 0;
  const sources = [];
  for (const inv of tok.inventory) {
    if (!inv || inv.active === false) continue;
    const passives = SheetSchemaSelectorMethods.normalizeItemSchema(inv).passives;
    let itemSum = 0;
    for (const p of passives) {
      if (!p || p.mode === 'alert' || p.target !== key) continue;
      const val = p.formula && typeof evalFormula === 'function'
        ? (Number(evalFormula(p.formula)) || 0)
        : (Number(p.value) || 0);
      itemSum += val;
    }
    if (itemSum !== 0) {
      total += itemSum;
      sources.push({ name: String(inv.name || 'Complemento').trim() || 'Complemento', value: itemSum });
    }
  }
  return { total, sources };
}

/**
 * Format a passive bonus breakdown into a compact tooltip string.
 * @param {{ total?: number, sources?: Array<{ name: string, value: number }> }} breakdown
 * @returns {string}
 */
export function formatPassiveBreakdownTooltip(breakdown) {
  const sources = Array.isArray(breakdown?.sources) ? breakdown.sources : [];
  if (sources.length === 0) return '';
  return sources
    .map((s) => `${s.name} (${s.value >= 0 ? `+${s.value}` : s.value})`)
    .join(', ');
}

export const STARTER_TEMPLATE_OPTIONS = [
  { key: 'none', label: 'Sin plantilla' },
  { key: 'attack_damage', label: 'Ataque + Daño' },
  { key: 'save_area', label: 'Área + Salvación' },
  { key: 'utility_roll', label: 'Tirada simple' },
  { key: 'heal_consumable', label: 'Curación' },
  { key: 'passive_alert', label: 'Pasivo / Aviso' }
];

const STARTER_TEMPLATE_KEYS = new Set(STARTER_TEMPLATE_OPTIONS.map((o) => o.key));

export function buildStarterBlocksForTemplate(templateKey, { stats = [], statuses = [] } = {}) {
  const key = String(templateKey || 'none').trim();
  const firstStat = stats[0] ? stats[0].key : 'str';
  const firstAlias = stats[0]?.alias || firstStat;
  const secondStat = stats[1] ? stats[1].key : firstStat;
  const firstCond = statuses[0]?.key || 'confused';

  if (key === 'attack_damage') {
    return [
      { type: 'targets', label: 'Objetivos', shape: 'targets', maxTargets: 1, radiusCells: 2, message: '' },
      {
        type: 'roll',
        rollKind: 'self',
        label: 'Ataque',
        formula: `1d20+@${firstAlias}`,
        statKey: secondStat,
        dc: 13,
        resultMode: 'inherit',
        successThreshold: 6,
        message: '',
        allowHpAction: false,
        isHeal: false
      },
      {
        type: 'roll',
        rollKind: 'self',
        label: 'Daño',
        formula: `1d8+@${firstAlias}`,
        statKey: secondStat,
        dc: 13,
        resultMode: 'inherit',
        successThreshold: 6,
        message: '',
        allowHpAction: true,
        isHeal: false
      }
    ];
  }
  if (key === 'save_area') {
    return [
      { type: 'targets', label: 'Área', shape: 'area', maxTargets: 6, radiusCells: 3, message: '' },
      {
        type: 'roll',
        rollKind: 'request',
        label: 'Salvación',
        formula: '1d20',
        statKey: secondStat,
        dc: 13,
        resultMode: 'inherit',
        successThreshold: 6,
        message: '',
        allowHpAction: false,
        isHeal: false
      },
      {
        type: 'roll',
        rollKind: 'self',
        label: 'Daño',
        formula: '3d6',
        statKey: secondStat,
        dc: 13,
        resultMode: 'inherit',
        successThreshold: 6,
        message: '',
        allowHpAction: true,
        isHeal: false
      }
    ];
  }
  if (key === 'utility_roll') {
    return [
      {
        type: 'roll',
        rollKind: 'self',
        label: 'Tirada',
        formula: `1d20+@${firstAlias}`,
        statKey: secondStat,
        dc: 13,
        resultMode: 'inherit',
        successThreshold: 6,
        message: '',
        allowHpAction: false,
        isHeal: false
      }
    ];
  }
  if (key === 'heal_consumable') {
    return [
      { type: 'targets', label: 'Objetivos', shape: 'targets', maxTargets: 1, radiusCells: 2, message: '' },
      {
        type: 'modify',
        label: 'Curación',
        effectMode: 'heal',
        targetScope: 'targets',
        resourceKey: 'hp',
        amount: 6,
        amountFormula: '1d8+2',
        conditionKey: firstCond,
        message: ''
      }
    ];
  }
  if (key === 'passive_alert') {
    return [
      {
        type: 'modify',
        label: 'Pasivo',
        effectMode: 'passive',
        passiveMode: 'alert',
        passiveScope: 'all',
        passiveRequireTags: '',
        passiveNote: 'Bono situacional',
        passiveBonusFormula: '+1d4',
        passiveTarget: 'ac',
        passiveValue: 0,
        passiveFormula: '',
        message: ''
      }
    ];
  }
  return [];
}

export const SheetSchemaSelectorMethods = {
  normalizeStatKey(raw) {
    return String(raw || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  },

  getSheetStatsDef(state, tok = null) {
    const blocks = this.getSystemSheetBlocks(state, tok);
    if (Array.isArray(state?.systemConfig?.sheetBlocks) || blocks.length > 0) {
      return blocks
        .filter((b) => b && b.kind === 'number')
        .map((b) => {
          const key = this.normalizeStatKey(b.key || b.label) || 'stat';
          return {
            key,
            label: String(b.label || key).trim() || key,
            alias: key,
            tabId: String(b.tabId || 'attrs')
          };
        });
    }
    const base = Array.isArray(state?.sheetSchema) && state.sheetSchema.length > 0
      ? state.sheetSchema
      : DEFAULT_SHEET_SCHEMA;
    const seen = new Set();
    const out = [];
    for (const entry of base) {
      const key = this.normalizeStatKey(entry?.key || entry?.label);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const label = String(entry?.label || key).trim() || key.toUpperCase();
      const alias = this.normalizeStatKey(entry?.alias || label) || key;
      const tabId = String(entry?.tabId || 'attrs');
      out.push({ key, label, alias, tabId });
    }
    if (tok && tok.stats && typeof tok.stats === 'object') {
      const coreDndKeys = new Set(['str', 'dex', 'con', 'int', 'wis', 'cha']);
      for (const rawKey of Object.keys(tok.stats)) {
        const key = this.normalizeStatKey(rawKey);
        if (!key || seen.has(key)) continue;
        if (coreDndKeys.has(key) && Number(tok.stats[rawKey]) === 0) continue;
        seen.add(key);
        const label = rawKey.length <= 4 ? rawKey.toUpperCase() : rawKey;
        out.push({ key, label, alias: key, tabId: 'attrs' });
      }
    }
    return out;
  },

  getSystemSheetTypes(state) {
    const cfg = state?.systemConfig || {};
    const defaultTabs = this._getDefaultSheetTabs(state);
    const defaultBlocks = Array.isArray(cfg.sheetBlocks)
      ? cfg.sheetBlocks.map((b) => this.normalizeSheetBlock(b)).filter(Boolean)
      : [];
    const normalizeRowEntry = (r) => ({
      id: String(r.id),
      tabId: String(r.tabId || 'attrs'),
      layout: normalizeBandLayout(r.layout),
      ...(String(r.title || '').trim() ? { title: String(r.title).trim() } : {}),
      ...(r.collapsible ? { collapsible: true } : {})
    });
    const defaultRows = Array.isArray(cfg.sheetRows)
      ? cfg.sheetRows.filter((r) => r && r.id).map(normalizeRowEntry)
      : [];
    const rawTypes = Array.isArray(cfg.sheetTypes) ? cfg.sheetTypes : [];
    if (rawTypes.length === 0) {
      return [{ id: 'default', label: 'Personaje', sheetTabs: defaultTabs, sheetBlocks: defaultBlocks, sheetRows: defaultRows }];
    }
    const seen = new Set();
    const out = [];
    for (const raw of rawTypes) {
      if (!raw || typeof raw !== 'object') continue;
      const id = String(raw.id || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const isDefault = id === 'default';
      const tabs = isDefault
        ? defaultTabs
        : (Array.isArray(raw.sheetTabs) ? raw.sheetTabs : [])
            .map((t) => ({
              id: String(t?.id || '').trim(),
              label: String(t?.label || '').trim() || 'Pestaña',
              mode: t?.mode === 'items' ? 'items' : 'fixed',
              sumTotal: Boolean(t?.sumTotal)
            }))
            .filter((t) => t.id);
      const blocks = isDefault
        ? defaultBlocks
        : (Array.isArray(raw.sheetBlocks) ? raw.sheetBlocks : []).map((b) => this.normalizeSheetBlock(b)).filter(Boolean);
      const rows = isDefault
        ? defaultRows
        : (Array.isArray(raw.sheetRows) ? raw.sheetRows : []).filter((r) => r && r.id).map(normalizeRowEntry);
      out.push({
        id,
        label: String(raw.label || (isDefault ? 'Personaje' : 'Ficha')).trim() || 'Ficha',
        sheetTabs: tabs.length > 0 ? tabs : [{ id: 'attrs', label: 'Atributos', mode: 'fixed', sumTotal: false }],
        sheetBlocks: blocks,
        sheetRows: rows
      });
    }
    const defIdx = out.findIndex((t) => t.id === 'default');
    if (defIdx < 0) {
      out.unshift({ id: 'default', label: 'Personaje', sheetTabs: defaultTabs, sheetBlocks: defaultBlocks, sheetRows: defaultRows });
    } else if (defIdx > 0) {
      const [defEntry] = out.splice(defIdx, 1);
      out.unshift(defEntry);
    }
    return out;
  },

  resolveSheetTypeId(state, tokOrId = null) {
    const rawId = typeof tokOrId === 'string'
      ? tokOrId.trim()
      : String(tokOrId?.sheetTypeId || '').trim();
    if (!rawId || rawId === 'default') return 'default';
    const types = Array.isArray(state?.systemConfig?.sheetTypes) ? state.systemConfig.sheetTypes : [];
    return types.some((t) => t && t.id === rawId) ? rawId : 'default';
  },

  _getDefaultSheetTabs(state) {
    const cfg = state?.systemConfig || {};
    if (Array.isArray(cfg.sheetTabs) && cfg.sheetTabs.length > 0) {
      return cfg.sheetTabs
        .map((t) => ({
          id: String(t?.id || '').trim(),
          label: String(t?.label || '').trim() || 'Pestaña',
          mode: t?.mode === 'items' ? 'items' : 'fixed',
          sumTotal: Boolean(t?.sumTotal)
        }))
        .filter((t) => t.id);
    }
    const enabled = cfg.enabledTabs || { skills: true, traits: true, inventory: true };
    const customTabs = Array.isArray(cfg.customTabs) ? cfg.customTabs : [];
    const list = [{ id: 'attrs', label: 'Atributos', mode: 'fixed', sumTotal: false }];
    customTabs.forEach((ct) =>
      list.push({
        id: ct.id,
        label: ct.label,
        mode: ct.mode === 'items' ? 'items' : 'fixed',
        sumTotal: Boolean(ct.sumTotal)
      })
    );
    if (enabled.skills !== false) list.push({ id: 'skills', label: 'Habilidades', mode: 'preset_skills' });
    if (enabled.traits !== false) list.push({ id: 'traits', label: 'Rasgos', mode: 'preset_traits' });
    if (enabled.inventory !== false) {
      list.push(
        { id: 'equipment', label: 'Equipo', mode: 'items' },
        { id: 'consumable', label: 'Consum.', mode: 'items' },
        { id: 'ability', label: 'Capac.', mode: 'items' }
      );
    }
    return list;
  },

  getSystemSheetTabs(state, tokOrId = null) {
    const typeId = this.resolveSheetTypeId(state, tokOrId);
    if (typeId !== 'default') {
      const entry = this.getSystemSheetTypes(state).find((t) => t.id === typeId);
      if (entry) return entry.sheetTabs;
    }
    return this._getDefaultSheetTabs(state);
  },

  getSystemItemTabs(state, tokOrId = null) {
    const legacyTabs = this.getSystemSheetTabs(state, tokOrId)
      .filter((t) => t.mode === 'items')
      .map((t) => ({ id: t.id, label: t.label, mode: 'items' }));
    const seen = new Set(legacyTabs.map((t) => t.id));
    const containers = this.getSystemSheetBlocks(state, tokOrId)
      .filter((b) => b && b.kind === 'container' && b.id && !seen.has(b.id))
      .map((b) => {
        seen.add(b.id);
        return {
          id: b.id,
          label: b.label || 'Contenedor',
          mode: 'container',
          tabId: b.tabId || 'attrs',
          blockId: b.id,
          ...(Array.isArray(b.acceptedKinds) && b.acceptedKinds.length > 0 ? { acceptedKinds: b.acceptedKinds } : {})
        };
      });
    return [...legacyTabs, ...containers];
  },

  resolveItemTabId(state, rawKind, tokOrId = null) {
    const itemTabs = this.getSystemItemTabs(state, tokOrId);
    if (!itemTabs.length) return 'equipment';
    const k = String(rawKind || '').trim();
    if (k) {
      const byAccepted = itemTabs.find((t) => Array.isArray(t.acceptedKinds) && t.acceptedKinds.includes(k));
      if (byAccepted) return byAccepted.id;
    }
    if (itemTabs.some((t) => t.id === k)) return k;
    const legacy = k === 'consumable' ? 'consumable' : k === 'ability' || k === 'spell' ? 'ability' : 'equipment';
    if (itemTabs.some((t) => t.id === legacy)) return legacy;
    return itemTabs[0].id;
  },

  normalizeSheetBlock(blk) {
    if (!blk || typeof blk !== 'object') return null;
    const rawBandId = typeof blk.bandId === 'string' ? blk.bandId.trim() : '';
    const bandLayout = rawBandId ? normalizeBandLayout(blk.bandLayout) : undefined;
    const bandMeta = rawBandId
      ? {
          bandId: rawBandId,
          bandLayout,
          bandCol: Math.max(0, Math.min(BAND_LAYOUT_SPANS[bandLayout].length - 1, Math.trunc(Number(blk.bandCol) || 0)))
        }
      : {};
    if (blk.kind === 'roll') {
      return {
        ...blk,
        ...bandMeta,
        kind: 'text',
        textMode: 'fixed',
        fixedText: String(blk.fixedText || ''),
        clickAction: 'roll',
        formula: String(blk.formula || '1d20'),
        resultMode: blk.resultMode || 'inherit',
        successThreshold: Number(blk.successThreshold) || 6,
        isInitiative: blk.isInitiative !== undefined ? Boolean(blk.isInitiative) : blk.key === 'init',
        compact: Boolean(blk.compact)
      };
    }
    if (blk.kind === 'number') {
      const valueMode = ['manual', 'score', 'calc', 'die'].includes(blk.valueMode) ? blk.valueMode : 'manual';
      const rollMode = ['none', 'base', 'custom', 'sequence'].includes(blk.rollMode) ? blk.rollMode : 'base';
      const hasSeq = rollMode === 'sequence' || Array.isArray(blk.steps);
      const seqNorm = hasSeq ? this.normalizeItemSchema({ steps: blk.steps, tags: blk.tags }) : null;
      return {
        ...blk,
        ...bandMeta,
        valueMode,
        rollMode,
        hideValue: Boolean(blk.hideValue),
        showSign: Boolean(blk.showSign),
        suffix: String(blk.suffix || ''),
        hasCheck: Boolean(blk.hasCheck),
        checkBonus: Number(blk.checkBonus) || 0,
        checkFormula: String(blk.checkFormula || '').trim(),
        checkRanks: Number(blk.checkRanks) === 2 ? 2 : 1,
        resultMode: blk.resultMode || 'inherit',
        successThreshold: Number(blk.successThreshold) || 6,
        isInitiative: Boolean(blk.isInitiative),
        compact: Boolean(blk.compact),
        ...(hasSeq
          ? {
              sequenceName: String(blk.sequenceName || '').trim(),
              tags: seqNorm.tags,
              steps: seqNorm.steps
            }
          : {})
      };
    }
    if (blk.kind === 'resource') {
      const maxMode = ['fixed', 'free', 'calc'].includes(blk.maxMode)
        ? blk.maxMode
        : (Number(blk.max) || 0) === 0
          ? 'free'
          : 'fixed';
      const resStyle = ['auto', 'bar', 'pips', 'counter', 'clock'].includes(blk.resStyle) ? blk.resStyle : 'auto';
      return {
        ...blk,
        ...bandMeta,
        maxMode,
        maxFormula: String(blk.maxFormula || ''),
        editableMax: blk.editableMax !== undefined ? Boolean(blk.editableMax) : blk.key === 'hp',
        resStyle,
        hasTemp: Boolean(blk.hasTemp),
        startEmpty: Boolean(blk.startEmpty),
        rollMode: blk.rollMode === 'custom' ? 'custom' : 'none',
        formula: String(blk.formula || ''),
        resultMode: blk.resultMode || 'inherit',
        successThreshold: Number(blk.successThreshold) || 6,
        consumeOnRoll: Boolean(blk.consumeOnRoll),
        compact: Boolean(blk.compact)
      };
    }
    if (blk.kind === 'container') {
      return {
        ...blk,
        ...bandMeta,
        kind: 'container',
        collapsible: blk.collapsible !== false,
        compact: Boolean(blk.compact),
        placeholder: String(blk.placeholder || ''),
        acceptedKinds: Array.isArray(blk.acceptedKinds)
          ? [...new Set(blk.acceptedKinds.map((k) => String(k || '').trim()).filter(Boolean))]
          : [],
        maxSlots: Math.max(0, Math.min(999, Math.trunc(Number(blk.maxSlots) || 0))),
        maxSlotsFormula: String(blk.maxSlotsFormula || '').trim()
      };
    }
    const textMode = ['input', 'fixed', 'select', 'tags'].includes(blk.textMode) ? blk.textMode : 'input';
    const clickAction = ['none', 'roll', 'announce', 'sequence'].includes(blk.clickAction) ? blk.clickAction : 'none';
    const hasSeq = clickAction === 'sequence' || Array.isArray(blk.steps);
    const seqNorm = hasSeq ? this.normalizeItemSchema({ steps: blk.steps, tags: blk.tags }) : null;
    return {
      ...blk,
      ...bandMeta,
      kind: 'text',
      textMode,
      fixedText: String(blk.fixedText || ''),
      options: Array.isArray(blk.options) ? blk.options.map((o) => String(o).trim()).filter(Boolean) : [],
      clickAction,
      formula: String(blk.formula || ''),
      resultMode: blk.resultMode || 'inherit',
      successThreshold: Number(blk.successThreshold) || 6,
      isInitiative: Boolean(blk.isInitiative),
      compact: Boolean(blk.compact),
      ...(hasSeq
        ? {
            sequenceName: String(blk.sequenceName || '').trim(),
            tags: seqNorm.tags,
            steps: seqNorm.steps
          }
        : {})
    };
  },

  getSystemSheetBlocks(state, tokOrId = null) {
    const typeId = this.resolveSheetTypeId(state, tokOrId);
    if (typeId !== 'default') {
      const entry = this.getSystemSheetTypes(state).find((t) => t.id === typeId);
      if (entry) return entry.sheetBlocks;
    }
    const blocks = state?.systemConfig?.sheetBlocks;
    return Array.isArray(blocks) ? blocks.map((b) => this.normalizeSheetBlock(b)).filter(Boolean) : [];
  },

  getSystemSheetRows(state, tokOrId = null) {
    const typeId = this.resolveSheetTypeId(state, tokOrId);
    if (typeId !== 'default') {
      const entry = this.getSystemSheetTypes(state).find((t) => t.id === typeId);
      if (entry) return Array.isArray(entry.sheetRows) ? entry.sheetRows : [];
    }
    const rows = state?.systemConfig?.sheetRows;
    return Array.isArray(rows)
      ? rows
          .filter((r) => r && r.id)
          .map((r) => ({
            id: String(r.id),
            tabId: String(r.tabId || 'attrs'),
            layout: normalizeBandLayout(r.layout),
            ...(String(r.title || '').trim() ? { title: String(r.title).trim() } : {}),
            ...(r.collapsible ? { collapsible: true } : {})
          }))
      : [];
  },

  resolveBlockSize(block) {
    const valid = new Set(['1/4', '1/3', '1/2', '2/3', '1/1']);
    if (block?.size && valid.has(block.size)) return block.size;
    if (block?.size === 'full' || block?.span === 3) return '1/1';
    if (block?.span === 2) return '2/3';
    if (block?.span === 1) return '1/3';
    if (block?.kind === 'resource') return '1/2';
    if (block?.kind === 'text' || block?.kind === 'container') return '1/1';
    return '1/3';
  },

  resolveBlockGridSpan(block) {
    const size = this.resolveBlockSize(block);
    if (size === '1/1') return 12;
    if (size === '2/3') return 8;
    if (size === '1/2') return 6;
    if (size === '1/4') return 3;
    return 4;
  },

  getSystemStatuses(state) {
    const custom = state?.systemConfig?.statusesSchema;
    const legacy = state?.systemStatuses || {};
    if (Array.isArray(custom) && custom.length > 0) {
      return custom
        .map((s) => {
          const key = this.normalizeStatKey(s?.key || s?.label);
          if (!key) return null;
          return {
            key,
            label: String(s?.label || key).trim() || key,
            color: String(s?.color || '#8b5cf6'),
            icon: String(s?.icon || 'mark'),
            note: String(s?.note || '').trim()
          };
        })
        .filter(Boolean);
    }
    return DEFAULT_STATUS_DEFS.map((d) => ({
      ...d,
      label: legacy[d.key] ? String(legacy[d.key]) : d.label,
      note: String(d.note || '').trim()
    }));
  },

  getStatusDef(state, key) {
    const cleanKey = String(key || '').trim();
    const list = this.getSystemStatuses(state);
    const found = list.find((s) => s.key === cleanKey);
    if (found) return found;
    const fallback = DEFAULT_STATUS_DEFS.find((d) => d.key === cleanKey);
    if (fallback) return fallback;
    const legacyLabel = state?.systemStatuses?.[cleanKey];
    return {
      key: cleanKey || 'mark',
      label: legacyLabel || cleanKey || 'Estado',
      color: '#8b5cf6',
      icon: 'mark',
      note: ''
    };
  },

  getSystemItemTypes(state) {
    const custom = state?.systemConfig?.itemTypesSchema;
    if (Array.isArray(custom) && custom.length > 0) {
      return custom
        .map((t) => {
          const key = this.normalizeStatKey(t?.key || t?.label);
          if (!key) return null;
          const tpl = String(t?.starterTemplate || 'none').trim();
          return {
            key,
            label: String(t?.label || key).trim() || key,
            icon: String(t?.icon || 'shield'),
            starterTemplate: STARTER_TEMPLATE_KEYS.has(tpl) ? tpl : 'none'
          };
        })
        .filter(Boolean);
    }
    return DEFAULT_ITEM_TYPES.map((t) => ({ ...t, starterTemplate: t.starterTemplate || 'none' }));
  },

  getItemTypeDef(state, key) {
    const cleanKey = String(key || '').trim();
    const list = this.getSystemItemTypes(state);
    const found = list.find((t) => t.key === cleanKey);
    if (found) return found;
    const fallback = DEFAULT_ITEM_TYPES.find((t) => t.key === cleanKey);
    if (fallback) return { ...fallback, starterTemplate: fallback.starterTemplate || 'none' };
    return {
      key: cleanKey || 'equipment',
      label: cleanKey || 'Equipo',
      icon: 'shield',
      starterTemplate: 'none'
    };
  },

  normalizeItemStepsList(rawSteps, passives = []) {
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
    return { actionSteps: [], textParts: [] };
  }
  const textParts = [];
  const actionSteps = [];
  rawSteps.forEach((s) => {
    if (!s || typeof s !== 'object') return;
    if (s.type === 'text') {
      const t = String(s.text || '').trim();
      if (t) textParts.push(t);
      return;
    }
    if (s.type === 'save_request') {
      const next = { ...s, type: 'roll', rollKind: 'request' };
      const rawDc = typeof s.dcFormula === 'string' && s.dcFormula.trim()
        ? s.dcFormula.trim()
        : (typeof s.dc === 'string' && s.dc.trim() && !/^\d+$/.test(s.dc.trim()) ? s.dc.trim() : '');
      if (rawDc) {
        next.dcFormula = rawDc;
        next.dc = 0;
      }
      actionSteps.push(next);
      return;
    }
    if (s.type === 'roll') {
      const rollKind = s.rollKind === 'request' ? 'request' : s.rollKind === 'opposed' ? 'opposed' : 'self';
      const next = { ...s, type: 'roll', rollKind };
      const rawDc = typeof s.dcFormula === 'string' && s.dcFormula.trim()
        ? s.dcFormula.trim()
        : (typeof s.dc === 'string' && s.dc.trim() && !/^\d+$/.test(s.dc.trim()) ? s.dc.trim() : '');
      if (rawDc) {
        next.dcFormula = rawDc;
        next.dc = 0;
      }
      const rawTable = typeof s.resultTable === 'string' ? s.resultTable.trim() : '';
      if (rawTable) next.resultTable = rawTable;
      else delete next.resultTable;
      const rawTarget = typeof s.targetFormula === 'string' ? s.targetFormula.trim() : '';
      if (rawTarget) next.targetFormula = rawTarget;
      else delete next.targetFormula;
      actionSteps.push(next);
      return;
    }
    if (s.type === 'area' || s.type === 'targets') {
      const next = { ...s, type: 'targets', shape: s.shape || 'circle' };
      if (typeof s.targetFormula === 'string' && s.targetFormula.trim()) {
        next.targetFormula = s.targetFormula.trim();
      } else if (typeof s.maxTargets === 'string') {
        const rawMax = s.maxTargets.trim();
        if (rawMax && !/^\d+$/.test(rawMax)) {
          next.targetFormula = rawMax;
          next.maxTargets = 1;
        }
      }
      if (typeof s.radiusFormula === 'string' && s.radiusFormula.trim()) {
        next.radiusFormula = s.radiusFormula.trim();
      } else if (typeof s.radiusCells === 'string') {
        const rawRad = s.radiusCells.trim();
        if (rawRad && !/^\d+(?:\.\d+)?$/.test(rawRad)) {
          next.radiusFormula = rawRad;
          next.radiusCells = 2;
        }
      }
      actionSteps.push(next);
      return;
    }
    if (s.type === 'apply_hp' || s.type === 'modify') {
      if (s.effectMode === 'passive') {
        if (s.passiveMode === 'alert') {
          const scope = String(s.passiveScope || 'all').trim() || 'all';
          const rawNote = String(s.passiveNote || '').trim();
          const bonusFormula = String(s.passiveBonusFormula || '').trim();
          const note = rawNote || (bonusFormula ? `Bono ${bonusFormula}` : '');
          const requireTags = normalizeTagList(s.passiveRequireTags ?? s.requireTags);
          const alertTags = normalizeTagList(s.tags);
          const timing = normalizeAlertTiming(s.passiveTiming ?? s.timing);
          if (note && !passives.some((p) => p.mode === 'alert' && p.scope === scope && p.note === note)) {
            passives.push({
              mode: 'alert',
              scope,
              note,
              ...(bonusFormula ? { bonusFormula } : {}),
              ...(requireTags.length > 0 ? { requireTags } : {}),
              ...(alertTags.length > 0 ? { tags: alertTags } : {}),
              ...(timing !== 'before' ? { timing } : {})
            });
          }
          return;
        }
        const target = String(s.passiveTarget || s.target || 'ac');
        const rawFormula = typeof s.passiveFormula === 'string' && s.passiveFormula.trim()
          ? s.passiveFormula.trim()
          : (typeof s.passiveValue === 'string' && s.passiveValue.trim() && !/^-?\d+$/.test(s.passiveValue.trim())
              ? s.passiveValue.trim()
              : (typeof s.value === 'string' && s.value.trim() && !/^-?\d+$/.test(s.value.trim()) ? s.value.trim() : ''));
        const value = rawFormula ? 0 : (Number(s.passiveValue ?? s.value) || 0);
        if (!passives.some((p) => p.target === target && p.value === value && (p.formula || '') === rawFormula)) {
          passives.push({ target, value, ...(rawFormula ? { formula: rawFormula } : {}) });
        }
        return;
      }
      const rawAmt = typeof s.amountFormula === 'string' && s.amountFormula.trim()
        ? s.amountFormula.trim()
        : (typeof s.amount === 'string' && s.amount.trim() && !/^\d+$/.test(s.amount.trim()) ? s.amount.trim() : '');
      const nextMod = {
        ...s,
        type: 'modify',
        effectMode: s.effectMode || (s.isHeal ? 'heal' : 'damage'),
        targetScope: s.targetScope === 'self' ? 'self' : 'targets',
        resourceKey: String(s.resourceKey || 'hp')
      };
      if (s.conditionAction === 'remove') nextMod.conditionAction = 'remove';
      else delete nextMod.conditionAction;
      const cRounds = Math.max(0, Math.min(999, Math.round(Number(s.conditionRounds) || 0)));
      const cStacks = Math.max(0, Math.min(999, Math.round(Number(s.conditionStacks) || 0)));
      if (cRounds > 0) nextMod.conditionRounds = cRounds;
      else delete nextMod.conditionRounds;
      if (cStacks > 0) nextMod.conditionStacks = cStacks;
      else delete nextMod.conditionStacks;
      if (rawAmt) {
        nextMod.amountFormula = rawAmt;
        nextMod.amount = 0;
      }
      actionSteps.push(nextMod);
      return;
    }
    if (s.type === 'choice' || s.type === 'call') {
      return;
    }
    actionSteps.push({ ...s });
  });
  const finalSteps = actionSteps.map((step) => {
    const out = { ...step };
    delete out.when;
    delete out.branch;
    const stepTags = normalizeTagList(out.tags);
    if (stepTags.length > 0) out.tags = stepTags;
    else delete out.tags;
    return out;
  });
  return { actionSteps: finalSteps, textParts };
},

  normalizeItemSchema(item) {
    if (!item || typeof item !== 'object') {
      return { passives: [], message: '', steps: [], tags: [], variants: [], variantMode: 'choose', activeVariantId: '' };
    }
    const itemTags = normalizeTagList(item.tags);
    const variantMode = normalizeVariantMode(item.variantMode);
    const activeVariantId = String(item.activeVariantId || '').trim();
    const passives = Array.isArray(item.passives)
      ? item.passives
          .map((p) => {
            if (!p || typeof p !== 'object') return null;
            if (p.mode === 'alert') {
              const rawNote = String(p.note || '').trim();
              const bonusFormula = String(p.bonusFormula || '').trim();
              const note = rawNote || (bonusFormula ? `Bono ${bonusFormula}` : '');
              if (!note) return null;
              const requireTags = normalizeTagList(p.requireTags);
              const alertTags = normalizeTagList(p.tags);
              const timing = normalizeAlertTiming(p.timing);
              return {
                mode: 'alert',
                scope: String(p.scope || 'all').trim() || 'all',
                note,
                ...(bonusFormula ? { bonusFormula } : {}),
                ...(requireTags.length > 0 ? { requireTags } : {}),
                ...(alertTags.length > 0 ? { tags: alertTags } : {}),
                ...(timing !== 'before' ? { timing } : {})
              };
            }
            const rawFormula = typeof p.formula === 'string' && p.formula.trim()
              ? p.formula.trim()
              : (typeof p.value === 'string' && p.value.trim() && !/^-?\d+$/.test(p.value.trim()) ? p.value.trim() : '');
            return {
              target: String(p.target || 'ac'),
              value: rawFormula ? 0 : (Number(p.value) || 0),
              ...(rawFormula ? { formula: rawFormula } : {})
            };
          })
          .filter(Boolean)
      : [];
    if (!Array.isArray(item.passives)) {
      const legacyTarget = item.statTarget || (item.acBonus ? 'ac' : '');
      const legacyVal = item.statBonus !== undefined ? Number(item.statBonus) || 0 : Number(item.acBonus) || 0;
      if (legacyTarget && legacyVal !== 0) {
        passives.push({ target: legacyTarget, value: legacyVal });
      }
    }

    const variants = normalizeItemVariants(item.variants, {
      normalizeSteps: (raw) => this.normalizeItemStepsList(raw, passives).actionSteps
    });

    let message = String(item.message || '').trim();
    if (Array.isArray(item.steps) && item.steps.length > 0) {
      const { actionSteps, textParts } = this.normalizeItemStepsList(item.steps, passives);
      if (!message && textParts.length > 0) message = textParts.join('\n');
      return {
        passives,
        message,
        steps: actionSteps,
        tags: itemTags,
        variants,
        variantMode,
        activeVariantId
      };
    }

    if (variants.length > 0) {
      return {
        passives,
        message,
        steps: variants[0].steps.map((s) => ({ ...s })),
        tags: itemTags,
        variants,
        variantMode,
        activeVariantId
      };
    }

    const steps = [];
    const formula = String(item.formula || '').trim();
    const heal = Number(item.heal) || 0;
    const die = Number(item.die) || 0;
    const mod = Number(item.bonusMod) || 0;

    if (formula) {
      steps.push({
        type: 'roll',
        rollKind: 'self',
        label: item.name || 'Tirada',
        formula,
        message,
        allowHpAction: item.kind !== 'consumable',
        isHeal: item.kind === 'consumable'
      });
    } else if (die > 0) {
      const modStr = mod === 0 ? '' : mod > 0 ? `+${mod}` : String(mod);
      steps.push({
        type: 'roll',
        rollKind: 'self',
        label: item.name || 'Tirada',
        formula: `1d${die}${modStr}`,
        message,
        allowHpAction: item.kind !== 'consumable',
        isHeal: item.kind === 'consumable' && heal > 0
      });
    }
    return {
      passives,
      message,
      steps,
      tags: itemTags,
      variants,
      variantMode,
      activeVariantId
    };
  }
};
