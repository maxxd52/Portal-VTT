import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

globalThis.window = { location: { search: '' }, innerWidth: 1280, innerHeight: 720 };
globalThis.localStorage = {
  _store: new Map(),
  getItem(k) { return this._store.has(k) ? this._store.get(k) : null; },
  setItem(k, v) { this._store.set(k, String(v)); },
  removeItem(k) { this._store.delete(k); }
};

const { createInitialState } = await import('../js/core/model.js?v=20261227a1');
const { Selector } = await import('../js/core/selector.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');
const {
  getMobileDragTargetTabs,
  parseDragSpec,
  resolveDropAction,
  resolveEntryFolder,
  shouldCollapseVaultOnMobileDrag
} = await import('../js/utils/compendiumDragModel.js?v=20261227a1');

test('S1-DND: resolveDropAction enforces strict drop targets for map, actor, item, and Baúl folders', () => {
  assert.deepEqual(parseDragSpec('map:bastion'), { kind: 'map', tab: 'maps', key: 'bastion' });
  assert.deepEqual(parseDragSpec('actor:goblin'), { kind: 'actor', tab: 'actors', key: 'goblin' });
  assert.deepEqual(parseDragSpec('item:espada'), { kind: 'item', tab: 'items', key: 'espada' });
  assert.equal(parseDragSpec('unknown:1'), null);

  // Maps
  assert.equal(
    resolveDropAction({ dragSpec: 'map:bastion', inTokenDrawer: true, inDrawerRoot: true }).action,
    'move_to_root'
  );
  assert.deepEqual(
    resolveDropAction({ dragSpec: 'map:bastion', inTokenDrawer: true, folderTarget: 'Mazmorras' }),
    { action: 'move_to_folder', tab: 'maps', key: 'bastion', folder: 'Mazmorras' }
  );
  assert.equal(resolveDropAction({ dragSpec: 'map:bastion', inStage: false, inTokenDrawer: false }).action, 'cancel');
  assert.deepEqual(
    resolveDropAction({ dragSpec: 'map:bastion', inStage: true }),
    { action: 'activate_map', key: 'bastion' }
  );

  // Actors
  assert.equal(resolveDropAction({ dragSpec: 'actor:goblin', inTokenDrawer: true, inDrawerRoot: true }).action, 'move_to_root');
  assert.equal(resolveDropAction({ dragSpec: 'actor:goblin', inStage: false, inTokenDrawer: false }).action, 'cancel');
  assert.deepEqual(
    resolveDropAction({ dragSpec: 'actor:goblin', inStage: true }),
    { action: 'spawn_actor', key: 'goblin' }
  );

  // Items
  assert.equal(resolveDropAction({ dragSpec: 'item:espada', inStage: true, tokenId: '', inCharacterSheet: false }).action, 'cancel');
  assert.equal(resolveDropAction({ dragSpec: 'item:espada', inStage: true, tokenId: 't1', inMapNote: true }).action, 'cancel');
  assert.deepEqual(
    resolveDropAction({ dragSpec: 'item:espada', inStage: true, tokenId: 't1' }),
    { action: 'equip_item', key: 'espada', tokenId: 't1' }
  );
  assert.deepEqual(
    resolveDropAction({ dragSpec: 'item:espada', inCharacterSheet: true }),
    { action: 'equip_item_selected', key: 'espada' }
  );
  assert.deepEqual(
    resolveDropAction({ dragSpec: 'item:espada', inTokenDrawer: true, folderTarget: 'Armas' }),
    { action: 'move_to_folder', tab: 'items', key: 'espada', folder: 'Armas' }
  );
});

