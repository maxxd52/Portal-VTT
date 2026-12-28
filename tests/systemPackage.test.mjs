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
const { BUILTIN_SYSTEM_PACKAGES } = await import('../js/data/systemPackages.js?v=20261227a1');
const {
  SYSTEM_PACKAGE_FORMAT,
  SYSTEM_PACKAGE_SCHEMA_VERSION,
  buildSystemPackage,
  makeSystemPackageFilename,
  parseSystemPackage,
  resolveSystemDisplayLabel
} = await import('../js/utils/systemPackageModel.js?v=20261227a1');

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

test('Slice 1: editorial metadata round-trip and v1 backward compatibility', () => {
  const state = createInitialState();
  const withMeta = buildSystemPackage(state, {
    name: 'Editorial Core',
    license: 'CC-BY-4.0',
    attribution: 'Publicado por Editorial Demo',
    sourceUrl: 'https://example.com/srd',
    targetSystemId: 'sys-d20-fantasy'
  });
  assert.equal(withMeta.packageType, 'system');
  assert.equal(withMeta.license, 'CC-BY-4.0');
  assert.equal(withMeta.attribution, 'Publicado por Editorial Demo');
  assert.equal(withMeta.sourceUrl, 'https://example.com/srd');
  assert.equal(withMeta.targetSystemId, 'sys-d20-fantasy');

  const parsedMeta = parseSystemPackage(JSON.stringify(withMeta));
  assert.equal(parsedMeta.ok, true);
  assert.equal(parsedMeta.pkg.packageType, 'system');
  assert.equal(parsedMeta.pkg.license, 'CC-BY-4.0');
  assert.equal(parsedMeta.pkg.attribution, 'Publicado por Editorial Demo');
  assert.equal(parsedMeta.pkg.sourceUrl, 'https://example.com/srd');
  assert.equal(parsedMeta.pkg.targetSystemId, 'sys-d20-fantasy');

  // Backward compatibility: legacy v1 JSON without packageType/license
  const legacyRaw = JSON.stringify({
    format: SYSTEM_PACKAGE_FORMAT,
    schemaVersion: 1,
    id: 'sys-legacy',
    name: 'Legacy',
    systemConfig: { rollFormula: '1d20+@stat' }
  });
  const parsedLegacy = parseSystemPackage(legacyRaw);
  assert.equal(parsedLegacy.ok, true);
  assert.equal(parsedLegacy.pkg.packageType, 'system');
  assert.equal(parsedLegacy.pkg.license, '');
  assert.equal(parsedLegacy.pkg.attribution, '');
});

