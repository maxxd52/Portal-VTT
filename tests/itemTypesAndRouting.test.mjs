import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

globalThis.window = {
  location: { search: '' },
  innerWidth: 1280,
  innerHeight: 720
};
globalThis.localStorage = {
  _store: new Map(),
  getItem(k) {
    return this._store.has(k) ? this._store.get(k) : null;
  },
  setItem(k, v) {
    this._store.set(k, String(v));
  },
  removeItem(k) {
    this._store.delete(k);
  }
};

const { createInitialState } = await import('../js/core/model.js?v=20261227a1');
const { Selector } = await import('../js/core/selector.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { DEFAULT_ITEM_TYPES } = await import('../js/utils/sheetSchemaSelector.js?v=20261227a1');
const { matchesAlertScope } = await import('../js/utils/rollAlertsModel.js?v=20261227a1');
const { SheetInventoryViewMethods } = await import('../js/ui/sheetInventoryView.js?v=20261227a1');

test('DEFAULT_ITEM_TYPES, getSystemItemTypes, and getItemTypeDef resolve defaults and custom types', () => {
  assert.equal(Array.isArray(DEFAULT_ITEM_TYPES), true);
  assert.equal(DEFAULT_ITEM_TYPES.length, 6);

  const state = createInitialState();
  const defaults = Selector.getSystemItemTypes(state);
  assert.deepEqual(defaults.map((t) => t.key), ['weapon', 'armor', 'equipment', 'spell', 'ability', 'consumable']);
  assert.equal(Selector.getItemTypeDef(state, 'weapon').label, 'Arma');

  state.systemConfig.itemTypesSchema = [
    { key: 'implante', label: 'Implante', icon: 'sparkle' },
    { label: 'Arma Ligera', icon: 'sword' }
  ];
  const custom = Selector.getSystemItemTypes(state);
  assert.equal(custom.length, 2);
  assert.equal(custom[1].key, 'arma_ligera');
  assert.equal(Selector.getItemTypeDef(state, 'implante').label, 'Implante');
  assert.equal(Selector.getItemTypeDef(state, 'desconocido').label, 'desconocido');
});

test('normalizeSheetBlock and resolveItemTabId support multi-kind containers with legacy fallback', () => {
  const norm = Selector.normalizeSheetBlock({
    id: 'blk_gear',
    kind: 'container',
    label: 'Equipo',
    acceptedKinds: ['weapon', 'armor', ' ', 'weapon']
  });
  assert.deepEqual(norm.acceptedKinds, ['weapon', 'armor']);

  const state = createInitialState();
  state.systemConfig.sheetTabs = [{ id: 'attrs', label: 'Ficha', mode: 'fixed' }];
  state.systemConfig.sheetBlocks = [
    { id: 'blk_gear', kind: 'container', tabId: 'attrs', label: 'Equipo', acceptedKinds: ['weapon', 'armor', 'equipment'] },
    { id: 'blk_magic', kind: 'container', tabId: 'attrs', label: 'Magia', acceptedKinds: ['spell'] }
  ];

  assert.equal(Selector.resolveItemTabId(state, 'weapon'), 'blk_gear');
  assert.equal(Selector.resolveItemTabId(state, 'armor'), 'blk_gear');
  assert.equal(Selector.resolveItemTabId(state, 'spell'), 'blk_magic');
  assert.equal(Selector.resolveItemTabId(state, 'unknown_kind'), 'blk_gear');

  // Legacy fallback when acceptedKinds is empty
  state.systemConfig.sheetBlocks = [
    { id: 'equipment', kind: 'container', tabId: 'attrs', label: 'Equipo' },
    { id: 'ability', kind: 'container', tabId: 'attrs', label: 'Capacidades' }
  ];
  assert.equal(Selector.resolveItemTabId(state, 'spell'), 'ability');
  assert.equal(Selector.resolveItemTabId(state, 'weapon'), 'equipment');
});

test('Service item type CRUD and updateSystemBlock acceptedKinds respect locked state', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const created = Service.addSystemItemType({ label: 'Maniobra', icon: 'sword' });
    assert.ok(created);
    assert.equal(created.key, 'maniobra');
    assert.equal(Service.addSystemItemType({ label: 'Maniobra' }), null);

    Service.updateSystemItemType('maniobra', { label: 'Maniobra Marcial', icon: 'flame' });
    assert.equal(Selector.getItemTypeDef(Service.state, 'maniobra').label, 'Maniobra Marcial');

    assert.equal(Service.removeSystemItemType('maniobra'), true);
    assert.equal(Selector.getSystemItemTypes(Service.state).some((t) => t.key === 'maniobra'), false);

    Service.resetSystemItemTypes();
    assert.equal(Selector.getSystemItemTypes(Service.state).length, 6);

    Service.state.systemConfig.sheetTabs = [{ id: 'attrs', label: 'Ficha', mode: 'fixed' }];
    Service.state.systemConfig.sheetBlocks = [{ id: 'blk_c1', kind: 'container', tabId: 'attrs', label: 'Contenedor' }];
    const updated = Service.updateSystemBlock('blk_c1', { acceptedKinds: ['weapon', 'armor', 'weapon', ''] });
    assert.deepEqual(updated.acceptedKinds, ['weapon', 'armor']);

    Service.state.systemConfig.locked = true;
    assert.equal(Service.addSystemItemType({ label: 'Bloqueado' }), null);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('SheetInventoryView._buildInventoryReadSummary formats alert passives cleanly', () => {
  const prevState = Service.state;
  try {
    Service.state = createInitialState();
    const summary = SheetInventoryViewMethods._buildInventoryReadSummary({
      name: 'Ataque Furtivo',
      passives: [{ mode: 'alert', scope: 'kind:weapon', note: 'Con ventaja o aliado' }],
      steps: [{ type: 'modify', effectMode: 'bonus', amountFormula: '2d6' }]
    });
    assert.deepEqual(summary.passives, ['Aviso: Con ventaja o aliado']);
  } finally {
    Service.state = prevState;
  }
});

test('Slice 2-3 RED: matchesAlertScope kind:<key> filters by itemKind and UIs wire item types', () => {
  assert.equal(matchesAlertScope('kind:weapon', { itemKind: 'weapon' }), true);
  assert.equal(matchesAlertScope('kind:weapon', { itemKind: 'armor' }), false);
  assert.equal(matchesAlertScope('kind:weapon', { source: 'sheet', statKey: 'des' }), false);

  const prevState = Service.state;
  const prevNotify = Service.notify;
  try {
    Service.state = createInitialState();
    Service.notify = () => {};
    const tok = {
      id: 'tok-rogue',
      name: 'Lira',
      hp: 16,
      maxHp: 16,
      ac: 14,
      stats: { des: 4 },
      inventory: [
        {
          uid: 'inv-sneak',
          name: 'Ataque Furtivo',
          kind: 'ability',
          active: true,
          passives: [{ mode: 'alert', scope: 'kind:weapon', note: 'Con ventaja o aliado' }],
          steps: [{ type: 'modify', effectMode: 'bonus', amountFormula: '2d6' }]
        }
      ]
    };

    const weaponRes = Service.armFormulaToHand('1d4+@des', tok, {
      source: 'item',
      itemKind: 'weapon',
      label: 'Lira · Daga'
    });
    assert.equal(weaponRes.armedRoll.alerts.length, 1);

    const skillRes = Service.rollSheetCheck(tok, 'Lira · Sigilo', 4, '', { statKey: 'des' });
    assert.equal(skillRes.armedRoll.alerts.length, 0);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
  }

  const root = path.resolve(import.meta.dirname, '..');
  const creatorSrc = fs.readFileSync(path.join(root, 'js/ui/itemCreatorView.js'), 'utf8');
  const inspectorSrc = fs.readFileSync(path.join(root, 'js/ui/blockInspectorView.js'), 'utf8');
  const sysOptsSrc = fs.readFileSync(path.join(root, 'js/ui/systemOptionsView.js'), 'utf8');
  const compSrc = fs.readFileSync(path.join(root, 'js/ui/compendiumView.js'), 'utf8');

  assert.match(creatorSrc, /getSystemItemTypes/);
  assert.match(creatorSrc, /includeItemTypes:\s*true/);
  assert.match(inspectorSrc, /data-blk-accept-kind/);
  assert.match(sysOptsSrc, /data-sys-item-type-label/);
  assert.match(sysOptsSrc, /data-sys-del-item-type/);
  assert.match(sysOptsSrc, /#sysAddItemTypeForm/);
  assert.match(sysOptsSrc, /#btnSysResetItemTypes/);
  assert.match(compSrc, /getSystemItemTypes/);
});
