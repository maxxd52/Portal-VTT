import test from 'node:test';
import assert from 'node:assert/strict';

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

const { createInitialState } = await import('../js/core/model.js?v=20261218a1');
const { Service } = await import('../js/core/service.js?v=20261218a1');
const { BUILTIN_SYSTEM_PACKAGES } = await import('../js/data/systemPackages.js?v=20261218a1');
const {
  SYSTEM_PACKAGE_FORMAT,
  SYSTEM_PACKAGE_SCHEMA_VERSION,
  buildSystemPackage,
  makeSystemPackageFilename,
  parseSystemPackage
} = await import('../js/utils/systemPackageModel.js?v=20261218a1');

test('buildSystemPackage exports rules/gmScreen without campaign data and toggles compendium inclusion', () => {
  const state = createInitialState();
  state.gmScreen = { cols: 2, cards: [{ id: 'c1', title: 'Regla', body: 'Test' }] };
  state.tokens = [{ id: 'tok-1', name: 'Hero' }];
  state.customMaps = [{ key: 'm1', name: 'Dungeon' }];
  state.walls = [{ id: 'w1', x1: 0, y1: 0, x2: 10, y2: 10 }];
  state.customActors = [{ key: 'act-goblin', name: 'Goblin', isAlly: false, sheetTypeId: 'enemy' }];
  state.customItems = [{ key: 'it-sword', name: 'Espada', kind: 'equipment' }];

  const minimal = buildSystemPackage(state, { name: 'Mi Sistema', version: '1.2.0' });
  assert.equal(minimal.format, SYSTEM_PACKAGE_FORMAT);
  assert.equal(minimal.schemaVersion, SYSTEM_PACKAGE_SCHEMA_VERSION);
  assert.equal(minimal.name, 'Mi Sistema');
  assert.equal(minimal.version, '1.2.0');
  assert.ok(minimal.systemConfig && minimal.gmScreen);
  assert.deepEqual(minimal.compendium, { actors: [], items: [] });
  assert.equal(minimal.tokens, undefined);
  assert.equal(minimal.customMaps, undefined);
  assert.equal(minimal.walls, undefined);
  assert.equal(makeSystemPackageFilename('Mi Sistema Oscuro!'), 'mi-sistema-oscuro.rattle-system.json');

  const withVault = buildSystemPackage(state, { name: 'Mi Sistema', includeCompendium: true });
  assert.equal(withVault.compendium.actors.length, 1);
  assert.equal(withVault.compendium.items.length, 1);
  assert.equal(withVault.compendium.actors[0].sheetTypeId, 'enemy');
});

test('parseSystemPackage validates format, schemaVersion, and JSON errors', () => {
  assert.equal(parseSystemPackage('{bad json').ok, false);
  assert.equal(parseSystemPackage({ format: 'other', schemaVersion: 1, systemConfig: {} }).ok, false);
  assert.equal(parseSystemPackage({ format: SYSTEM_PACKAGE_FORMAT, schemaVersion: 1 }).ok, false);

  const state = createInitialState();
  state.gmScreen = { cols: 2, cards: [{ id: 'c1', title: 'Regla', body: 'Test' }] };
  const raw = JSON.stringify(buildSystemPackage(state, { name: 'Dagger', includeCompendium: true }));
  const parsed = parseSystemPackage(raw);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.pkg.name, 'Dagger');
  assert.ok(Array.isArray(parsed.pkg.systemConfig.sheetTabs));
});

