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

const { createInitialState } = await import('../js/core/model.js?v=20261224c1');
const { Selector } = await import('../js/core/selector.js?v=20261224c1');
const { Service } = await import('../js/core/service.js?v=20261224c1');
const {
  MAP_TILE_LAYERS,
  MAP_TILE_MAX_SIZE,
  MAP_TILE_MIN_SIZE,
  ROOF_FADE_OPACITY,
  computeRoofFadeState,
  findMapTileAtPoint,
  findMapTileHandleAtPoint,
  findMapTilesInRect,
  getMapTileHandlePositions,
  isPointInMapTile,
  groupPropsByPackKey,
  normalizeMapTile,
  normalizePropPack,
  resizeMapTileFromHandle,
  rotateMapTileTowardPoint,
  translateMapTile
} = await import('../js/utils/mapTileModel.js?v=20261224c1');
const {
  collectReferencedMediaIds,
  filterVisibleMapTiles
} = await import('../js/utils/worldRedaction.js?v=20261224c1');
const {
  compactWorldForSeatWire,
  createSeatSyncCache,
  hydrateWorldFromWire
} = await import('../js/utils/worldSyncDelta.js?v=20261224c1');
const {
  parseDragSpec,
  resolveDropAction,
  shouldCollapseVaultOnMobileDrag
} = await import('../js/utils/compendiumDragModel.js?v=20261224c1');
const { MapTilesViewMethods } = await import('../js/ui/mapTilesView.js?v=20261224c1');

test('normalizeMapTile applies defaults, clamps bounds, and normalizes layer & rotation', () => {
  assert.deepEqual(MAP_TILE_LAYERS, ['under', 'over', 'roof']);
  const tile = normalizeMapTile(
    {
      id: 'tile-1',
      x: 400,
      y: 300,
      width: 5,
      height: 9999,
      rotation: -45,
      layer: 'invalid-layer',
      opacity: 2,
      flipX: 1,
      flipY: 0,
      hidden: true,
      imageUrl: 'data:image/webp;base64,AAA'
    },
    'tavern'
  );

  assert.equal(tile.sceneKey, 'tavern');
  assert.equal(tile.layer, 'under');
  assert.equal(tile.width, MAP_TILE_MIN_SIZE);
  assert.equal(tile.height, MAP_TILE_MAX_SIZE);
  assert.equal(tile.rotation, 315);
  assert.equal(tile.opacity, 1);
  assert.equal(tile.flipX, true);
  assert.equal(tile.flipY, false);
  assert.equal(tile.hidden, true);
});

test('isPointInMapTile and findMapTileAtPoint handle rotation and z-order priority', () => {
  const rotated = normalizeMapTile({
    id: 'tile-rot',
    sceneKey: 'tavern',
    x: 200,
    y: 200,
    width: 200,
    height: 40,
    rotation: 45,
    layer: 'under',
    zIndex: 1
  });

  // Along the 45-degree diagonal, (200 + 56, 200 + 56) is ~79px from center, inside half-width 100
  assert.equal(isPointInMapTile(rotated, 256, 256), true);
  // Perpendicular to the 45-degree bar, (200 + 50, 200 - 50) is ~70px off-axis, outside half-height 20
  assert.equal(isPointInMapTile(rotated, 250, 150), false);

  const overTile = normalizeMapTile({
    id: 'tile-over',
    sceneKey: 'tavern',
    x: 200,
    y: 200,
    width: 120,
    height: 120,
    layer: 'over',
    zIndex: 0
  });
  const roofTile = normalizeMapTile({
    id: 'tile-roof',
    sceneKey: 'tavern',
    x: 200,
    y: 200,
    width: 120,
    height: 120,
    layer: 'roof',
    zIndex: 0
  });

  // Higher layer wins over lower layer even with lower zIndex
  assert.equal(findMapTileAtPoint([overTile, rotated], 200, 200)?.id, 'tile-over');
  assert.equal(findMapTileAtPoint([rotated, overTile, roofTile], 200, 200)?.id, 'tile-roof');

  // Same layer: higher zIndex (or later in array) wins
  const underHigh = normalizeMapTile({
    id: 'tile-under-2',
    sceneKey: 'tavern',
    x: 200,
    y: 200,
    width: 120,
    height: 120,
    layer: 'under',
    zIndex: 5
  });
  assert.equal(findMapTileAtPoint([rotated, underHigh], 200, 200)?.id, 'tile-under-2');

  // Marquee intersection
  const hits = findMapTilesInRect([rotated, overTile], { x1: 180, y1: 180, x2: 220, y2: 220 });
  assert.equal(hits.length, 2);
});

test('computeRoofFadeState only fades roof tiles when a non-hidden token is inside', () => {
  assert.ok(ROOF_FADE_OPACITY > 0 && ROOF_FADE_OPACITY < 0.5);
  const roof = normalizeMapTile({
    id: 'roof-1',
    sceneKey: 'tavern',
    x: 500,
    y: 500,
    width: 200,
    height: 100,
    rotation: 0,
    layer: 'roof'
  });
  const under = normalizeMapTile({ ...roof, id: 'under-1', layer: 'under' });

  assert.equal(computeRoofFadeState(roof, [{ id: 't1', x: 520, y: 500, hidden: false }]), true);
  assert.equal(computeRoofFadeState(roof, [{ id: 't1', x: 520, y: 500, hidden: true }]), false);
  assert.equal(computeRoofFadeState(roof, [{ id: 't1', x: 900, y: 900, hidden: false }]), false);
  assert.equal(computeRoofFadeState(under, [{ id: 't1', x: 520, y: 500, hidden: false }]), false);
});

