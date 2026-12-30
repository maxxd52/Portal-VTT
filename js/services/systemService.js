/* ==========================================================================
   SYSTEM SERVICE: PRESETS, REGLAS DEL PORTAL Y CONSTRUCTOR DE PESTAÑAS/ATRIBUTOS
   ========================================================================== */

import { DEFAULT_STATUS_DEFS, SYSTEM_PRESETS } from '../core/model.js?v=20261227a1';
import { DEFAULT_SYSTEM_CAPABILITIES, SYSTEM_ARCHETYPES } from '../utils/systemCapabilitiesModel.js?v=20261227a1';
import { Selector } from '../core/selector.js?v=20261227a1';
import { DEFAULT_ITEM_TYPES } from '../utils/sheetSchemaSelector.js?v=20261227a1';
import { normalizeTagList } from '../utils/rollAlertsModel.js?v=20261227a1';
import { createDefaultGmScreen } from '../data/gmScreenPresets.js?v=20261227a1';
import { DEFAULT_VISION_CONFIG, normalizeVisionConfig } from '../utils/lightingModel.js?v=20261227a1';
import { buildSystemPackage, parseSystemPackage } from '../utils/systemPackageModel.js?v=20261227a1';
import { normalizeFolderPath } from '../utils/compendiumFolderTree.js?v=20261227a1';
import { normalizeJournalBlock } from '../utils/journalBlockModel.js?v=20261227a1';
import {
  addZoneRow,
  applyVisualBlockDrop,
  cleanupOrphanBands,
  detachBlockFromBand,
  moveBlockToSlot,
  moveZoneRowOrder,
  removeZoneRow,
  setBandLayout,
  setZoneRowLayout,
  ungroupBand,
  updateZoneRowMeta
} from '../utils/sheetLayoutModel.js?v=20261227a1';
import { BUILTIN_SYSTEM_PACKAGES } from '../data/systemPackages.js?v=20261227a1';

const SYSTEM_LIBRARY_STORAGE_KEY = 'portal_vtt_system_library_v1';

function applyBlockSequenceFields(target, source = {}, isSequenceActive = false) {
  if (typeof source.tagsText === 'string') {
    target.tags = normalizeTagList(source.tagsText);
    delete target.tagsText;
  }
  const hasSeq = isSequenceActive || Array.isArray(target.steps) || Array.isArray(source.steps);
  if (!hasSeq) return;
  const seqNorm = Selector.normalizeItemSchema({
    steps: source.steps !== undefined ? source.steps : target.steps,
    tags: target.tags !== undefined ? target.tags : source.tags
  });
  target.sequenceName = String(target.sequenceName || '').trim();
  target.tags = seqNorm.tags;
  target.steps = seqNorm.steps;
}