test('Service.exportSystemPackage and importSystemPackage apply rules and merge compendium without wiping campaign', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    // Existing campaign data that must survive import
    Service.state.tokens = [{ id: 'tok-live', name: 'Kaelen' }];
    Service.state.customMaps = [{ key: 'map-live', name: 'Taberna' }];
    Service.state.walls = [{ id: 'wall-live', x1: 0, y1: 0, x2: 50, y2: 50 }];
    Service.state.customActors = [{ key: 'act-existing', name: 'Viejo', isAlly: true }];

    const pkg = buildSystemPackage(createInitialState(), {
      name: 'Sistema Bestiario',
      includeCompendium: false
    });
    pkg.systemConfig.sheetTypes = [
      {
        id: 'default',
        label: 'Personaje',
        sheetTabs: pkg.systemConfig.sheetTabs,
        sheetBlocks: pkg.systemConfig.sheetBlocks
      },
      {
        id: 'bestia',
        label: 'Bestia',
        sheetTabs: [{ id: 'attrs', label: 'Instinto', mode: 'fixed', sumTotal: false }],
        sheetBlocks: [{ id: 'blk_furia', kind: 'number', key: 'furia', label: 'Furia', tabId: 'attrs', size: '1/2' }]
      }
    ];
    pkg.compendium = {
      actors: [{ key: 'act-wolf', name: 'Lobo', isAlly: false, sheetTypeId: 'bestia' }],
      items: [{ key: 'it-claw', name: 'Zarpa', kind: 'equipment' }]
    };

    // Player cannot import
    Service.state.role = 'player';
    assert.equal(Service.importSystemPackage(pkg).ok, false);

    // GM imports cleanly
    Service.state.role = 'gm';
    const res = Service.importSystemPackage(JSON.stringify(pkg), { mergeCompendium: true });
    assert.equal(res.ok, true);
    assert.equal(res.importedActors, 1);
    assert.equal(res.importedItems, 1);

    // Campaign preserved
    assert.equal(Service.state.tokens.length, 1);
    assert.equal(Service.state.customMaps.length, 1);
    assert.equal(Service.state.walls.length, 1);
    // System & Compendium applied
    assert.equal(Service.state.systemConfig.sheetTypes.some((t) => t.id === 'bestia'), true);
    assert.equal(Service.state.customActors.some((a) => a.key === 'act-wolf'), true);
    assert.equal(Service.state.customActors.some((a) => a.key === 'act-existing'), true);
    assert.equal(Service.state.customItems.some((i) => i.key === 'it-claw'), true);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('BUILTIN_SYSTEM_PACKAGES validate cleanly and locked systems block structural edits until cloned', () => {
  assert.ok(Array.isArray(BUILTIN_SYSTEM_PACKAGES) && BUILTIN_SYSTEM_PACKAGES.length >= 3);
  for (const pkg of BUILTIN_SYSTEM_PACKAGES) {
    const parsed = parseSystemPackage(pkg);
    assert.equal(parsed.ok, true, `Built-in package ${pkg.id} should parse cleanly`);
  }
  const d20 = BUILTIN_SYSTEM_PACKAGES.find((p) => p.id === 'sys-d20-fantasy');
  const pbta = BUILTIN_SYSTEM_PACKAGES.find((p) => p.id === 'sys-pbta-2d6');
  assert.ok(d20 && d20.locked === true && d20.systemConfig.sheetTypes.length >= 2);
  assert.ok(pbta && pbta.locked === true && pbta.systemConfig.sheetTypes.length >= 2);

  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const res = Service.importSystemPackage(d20);
    assert.equal(res.ok, true);
    assert.equal(Service.isSystemLocked(), true);
    assert.equal(Service.state.systemConfig.packageMeta?.name, d20.name);

    // Locked system blocks structural edits
    assert.equal(Service.addSystemSheetType('Extra', { mode: 'empty' }), null);
    assert.equal(Service.addSystemBlock('number', { label: 'Bloqueado' }), null);

    // Unlock / clone to edit restores mutability
    assert.equal(Service.unlockSystemForEditing(), true);
    assert.equal(Service.isSystemLocked(), false);
    assert.ok(Service.state.systemConfig.packageMeta?.name.includes('Editable'));
    assert.ok(Service.addSystemBlock('number', { label: 'Desbloqueado' }));
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('Local system library saves, lists, applies built-in/custom systems, and deletes custom entries', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    globalThis.localStorage._store.clear();
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const initialLib = Service.listSystemLibrary();
    assert.equal(initialLib.some((e) => e.id === 'sys-pbta-2d6' && e.isBuiltin === true), true);

    const saved = Service.saveCurrentSystemToLibrary({ name: 'Mi Homebrew', includeCompendium: false });
    assert.ok(saved && saved.id);
    assert.equal(Service.listSystemLibrary().some((e) => e.id === saved.id && e.isBuiltin === false), true);

    const applied = Service.applySystemFromLibrary('sys-pbta-2d6');
    assert.equal(applied.ok, true);
    assert.equal(Service.state.systemConfig.resultMode, 'tiered');
    assert.equal(Service.isSystemLocked(), true);

    assert.equal(Service.deleteSystemFromLibrary('sys-pbta-2d6'), false);
    assert.equal(Service.deleteSystemFromLibrary(saved.id), true);
    assert.equal(Service.listSystemLibrary().some((e) => e.id === saved.id), false);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('REV-PKG-RED: built-in gmScreen schema, clean config reset, fallback actor/item keys, and locked rules guards', () => {
  for (const pkg of BUILTIN_SYSTEM_PACKAGES) {
    assert.ok(Array.isArray(pkg.gmScreen?.tabs) && pkg.gmScreen.tabs.length > 0, `${pkg.id} gmScreen.tabs`);
    assert.ok(Array.isArray(pkg.gmScreen?.widgets) && pkg.gmScreen.widgets.length > 0, `${pkg.id} gmScreen.widgets`);
  }

  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    // Apply locked 2d6 system
    Service.applySystemFromLibrary('sys-pbta-2d6');
    assert.equal(Service.isSystemLocked(), true);
    assert.equal(Service.toggleSystemResultMode('max'), false);
    assert.equal(Service.toggleSystemTrayTool('coin'), false);

    // Switching back to sys-generic resets resultMode to 'none' (no stale 'tiered')
    Service.applySystemFromLibrary('sys-generic');
    assert.equal(Service.state.systemConfig.resultMode, 'none');

    // Invalid gmScreen in imported package does not clobber valid gmScreen
    const validTabsBefore = Service.state.gmScreen.tabs.length;
    const pkgBadScreen = buildSystemPackage(createInitialState(), { name: 'BadScreen' });
    pkgBadScreen.gmScreen = { cols: 2, cards: [] };
    pkgBadScreen.compendium = {
      actors: [{ name: 'SinKeyPJ', isAlly: true }],
      items: [{ name: 'SinKeyItem', kind: 'equipment' }]
    };
    const res = Service.importSystemPackage(pkgBadScreen, { mergeCompendium: true });
    assert.equal(res.ok, true);
    assert.equal(Service.state.gmScreen.tabs.length, validTabsBefore);
    assert.ok(Service.state.customActors.find((a) => a.name === 'SinKeyPJ')?.key);
    assert.ok(Service.state.customItems.find((i) => i.name === 'SinKeyItem')?.key);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});