test('resizeMapTileFromHandle, rotateMapTileTowardPoint, and translateMapTile transform geometry accurately', () => {
  const tile = normalizeMapTile({
    id: 'tile-geo',
    sceneKey: 'tavern',
    x: 200,
    y: 200,
    width: 100,
    height: 50,
    rotation: 0
  });

  // Top-left is (150, 175), bottom-right is (250, 225). Dragging 'se' handle to (350, 275) doubles size (preserveAspect)
  const resized = resizeMapTileFromHandle(tile, 'se', { x: 350, y: 275 }, { preserveAspect: true });
  assert.equal(Math.round(resized.width), 200);
  assert.equal(Math.round(resized.height), 100);
  assert.equal(Math.round(resized.x), 250);
  assert.equal(Math.round(resized.y), 225);

  const freeResized = resizeMapTileFromHandle(tile, 'se', { x: 300, y: 300 }, { preserveAspect: false });
  assert.equal(Math.round(freeResized.width), 150);
  assert.equal(Math.round(freeResized.height), 125);

  // Rotate handle sits at top (0 deg -> directly above center). Pointing right (300, 200) -> 90 deg
  const rot90 = rotateMapTileTowardPoint(tile, { x: 300, y: 200 }, { snap15: false });
  assert.equal(Math.round(rot90.rotation), 90);

  // Snap15 rounds 22 deg -> 15 deg
  const rotSnap = rotateMapTileTowardPoint(tile, { x: 240, y: 100 }, { snap15: true });
  assert.equal(rotSnap.rotation % 15, 0);

  const moved = translateMapTile(tile, 30, -20);
  assert.equal(moved.x, 230);
  assert.equal(moved.y, 180);
});