test('Slice 1: compendium-only pack build, validation, and non-destructive import', () => {
  assert.equal(makeSystemPackageFilename('Pack Arcano', 'pack'), 'pack-arcano.rattle-pack.json');

  const state = createInitialState();
  state.systemConfig = {
    ...(state.systemConfig || {}),
    rollFormula: '2d10+@stat',
    packageMeta: { id: 'sys-custom', name: 'Mi Base' }
  };
  state.gmScreen = { tabs: [{ id: 't1', label: 'GM' }], widgets: [] };
  state.customActors = [{ key: 'act-pack-1', name: 'Guardia', isAlly: false }];
  state.customItems = [{ key: 'it-pack-1', name: 'Lanza', kind: 'equipment' }];

  const pack = buildSystemPackage(state, {
    name: 'Pack Arcano',
    packageType: 'pack',
    license: 'CC0-1.0',
    attribution: 'RattleVTT'
  });
  assert.equal(pack.packageType, 'pack');
  assert.equal(pack.systemConfig, null);
  assert.equal(pack.gmScreen, null);
  assert.equal(pack.locked, false);
  assert.equal(pack.targetSystemId, 'sys-custom');
  assert.equal(pack.compendium.actors.length, 1);
  assert.equal(pack.compendium.items.length, 1);

  const parsedPack = parseSystemPackage(JSON.stringify(pack));
  assert.equal(parsedPack.ok, true);
  assert.equal(parsedPack.pkg.packageType, 'pack');
  assert.equal(parsedPack.pkg.systemConfig, null);

  const emptyPackRes = parseSystemPackage(JSON.stringify({
    format: SYSTEM_PACKAGE_FORMAT,
    schemaVersion: 1,
    packageType: 'pack',
    name: 'Pack Vacio',
    compendium: { actors: [], items: [] }
  }));
  assert.equal(emptyPackRes.ok, false);

  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};
    Service.state.systemConfig.rollFormula = '3d6+@stat';
    Service.state.systemConfig.packageMeta = { id: 'sys-keep', name: 'KeepMe' };
    Service.state.gmScreen = { tabs: [{ id: 'keep', label: 'Keep' }], widgets: [] };

    Service.state.role = 'player';
    assert.equal(Service.importSystemPackage(pack).ok, false);

    Service.state.role = 'gm';
    const res = Service.importSystemPackage(JSON.stringify(pack));
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'pack');
    assert.equal(res.importedActors, 1);
    assert.equal(res.importedItems, 1);
    assert.equal(Service.state.systemConfig.rollFormula, '3d6+@stat');
    assert.equal(Service.state.systemConfig.packageMeta.id, 'sys-keep');
    assert.equal(Service.state.gmScreen.tabs[0].id, 'keep');
    assert.ok(Service.state.customActors.some((a) => a.key === 'act-pack-1'));
    assert.ok(Service.state.customItems.some((i) => i.key === 'it-pack-1'));
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('Slice 2: built-in systems include editorial license and cloneable starter scaffolds', () => {
  for (const pkg of BUILTIN_SYSTEM_PACKAGES) {
    const parsed = parseSystemPackage(pkg);
    assert.equal(parsed.ok, true, `${pkg.id} parses cleanly`);
    assert.equal(parsed.pkg.packageType, 'system');
    assert.ok(parsed.pkg.license.length > 0, `${pkg.id} has license`);
    assert.ok(parsed.pkg.attribution.length > 0, `${pkg.id} has attribution`);
  }

  const d20 = BUILTIN_SYSTEM_PACKAGES.find((p) => p.id === 'sys-d20-fantasy');
  const pbta = BUILTIN_SYSTEM_PACKAGES.find((p) => p.id === 'sys-pbta-2d6');
  const generic = BUILTIN_SYSTEM_PACKAGES.find((p) => p.id === 'sys-generic');
  assert.equal(generic.compendium.items.length, 0);
  assert.equal(d20.compendium.items.length, 5);
  assert.equal(pbta.compendium.items.length, 3);

  for (const item of [...d20.compendium.items, ...pbta.compendium.items]) {
    const norm = Selector.normalizeItemSchema(item);
    assert.ok(norm.steps.length > 0 || norm.passives.length > 0 || norm.message.length > 0, `${item.key} normalizes`);
  }

  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const applied = Service.applySystemFromLibrary('sys-d20-fantasy', { mergeCompendium: true });
    assert.equal(applied.ok, true);
    assert.equal(applied.importedItems, 5);
    assert.equal(Service.state.systemConfig.packageMeta.license, 'CC0-1.0');

    const dup = Service.duplicateCustomItem('tpl-d20-weapon');
    assert.ok(dup && dup.key !== 'tpl-d20-weapon');
    assert.ok(dup.steps.length >= 2);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('FIX: @nivel/@level resolves in rollFormula for tpl-d20-scaling and dice.resultMode ignores none/tiered', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    Service.applySystemFromLibrary('sys-d20-fantasy', { mergeCompendium: true });
    assert.equal(Service.state.dice.resultMode, 'sum');

    Service.applySystemFromLibrary('sys-pbta-2d6', { mergeCompendium: true });
    assert.equal(Service.state.dice.resultMode, 'sum');

    Service.updateSystemConfig({ resultMode: 'success' });
    assert.equal(Service.state.dice.resultMode, 'success');

    Service.applySystemFromLibrary('sys-d20-fantasy', { mergeCompendium: true });
    const scalingItem = Service.state.customItems.find((i) => i.key === 'tpl-d20-scaling');
    const dmgStep = scalingItem?.steps?.find((s) => s.label === 'Daño escalable');
    assert.ok(dmgStep?.formula);

    const tokLvl5 = { id: 't-lvl5', name: 'Mago', level: 5, stats: { int: 3 } };
    const rollLvl5 = Service.rollFormula(dmgStep.formula, tokLvl5, 'Daño escalable', '', {
      silent: true,
      resultMode: dmgStep.resultMode
    });
    assert.equal(rollLvl5.dice.length, 2);
    assert.ok(rollLvl5.total >= 2);

    const tokDefault = { id: 't-def', name: 'Aprendiz', stats: { int: 3 } };
    const rollDef = Service.rollFormula(dmgStep.formula, tokDefault, 'Daño escalable', '', {
      silent: true,
      resultMode: dmgStep.resultMode
    });
    assert.equal(rollDef.dice.length, 1);
    assert.ok(rollDef.total >= 1);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('resolveSystemDisplayLabel shows imported packageMeta.name in System modal and falls back to Sistema Genérico', () => {
  assert.equal(resolveSystemDisplayLabel({}), 'Sistema Genérico');
  assert.equal(resolveSystemDisplayLabel({ packageMeta: { name: '   ' } }), 'Sistema Genérico');
  assert.equal(resolveSystemDisplayLabel({ packageMeta: { name: '13th Age' } }), '13th Age');

  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const pkg = buildSystemPackage(Service.state, { name: '13th Age' });
    const res = Service.importSystemPackage(JSON.stringify(pkg));
    assert.equal(res.ok, true);
    assert.equal(resolveSystemDisplayLabel(Service.state.systemConfig), '13th Age');
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }

  const root = path.resolve(import.meta.dirname, '..');
  const sysOptsSrc = fs.readFileSync(path.join(root, 'js/ui/systemOptionsView.js'), 'utf8');
  const sysBuilderSrc = fs.readFileSync(path.join(root, 'js/ui/systemBlockBuilderView.js'), 'utf8');
  assert.match(sysOptsSrc, /resolveSystemDisplayLabel/);
  assert.match(sysBuilderSrc, /resolveSystemDisplayLabel/);
});