export const SystemServiceMethods = {
  applySystemPreset(_presetKey = 'free', targetState = this.state) {
    const key = 'free';
    const preset = SYSTEM_PRESETS.free;
    targetState.ruleset = 'free';
    targetState.systemConfig = {
      preset: key,
      rollFormula: preset.rollFormula,
      resultMode: preset.resultMode || 'sum',
      successThreshold: Number(preset.successThreshold) || 6,
      showDefense: preset.showDefense !== false,
      showHp: preset.showHp !== false,
      showInit: preset.showInit !== false,
      hpLabel: String(preset.hpLabel || 'Salud'),
      defenseLabel: String(preset.defenseLabel || 'Defensa · CA'),
      showLevelPb: preset.showLevelPb !== false,
      showScores: preset.showScores !== false,
      autoInitiative: preset.autoInitiative !== false,
      combatTrackerPublic: preset.combatTrackerPublic !== false,
      enabledTabs: {
        skills: preset.enabledTabs?.skills !== false,
        traits: preset.enabledTabs?.traits !== false,
        inventory: preset.enabledTabs?.inventory !== false
      },
      customTabs: Array.isArray(preset.customTabs) ? preset.customTabs.map((t) => ({ ...t })) : [],
      sheetTabs: Array.isArray(preset.sheetTabs) ? preset.sheetTabs.map((t) => ({ ...t })) : null,
      sheetBlocks: Array.isArray(preset.sheetBlocks) ? preset.sheetBlocks.map((b) => ({ ...b })) : null,
      sheetRows: Array.isArray(preset.sheetRows) ? preset.sheetRows.map((r) => ({ ...r })) : null,
      headerColumns: Math.max(1, Math.min(3, Number(preset.headerColumns) || 2)),
      fixedRolls: Array.isArray(preset.fixedRolls) ? preset.fixedRolls.map((r) => ({ ...r })) : [],
      resourceSchema: Array.isArray(preset.resourceSchema) ? preset.resourceSchema.map((r) => ({ ...r })) : [],
      statusesSchema: Array.isArray(preset.statusesSchema) ? preset.statusesSchema.map((s) => ({ ...s })) : null,
      vision: normalizeVisionConfig(targetState.systemConfig?.vision || DEFAULT_VISION_CONFIG)
    };
    if (Array.isArray(preset.schema) && preset.schema.length > 0) {
      targetState.sheetSchema = preset.schema.map((s) => ({ tabId: 'attrs', ...s }));
    }
    if (targetState.dice) {
      targetState.dice.resultMode = targetState.systemConfig.resultMode;
      targetState.dice.successThreshold = targetState.systemConfig.successThreshold;
    }
    targetState.gmScreen = createDefaultGmScreen(key);
    targetState.publicClocks = Selector.getPublicClocks(targetState);
    if (targetState === this.state) {
      this.recordEvent('SISTEMA', `Sistema de juego: ${preset.label}`);
      this.notify();
    }
  },

  updateSystemConfig(patch = {}) {
    const cur = this.state.systemConfig || {};
    const nextEnabledTabs = patch.enabledTabs
      ? { ...(cur.enabledTabs || { skills: true, traits: true, inventory: true }), ...patch.enabledTabs }
      : (cur.enabledTabs || { skills: true, traits: true, inventory: true });
    const nextSheetTabs = patch.sheetTabs === null
      ? null
      : Array.isArray(patch.sheetTabs)
        ? patch.sheetTabs
        : (Array.isArray(cur.sheetTabs) ? cur.sheetTabs : null);
    const nextSheetBlocks = patch.sheetBlocks === null
      ? null
      : Array.isArray(patch.sheetBlocks)
        ? patch.sheetBlocks
        : (Array.isArray(cur.sheetBlocks) ? cur.sheetBlocks : null);
    const nextSheetRows = patch.sheetRows === null
      ? null
      : Array.isArray(patch.sheetRows)
        ? patch.sheetRows
        : (Array.isArray(cur.sheetRows) ? cur.sheetRows : null);
    let nextSheetTypes = patch.sheetTypes === null
      ? null
      : Array.isArray(patch.sheetTypes)
        ? JSON.parse(JSON.stringify(patch.sheetTypes))
        : (Array.isArray(cur.sheetTypes) ? JSON.parse(JSON.stringify(cur.sheetTypes)) : null);
    if (Array.isArray(nextSheetTypes) && (Array.isArray(patch.sheetTabs) || Array.isArray(patch.sheetBlocks) || Array.isArray(patch.sheetRows))) {
      const defIdx = nextSheetTypes.findIndex((t) => t && t.id === 'default');
      if (defIdx >= 0) {
        nextSheetTypes[defIdx] = {
          ...nextSheetTypes[defIdx],
          ...(Array.isArray(nextSheetTabs) ? { sheetTabs: JSON.parse(JSON.stringify(nextSheetTabs)) } : {}),
          ...(Array.isArray(nextSheetBlocks) ? { sheetBlocks: JSON.parse(JSON.stringify(nextSheetBlocks)) } : {}),
          ...(Array.isArray(nextSheetRows) ? { sheetRows: JSON.parse(JSON.stringify(nextSheetRows)) } : {})
        };
      }
    }
    this.state.systemConfig = {
      ...cur,
      ...patch,
      enabledTabs: nextEnabledTabs,
      customTabs: Array.isArray(patch.customTabs) ? patch.customTabs : (Array.isArray(cur.customTabs) ? cur.customTabs : []),
      sheetTabs: nextSheetTabs,
      sheetBlocks: nextSheetBlocks,
      sheetRows: nextSheetRows,
      sheetTypes: nextSheetTypes,
      fixedRolls: Array.isArray(patch.fixedRolls) ? patch.fixedRolls : (Array.isArray(cur.fixedRolls) ? cur.fixedRolls : []),
      resourceSchema: Array.isArray(patch.resourceSchema) ? patch.resourceSchema : (Array.isArray(cur.resourceSchema) ? cur.resourceSchema : []),
      statusesSchema: patch.statusesSchema === null
        ? null
        : Array.isArray(patch.statusesSchema)
          ? patch.statusesSchema
          : (Array.isArray(cur.statusesSchema) ? cur.statusesSchema : null),
      vision: patch.vision ? normalizeVisionConfig(patch.vision) : normalizeVisionConfig(cur.vision || {})
    };
    if (patch.resultMode && this.state.dice) {
      const validDiceModes = ['sum', 'each', 'max', 'min', 'success'];
      if (validDiceModes.includes(patch.resultMode)) {
        this.state.dice.resultMode = patch.resultMode;
      } else if (!validDiceModes.includes(this.state.dice.resultMode)) {
        this.state.dice.resultMode = 'sum';
      }
    }
    if (patch.successThreshold !== undefined && this.state.dice) {
      this.state.dice.successThreshold = Math.max(1, Number(patch.successThreshold) || 6);
    }
    this.syncWorldToPeers();
    this.notify(patch.vision ? { redrawFog: true } : {});
  },

  updateSystemVisionConfig(patch = {}) {
    const cur = Selector.getSystemVisionConfig(this.state);
    const next = normalizeVisionConfig({ ...cur, ...patch });
    const activeKey = this.getActiveSceneKey();
    if (patch.rememberExplored !== undefined && !this.state.sceneLighting?.[activeKey]) {
      this.state.rememberExplored = next.rememberExplored;
    }
    this.updateSystemConfig({ vision: next });
    return next;
  },

  ensureGenericBlocksInitialized(silent = false) {
    const cur = this.state.systemConfig || {};
    const existingTabs = Selector.getSystemSheetTabs(this.state).filter((t) => t.mode === 'fixed' || t.mode === 'items');
    const sheetTabs = existingTabs.length >= 2
      ? existingTabs
      : [
          { id: 'attrs', label: 'Atributos', mode: 'fixed', sumTotal: false },
          { id: 'equipment', label: 'Equipo', mode: 'items' },
          { id: 'ability', label: 'Capacidades', mode: 'items' }
        ];
    let sheetBlocks = Array.isArray(cur.sheetBlocks)
      ? cur.sheetBlocks.map((b) => Selector.normalizeSheetBlock(b)).filter(Boolean)
      : null;
    if (!sheetBlocks) {
      sheetBlocks = [];
      if (cur.showHp !== false) {
        sheetBlocks.push({ id: 'blk_hp', kind: 'resource', key: 'hp', label: cur.hpLabel || 'Salud', max: 18, color: '#10b981', resStyle: 'bar', tabId: 'header', size: '1/2' });
      }
      if (cur.showDefense !== false) {
        sheetBlocks.push({ id: 'blk_def', kind: 'number', key: 'ac', label: cur.defenseLabel || 'Defensa', rollMode: 'none', formula: '', tabId: 'header', size: '1/2' });
      }
      if (cur.showInit !== false) {
        sheetBlocks.push({ id: 'blk_init', kind: 'text', textMode: 'fixed', fixedText: '', clickAction: 'roll', isInitiative: true, key: 'init', label: 'Iniciativa', formula: cur.rollFormula || '1d20+@stat', tabId: 'header', size: '1/3' });
      }
      Selector.getSheetStatsDef(this.state).forEach((s) => {
        sheetBlocks.push({ id: `blk_${s.key}`, kind: 'number', key: s.key, label: s.label, rollMode: 'base', formula: '', tabId: s.tabId || 'attrs', size: '1/3' });
      });
      (cur.resourceSchema || []).forEach((r) => {
        sheetBlocks.push({
          id: r.id,
          kind: 'resource',
          key: Selector.normalizeStatKey(r.name) || r.id,
          label: r.name,
          max: Number(r.max) || 0,
          color: r.color || '#8b5cf6',
          resStyle: r.kind || 'auto',
          tabId: r.tabId || 'header',
          size: '1/2'
        });
      });
      (cur.fixedRolls || []).forEach((rl) => {
        sheetBlocks.push({
          id: rl.id,
          kind: 'text',
          textMode: 'fixed',
          fixedText: '',
          clickAction: 'roll',
          isInitiative: false,
          key: Selector.normalizeStatKey(rl.label) || rl.id,
          label: rl.label,
          formula: rl.formula || '1d20',
          tabId: rl.tabId || 'attrs',
          size: '1/3'
        });
      });
    }
    this.state.systemConfig = {
      ...cur,
      preset: 'free',
      sheetTabs,
      sheetBlocks,
      fixedRolls: Array.isArray(cur.fixedRolls) ? cur.fixedRolls : [],
      customTabs: Array.isArray(cur.customTabs) ? cur.customTabs : []
    };
    if (!silent) this.notify();
    return this.state.systemConfig.sheetBlocks;
  },

  convertPortalToGeneric() {
    this.state.ruleset = 'free';
    this.ensureGenericBlocksInitialized(true);
    this.ensureGmScreenInitialized?.(true);
    this.recordEvent('SISTEMA', 'Portal convertido a Sistema Genérico personalizable');
    this.notify();
  },

  isSystemLocked() {
    return Boolean(this.state.systemConfig?.locked);
  },

  unlockSystemForEditing() {
    if (this.state.role !== 'gm' || !this.isSystemLocked()) return false;
    this.pushUndoSnapshot?.();
    const curMeta = this.state.systemConfig?.packageMeta || {};
    const baseName = String(curMeta.name || 'Sistema').trim();
    const nextName = baseName.includes('(Editable)') ? baseName : `${baseName} (Editable)`;
    this.updateSystemConfig({
      locked: false,
      packageMeta: { ...curMeta, name: nextName }
    });
    this.recordEvent('SISTEMA', `Sistema clonado para editar: ${nextName}`);
    return true;
  },

  getActiveEditSheetTypeId() {
    return Selector.resolveSheetTypeId(this.state, this.activeEditSheetTypeId || 'default');
  },

  setActiveEditSheetType(typeId) {
    this.activeEditSheetTypeId = Selector.resolveSheetTypeId(this.state, typeId || 'default');
    return this.activeEditSheetTypeId;
  },

  _readSheetLayout(sheetTypeId = null) {
    const typeId = Selector.resolveSheetTypeId(this.state, sheetTypeId || this.getActiveEditSheetTypeId());
    if (typeId === 'default' && !Array.isArray(this.state.systemConfig?.sheetBlocks)) {
      this.ensureGenericBlocksInitialized(true);
    }
    const types = Selector.getSystemSheetTypes(this.state);
    const entry = types.find((t) => t.id === typeId) || types[0];
    return {
      typeId: entry.id,
      sheetTabs: JSON.parse(JSON.stringify(entry.sheetTabs || [])),
      sheetBlocks: JSON.parse(JSON.stringify(entry.sheetBlocks || [])),
      sheetRows: JSON.parse(JSON.stringify(entry.sheetRows || []))
    };
  },

  _writeSheetLayout(sheetTypeId, { sheetTabs, sheetBlocks, sheetRows, ...extraPatch } = {}) {
    const typeId = Selector.resolveSheetTypeId(this.state, sheetTypeId || this.getActiveEditSheetTypeId());
    const cur = this.state.systemConfig || {};
    if (typeId === 'default') {
      const patch = { ...extraPatch };
      if (Array.isArray(sheetTabs)) patch.sheetTabs = sheetTabs;
      if (Array.isArray(sheetBlocks)) patch.sheetBlocks = sheetBlocks;
      if (Array.isArray(sheetRows)) patch.sheetRows = sheetRows;
      this.updateSystemConfig(patch);
      return;
    }
    const types = Selector.getSystemSheetTypes(this.state).map((t) => {
      if (t.id !== typeId) return t;
      return {
        ...t,
        ...(Array.isArray(sheetTabs) ? { sheetTabs } : {}),
        ...(Array.isArray(sheetBlocks) ? { sheetBlocks } : {}),
        ...(Array.isArray(sheetRows) ? { sheetRows } : {})
      };
    });
    this.updateSystemConfig({ ...extraPatch, sheetTypes: types });
  },

  addSystemSheetType(rawLabel, { mode = 'empty', fromId = 'default' } = {}) {
    if (this.isSystemLocked()) return null;
    const label = String(rawLabel || '').trim();
    if (!label) return null;
    if (!Array.isArray(this.state.systemConfig?.sheetBlocks)) {
      this.ensureGenericBlocksInitialized(true);
    }
    const types = JSON.parse(JSON.stringify(Selector.getSystemSheetTypes(this.state)));
    const baseId = `st_${Selector.normalizeStatKey(label) || 'ficha'}`;
    let id = baseId;
    let n = 2;
    const used = new Set(types.map((t) => t.id));
    while (used.has(id)) {
      id = `${baseId}_${n}`;
      n += 1;
    }

    let sheetTabs;
    let sheetBlocks;
    let sheetRows;
    if (mode === 'duplicate') {
      const srcId = Selector.resolveSheetTypeId(this.state, fromId || this.getActiveEditSheetTypeId());
      const src = types.find((t) => t.id === srcId) || types[0];
      sheetTabs = JSON.parse(JSON.stringify(src.sheetTabs || [{ id: 'attrs', label: 'Atributos', mode: 'fixed', sumTotal: false }]));
      sheetBlocks = (src.sheetBlocks || []).map((b, idx) => ({
        ...JSON.parse(JSON.stringify(b)),
        id: `blk_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`
      }));
      sheetRows = JSON.parse(JSON.stringify(src.sheetRows || []));
    } else {
      sheetTabs = [{ id: 'attrs', label: 'Atributos', mode: 'fixed', sumTotal: false }];
      sheetBlocks = [
        {
          id: `blk_${Date.now().toString(36)}_hp_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'resource',
          key: 'hp',
          label: 'Salud',
          max: 12,
          maxMode: 'fixed',
          editableMax: true,
          color: '#10b981',
          resStyle: 'bar',
          tabId: 'header',
          size: '1/2'
        }
      ];
      sheetRows = [];
    }

    const created = { id, label, sheetTabs, sheetBlocks, sheetRows };
    types.push(created);
    this.activeEditSheetTypeId = id;
    this.updateSystemConfig({ sheetTypes: types });
    return created;
  },

  renameSystemSheetType(typeId, rawLabel) {
    if (this.isSystemLocked()) return false;
    const label = String(rawLabel || '').trim();
    if (!label) return false;
    const resolved = Selector.resolveSheetTypeId(this.state, typeId);
    const types = JSON.parse(JSON.stringify(Selector.getSystemSheetTypes(this.state)));
    const idx = types.findIndex((t) => t.id === resolved);
    if (idx < 0) return false;
    types[idx].label = label;
    this.updateSystemConfig({ sheetTypes: types });
    return true;
  },

  removeSystemSheetType(typeId) {
    if (this.isSystemLocked()) return false;
    const resolved = Selector.resolveSheetTypeId(this.state, typeId);
    if (resolved === 'default') return false;
    const types = JSON.parse(JSON.stringify(Selector.getSystemSheetTypes(this.state)));
    const nextTypes = types.filter((t) => t.id !== resolved);
    if (nextTypes.length === types.length) return false;

    if (Array.isArray(this.state.tokens)) {
      this.state.tokens = this.state.tokens.map((tok) =>
        tok && tok.sheetTypeId === resolved ? { ...tok, sheetTypeId: '' } : tok
      );
    }
    if (Array.isArray(this.state.customActors)) {
      this.state.customActors = this.state.customActors.map((act) =>
        act && act.sheetTypeId === resolved ? { ...act, sheetTypeId: '' } : act
      );
    }
    if (this.activeEditSheetTypeId === resolved) {
      this.activeEditSheetTypeId = 'default';
    }
    this.updateSystemConfig({ sheetTypes: nextTypes });
    return true;
  },

  addSystemCustomTab(rawLabel, mode = 'fixed', opts = {}) {
    if (this.isSystemLocked()) return null;
    const label = String(rawLabel || '').trim();
    if (!label) return null;
    const cleanMode = mode === 'items' ? 'items' : 'fixed';
    const { typeId, sheetTabs, sheetBlocks } = this._readSheetLayout(opts.sheetTypeId);
    const baseId = `tab_${Selector.normalizeStatKey(label) || 'extra'}`;
    let id = baseId;
    let i = 2;
    const existing = new Set([
      'header', 'attrs', 'skills', 'traits', 'equipment', 'consumable', 'ability',
      ...sheetTabs.map((t) => t.id)
    ]);
    while (existing.has(id)) {
      id = `${baseId}_${i}`;
      i += 1;
    }
    const created = cleanMode === 'items' ? { id, label, mode: 'items' } : { id, label, mode: 'fixed', sumTotal: false };
    sheetTabs.push(created);
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks });
    return created;
  },

  renameSystemCustomTab(tabId, rawLabel, opts = {}) {
    if (this.isSystemLocked()) return false;
    const label = String(rawLabel || '').trim();
    if (!label) return false;
    const { typeId, sheetTabs, sheetBlocks } = this._readSheetLayout(opts.sheetTypeId);
    const nextTabs = sheetTabs.map((t) => (t.id === tabId ? { ...t, label } : t));
    this._writeSheetLayout(typeId, { sheetTabs: nextTabs, sheetBlocks });
    return true;
  },

  toggleSystemCustomTabSum(tabId, opts = {}) {
    if (this.isSystemLocked()) return;
    const { typeId, sheetTabs, sheetBlocks } = this._readSheetLayout(opts.sheetTypeId);
    const nextTabs = sheetTabs.map((t) => (t.id === tabId ? { ...t, sumTotal: !t.sumTotal } : t));
    this._writeSheetLayout(typeId, { sheetTabs: nextTabs, sheetBlocks });
  },

  moveSystemTabOrder(tabId, delta = -1, opts = {}) {
    if (this.isSystemLocked()) return false;
    const { typeId, sheetTabs, sheetBlocks } = this._readSheetLayout(opts.sheetTypeId);
    const list = [...sheetTabs];
    const idx = list.findIndex((t) => t.id === tabId);
    if (idx === -1) return false;
    const step = delta < 0 ? -1 : 1;
    const targetIdx = idx + step;
    if (targetIdx < 0 || targetIdx >= list.length) return false;
    const [moved] = list.splice(idx, 1);
    list.splice(targetIdx, 0, moved);
    this._writeSheetLayout(typeId, { sheetTabs: list, sheetBlocks });
    return true;
  },

  removeSystemCustomTab(tabId, opts = {}) {
    if (this.isSystemLocked()) return false;
    const cur = this.state.systemConfig || {};
    const { typeId, sheetTabs: baseTabs, sheetBlocks: curBlocks, sheetRows: curRows } = this._readSheetLayout(opts.sheetTypeId);
    if (baseTabs.length <= 1) return false;
    const targetTab = baseTabs.find((t) => t.id === tabId);
    if (!targetTab) return false;

    if (targetTab.mode === 'items' && Array.isArray(this.state.tokens)) {
      this.state.tokens = this.state.tokens.map((tok) => {
        if (!Array.isArray(tok.inventory) || tok.inventory.length === 0) return tok;
        if (Selector.resolveSheetTypeId(this.state, tok) !== typeId) return tok;
        const nextInv = tok.inventory.filter((it) => Selector.resolveItemTabId(this.state, it?.kind, tok) !== tabId);
        return nextInv.length === tok.inventory.length ? tok : { ...tok, inventory: nextInv };
      });
    }

    const sheetBlocks = curBlocks.filter((b) => b.tabId !== tabId);
    const sheetRows = (curRows || []).filter((r) => (r.tabId || 'attrs') !== tabId);
    const sheetTabs = baseTabs.filter((t) => t.id !== tabId);
    if (typeId === 'default') {
      this.state.sheetSchema = Selector.getSheetStatsDef(this.state).filter((s) => s.tabId !== tabId);
      const fixedRolls = (cur.fixedRolls || []).filter((r) => r.tabId !== tabId);
      const resourceSchema = (cur.resourceSchema || []).filter((r) => r.tabId !== tabId);
      const customTabs = (cur.customTabs || []).filter((t) => t.id !== tabId);
      this._writeSheetLayout(typeId, { sheetTabs, customTabs, sheetBlocks, sheetRows, fixedRolls, resourceSchema });
    } else {
      this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks, sheetRows });
    }
    return true;
  },

  addSystemBlock(kind = 'number', opts = {}) {
    if (this.isSystemLocked()) return null;
    const { typeId, sheetTabs, sheetBlocks: blocks, sheetRows } = this._readSheetLayout(opts.sheetTypeId);
    const effOpts = kind === 'roll' ? { textMode: 'fixed', clickAction: 'roll', ...opts } : opts;
    const cleanKind = kind === 'roll'
      ? 'text'
      : ['number', 'resource', 'text', 'container'].includes(kind)
        ? kind
        : 'number';
    const tabId = String(effOpts.tabId || 'attrs');
    const defaultLabel = cleanKind === 'resource'
      ? 'Recurso'
      : cleanKind === 'container'
        ? 'Contenedor'
        : cleanKind === 'text'
          ? (effOpts.clickAction === 'roll' ? 'Tirada' : 'Nota')
          : 'Atributo';
    const label = String(effOpts.label || defaultLabel).trim() || defaultLabel;
    const baseKey = Selector.normalizeStatKey(label) || cleanKind;
    const usedKeys = new Set(blocks.map((b) => b.key));
    let key = baseKey;
    let idx = 2;
    while (usedKeys.has(key)) {
      key = `${baseKey}_${idx}`;
      idx += 1;
    }
    const id = `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const defaultSize = cleanKind === 'container'
      ? '1/1'
      : cleanKind === 'text'
        ? (effOpts.textMode === 'fixed' ? '1/3' : '1/1')
        : cleanKind === 'resource'
          ? '1/2'
          : '1/3';
    const validSizes = new Set(['1/4', '1/3', '1/2', '2/3', '1/1']);
    const size = validSizes.has(effOpts.size) ? effOpts.size : defaultSize;
    const block = {
      id,
      kind: cleanKind,
      key,
      label,
      tabId,
      size
    };
    if (cleanKind === 'number') {
      block.valueMode = ['manual', 'score', 'calc', 'die'].includes(effOpts.valueMode) ? effOpts.valueMode : 'manual';
      block.rollMode = ['none', 'base', 'custom', 'sequence'].includes(effOpts.rollMode) ? effOpts.rollMode : 'base';
      block.formula = String(effOpts.formula || '');
      block.hideValue = Boolean(effOpts.hideValue);
      block.showSign = Boolean(effOpts.showSign);
      block.suffix = String(effOpts.suffix || '');
      block.hasCheck = Boolean(effOpts.hasCheck);
      block.checkBonus = Number(effOpts.checkBonus) || 0;
      block.checkFormula = String(effOpts.checkFormula || '').trim().slice(0, 80);
      block.checkRanks = Number(effOpts.checkRanks) === 2 ? 2 : 1;
      block.resultMode = effOpts.resultMode || 'inherit';
      block.successThreshold = Number(effOpts.successThreshold) || 6;
      block.isInitiative = Boolean(effOpts.isInitiative);
      if (effOpts.sequenceName !== undefined) block.sequenceName = String(effOpts.sequenceName || '').trim();
      applyBlockSequenceFields(block, effOpts, block.rollMode === 'sequence');
    } else if (cleanKind === 'resource') {
      block.maxMode = ['fixed', 'free', 'calc'].includes(effOpts.maxMode)
        ? effOpts.maxMode
        : (effOpts.max === 0 ? 'free' : 'fixed');
      block.max = block.maxMode === 'free' ? 0 : Math.max(1, Math.min(999, Math.trunc(Number(effOpts.max ?? 4) || 4)));
      block.maxFormula = String(effOpts.maxFormula || '');
      block.editableMax = Boolean(effOpts.editableMax);
      block.color = String(effOpts.color || '#8b5cf6');
      block.resStyle = ['auto', 'bar', 'pips', 'counter', 'clock'].includes(effOpts.resStyle) ? effOpts.resStyle : 'auto';
      block.hasTemp = Boolean(effOpts.hasTemp);
      block.startEmpty = Boolean(effOpts.startEmpty);
      block.rollMode = effOpts.rollMode === 'custom' ? 'custom' : 'none';
      block.formula = String(effOpts.formula || '');
      block.resultMode = effOpts.resultMode || 'inherit';
      block.successThreshold = Number(effOpts.successThreshold) || 6;
      block.consumeOnRoll = Boolean(effOpts.consumeOnRoll);
      if (block.key !== 'hp') {
        (this.state.tokens || []).forEach((tok) => {
          if (!Array.isArray(tok.resources)) tok.resources = [];
          if (!tok.resources.some((r) => r.id === id)) {
            const effMax = Selector.resolveResourceMax(this.state, tok, block);
            tok.resources.push({
              id,
              name: label,
              cur: block.startEmpty ? 0 : (effMax > 0 ? effMax : 0),
              max: effMax,
              color: block.color,
              kind: block.resStyle === 'pips' || block.resStyle === 'bar' ? block.resStyle : effMax > 0 && effMax <= 6 ? 'pips' : 'bar'
            });
          }
        });
      }
    } else if (cleanKind === 'container') {
      block.collapsible = effOpts.collapsible !== false;
      block.compact = Boolean(effOpts.compact);
      block.placeholder = String(effOpts.placeholder || '');
      block.maxSlots = Math.max(0, Math.min(999, Math.trunc(Number(effOpts.maxSlots) || 0)));
      block.maxSlotsFormula = String(effOpts.maxSlotsFormula || '').trim().slice(0, 80);
    } else {
      block.textMode = ['input', 'fixed', 'select', 'tags'].includes(effOpts.textMode) ? effOpts.textMode : 'input';
      block.fixedText = String(effOpts.fixedText || '');
      block.options = Array.isArray(effOpts.options) ? effOpts.options : [];
      block.clickAction = ['none', 'roll', 'announce', 'sequence'].includes(effOpts.clickAction) ? effOpts.clickAction : 'none';
      block.formula = String(effOpts.formula || (block.clickAction === 'roll' ? (cur.rollFormula || '1d20') : ''));
      block.resultMode = effOpts.resultMode || 'inherit';
      block.successThreshold = Number(effOpts.successThreshold) || 6;
      block.isInitiative = Boolean(effOpts.isInitiative);
      block.placeholder = String(effOpts.placeholder || 'Escribir...');
      if (effOpts.sequenceName !== undefined) block.sequenceName = String(effOpts.sequenceName || '').trim();
      applyBlockSequenceFields(block, effOpts, block.clickAction === 'sequence');
    }
    const zoneRows = (sheetRows || []).filter((r) => (r.tabId || 'attrs') === tabId);
    if (zoneRows.length > 0) {
      const lastRow = zoneRows[zoneRows.length - 1];
      block.bandId = lastRow.id;
      block.bandLayout = lastRow.layout || '50-50';
      block.bandCol = 0;
    }
    blocks.push(block);
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: blocks, sheetRows });
    return block;
  },

  updateSystemBlock(blockId, patch = {}, opts = {}) {
    if (this.isSystemLocked()) return null;
    const { typeId, sheetTabs, sheetBlocks: blocks, sheetRows } = this._readSheetLayout(opts.sheetTypeId);
    const rawTarget = blocks.find((b) => b.id === blockId);
    if (!rawTarget) return null;
    const target = Selector.normalizeSheetBlock(rawTarget) || rawTarget;

    const oldKey = target.key;
    let nextKey = oldKey;
    if (patch.label !== undefined && oldKey !== 'hp' && oldKey !== 'ac' && target.kind !== 'container') {
      const candidate = Selector.normalizeStatKey(patch.label);
      if (candidate && candidate !== oldKey) {
        const used = new Set(blocks.filter((b) => b.id !== blockId).map((b) => b.key));
        let unique = candidate;
        let idx = 2;
        while (used.has(unique)) {
          unique = `${candidate}_${idx}`;
          idx += 1;
        }
        nextKey = unique;
      }
    }

    const updated = { ...target, ...patch, key: nextKey };
    if (patch.alias !== undefined && oldKey !== 'hp' && oldKey !== 'ac' && target.kind !== 'container') {
      const cleanAlias = Selector.normalizeStatKey(patch.alias);
      if (!cleanAlias || cleanAlias === nextKey) {
        delete updated.alias;
      } else {
        const usedAliases = new Set(
          blocks
            .filter((b) => b.id !== blockId)
            .flatMap((b) => [b.key, b.alias].filter(Boolean))
        );
        let uniqueAlias = cleanAlias;
        let idx = 2;
        while (usedAliases.has(uniqueAlias)) {
          uniqueAlias = `${cleanAlias}_${idx}`;
          idx += 1;
        }
        updated.alias = uniqueAlias;
      }
    } else if (patch.label !== undefined && target.alias) {
      updated.alias = target.alias;
    }
    if (patch.acceptedKinds !== undefined) {
      updated.acceptedKinds = Array.isArray(patch.acceptedKinds)
        ? [...new Set(patch.acceptedKinds.map((k) => String(k || '').trim()).filter(Boolean))]
        : [];
    }
    if (patch.tabId !== undefined && patch.tabId !== (target.tabId || 'attrs')) {
      delete updated.bandId;
      delete updated.bandLayout;
      delete updated.bandCol;
    }
    if (patch.size !== undefined) {
      const validSizes = new Set(['1/4', '1/3', '1/2', '2/3', '1/1']);
      updated.size = validSizes.has(patch.size) ? patch.size : Selector.resolveBlockSize(target);
      delete updated.span;
    }
    if (updated.kind === 'container') {
      updated.collapsible = updated.collapsible !== false;
      updated.compact = Boolean(updated.compact);
      updated.placeholder = String(updated.placeholder || '');
      updated.maxSlots = Math.max(0, Math.min(999, Math.trunc(Number(updated.maxSlots) || 0)));
      updated.maxSlotsFormula = String(updated.maxSlotsFormula || '').trim().slice(0, 80);
    }
    if (updated.kind === 'text') {
      updated.textMode = ['input', 'fixed', 'select', 'tags'].includes(updated.textMode) ? updated.textMode : 'input';
      updated.fixedText = String(updated.fixedText || '');
      if (typeof patch.optionsText === 'string') {
        updated.options = patch.optionsText.split(',').map((s) => s.trim()).filter(Boolean);
        delete updated.optionsText;
      } else {
        updated.options = Array.isArray(updated.options)
          ? updated.options.map((s) => String(s).trim()).filter(Boolean)
          : [];
      }
      updated.clickAction = ['none', 'roll', 'announce', 'sequence'].includes(updated.clickAction) ? updated.clickAction : 'none';
      updated.formula = String(updated.formula || '');
      updated.resultMode = updated.resultMode || 'inherit';
      updated.successThreshold = Math.max(1, Math.min(100, Math.round(Number(updated.successThreshold) || 6)));
      updated.isInitiative = Boolean(updated.isInitiative);
      const parsedRows = Number(updated.textRows);
      updated.textRows = [1, 3, 5].includes(parsedRows) ? parsedRows : 1;
      applyBlockSequenceFields(updated, patch, updated.clickAction === 'sequence');
    }
    if (updated.kind === 'number') {
      updated.valueMode = ['manual', 'score', 'calc', 'die'].includes(updated.valueMode) ? updated.valueMode : 'manual';
      if (updated.calcFormula !== undefined) updated.calcFormula = String(updated.calcFormula);
      updated.rollMode = ['none', 'base', 'custom', 'sequence'].includes(updated.rollMode) ? updated.rollMode : 'base';
      updated.hideValue = Boolean(updated.hideValue);
      updated.showSign = Boolean(updated.showSign);
      updated.suffix = String(updated.suffix || '').trim().slice(0, 6);
      updated.hasCheck = Boolean(updated.hasCheck);
      updated.checkBonus = Math.max(-99, Math.min(99, Math.trunc(Number(updated.checkBonus) || 0)));
      updated.checkFormula = String(updated.checkFormula || '').trim().slice(0, 80);
      updated.checkRanks = Number(updated.checkRanks) === 2 ? 2 : 1;
      updated.resultMode = updated.resultMode || 'inherit';
      updated.successThreshold = Math.max(1, Math.min(100, Math.round(Number(updated.successThreshold) || 6)));
      updated.isInitiative = Boolean(updated.isInitiative);
      applyBlockSequenceFields(updated, patch, updated.rollMode === 'sequence');
    }
    if (updated.kind === 'resource') {
      if (patch.max !== undefined && patch.maxMode === undefined) {
        updated.maxMode = (Number(patch.max) || 0) <= 0 ? 'free' : 'fixed';
      } else {
        updated.maxMode = ['fixed', 'free', 'calc'].includes(updated.maxMode) ? updated.maxMode : 'fixed';
      }
      if (updated.maxMode === 'free') {
        updated.max = 0;
      } else if (updated.maxMode === 'fixed') {
        const rawMax = Math.trunc(Number(updated.max) || 0);
        updated.max = Math.max(1, Math.min(999, rawMax > 0 ? rawMax : 4));
      } else {
        updated.maxFormula = String(updated.maxFormula || '');
        const rawMax = Math.trunc(Number(updated.max) || 0);
        updated.max = Math.max(1, Math.min(999, rawMax > 0 ? rawMax : 4));
      }
      updated.editableMax = Boolean(updated.editableMax);
      updated.resStyle = ['auto', 'bar', 'pips', 'counter', 'clock'].includes(updated.resStyle) ? updated.resStyle : 'auto';
      updated.hasTemp = Boolean(updated.hasTemp);
      updated.startEmpty = Boolean(updated.startEmpty);
      updated.pipShape = ['circle', 'square', 'diamond'].includes(updated.pipShape) ? updated.pipShape : 'circle';
      updated.pipStates = [1, 2, 3].includes(Number(updated.pipStates)) ? Number(updated.pipStates) : 1;
      updated.rollMode = updated.rollMode === 'custom' ? 'custom' : 'none';
      updated.formula = String(updated.formula || '');
      updated.resultMode = updated.resultMode || 'inherit';
      updated.successThreshold = Math.max(1, Math.min(100, Math.round(Number(updated.successThreshold) || 6)));
      updated.consumeOnRoll = Boolean(updated.consumeOnRoll);
      if (updated.key !== 'hp') {
        (this.state.tokens || []).forEach((tok) => {
          const res = tok.resources?.find((r) => r.id === blockId || Selector.normalizeStatKey(r.name) === oldKey);
          if (res) {
            const effMax = Selector.resolveResourceMax(this.state, tok, updated, res);
            const visualKind = updated.resStyle === 'pips' || updated.resStyle === 'bar'
              ? updated.resStyle
              : effMax > 0 && effMax <= 6 ? 'pips' : 'bar';
            res.id = blockId;
            res.name = updated.label;
            res.max = effMax;
            if (Array.isArray(res.pips)) {
              const lim = effMax > 0 ? effMax : res.pips.length;
              res.pips = Array.from({ length: lim }, (_, i) => Math.max(0, Math.min(updated.pipStates, Number(res.pips[i]) || 0)));
              res.cur = res.pips.filter((v) => v > 0).length;
            } else if (effMax > 0) {
              res.cur = Math.min(res.cur, effMax);
            }
            res.color = updated.color || '#8b5cf6';
            res.kind = visualKind;
          }
        });
      }
    } else if (nextKey !== oldKey) {
      (this.state.tokens || []).forEach((tok) => {
        if (tok.stats && Object.prototype.hasOwnProperty.call(tok.stats, oldKey)) {
          tok.stats[nextKey] = tok.stats[oldKey];
          delete tok.stats[oldKey];
        }
        if (tok.texts && Object.prototype.hasOwnProperty.call(tok.texts, oldKey)) {
          tok.texts[nextKey] = tok.texts[oldKey];
          delete tok.texts[oldKey];
        }
        if (tok.blockChecks && Object.prototype.hasOwnProperty.call(tok.blockChecks, oldKey)) {
          tok.blockChecks[nextKey] = tok.blockChecks[oldKey];
          delete tok.blockChecks[oldKey];
        }
      });
    }

    const explicitTabs = new Set((sheetRows || []).map((r) => r.tabId || 'attrs'));
    const mapped = blocks.map((b) => (b.id === blockId ? updated : b));
    const legacyCleaned = cleanupOrphanBands(mapped.filter((b) => !explicitTabs.has(b.tabId || 'attrs')));
    const legacyById = new Map(legacyCleaned.map((b) => [b.id, b]));
    const nextBlocks = mapped.map((b) => (explicitTabs.has(b.tabId || 'attrs') ? b : (legacyById.get(b.id) || b)));
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: nextBlocks, sheetRows });
    return updated;
  },

  moveSystemBlockOrder(blockId, dir = 1, opts = {}) {
    if (this.isSystemLocked()) return;
    const { typeId, sheetTabs, sheetBlocks: blocks } = this._readSheetLayout(opts.sheetTypeId);
    const idx = blocks.findIndex((b) => b.id === blockId);
    if (idx < 0) return;
    const tabId = blocks[idx].tabId || 'attrs';
    let swapIdx = idx + (dir < 0 ? -1 : 1);
    while (swapIdx >= 0 && swapIdx < blocks.length && (blocks[swapIdx].tabId || 'attrs') !== tabId) {
      swapIdx += dir < 0 ? -1 : 1;
    }
    if (swapIdx < 0 || swapIdx >= blocks.length) return;
    const tmp = blocks[idx];
    blocks[idx] = blocks[swapIdx];
    blocks[swapIdx] = tmp;
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: blocks });
  },

  removeSystemBlock(blockId, opts = {}) {
    if (this.isSystemLocked()) return;
    const { typeId, sheetTabs, sheetBlocks, sheetRows } = this._readSheetLayout(opts.sheetTypeId);
    const filtered = sheetBlocks.filter((b) => b.id !== blockId);
    if (filtered.length === sheetBlocks.length) return;
    const explicitTabs = new Set((sheetRows || []).map((r) => r.tabId || 'attrs'));
    const legacyCleaned = cleanupOrphanBands(filtered.filter((b) => !explicitTabs.has(b.tabId || 'attrs')));
    const legacyById = new Map(legacyCleaned.map((b) => [b.id, b]));
    const next = filtered.map((b) => (explicitTabs.has(b.tabId || 'attrs') ? b : (legacyById.get(b.id) || b)));
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: next, sheetRows });
  },

  reorderSystemBlockVisual(sourceId, targetId, position = 'after', opts = {}) {
    if (this.isSystemLocked()) return false;
    const { typeId, sheetTabs, sheetBlocks } = this._readSheetLayout(opts.sheetTypeId);
    const next = applyVisualBlockDrop(sheetBlocks, { sourceId, targetId, position });
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: next });
    return true;
  },

  setSystemBandLayout(bandId, layout, opts = {}) {
    if (this.isSystemLocked()) return false;
    const { typeId, sheetTabs, sheetBlocks } = this._readSheetLayout(opts.sheetTypeId);
    const next = setBandLayout(sheetBlocks, bandId, layout);
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: next });
    return true;
  },

  ungroupSystemBand(bandId, opts = {}) {
    if (this.isSystemLocked()) return false;
    const { typeId, sheetTabs, sheetBlocks } = this._readSheetLayout(opts.sheetTypeId);
    const next = ungroupBand(sheetBlocks, bandId);
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: next });
    return true;
  },

  detachSystemBlockFromBand(blockId, opts = {}) {
    if (this.isSystemLocked()) return false;
    const { typeId, sheetTabs, sheetBlocks } = this._readSheetLayout(opts.sheetTypeId);
    const next = detachBlockFromBand(sheetBlocks, blockId);
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: next });
    return true;
  },

  addSystemRow(tabId, layout = '50-50', opts = {}) {
    if (this.isSystemLocked()) return null;
    const { typeId, sheetTabs, sheetBlocks, sheetRows } = this._readSheetLayout(opts.sheetTypeId);
    const res = addZoneRow(sheetBlocks, sheetRows, tabId, layout, (b) => Selector.resolveBlockGridSpan(b));
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: res.sheetBlocks, sheetRows: res.sheetRows });
    return res.addedRow;
  },

  setSystemRowLayout(tabId, rowId, layout, opts = {}) {
    if (this.isSystemLocked()) return false;
    const { typeId, sheetTabs, sheetBlocks, sheetRows } = this._readSheetLayout(opts.sheetTypeId);
    const res = setZoneRowLayout(sheetBlocks, sheetRows, tabId, rowId, layout, (b) => Selector.resolveBlockGridSpan(b));
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: res.sheetBlocks, sheetRows: res.sheetRows });
    return true;
  },

  moveSystemRowOrder(tabId, rowId, dir = 1, opts = {}) {
    if (this.isSystemLocked()) return false;
    const { typeId, sheetTabs, sheetBlocks, sheetRows } = this._readSheetLayout(opts.sheetTypeId);
    const res = moveZoneRowOrder(sheetBlocks, sheetRows, tabId, rowId, dir, (b) => Selector.resolveBlockGridSpan(b));
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: res.sheetBlocks, sheetRows: res.sheetRows });
    return true;
  },

  removeSystemRow(tabId, rowId, opts = {}) {
    if (this.isSystemLocked()) return false;
    const { typeId, sheetTabs, sheetBlocks, sheetRows } = this._readSheetLayout(opts.sheetTypeId);
    const res = removeZoneRow(sheetBlocks, sheetRows, tabId, rowId, (b) => Selector.resolveBlockGridSpan(b));
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: res.sheetBlocks, sheetRows: res.sheetRows });
    return true;
  },

  updateSystemRowMeta(tabId, rowId, patch = {}, opts = {}) {
    if (this.isSystemLocked()) return false;
    const { typeId, sheetTabs, sheetBlocks, sheetRows } = this._readSheetLayout(opts.sheetTypeId);
    const res = updateZoneRowMeta(sheetBlocks, sheetRows, tabId, rowId, patch, (b) => Selector.resolveBlockGridSpan(b));
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: res.sheetBlocks, sheetRows: res.sheetRows });
    return true;
  },

  moveSystemBlockToSlot(sourceId, targetTabId, targetRowId, targetCol = 0, beforeBlockId = null, opts = {}) {
    if (this.isSystemLocked()) return false;
    const { typeId, sheetTabs, sheetBlocks, sheetRows } = this._readSheetLayout(opts.sheetTypeId);
    const res = moveBlockToSlot(sheetBlocks, sheetRows, {
      sourceId,
      targetTabId,
      targetRowId,
      targetCol,
      beforeBlockId,
      resolveBlockSpanFn: (b) => Selector.resolveBlockGridSpan(b)
    });
    this._writeSheetLayout(typeId, { sheetTabs, sheetBlocks: res.sheetBlocks, sheetRows: res.sheetRows });
    return true;
  },

  addSheetStatDef(rawLabel, tabId = 'attrs') {
    const label = String(rawLabel || '').trim();
    const key = Selector.normalizeStatKey(label);
    if (!label || !key) return false;
    const current = Selector.getSheetStatsDef(this.state);
    if (current.some((s) => s.key === key)) return false;
    const targetTab = String(tabId || 'attrs');
    this.state.sheetSchema = [...current, { key, label, alias: key, tabId: targetTab }];
    this.recordEvent('SISTEMA', `Atributo agregado: ${label}`);
    this.notify();
    return true;
  },

  moveSheetStatToTab(key, tabId = 'attrs') {
    const norm = Selector.normalizeStatKey(key);
    const current = Selector.getSheetStatsDef(this.state);
    this.state.sheetSchema = current.map((s) => (s.key === norm ? { ...s, tabId: String(tabId || 'attrs') } : s));
    this.notify();
  },

  removeSheetStatDef(key) {
    const norm = Selector.normalizeStatKey(key);
    const current = Selector.getSheetStatsDef(this.state);
    if (current.length <= 1) return false;
    this.state.sheetSchema = current.filter((s) => s.key !== norm);
    this.notify();
    return true;
  },

  addSystemResourceDef({ name = '', max = 4, color = '#8b5cf6', kind = 'auto', tabId = 'header' } = {}, syncExisting = true) {
    const cleanName = String(name || '').trim();
    if (!cleanName) return null;
    const maxVal = Math.max(0, Math.min(999, Math.trunc(Number(max) || 0)));
    const cur = this.state.systemConfig || {};
    const resourceSchema = Array.isArray(cur.resourceSchema) ? [...cur.resourceSchema] : [];
    const normKey = Selector.normalizeStatKey(cleanName);
    if (resourceSchema.some((r) => Selector.normalizeStatKey(r.name) === normKey)) return null;
    const def = {
      id: `sysres-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name: cleanName,
      max: maxVal,
      color: String(color || '#8b5cf6'),
      kind: kind === 'bar' || kind === 'pips' ? kind : maxVal > 0 && maxVal <= 6 ? 'pips' : 'bar',
      tabId: String(tabId || 'header')
    };
    resourceSchema.push(def);
    if (syncExisting) {
      (this.state.tokens || []).forEach((tok) => {
        if (!Array.isArray(tok.resources)) tok.resources = [];
        if (!tok.resources.some((r) => Selector.normalizeStatKey(r.name) === normKey)) {
          tok.resources.push({
            id: def.id,
            name: def.name,
            cur: def.max > 0 ? def.max : 0,
            max: def.max,
            color: def.color,
            kind: def.kind
          });
        }
      });
    }
    this.updateSystemConfig({ resourceSchema });
    return def;
  },

  moveSystemResourceToTab(resId, tabId = 'header') {
    const cur = this.state.systemConfig || {};
    const resourceSchema = (cur.resourceSchema || []).map((r) => (r.id === resId ? { ...r, tabId: String(tabId || 'header') } : r));
    this.updateSystemConfig({ resourceSchema });
  },

  removeSystemResourceDef(resId) {
    const cur = this.state.systemConfig || {};
    const resourceSchema = (cur.resourceSchema || []).filter((r) => r.id !== resId);
    this.updateSystemConfig({ resourceSchema });
  },

  addSystemFixedRoll({ label = '', formula = '1d20', tabId = 'attrs' } = {}) {
    const cleanLabel = String(label || '').trim();
    const cleanFormula = String(formula || '').trim() || '1d20';
    if (!cleanLabel) return null;
    const cur = this.state.systemConfig || {};
    const fixedRolls = Array.isArray(cur.fixedRolls) ? [...cur.fixedRolls] : [];
    const created = {
      id: `sysroll-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      label: cleanLabel,
      formula: cleanFormula,
      tabId: String(tabId || 'attrs')
    };
    fixedRolls.push(created);
    this.updateSystemConfig({ fixedRolls });
    return created;
  },

  moveSystemFixedRollToTab(rollId, tabId = 'attrs') {
    const cur = this.state.systemConfig || {};
    const fixedRolls = (cur.fixedRolls || []).map((r) => (r.id === rollId ? { ...r, tabId: String(tabId || 'attrs') } : r));
    this.updateSystemConfig({ fixedRolls });
  },

  removeSystemFixedRoll(rollId) {
    const cur = this.state.systemConfig || {};
    const fixedRolls = (cur.fixedRolls || []).filter((r) => r.id !== rollId);
    this.updateSystemConfig({ fixedRolls });
  },

  addSystemStatusDef({ label = '', color = '#8b5cf6', icon = 'mark', note = '' } = {}) {
    if (this.isSystemLocked()) return null;
    const cleanLabel = String(label || '').trim();
    const key = Selector.normalizeStatKey(cleanLabel);
    if (!cleanLabel || !key) return null;
    const current = Selector.getSystemStatuses(this.state).map((s) => ({ ...s }));
    if (current.some((s) => s.key === key)) return null;
    const created = {
      key,
      label: cleanLabel,
      color: String(color || '#8b5cf6'),
      icon: String(icon || 'mark'),
      note: String(note || '').trim()
    };
    current.push(created);
    this.updateSystemConfig({ statusesSchema: current });
    return created;
  },

  updateSystemStatusDef(key, patch = {}) {
    if (this.isSystemLocked()) return;
    const current = Selector.getSystemStatuses(this.state).map((s) => (s.key === key ? { ...s, ...patch } : { ...s }));
    this.updateSystemConfig({ statusesSchema: current });
  },

  removeSystemStatusDef(key) {
    if (this.isSystemLocked()) return false;
    const current = Selector.getSystemStatuses(this.state).map((s) => ({ ...s }));
    if (current.length <= 1) return false;
    const next = current.filter((s) => s.key !== key);
    this.updateSystemConfig({ statusesSchema: next });
    return true;
  },

  resetSystemStatuses() {
    if (this.isSystemLocked()) return;
    this.updateSystemConfig({ statusesSchema: DEFAULT_STATUS_DEFS.map((d) => ({ ...d })) });
  },

  addSystemItemType({ label = '', icon = 'shield' } = {}) {
    if (this.isSystemLocked()) return null;
    const cleanLabel = String(label || '').trim();
    const key = Selector.normalizeStatKey(cleanLabel);
    if (!cleanLabel || !key) return null;
    const current = Selector.getSystemItemTypes(this.state).map((t) => ({ ...t }));
    if (current.some((t) => t.key === key)) return null;
    const created = { key, label: cleanLabel, icon: String(icon || 'shield') };
    current.push(created);
    this.updateSystemConfig({ itemTypesSchema: current });
    return created;
  },

  updateSystemItemType(key, patch = {}) {
    if (this.isSystemLocked()) return;
    const current = Selector.getSystemItemTypes(this.state).map((t) => (t.key === key ? { ...t, ...patch } : { ...t }));
    this.updateSystemConfig({ itemTypesSchema: current });
  },

  removeSystemItemType(key) {
    if (this.isSystemLocked()) return false;
    const current = Selector.getSystemItemTypes(this.state).map((t) => ({ ...t }));
    if (current.length <= 1) return false;
    const next = current.filter((t) => t.key !== key);
    this.updateSystemConfig({ itemTypesSchema: next });
    return true;
  },

  resetSystemItemTypes() {
    if (this.isSystemLocked()) return;
    this.updateSystemConfig({ itemTypesSchema: DEFAULT_ITEM_TYPES.map((t) => ({ ...t })) });
  },

  setSystemTagsSchema(rawTags) {
    if (this.isSystemLocked()) return null;
    const normalized = normalizeTagList(rawTags);
    this.updateSystemConfig({ tagsSchema: normalized });
    return normalized;
  },

  setSystemStepTagsSchema(rawTags) {
    if (this.isSystemLocked()) return null;
    const normalized = normalizeTagList(rawTags);
    this.updateSystemConfig({ stepTagsSchema: normalized });
    return normalized;
  },

  toggleSystemTrayTool(toolKey) {
    if (this.isSystemLocked()) return false;
    const ALL_DICE = ['4', '6', '8', '10', '12', '20', '30', '100'];
    const cur = Selector.getSystemTrayTools(this.state);
    const key = String(toolKey || '');
    const next = {
      dice: [...cur.dice],
      coin: cur.coin,
      fudge: cur.fudge,
      deck: cur.deck
    };
    if (key === 'coin') {
      next.coin = !next.coin;
    } else if (key === 'fudge') {
      next.fudge = !next.fudge;
    } else if (key === 'deck') {
      next.deck = !next.deck;
    } else if (ALL_DICE.includes(key)) {
      const set = new Set(next.dice);
      if (set.has(key)) set.delete(key);
      else set.add(key);
      next.dice = ALL_DICE.filter((d) => set.has(d));
    } else {
      return false;
    }
    if (next.dice.length === 0 && !next.coin && !next.fudge && !next.deck) return false;
    this.updateSystemConfig({ trayTools: next });
    return true;
  },

  toggleSystemResultMode(modeKey) {
    if (this.isSystemLocked()) return false;
    const ALL_MODES = ['sum', 'each', 'max', 'min', 'success'];
    const key = String(modeKey || '');
    if (!ALL_MODES.includes(key)) return false;
    const cur = Selector.getSystemResultModes(this.state);
    const set = new Set(cur);
    if (set.has(key)) {
      if (set.size <= 1) return false;
      set.delete(key);
    } else {
      set.add(key);
    }
    const next = ALL_MODES.filter((m) => set.has(m));
    this.updateSystemConfig({ resultModes: next });
    if (this.state.dice && !next.includes(this.state.dice.resultMode)) {
      this.state.dice.resultMode = next[0];
    }
    return true;
  },

  updateSystemCapabilities(patch = {}) {
    if (this.isSystemLocked()) return false;
    const cur = this.state.systemConfig?.capabilities || {};
    this.updateSystemConfig({
      capabilities: {
        ...DEFAULT_SYSTEM_CAPABILITIES,
        ...cur,
        ...(patch && typeof patch === 'object' ? patch : {})
      }
    });
    return true;
  },

  applySystemArchetype(archetypeId) {
    if (this.isSystemLocked()) return false;
    const arch = SYSTEM_ARCHETYPES.find((a) => a.id === archetypeId);
    if (!arch) return false;
    const patch = JSON.parse(JSON.stringify(arch.patch || {}));
    const capabilities = { ...DEFAULT_SYSTEM_CAPABILITIES, ...(arch.capabilities || {}) };
    if (this.state.dice && patch.resultMode) {
      this.state.dice.resultMode = patch.resultMode;
      if (Number(patch.successThreshold) > 0) {
        this.state.dice.successThreshold = Number(patch.successThreshold);
      }
    }
    this.updateSystemConfig({ ...patch, archetypeId: arch.id, capabilities });
    return true;
  },

  updateSystemOutcome(patch = {}) {
    if (this.isSystemLocked()) return false;
    const cur = this.state.systemConfig || {};
    const next = { ...patch };
    if (patch.outcomeLabels && typeof patch.outcomeLabels === 'object') {
      next.outcomeLabels = { ...(cur.outcomeLabels || {}), ...patch.outcomeLabels };
    }
    if (patch.outcomeRule !== undefined && patch.showCrits === undefined && cur.showCrits === undefined) {
      next.showCrits = patch.outcomeRule === 'high' || patch.outcomeRule === 'low';
    }
    this.updateSystemConfig(next);
  },

  rollSheetCheck(tok, label, statBonus = 0, customFormula = '', rollOpts = {}) {
    const cfg = this.state.systemConfig || SYSTEM_PRESETS.free;
    const val = Math.trunc(Number(statBonus) || 0);
    const dieSides = Number(rollOpts?.dieSides) || 0;
    const raw = customFormula
      ? String(customFormula)
      : dieSides > 0
        ? (val !== 0 ? `1d${dieSides}${val >= 0 ? `+${val}` : val}` : `1d${dieSides}`)
        : String(cfg.rollFormula || '1d20+@stat');
    const outcome = Selector.getSystemOutcomeConfig(this.state);
    const effMode = rollOpts?.resultMode && rollOpts.resultMode !== 'inherit'
      ? rollOpts.resultMode
      : (cfg.resultMode || 'inherit');
    const isRollUnderMode = effMode === 'rollUnder';
    const rawForResolve = isRollUnderMode && !customFormula && dieSides <= 0
      ? raw.replace(/[+-]\s*@stat\b/gi, '').replace(/@stat\b/gi, '').trim() || '1d20'
      : raw;
    const usesRollUnderTarget = (isRollUnderMode || (outcome.outcomeRule === 'low' && !/@stat\b/i.test(rawForResolve))) && dieSides <= 0;
    const resolved = rawForResolve
      .replace(/\+\s*@stat(?![a-z0-9_])/gi, val >= 0 ? `+${val}` : String(val))
      .replace(/@stat(?=d\d+)|@stat(?![a-z0-9_])/gi, String(val))
      .replace(/\+\-/g, '-');
    const effThr = Number(rollOpts?.successThreshold) || cfg.successThreshold || 6;
    const targetVal = rollOpts?.target !== undefined ? Number(rollOpts.target) : (usesRollUnderTarget ? val : undefined);
    if (rollOpts?.immediate) {
      return this.rollFormula(resolved, tok, label, '', {
        resultMode: effMode,
        successThreshold: effThr,
        target: targetVal
      });
    }
    return this.armFormulaToHand(resolved, tok, {
      source: 'sheet',
      label,
      statKey: rollOpts?.statKey || '',
      isSave: Boolean(rollOpts?.isSave),
      rawFormula: customFormula || '',
      resultMode: effMode,
      successThreshold: effThr,
      target: targetVal
    });
  },

  announceSheetBlock(tok, title, body = '') {
    const cleanTitle = String(title || 'Rasgo').trim() || 'Rasgo';
    const cleanBody = String(body || '').trim();
    const casterName = tok ? tok.name : '';
    this.state.activeRollRequest = null;
    this.state.activeSequence = {
      id: `ann-${Date.now().toString(36)}`,
      tokenId: tok ? tok.id : '',
      casterName,
      itemName: cleanTitle,
      itemKind: 'ability',
      itemIcon: 'sparkle',
      itemColor: tok ? (tok.color || '#8b5cf6') : '#8b5cf6',
      itemMessage: cleanBody || cleanTitle,
      steps: [],
      currentIndex: -1,
      mode: 'info',
      stepMessage: cleanBody || cleanTitle,
      areaConfirmed: false,
      targetTokenIds: [],
      stepResults: {},
      saveResults: {},
      selectedDamageStep: null,
      lastDamageTotal: 0
    };
    this.recordEvent('FICHA', `${casterName ? `${casterName} · ` : ''}${cleanTitle}${cleanBody ? `: ${cleanBody}` : ''}`);
    this.notify({ skipVaultSave: true });
  },

  exportSystemPackage(opts = {}) {
    return buildSystemPackage(this.state, opts);
  },

  importSystemPackage(rawInput, { mergeCompendium = true } = {}) {
    if (this.state.role !== 'gm') {
      return { ok: false, error: 'Solo el GM puede importar paquetes de sistema.' };
    }
    const parsed = parseSystemPackage(rawInput);
    if (!parsed.ok) return parsed;

    this.pushUndoSnapshot?.();
    const { pkg } = parsed;
    const isPack = pkg.packageType === 'pack';

    if (!isPack) {
      this.activeEditSheetTypeId = 'default';
      const baseCfg = {
        rollFormula: SYSTEM_PRESETS.free.rollFormula,
        initiativeFormula: SYSTEM_PRESETS.free.initiativeFormula,
        resultMode: SYSTEM_PRESETS.free.resultMode || 'none',
        successThreshold: SYSTEM_PRESETS.free.successThreshold || 6,
        showHp: true,
        showDefense: true,
        showInit: true,
        showLevelPb: true,
        showScores: true,
        autoInitiative: true,
        combatTrackerPublic: true,
        enabledTabs: { skills: true, traits: true, inventory: true },
        customTabs: [],
        sheetTabs: null,
        sheetBlocks: null,
        sheetTypes: null,
        fixedRolls: [],
        resourceSchema: [],
        statusesSchema: null,
        itemTypesSchema: null,
        vision: normalizeVisionConfig({})
      };
      this.state.systemConfig = baseCfg;
      this.updateSystemConfig({
        ...pkg.systemConfig,
        statusesSchema: pkg.systemConfig.statusesSchema ?? null,
        itemTypesSchema: pkg.systemConfig.itemTypesSchema ?? null,
        locked: Boolean(pkg.locked),
        packageMeta: {
          id: pkg.id,
          name: pkg.name,
          version: pkg.version,
          author: pkg.author,
          license: pkg.license || '',
          attribution: pkg.attribution || '',
          sourceUrl: pkg.sourceUrl || ''
        }
      });
      if (Array.isArray(pkg.gmScreen?.tabs) && Array.isArray(pkg.gmScreen?.widgets)) {
        this.state.gmScreen = JSON.parse(JSON.stringify(pkg.gmScreen));
      }
    }

    let importedActors = 0;
    let importedItems = 0;
    if ((isPack || mergeCompendium) && pkg.compendium) {
      if (!Array.isArray(this.state.customActors)) this.state.customActors = [];
      for (const actor of pkg.compendium.actors || []) {
        const key = String(actor.key || '').trim() || `sys-act-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
        const isAlly =
          actor.isAlly !== undefined
            ? actor.isAlly !== false
            : String(actor.team || '').trim().toLowerCase() !== 'enemy';
        const role = String(actor.role !== undefined ? actor.role : (isAlly ? 'Protagonista' : 'Secundario')).trim();
        const folder = String(actor.folder || '').trim();
        const copy = JSON.parse(JSON.stringify({ ...actor, key, isCustom: true, isAlly, role, ...(folder ? { folder } : {}) }));
        const idx = this.state.customActors.findIndex((a) => a && a.key === key);
        if (idx >= 0) this.state.customActors[idx] = copy;
        else this.state.customActors.unshift(copy);
        if (folder) this.ensureCompendiumFolder?.('actors', folder, true);
        importedActors += 1;
      }
      if (!Array.isArray(this.state.customItems)) this.state.customItems = [];
      for (const item of pkg.compendium.items || []) {
        const key = String(item.key || '').trim() || `sys-item-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
        const folder = String(item.folder || '').trim();
        const copy = JSON.parse(JSON.stringify({ ...item, key, isCustom: true, ...(folder ? { folder } : {}) }));
        const idx = this.state.customItems.findIndex((i) => i && i.key === key);
        if (idx >= 0) this.state.customItems[idx] = copy;
        else this.state.customItems.unshift(copy);
        if (folder) this.ensureCompendiumFolder?.('items', folder, true);
        importedItems += 1;
      }
    }

    let importedJournalNotes = 0;
    if ((isPack || mergeCompendium) && pkg.journal) {
      const j = this.ensureJournalState?.();
      if (j) {
        const assets = this.ensureMediaAssets?.();
        if (assets && pkg.journal.mediaAssets && typeof pkg.journal.mediaAssets === 'object') {
          for (const [mId, asset] of Object.entries(pkg.journal.mediaAssets)) {
            if (
              mId &&
              mId !== '__proto__' &&
              mId !== 'constructor' &&
              mId !== 'prototype' &&
              asset &&
              typeof asset === 'object' &&
              asset.url &&
              !assets[mId]
            ) {
              assets[mId] = JSON.parse(JSON.stringify(asset));
            }
          }
        }
        for (const f of pkg.journal.folders || []) {
          const nf = normalizeFolderPath(f);
          if (nf && !j.gmFolders.includes(nf)) j.gmFolders.push(nf);
        }
        for (const rawNote of pkg.journal.notes || []) {
          if (!rawNote || typeof rawNote !== 'object') continue;
          const noteId = String(rawNote.id || '').trim() || `jn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
          const folder = normalizeFolderPath(rawNote.folder);
          if (folder && !j.gmFolders.includes(folder)) j.gmFolders.push(folder);
          const normNote = {
            id: noteId,
            title: String(rawNote.title || 'Nota').trim() || 'Nota',
            folder,
            mediaId: String(rawNote.mediaId || '').trim(),
            imageUrl: String(rawNote.imageUrl || '').trim(),
            revealMedia: rawNote.revealMedia !== false,
            blocks: (Array.isArray(rawNote.blocks) ? rawNote.blocks : []).map((b) => ({
              ...normalizeJournalBlock(b, { includeVisibility: true }),
              visibility: 'private',
              allowedSeatKeys: []
            })),
            revealedTo: { all: false, seatKeys: [] },
            createdAt: Number(rawNote.createdAt) || Date.now(),
            updatedAt: Date.now()
          };
          const idx = j.gmNotes.findIndex((n) => n && n.id === noteId);
          if (idx >= 0) j.gmNotes[idx] = normNote;
          else j.gmNotes.unshift(normNote);
          importedJournalNotes += 1;
        }
      }
    }

    this.recordEvent('SISTEMA', isPack ? `Complementos importados: ${pkg.name}` : `Paquete importado: ${pkg.name}`);
    this.syncWorldToPeers();
    this.notify(isPack ? { flushVault: true } : { redrawFog: true, flushVault: true });
    return { ok: true, pkg, importedActors, importedItems, importedJournalNotes, mode: pkg.packageType };
  },

  _readCustomSystemLibrary() {
    try {
      if (typeof localStorage === 'undefined') return [];
      const raw = localStorage.getItem(SYSTEM_LIBRARY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((e) => e && typeof e === 'object') : [];
    } catch (_) {
      return [];
    }
  },

  _writeCustomSystemLibrary(list = []) {
    try {
      if (typeof localStorage === 'undefined') return false;
      localStorage.setItem(SYSTEM_LIBRARY_STORAGE_KEY, JSON.stringify(list));
      return true;
    } catch (_) {
      return false;
    }
  },

  listSystemLibrary() {
    const builtins = BUILTIN_SYSTEM_PACKAGES.map((p) => ({
      ...JSON.parse(JSON.stringify(p)),
      isBuiltin: true
    }));
    const custom = this._readCustomSystemLibrary().map((p) => ({
      ...p,
      isBuiltin: false
    }));
    return [...builtins, ...custom];
  },

  saveCurrentSystemToLibrary(opts = {}) {
    if (this.state.role !== 'gm') return null;
    const rawName = String(
      opts.name || this.state.systemConfig?.packageMeta?.name || this.state.room?.moduleTitle || 'Sistema Personalizado'
    ).trim();
    const cleanName = rawName.replace(/\s*\(Editable\)$/i, '').trim() || 'Sistema Personalizado';
    const id = String(opts.id || `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`).trim();
    const pkg = buildSystemPackage(this.state, {
      ...opts,
      id,
      name: cleanName,
      locked: false
    });
    const list = this._readCustomSystemLibrary();
    const idx = list.findIndex((e) => e && e.id === pkg.id);
    if (idx >= 0) list[idx] = pkg;
    else list.unshift(pkg);
    this._writeCustomSystemLibrary(list);
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return { ...pkg, isBuiltin: false };
  },

  applySystemFromLibrary(id, opts = {}) {
    const found = this.listSystemLibrary().find((e) => e && e.id === id);
    if (!found) return { ok: false, error: 'Sistema no encontrado en la biblioteca.' };
    return this.importSystemPackage(found, opts);
  },

  deleteSystemFromLibrary(id) {
    if (this.state.role !== 'gm') return false;
    if (BUILTIN_SYSTEM_PACKAGES.some((b) => b.id === id)) return false;
    const list = this._readCustomSystemLibrary();
    const next = list.filter((e) => e && e.id !== id);
    if (next.length === list.length) return false;
    this._writeCustomSystemLibrary(next);
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return true;
  }
};