test('Service tile CRUD enforces GM role, registers mediaAssets, and supports undo snapshots', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.state.activeMapKey = 'tavern';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const created = Service.addMapTile({
      label: 'Mesa de roble',
      x: 320,
      y: 240,
      width: 160,
      height: 80,
      layer: 'under',
      imageUrl: 'data:image/webp;base64,TILE_DATA_URL_SAMPLE'
    });
    assert.ok(created && created.id);
    assert.equal(Service.state.mapTiles.length, 1);
    assert.ok(created.mediaId);
    assert.equal(Service.state.mediaAssets[created.mediaId]?.kind, 'tile');

    const updated = Service.updateMapTile(created.id, { layer: 'roof', rotation: 90, opacity: 0.8 });
    assert.equal(updated.layer, 'roof');
    assert.equal(updated.rotation, 90);
    assert.equal(updated.opacity, 0.8);

    const dup = Service.duplicateMapTile(created.id);
    assert.ok(dup && dup.id !== created.id);
    assert.equal(Service.state.mapTiles.length, 2);

    const snap = Service.captureSnapshot();
    assert.equal(Service.deleteMapTile(dup.id), true);
    assert.equal(Service.state.mapTiles.length, 1);

    Service.applySnapshot(snap);
    assert.equal(Service.state.mapTiles.length, 2);

    // Player role cannot mutate tiles
    Service.state.role = 'player';
    assert.equal(Service.addMapTile({ x: 100, y: 100, imageUrl: 'data:image/webp;base64,BBB' }), null);
    assert.equal(Service.updateMapTile(created.id, { x: 999 }), null);
    assert.equal(Service.deleteMapTile(created.id), false);
    assert.equal(Service.state.mapTiles.length, 2);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('P2P redaction strips hidden/other-scene tiles and hidden mediaIds from player seats', () => {
  const state = createInitialState();
  state.role = 'gm';
  state.activeMapKey = 'tavern';
  state.playerInvites = [{ id: 'seat-1', label: 'Ana', tokenIds: [] }];

  const visUrl = 'data:image/webp;base64,VISIBLE_TILE_IMAGE_DATA_' + 'A'.repeat(280);
  const hidUrl = 'data:image/webp;base64,HIDDEN_TILE_IMAGE_DATA_' + 'B'.repeat(280);
  const otherUrl = 'data:image/webp;base64,OTHER_SCENE_TILE_DATA_' + 'C'.repeat(280);
  const propUrl = 'data:image/webp;base64,CUSTOM_PROP_CATALOG_DATA_' + 'D'.repeat(280);

  state.mediaAssets = {
    'm-vis': { id: 'm-vis', url: visUrl, label: 'Mesa', kind: 'tile', createdAt: 1 },
    'm-hid': { id: 'm-hid', url: hidUrl, label: 'Trampa', kind: 'tile', createdAt: 2 },
    'm-other': { id: 'm-other', url: otherUrl, label: 'Techo otro', kind: 'tile', createdAt: 3 },
    'm-prop': { id: 'm-prop', url: propUrl, label: 'Prop catalogo', kind: 'tile', createdAt: 4 }
  };

  state.mapTiles = [
    normalizeMapTile({ id: 't-vis', sceneKey: 'tavern', mediaId: 'm-vis', imageUrl: visUrl, hidden: false }),
    normalizeMapTile({ id: 't-hid', sceneKey: 'tavern', mediaId: 'm-hid', imageUrl: hidUrl, hidden: true }),
    normalizeMapTile({ id: 't-other', sceneKey: 'crypt', mediaId: 'm-other', imageUrl: otherUrl, hidden: false })
  ];
  state.customProps = [{ id: 'prop-1', name: 'Barril', mediaId: 'm-prop', imageUrl: propUrl }];

  // Pure helper filter
  assert.deepEqual(
    filterVisibleMapTiles(state.mapTiles, 'tavern', { includeHidden: false }).map((t) => t.id),
    ['t-vis']
  );

  // Player seat wire world: zero leak of hidden/other-scene tiles or customProps
  const seatWorld = Selector.extractWorldForSeat(state, 'seat-1');
  assert.deepEqual(seatWorld.mapTiles.map((t) => t.id), ['t-vis']);
  assert.deepEqual(seatWorld.customProps, []);
  assert.ok(seatWorld.mediaAssets['m-vis']);
  assert.equal(seatWorld.mediaAssets['m-hid'], undefined);
  assert.equal(seatWorld.mediaAssets['m-other'], undefined);
  assert.equal(seatWorld.mediaAssets['m-prop'], undefined);

  // Wire deduplication compacts & hydrates mapTiles.imageUrl cleanly
  const { world: compacted } = compactWorldForSeatWire(seatWorld, createSeatSyncCache(), { forceFull: true });
  assert.equal(compacted.mapTiles[0].imageUrl, undefined);
  assert.equal(compacted.mapTiles[0]._imageFromMediaId, 'm-vis');
  const { world: hydrated, cacheMiss } = hydrateWorldFromWire(compacted, null);
  assert.equal(cacheMiss, false);
  assert.equal(hydrated.mapTiles[0].imageUrl, visUrl);
  assert.equal(hydrated.mapTiles[0]._imageFromMediaId, undefined);

  // GM full world retains all tiles, customProps, and all referenced mediaIds
  const gmWorld = Selector.extractSerializableWorld(state, { includePrivateGm: true });
  assert.equal(gmWorld.mapTiles.length, 3);
  assert.equal(gmWorld.customProps.length, 1);
  const refs = collectReferencedMediaIds(state);
  assert.equal(refs.has('m-vis'), true);
  assert.equal(refs.has('m-hid'), true);
  assert.equal(refs.has('m-other'), true);
  assert.equal(refs.has('m-prop'), true);
});

test('applyFullWorldState restores mapTiles and customProps for GM and player sync', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  const prevIsHost = Service.isHostNetwork;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.state.activeMapKey = 'tavern';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};
    Service.isHostNetwork = () => true;

    Service.applyFullWorldState(
      {
        activeMapKey: 'tavern',
        mapTiles: [
          normalizeMapTile({ id: 't-vis', sceneKey: 'tavern', x: 777, hidden: false }),
          normalizeMapTile({ id: 't-hid', sceneKey: 'tavern', hidden: true })
        ],
        customProps: [{ id: 'p-1', name: 'Silla', imageUrl: 'data:image/webp;base64,AAA' }]
      },
      true
    );

    assert.equal(Service.state.mapTiles.length, 2);
    assert.equal(Service.state.mapTiles.find((t) => t.id === 't-vis')?.x, 777);
    assert.equal(Service.state.customProps.length, 1);

    // Player receives redacted world
    Service.state.role = 'player';
    Service.isHostNetwork = () => false;
    Service.applyFullWorldState(
      {
        _redactedWorld: true,
        activeMapKey: 'tavern',
        mapTiles: [normalizeMapTile({ id: 't-vis', sceneKey: 'tavern', x: 888, hidden: false })],
        customProps: []
      },
      true
    );
    assert.equal(Service.state.mapTiles.length, 1);
    assert.equal(Service.state.mapTiles[0].x, 888);
    assert.equal(Service.state.customProps.length, 0);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
    Service.isHostNetwork = prevIsHost;
  }
});

test('S2-RED: findMapTileHandleAtPoint hits rotated corners and top rotate handle', () => {
  const tile = normalizeMapTile({
    id: 'tile-h',
    sceneKey: 'tavern',
    x: 400,
    y: 300,
    width: 100,
    height: 60,
    rotation: 45
  });
  const handles = getMapTileHandlePositions(tile, 1);
  assert.equal(findMapTileHandleAtPoint(tile, handles.nw.x, handles.nw.y, 1), 'nw');
  assert.equal(findMapTileHandleAtPoint(tile, handles.ne.x, handles.ne.y, 1), 'ne');
  assert.equal(findMapTileHandleAtPoint(tile, handles.se.x, handles.se.y, 1), 'se');
  assert.equal(findMapTileHandleAtPoint(tile, handles.sw.x, handles.sw.y, 1), 'sw');
  assert.equal(findMapTileHandleAtPoint(tile, handles.rotate.x, handles.rotate.y, 1), 'rotate');
  assert.equal(findMapTileHandleAtPoint(tile, 400, 300, 1), null);
});