test('S1-DND: Service moves custom & SRD entries between folders, renames/deletes folders, and serializes overrides for GM only', () => {
  Service.listeners = [];
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.isHostGm = true;
  Service.state.customMaps = [
    { key: 'cmap-1', isCustom: true, name: 'Cripta', folder: '', imageUrl: 'data:image/webp;base64,AAA' }
  ];

  // Move custom map to folder & back to root
  assert.equal(Service.moveCompendiumEntryToFolder('maps', 'cmap-1', 'Mazmorras'), true);
  assert.equal(Service.state.customMaps[0].folder, 'Mazmorras');
  assert.ok(Service.state.compendiumFolders.maps.includes('Mazmorras'));

  assert.equal(Service.moveCompendiumEntryToFolder('maps', 'cmap-1', ''), true);
  assert.equal(Service.state.customMaps[0].folder, '');

  // Move SRD preset map into folder via compendiumFolderOverrides
  assert.equal(Service.moveCompendiumEntryToFolder('maps', 'bastion', 'Favoritos'), true);
  assert.equal(
    resolveEntryFolder({ key: 'bastion', isCustom: false }, 'maps', Service.state.compendiumFolderOverrides),
    'Favoritos'
  );

  // Rename folder updates custom entries, overrides, and folder list
  Service.moveCompendiumEntryToFolder('maps', 'cmap-1', 'Favoritos');
  assert.equal(Service.renameCompendiumFolder('maps', 'Favoritos', 'Activos'), true);
  assert.equal(Service.state.customMaps[0].folder, 'Activos');
  assert.equal(Service.state.compendiumFolderOverrides.maps.bastion, 'Activos');
  assert.equal(Service.state.compendiumFolders.maps.includes('Favoritos'), false);
  assert.equal(Service.state.compendiumFolders.maps.includes('Activos'), true);

  // Serialization keeps overrides for GM and strips them for players
  const gmWorld = Selector.extractSerializableWorld(Service.state, { includePrivateGm: true });
  assert.equal(gmWorld.compendiumFolderOverrides.maps.bastion, 'Activos');
  const wireWorld = Selector.extractSerializableWorld(Service.state);
  assert.deepEqual(wireWorld.compendiumFolderOverrides, { actors: {}, items: {}, maps: {} });

  // Delete folder clears custom entries and overrides
  Service.deleteCompendiumFolder('maps', 'Activos');
  assert.equal(Service.state.customMaps[0].folder, '');
  assert.equal(Service.state.compendiumFolderOverrides.maps.bastion, undefined);
});

test('S3: mobile bottom-nav drop targets and vault auto-collapse helpers', () => {
  assert.deepEqual(getMobileDragTargetTabs('item:sword'), ['sheet', 'gmScreen']);
  assert.deepEqual(getMobileDragTargetTabs('actor:orc'), ['gmScreen']);
  assert.deepEqual(getMobileDragTargetTabs('map:tavern'), ['gmScreen']);
  assert.deepEqual(getMobileDragTargetTabs('invalid:foo'), []);

  assert.equal(shouldCollapseVaultOnMobileDrag('map:tavern'), true);
  assert.equal(shouldCollapseVaultOnMobileDrag('actor:orc'), true);
  assert.equal(shouldCollapseVaultOnMobileDrag('item:sword'), false);
  assert.equal(shouldCollapseVaultOnMobileDrag('invalid:foo'), false);

  assert.deepEqual(
    resolveDropAction({ dragSpec: 'item:sword', inMobileSheetTab: true }),
    { action: 'equip_item_selected', key: 'sword' }
  );
  assert.deepEqual(
    resolveDropAction({ dragSpec: 'actor:orc', inMobileSheetTab: true }),
    { action: 'cancel' }
  );
  assert.deepEqual(
    resolveDropAction({ dragSpec: 'map:tavern', inMobileSheetTab: true }),
    { action: 'cancel' }
  );
  assert.deepEqual(
    resolveDropAction({ dragSpec: 'actor:orc', inMobileGmScreenTab: true }),
    { action: 'pin_gm_screen', kind: 'actor', key: 'orc' }
  );
  assert.deepEqual(
    resolveDropAction({ dragSpec: 'item:sword', inMobileGmScreenTab: true }),
    { action: 'pin_gm_screen', kind: 'item', key: 'sword' }
  );
  assert.deepEqual(
    resolveDropAction({ dragSpec: 'map:tavern', inMobileGmScreenTab: true }),
    { action: 'pin_gm_screen', kind: 'map', key: 'tavern' }
  );
});