test('S2-RED: setStageSelectFilter("tiles") and deleteSelectedScenery() handle selectedMapTileIds', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.state.activeMapKey = 'tavern';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const tile = Service.addMapTile({ x: 200, y: 200, imageUrl: 'data:image/webp;base64,AAA' });
    Service.state.selectedWallIds = ['w-1'];
    Service.state.selectedMapLightIds = ['l-1'];
    Service.state.selectedMapZoneIds = ['z-1'];

    assert.equal(Service.setStageSelectFilter('tiles'), 'tiles');
    assert.deepEqual(Service.state.selectedWallIds, []);
    assert.deepEqual(Service.state.selectedMapLightIds, []);
    assert.deepEqual(Service.state.selectedMapZoneIds, []);
    assert.deepEqual(Service.state.selectedMapTileIds, [tile.id]);

    const res = Service.deleteSelectedScenery();
    assert.equal(res.tiles, 1);
    assert.equal(res.total, 1);
    assert.equal(Service.state.mapTiles.length, 0);
    assert.deepEqual(Service.state.selectedMapTileIds, []);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('S2-RED: app.html, view.js, mapTilesView.js, and tileContextMenuView.js wire 2-layer tiles and menu', () => {
  const root = process.cwd();
  const appHtml = fs.readFileSync(path.join(root, 'app.html'), 'utf8');
  const viewJs = fs.readFileSync(path.join(root, 'js/core/view.js'), 'utf8');
  const underIdx = appHtml.indexOf('id="mapTilesUnderLayer"');
  const tokensIdx = appHtml.indexOf('id="tokensLayer"');
  const overIdx = appHtml.indexOf('id="mapTilesOverLayer"');
  const fogIdx = appHtml.indexOf('id="fogCanvas"');

  assert.ok(underIdx > 0 && tokensIdx > underIdx, '#mapTilesUnderLayer must precede #tokensLayer');
  assert.ok(overIdx > tokensIdx && fogIdx > overIdx, '#mapTilesOverLayer must sit between #tokensLayer and #fogCanvas');
  assert.ok(appHtml.includes('data-select-filter="tiles"'), 'tiles filter button missing in #stageSelectFilterSeg');

  assert.ok(fs.existsSync(path.join(root, 'js/ui/mapTilesView.js')), 'mapTilesView.js missing');
  assert.ok(fs.existsSync(path.join(root, 'js/ui/tileContextMenuView.js')), 'tileContextMenuView.js missing');
  assert.ok(viewJs.includes('MapTilesViewMethods'), 'View must mix in MapTilesViewMethods');
  assert.ok(viewJs.includes('TileContextMenuViewMethods'), 'View must mix in TileContextMenuViewMethods');
  assert.ok(viewJs.includes('this.renderMapTiles(state)'), 'View.render must call this.renderMapTiles(state)');
});

test('S3-RED: compendiumDragModel resolves prop drag specs for stage placement and mobile collapse', () => {
  assert.deepEqual(parseDragSpec('prop:p-1'), { kind: 'prop', tab: 'maps', key: 'p-1' });
  assert.deepEqual(resolveDropAction({ dragSpec: 'prop:p-1', inStage: true }), { action: 'place_prop', key: 'p-1' });
  assert.deepEqual(resolveDropAction({ dragSpec: 'prop:p-1', inStage: false }), { action: 'cancel' });
  assert.equal(shouldCollapseVaultOnMobileDrag('prop:p-1'), true);
});

test('S3-RED: Service saveCustomProp and deleteCustomProp manage GM props and register mediaAssets', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const saved = Service.saveCustomProp({
      name: 'Barril',
      imageUrl: 'data:image/webp;base64,PROP_DATA',
      layer: 'over',
      cellsW: 1,
      cellsH: 1,
      packKey: ''
    });
    assert.ok(saved && saved.id && saved.key);
    assert.ok(saved.packKey, 'saveCustomProp must auto-assign or create a packKey');
    assert.equal(Service.state.customPropPacks.length, 1);
    assert.equal(Service.state.customProps.length, 1);
    assert.equal(Service.state.mediaAssets[saved.mediaId]?.kind, 'tile');

    const updated = Service.saveCustomProp({
      id: saved.id,
      key: saved.key,
      name: 'Barril grande',
      imageUrl: saved.imageUrl,
      layer: 'roof',
      cellsW: 2,
      cellsH: 2
    });
    assert.equal(Service.state.customProps.length, 1);
    assert.equal(updated.name, 'Barril grande');
    assert.equal(updated.layer, 'roof');

    assert.equal(Service.deleteCustomProp(saved.key), true);
    assert.equal(Service.state.customProps.length, 0);

    Service.state.role = 'player';
    assert.equal(Service.saveCustomProp({ name: 'Nope', imageUrl: 'data:image/webp;base64,AAA' }), null);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('S3-RED: app.html, domCache.js, and boardInputView.js wire Props filter, form, and drop handlers', () => {
  const root = process.cwd();
  const appHtml = fs.readFileSync(path.join(root, 'app.html'), 'utf8');
  const domCache = fs.readFileSync(path.join(root, 'js/ui/domCache.js'), 'utf8');
  const boardInput = fs.readFileSync(path.join(root, 'js/ui/boardInputView.js'), 'utf8');

  assert.ok(!appHtml.includes('id="compendiumMapsFilterSeg"'), '#compendiumMapsFilterSeg must be removed');
  assert.ok(appHtml.includes('id="selCustomPropMapKey"'), '#selCustomPropMapKey missing in app.html');
  assert.ok(appHtml.includes('id="customPropForm"'), '#customPropForm missing in app.html');
  assert.ok(!domCache.includes('compendiumMapsFilterSeg'), 'compendiumMapsFilterSeg must be removed from domCache.js');
  assert.ok(domCache.includes('selCustomPropMapKey'), 'selCustomPropMapKey missing in domCache.js');
  assert.ok(boardInput.includes('place_prop'), 'boardInputView.js must handle place_prop');
});

test('S1-PP-RED: normalizePropPack, groupPropsByPackKey, and propPack drag/drop resolution', () => {
  const pack = normalizePropPack({ id: 'pack-1', name: '  Taberna ', desc: 'Muebles', folder: 'Ciudad' });
  assert.equal(pack.id, 'pack-1');
  assert.equal(pack.key, 'pack-1');
  assert.equal(pack.name, 'Taberna');
  assert.equal(pack.desc, 'Muebles');
  assert.equal(pack.folder, 'Ciudad');
  assert.equal(pack.isCustom, true);

  const props = [
    { key: 'p1', name: 'Mesa', packKey: 'pack-1' },
    { key: 'p2', name: 'Cofre', packKey: '' },
    { key: 'p3', name: 'Silla', packKey: 'deleted-pack' }
  ];
  const { byPackKey, unassignedProps } = groupPropsByPackKey(props, [pack]);
  assert.deepEqual(byPackKey.get('pack-1')?.map((p) => p.key), ['p1']);
  assert.deepEqual(unassignedProps.map((p) => p.key), ['p2', 'p3']);

  assert.deepEqual(parseDragSpec('propPack:pack-1'), { kind: 'propPack', tab: 'maps', key: 'pack-1' });
  assert.deepEqual(resolveDropAction({ dragSpec: 'propPack:pack-1', inStage: true }), { action: 'cancel' });
  assert.deepEqual(
    resolveDropAction({ dragSpec: 'propPack:pack-1', inTokenDrawer: true, folderTarget: 'Mazmorra' }),
    { action: 'move_to_folder', tab: 'maps', key: 'pack-1', folder: 'Mazmorra' }
  );
});

test('S1-PP-RED: Service prop pack CRUD, folder ops, redaction, and legacy migration', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const pack = Service.saveCustomPropPack({ name: 'Mobiliario', desc: 'Mesas y sillas', folder: 'Interior' });
    assert.ok(pack && pack.key);
    assert.equal(Service.state.customPropPacks.length, 1);

    const prop = Service.saveCustomProp({
      name: 'Mesa',
      imageUrl: 'data:image/webp;base64,MESA',
      packKey: pack.key
    });
    assert.equal(prop.packKey, pack.key);

    // Folder operations on maps tab also update customPropPacks
    assert.equal(Service.moveCompendiumEntryToFolder('maps', pack.key, 'Taberna'), true);
    assert.equal(Service.state.customPropPacks[0].folder, 'Taberna');
    assert.equal(Service.renameCompendiumFolder('maps', 'Taberna', 'Posada'), true);
    assert.equal(Service.state.customPropPacks[0].folder, 'Posada');

    // Duplicate pack clones pack and child props
    const dup = Service.duplicateCustomPropPack(pack.key);
    assert.ok(dup && dup.key !== pack.key);
    assert.equal(Service.state.customPropPacks.length, 2);
    const dupProps = Service.state.customProps.filter((x) => x.packKey === dup.key);
    assert.equal(dupProps.length, 1);
    assert.equal(dupProps[0].name, 'Mesa');
    assert.equal(dupProps[0].mediaId, prop.mediaId);

    // Serialization vs seat redaction
    const fullWorld = Selector.extractSerializableWorld(Service.state, { includePrivateGm: true });
    assert.equal(fullWorld.customPropPacks.length, 2);
    const seatWorld = Selector.extractWorldForSeat(Service.state, 'seat-1');
    assert.deepEqual(seatWorld.customPropPacks, []);
    assert.deepEqual(seatWorld.customProps, []);

    // Delete folder clears pack folder
    Service.deleteCompendiumFolder('maps', 'Posada');
    assert.equal(Service.state.customPropPacks[0].folder, '');

    // Delete pack removes pack and its child props
    assert.equal(Service.deleteCustomPropPack(dup.key), true);
    assert.equal(Service.state.customPropPacks.length, 1);
    assert.equal(Service.state.customProps.filter((x) => x.packKey === dup.key).length, 0);

    // Player role cannot mutate prop packs
    Service.state.role = 'player';
    assert.equal(Service.saveCustomPropPack({ name: 'Nope' }), null);
    assert.equal(Service.deleteCustomPropPack(pack.key), false);

    // Legacy world migration: customProps without packKey auto-migrate to 'Props' pack
    Service.state.role = 'gm';
    Service.applyFullWorldState({
      customProps: [{ id: 'legacy-1', key: 'legacy-1', name: 'Antorcha', imageUrl: 'data:image/webp;base64,TORCH' }]
    }, false);
    assert.equal(Service.state.customPropPacks.length, 1);
    assert.equal(Service.state.customPropPacks[0].name, 'Props');
    assert.equal(Service.state.customProps[0].packKey, Service.state.customPropPacks[0].key);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('REV-RED: compendiumView uses propPacks and tileContextMenuView saves to prop pack', () => {
  const root = process.cwd();
  const appHtml = fs.readFileSync(path.join(root, 'app.html'), 'utf8');
  const compView = fs.readFileSync(path.join(root, 'js/ui/compendiumView.js'), 'utf8');
  const packView = fs.readFileSync(path.join(root, 'js/ui/compendiumPropPacksView.js'), 'utf8');
  const tileCtx = fs.readFileSync(path.join(root, 'js/ui/tileContextMenuView.js'), 'utf8');
  assert.ok(appHtml.includes('id="customSceneryKindSeg"'), 'app.html must include #customSceneryKindSeg');
  assert.equal(compView.includes('globalSectionHtml'), false, 'Props globales must be removed');
  assert.equal(compView.includes('groupPropsByMapKey'), false, 'mapKey prop grouping must be removed');
  assert.ok(compView.includes('groupPropsByPackKey'), 'compendiumView.js must use groupPropsByPackKey');
  assert.ok(packView.includes('renderPropPackReadView'), 'compendiumPropPacksView.js must define renderPropPackReadView');
  assert.ok(tileCtx.includes('Service.saveCustomProp'), 'tileContextMenuView.js must call Service.saveCustomProp');
  assert.ok(tileCtx.includes('ensureDefaultPropPack'), 'tileContextMenuView.js must resolve target prop pack');
});

test('REV-RED: buildTileSelectionOverlaySvg uses tool === "wall" and no wallToolActive remains', () => {
  const root = process.cwd();
  const state = createInitialState();
  state.role = 'gm';
  state.activeMapKey = 'tavern';
  state.stageLayer = 'select';
  const tile = normalizeMapTile({ id: 't-sel', sceneKey: 'tavern', x: 300, y: 300, width: 120, height: 80 });
  state.mapTiles = [tile];
  state.selectedMapTileIds = [tile.id];

  state.tool = 'select';
  assert.equal(MapTilesViewMethods.buildTileSelectionOverlaySvg(state), '');

  state.tool = 'wall';
  const svg = MapTilesViewMethods.buildTileSelectionOverlaySvg(state);
  assert.ok(svg.includes('<polygon') && svg.includes('<circle'), 'selection overlay must render polygon and rotate handle');

  const boardInput = fs.readFileSync(path.join(root, 'js/ui/boardInputView.js'), 'utf8');
  const mapTilesView = fs.readFileSync(path.join(root, 'js/ui/mapTilesView.js'), 'utf8');
  assert.equal(boardInput.includes('wallToolActive'), false);
  assert.equal(mapTilesView.includes('wallToolActive'), false);
});

test('REV-RED: compendiumView preserves folder listeners, stops prop dragstart bubbling, and guards map dblclick', () => {
  const root = process.cwd();
  const compView = fs.readFileSync(path.join(root, 'js/ui/compendiumView.js'), 'utf8');
  assert.equal(compView.includes('innerHTML += globalSectionHtml'), false, 'must not clobber folder listeners with innerHTML +=');
  assert.ok(compView.includes('e.stopPropagation();') && compView.includes('card.dataset.dragSpec'), 'dragstart must stopPropagation');
});

test('REV-RED: duplicateCustomMap clones placed mapTiles and boardStagePointerView cancel clears _tileDragCtx', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const m = Service.saveCustomMap({ name: 'Cripta', imageUrl: 'data:image/webp;base64,MAP' });
    Service.state.activeMapKey = m.key;
    const placed = Service.addMapTile({ label: 'Altar', x: 500, y: 400, imageUrl: 'data:image/webp;base64,ALT' });
    assert.equal(placed.sceneKey, m.key);

    const dup = Service.duplicateCustomMap(m.key);
    const clonedTiles = Service.state.mapTiles.filter((t) => t.sceneKey === dup.key);
    assert.equal(clonedTiles.length, 1);
    assert.notEqual(clonedTiles[0].id, placed.id);
    assert.equal(clonedTiles[0].label, 'Altar');
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }

  const pointerJs = fs.readFileSync(path.join(process.cwd(), 'js/ui/boardStagePointerView.js'), 'utf8');
  assert.ok(pointerJs.includes('this._tileDragCtx = null;'), 'cancel() must clear _tileDragCtx');
});

test('REV2-RED: partial applyFullWorldState preserves customPropPacks, edit forms preserve state, and single + entry point', async () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const pack = Service.saveCustomPropPack({ name: 'Taberna' });
    const prop = Service.saveCustomProp({
      name: 'Barril',
      imageUrl: 'data:image/webp;base64,BARRIL',
      packKey: pack.key
    });
    Service.applyFullWorldState({ activeMapKey: 'bastion' }, false);
    assert.equal(Service.state.customPropPacks.length, 1);
    assert.equal(Service.state.customPropPacks[0].key, pack.key);
    assert.equal(Service.state.customProps[0].packKey, pack.key);
    assert.equal(prop.packKey, pack.key);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }

  const { CompendiumFormsViewMethods } = await import('../js/ui/compendiumFormsView.js?v=20261224c1');
  const makeClassList = () => ({
    _set: new Set(),
    toggle(c, f) { if (f) this._set.add(c); else this._set.delete(c); },
    add(c) { this._set.add(c); },
    remove(c) { this._set.delete(c); },
    contains(c) { return this._set.has(c); }
  });
  const segEl = {
    classList: makeClassList(),
    querySelectorAll: () => []
  };
  const mapOnlyEl = { classList: makeClassList() };
  const packFieldsEl = { classList: makeClassList() };
  const titleEl = { textContent: '' };
  const propTitleEl = { textContent: '' };
  const imgPreviewEl = { src: '', classList: makeClassList() };
  const mockView = {
    ...CompendiumFormsViewMethods,
    escapeHtml: (s) => String(s),
    els: {
      customSceneryKindSeg: segEl,
      customMapOnlyFields: mapOnlyEl,
      customPropPackFields: packFieldsEl,
      lblCustomMapFormTitle: titleEl,
      lblCustomPropFormTitle: propTitleEl,
      inpCustomMapName: { value: '', placeholder: '' },
      inpCustomMapDesc: { value: '' },
      inpCustomMapFolder: { value: '' },
      inpCustomMapImg: { required: true },
      lblPropPackSeedSummary: { textContent: '' },
      customMapForm: {},
      customPropForm: {},
      btnToggleCustomToken: {},
      inpCustomPropName: { value: '' },
      selCustomPropLayer: { value: 'under' },
      inpCustomPropCellsW: { value: '2' },
      inpCustomPropCellsH: { value: '2' },
      selCustomPropMapKey: { innerHTML: '', value: '' },
      imgCustomPropPreview: imgPreviewEl,
      svgCustomPropPlaceholder: { classList: makeClassList() }
    },
    _openCompendiumForm(formEl, btn, focusEl, keepEditKey = false) {
      // Simulate closeAllCompendiumForms resetting state when keepEditKey is false
      if (!keepEditKey) mockView.editingCompendiumKey = null;
      mockView.selectedCustomSceneryKind = 'map';
      mockView.pendingCustomPropImageUrl = '';
      titleEl.textContent = 'Nuevo escenario';
      propTitleEl.textContent = 'Nuevo prop / tile';
      imgPreviewEl.src = '';
      imgPreviewEl.classList.add('hidden');
      mockView.syncCustomSceneryKindSeg();
    }
  };

  mockView.openCustomPropPackFormForEdit({ key: 'pack-1', name: 'Taberna', desc: 'Desc', folder: 'Ciudad' });
  assert.equal(mockView.editingCompendiumKey, 'pack-1');
  assert.equal(mockView.selectedCustomSceneryKind, 'propPack');
  assert.equal(titleEl.textContent, 'Editar pack de props');
  assert.equal(segEl.classList.contains('hidden'), true, '#customSceneryKindSeg must be hidden while editing');

  mockView.openCustomPropFormForEdit({
    key: 'prop-1',
    name: 'Silla',
    imageUrl: 'data:image/webp;base64,SILLA',
    layer: 'over',
    cellsW: 1,
    cellsH: 1,
    packKey: 'pack-1'
  });
  assert.equal(mockView.editingCompendiumKey, 'prop-1');
  assert.equal(mockView.pendingCustomPropImageUrl, 'data:image/webp;base64,SILLA');
  assert.equal(imgPreviewEl.classList.contains('hidden'), false);
  assert.equal(propTitleEl.textContent, 'Editar prop');

  const root = process.cwd();
  const compEvents = fs.readFileSync(path.join(root, 'js/ui/compendiumEventsView.js'), 'utf8');
  const packView = fs.readFileSync(path.join(root, 'js/ui/compendiumPropPacksView.js'), 'utf8');
  assert.ok(compEvents.includes('this.openPropPackKey'), 'compendiumEventsView must route + to openPropPackKey');
  assert.equal(packView.includes('data-add-pack-prop'), false, 'pack sub-header must not duplicate + button');
});

test('normalizeMapTile and findMapTilesInRect support locked tiles', () => {
  const unlocked = normalizeMapTile({ id: 't-free', x: 200, y: 200, width: 100, height: 100 });
  const locked = normalizeMapTile({ id: 't-lock', x: 200, y: 200, width: 100, height: 100, locked: true });
  assert.equal(unlocked.locked, false);
  assert.equal(locked.locked, true);

  const box = { x1: 120, y1: 120, x2: 280, y2: 280 };
  assert.equal(findMapTilesInRect([unlocked, locked], box).length, 2);
  const filtered = findMapTilesInRect([unlocked, locked], box, { excludeLocked: true });
  assert.deepEqual(filtered.map((t) => t.id), ['t-free']);
});

test('TileService deleteMapTile, deleteSelectedMapTiles, and duplicateMapTile respect locked flag', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.state.activeMapKey = 'blank-1';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const lockedTile = Service.addMapTile({
      id: 'tile-locked',
      label: 'Floor',
      x: 400,
      y: 400,
      locked: true,
      imageUrl: 'data:image/webp;base64,FLOOR'
    });
    const freeTile = Service.addMapTile({
      id: 'tile-free',
      label: 'Barrel',
      x: 450,
      y: 450,
      locked: false,
      imageUrl: 'data:image/webp;base64,BARREL'
    });
    assert.equal(lockedTile.locked, true);
    assert.equal(Service.deleteMapTile(lockedTile.id), false);
    assert.equal(Service.state.mapTiles.length, 2);

    Service.state.selectedMapTileIds = [lockedTile.id, freeTile.id];
    const removed = Service.deleteSelectedMapTiles();
    assert.equal(removed, 1);
    assert.deepEqual(Service.state.mapTiles.map((t) => t.id), [lockedTile.id]);

    // deleteSelectedScenery (Delete key / toolbar button) also skips locked tiles
    Service.state.selectedMapTileIds = [lockedTile.id];
    const sceneryDel = Service.deleteSelectedScenery();
    assert.equal(sceneryDel.total, 0);
    assert.deepEqual(Service.state.mapTiles.map((t) => t.id), [lockedTile.id]);

    const dup = Service.duplicateMapTile(lockedTile.id);
    assert.ok(dup && dup.id !== lockedTile.id);
    assert.equal(dup.locked, false);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('saveCustomMap supports blank tactical scene with bgColor and activateMapTemplate isolates sceneKey', async () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};
    Service.loadExternalMapImage = () => {};

    const blankA = Service.saveCustomMap({
      key: 'cmap-blank-a',
      name: 'Modular A',
      imageUrl: '',
      bgColor: '#14261c',
      sceneMode: 'tactical'
    });
    const blankB = Service.saveCustomMap({
      key: 'cmap-blank-b',
      name: 'Modular B',
      imageUrl: '',
      bgColor: 'not-a-color',
      sceneMode: 'tactical'
    });
    assert.equal(blankA.imageUrl, '');
    assert.equal(blankA.bgColor, '#14261c');
    assert.equal(blankB.bgColor, '#0f172a');

    await Service.activateMapTemplate(blankA);
    assert.equal(Service.state.mapId, 'custom');
    assert.equal(Service.state.customMapUrl, '');
    assert.equal(Service.state.activeMapKey, 'cmap-blank-a');

    Service.addMapTile({ id: 'tile-a', x: 100, y: 100, imageUrl: 'data:image/webp;base64,AAA' });
    await Service.activateMapTemplate(blankB);
    assert.equal(Service.state.activeMapKey, 'cmap-blank-b');
    assert.equal(Selector.getActiveMapTiles(Service.state).length, 0);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('REV3-RED: sceneBgColor syncs via extractWorldForSeat, active saveCustomMap redraws map, and locked deleteSelectedScenery skips undo', async () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  const notifyCalls = [];
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.state.playerInvites = [{ id: 'seat-1', label: 'Ana', tokenIds: [] }];
    Service.notify = (opts = {}) => notifyCalls.push(opts);
    Service.syncWorldToPeers = () => {};
    Service.loadExternalMapImage = () => {};

    const blank = Service.saveCustomMap({
      key: 'cmap-p2p-bg',
      name: 'Bosque',
      imageUrl: '',
      bgColor: '#14261c',
      sceneMode: 'tactical'
    });
    await Service.activateMapTemplate(blank);
    assert.equal(Service.state.sceneBgColor, '#14261c');

    const seatWorld = Selector.extractWorldForSeat(Service.state, 'seat-1');
    assert.equal(seatWorld.sceneBgColor, '#14261c');
    assert.deepEqual(seatWorld.customMaps, []);

    // Simulate player receiving seatWorld
    Service.state.role = 'player';
    Service.applyFullWorldState(seatWorld, { isPartial: false });
    assert.equal(Service.state.sceneBgColor, '#14261c');

    // Editing active scene bgColor as GM updates state.sceneBgColor and triggers redrawMap
    Service.state.role = 'gm';
    Service.state.customMaps = [blank];
    notifyCalls.length = 0;
    Service.saveCustomMap({
      key: 'cmap-p2p-bg',
      name: 'Bosque',
      imageUrl: '',
      bgColor: '#1e1b2e',
      sceneMode: 'tactical'
    });
    assert.equal(Service.state.sceneBgColor, '#1e1b2e');
    assert.equal(notifyCalls.some((c) => c && c.redrawMap === true), true);

    // deleteSelectedScenery with only locked tiles does NOT push an undo snapshot
    Service.addMapTile({
      id: 'tile-locked-only',
      x: 200,
      y: 200,
      locked: true,
      imageUrl: 'data:image/webp;base64,LOCKED'
    });
    Service.state.undoStack = [];
    Service.state.selectedMapTileIds = ['tile-locked-only'];
    const delRes = Service.deleteSelectedScenery();
    assert.equal(delRes.total, 0);
    assert.equal(Service.state.undoStack.length, 0);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});