test('REVISION: CompendiumTouchDragViewMethods hit-tests before cleanup, ignores interactive buttons, and keeps compendiumEventsView <= 600 lines', async () => {
  const src = fs.readFileSync(path.resolve('js/ui/compendiumEventsView.js'), 'utf8');
  const lines = src.split(/\r?\n/).length;
  assert.ok(lines <= 600, `compendiumEventsView.js must stay <= 600 lines (got ${lines})`);

  const { CompendiumTouchDragViewMethods } = await import('../js/ui/compendiumTouchDragView.js?v=20261227a1');

  const listeners = new Map();
  const winListeners = new Map();
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevSetTimeout = globalThis.setTimeout;
  const prevClearTimeout = globalThis.clearTimeout;

  const makeClassList = () => {
    const s = new Set();
    return {
      add: (...a) => a.forEach((x) => s.add(x)),
      remove: (...a) => a.forEach((x) => s.delete(x)),
      contains: (x) => s.has(x),
      toggle: (x, f) => (f === undefined ? (s.has(x) ? (s.delete(x), false) : (s.add(x), true)) : (f ? (s.add(x), true) : (s.delete(x), false)))
    };
  };

  const tokenDrawer = { classList: makeClassList() };
  const stageTarget = { id: 'vttStage', closest: (sel) => (sel === '#vttStage' ? stageTarget : null) };
  const drawerTarget = { id: 'tokenDrawer', closest: (sel) => (sel === '#tokenDrawer' ? drawerTarget : null) };

  let hitTestCollapsedState = null;
  let capturedDropTarget = null;

  globalThis.window = {
    ...prevWin,
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      const arr = winListeners.get(t) || [];
      winListeners.set(t, arr.filter((f) => f !== fn));
    }
  };
  globalThis.document = {
    body: { appendChild: () => {} },
    createElement: () => ({ className: '', textContent: '', style: {}, remove: () => {} }),
    elementFromPoint: () => {
      hitTestCollapsedState = tokenDrawer.classList.contains('is-mobile-drag-collapsed');
      return hitTestCollapsedState ? stageTarget : drawerTarget;
    }
  };
  const timers = [];
  globalThis.setTimeout = (fn) => {
    const id = timers.length + 1;
    timers.push({ id, fn });
    return id;
  };
  globalThis.clearTimeout = () => {};

  try {
    const grid = {
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      }
    };
    const view = {
      ...CompendiumTouchDragViewMethods,
      els: { tokenTemplatesGrid: grid, tokenDrawer, mobileBottomNav: { querySelector: () => null, querySelectorAll: () => [] }, tokensLayer: { querySelectorAll: () => [] } },
      executeCompendiumDrop: async (_spec, { target }) => {
        capturedDropTarget = target;
        return { action: 'activate_map' };
      }
    };
    view.bindMobileCompendiumTouchDrag();
    const onPointerDown = listeners.get('pointerdown')[0];

    // 1. Touching an interactive child button inside [data-drag-spec] must NOT start drag
    const btnTarget = {
      closest: (sel) => {
        if (sel.includes('button')) return {};
        if (sel === '[data-drag-spec]') return { dataset: { dragSpec: 'map:bastion' } };
        return null;
      }
    };
    onPointerDown({ pointerType: 'touch', pointerId: 1, clientX: 50, clientY: 50, target: btnTarget });
    assert.equal(timers.length, 0, 'interactive button child must not schedule long-press drag');

    // 2. Long-press on card + drop must hit-test BEFORE cleanup removes is-mobile-drag-collapsed
    const cardTarget = {
      closest: (sel) => (sel === '[data-drag-spec]' ? { dataset: { dragSpec: 'map:bastion' }, querySelector: () => ({ textContent: 'Bastión' }) } : null)
    };
    onPointerDown({ pointerType: 'touch', pointerId: 2, clientX: 100, clientY: 200, target: cardTarget });
    assert.equal(timers.length, 1);
    timers[0].fn(); // activate drag
    assert.equal(tokenDrawer.classList.contains('is-mobile-drag-collapsed'), true);

    const onPointerUp = winListeners.get('pointerup')[0];
    await onPointerUp({ pointerId: 2, clientX: 100, clientY: 500 });
    assert.equal(hitTestCollapsedState, true, 'elementFromPoint must run while tokenDrawer is still collapsed');
    assert.equal(capturedDropTarget, stageTarget, 'drop target must resolve to stage, not tokenDrawer');
    assert.equal(tokenDrawer.classList.contains('is-mobile-drag-collapsed'), false, 'cleanup restores tokenDrawer after hit-test');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.setTimeout = prevSetTimeout;
    globalThis.clearTimeout = prevClearTimeout;
  }
});

test('saveCustomActor honors team="enemy" as isAlly=false and preserves folder, texts, and resources', () => {
  const savedState = Service.state;
  const savedListeners = Service.listeners;
  try {
    Service.listeners = [];
    Service.state = createInitialState();
    const entry = Service.saveCustomActor({
      name: 'Orco',
      team: 'enemy',
      folder: 'Bestiario',
      level: 2,
      texts: { rasgos: 'Brutal\nFuria' },
      resources: { mooks: { current: 4, max: 4 } }
    });
    assert.equal(entry.isAlly, false);
    assert.equal(entry.role, 'Secundario');
    assert.equal(entry.folder, 'Bestiario');
    assert.ok(Service.state.compendiumFolders.actors.includes('Bestiario'));
    assert.deepEqual(entry.texts, { rasgos: 'Brutal\nFuria' });
    assert.deepEqual(entry.resources, { mooks: { current: 4, max: 4 } });
  } finally {
    Service.state = savedState;
    Service.listeners = savedListeners;
  }
});

test('importSystemPackage registers compendiumFolders for actors/items and normalizes team="enemy" to isAlly=false', () => {
  const savedState = Service.state;
  const savedListeners = Service.listeners;
  try {
    Service.listeners = [];
    Service.state = createInitialState();
    const res = Service.importSystemPackage({
      format: 'rattle-system',
      schemaVersion: 1,
      packageType: 'system',
      id: 'sys-folder-test',
      name: 'Folder Test',
      systemConfig: { rollFormula: '1d20', sheetTabs: [], sheetBlocks: [] },
      compendium: {
        actors: [{ name: 'Goblin', team: 'enemy', folder: 'Bestiario', hp: 10, maxHp: 10 }],
        items: [{ name: 'Daga', kind: 'weapon', folder: 'Armas', steps: [] }]
      }
    });
    assert.equal(res.ok, true);
    assert.ok(Service.state.compendiumFolders.actors.includes('Bestiario'));
    assert.ok(Service.state.compendiumFolders.items.includes('Armas'));
    const goblin = Service.state.customActors.find((a) => a.name === 'Goblin');
    assert.equal(goblin.isAlly, false);
    assert.equal(goblin.role, 'Secundario');
  } finally {
    Service.state = savedState;
    Service.listeners = savedListeners;
  }
});

test('compendiumFolderTree and Service support nested subfolders (rename, move, delete, totalCount)', async () => {
  const { normalizeFolderPath, remapFolderPrefix, buildFolderTree } = await import('../js/utils/compendiumFolderTree.js?v=20261227a1');
  assert.equal(normalizeFolderPath(' Enemigos / Nv 01 / '), 'Enemigos/Nv 01');
  assert.equal(remapFolderPrefix('Enemigos/Nv 01', 'Enemigos', 'Bestiario'), 'Bestiario/Nv 01');

  const tree = buildFolderTree(
    ['Enemigos/Nv 01', 'Enemigos/Nv 02'],
    [
      { name: 'Puñal', folder: 'Enemigos/Nv 01' },
      { name: 'Garrote', folder: 'Enemigos/Nv 02' },
      { name: 'Arco', folder: 'Enemigos/Nv 02' }
    ],
    (e) => e.folder
  );
  assert.equal(tree.length, 1);
  assert.equal(tree[0].name, 'Enemigos');
  assert.equal(tree[0].totalCount, 3);
  assert.equal(tree[0].children.length, 2);
  assert.equal(tree[0].children[0].totalCount, 1);
  assert.equal(tree[0].children[1].totalCount, 2);

  const savedState = Service.state;
  const savedListeners = Service.listeners;
  try {
    Service.listeners = [];
    Service.state = createInitialState();
    Service.state.compendiumFolders.items = ['Enemigos', 'Enemigos/Nv 01', 'Nv 02'];
    Service.state.customItems = [
      { key: 'i1', name: 'Puñal', folder: 'Enemigos/Nv 01' },
      { key: 'i2', name: 'Garrote', folder: 'Nv 02' }
    ];
    Service.state.compendiumFolderOverrides.items = { i1: 'Enemigos/Nv 01' };

    // 1. Rename parent folder updates descendants, items, and overrides
    Service.renameCompendiumFolder('items', 'Enemigos', 'Bestiario');
    assert.ok(Service.state.compendiumFolders.items.includes('Bestiario'));
    assert.ok(Service.state.compendiumFolders.items.includes('Bestiario/Nv 01'));
    assert.equal(Service.state.customItems[0].folder, 'Bestiario/Nv 01');
    assert.equal(Service.state.compendiumFolderOverrides.items.i1, 'Bestiario/Nv 01');

    // 2. Move folder nests cleanly and blocks cyclic move into descendant
    assert.equal(Service.moveCompendiumFolder('items', 'Nv 02', 'Bestiario'), true);
    assert.equal(Service.state.customItems[1].folder, 'Bestiario/Nv 02');
    assert.equal(Service.moveCompendiumFolder('items', 'Bestiario', 'Bestiario/Nv 01'), false);

    // 3. Delete subfolder lifts items to parent folder instead of root
    Service.deleteCompendiumFolder('items', 'Bestiario/Nv 02');
    assert.ok(!Service.state.compendiumFolders.items.includes('Bestiario/Nv 02'));
    assert.ok(Service.state.compendiumFolders.items.includes('Bestiario'));
    assert.equal(Service.state.customItems[1].folder, 'Bestiario');

    // 4. Delete parent folder removes descendants and clears item folders
    Service.deleteCompendiumFolder('items', 'Bestiario');
    assert.equal(Service.state.compendiumFolders.items.length, 0);
    assert.equal(Service.state.customItems[0].folder, '');
    assert.equal(Service.state.customItems[1].folder, '');
  } finally {
    Service.state = savedState;
    Service.listeners = savedListeners;
  }

  const viewSrc = fs.readFileSync(new URL('../js/ui/compendiumView.js', import.meta.url), 'utf8');
  const eventsSrc = fs.readFileSync(new URL('../js/ui/compendiumEventsView.js', import.meta.url), 'utf8');
  assert.match(viewSrc, /const isOpen = Boolean\(q\) \|\| this\.expandedFolders\.has\(folderKey\)/);
  assert.match(eventsSrc, /this\.expandedFolders\?\.add\(fKey\)/);
});

