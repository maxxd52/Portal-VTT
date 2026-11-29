import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' },
  innerWidth: 1280,
  innerHeight: 720
};
globalThis.localStorage = globalThis.localStorage || {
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

const { createInitialState } = await import('../js/core/model.js?v=20261129a5');
const { Selector } = await import('../js/core/selector.js?v=20261129a5');
const { Service } = await import('../js/core/service.js?v=20261129a5');
const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261129a5');
const {
  MAP_ZONE_TONES,
  MAP_ZONE_FX,
  normalizeZoneFx,
  isZoneFxAnimated,
  normalizeMapZone,
  isPointInMapZone,
  findMapZoneAtPoint,
  findMapZonesInRect,
  translateMapZone
} = await import('../js/utils/mapZoneModel.js?v=20261129a5');

function resetServiceState(role = 'gm') {
  Service.undoStack = [];
  Service.redoStack = [];
  Service.listeners = [];
  Service.notify = () => {};
  RealtimeBridge.send = () => {};
  Service.state = createInitialState();
  Service.state.role = role;
  Service.state.isHostGm = role === 'gm';
  Service.state.mapId = 'bastion';
  Service.state.activeMapKey = 'bastion';
  return Service.state;
}

test('S1-RED: normalizeMapZone normalizes rect, poly, tone, fx, legacy FX migration, and defaults', () => {
  assert.deepEqual(MAP_ZONE_TONES, ['slate', 'amber', 'emerald', 'cyan', 'violet', 'rose']);
  assert.deepEqual(MAP_ZONE_FX, ['perimeter', 'flow', 'bubbles', 'mist', 'runes', 'sparks']);

  // Legacy FX values migrate cleanly
  assert.equal(normalizeZoneFx('none'), 'perimeter');
  assert.equal(normalizeZoneFx('water'), 'flow');
  assert.equal(normalizeZoneFx('toxic'), 'bubbles');
  assert.equal(normalizeZoneFx('arcane'), 'runes');
  assert.equal(normalizeZoneFx('lava'), 'sparks');
  assert.equal(isZoneFxAnimated('perimeter'), false);
  assert.equal(isZoneFxAnimated('flow'), true);

  // Negative width/height rect flips into positive clamped bounds
  const rect = normalizeMapZone(
    {
      id: 'z-rect',
      shape: 'rect',
      x: 500,
      y: 400,
      w: -160,
      h: -120
    },
    'bastion'
  );
  assert.equal(rect.shape, 'rect');
  assert.equal(rect.sceneKey, 'bastion');
  assert.equal(rect.x, 340);
  assert.equal(rect.y, 280);
  assert.equal(rect.w, 160);
  assert.equal(rect.h, 120);
  assert.equal(rect.tone, 'slate');
  assert.equal(rect.fx, 'perimeter');
  assert.equal(rect.hidden, false);

  // Poly normalizes points and computes bounding box
  const poly = normalizeMapZone(
    {
      id: 'z-poly',
      shape: 'poly',
      tone: 'amber',
      fx: 'sparks',
      hidden: true,
      points: [
        { x: 100, y: 200 },
        { x: 300, y: 200 },
        { x: 250, y: 380 },
        { x: -20, y: 350 }
      ]
    },
    'bastion'
  );
  assert.equal(poly.shape, 'poly');
  assert.equal(poly.tone, 'amber');
  assert.equal(poly.fx, 'sparks');
  assert.equal(poly.hidden, true);
  assert.equal(poly.x, 0);
  assert.equal(poly.y, 200);
  assert.equal(poly.w, 300);
  assert.equal(poly.h, 180);
});

test('S1-RED: geometry helpers hit-test rect & L-shape poly, find topmost zone, findZonesInRect, and translate clamping', () => {
  const rectZone = normalizeMapZone({ id: 'z1', shape: 'rect', x: 100, y: 100, w: 200, h: 150 });
  const lPoly = normalizeMapZone({
    id: 'z2',
    shape: 'poly',
    points: [
      { x: 220, y: 120 },
      { x: 420, y: 120 },
      { x: 420, y: 220 },
      { x: 300, y: 220 },
      { x: 300, y: 320 },
      { x: 220, y: 320 }
    ]
  });

  assert.equal(isPointInMapZone(rectZone, 150, 150), true);
  assert.equal(isPointInMapZone(rectZone, 350, 150), false);
  assert.equal(isPointInMapZone(lPoly, 250, 280), true);
  assert.equal(isPointInMapZone(lPoly, 360, 280), false);

  assert.equal(findMapZoneAtPoint([rectZone, lPoly], 250, 160)?.id, 'z2');
  assert.equal(findMapZoneAtPoint([rectZone, lPoly], 120, 120)?.id, 'z1');
  assert.equal(findMapZoneAtPoint([rectZone, lPoly], 900, 900), null);

  const hits = findMapZonesInRect([rectZone, lPoly], { x1: 350, y1: 150, x2: 450, y2: 200 });
  assert.deepEqual(
    hits.map((z) => z.id),
    ['z2']
  );

  const shiftedRect = translateMapZone(rectZone, 2300, 1500);
  assert.equal(shiftedRect.x, 2200);
  assert.equal(shiftedRect.y, 1450);

  const shiftedPoly = translateMapZone(lPoly, -300, -200);
  assert.equal(shiftedPoly.x, 0);
  assert.equal(shiftedPoly.y, 0);
});

test('S1-RED: Service CRUD, Undo/Redo, and Escenografía zones selection & deleteSelectedScenery', () => {
  resetServiceState('player');
  assert.equal(Service.addMapZone({ x: 100, y: 100, w: 120, h: 120 }), null);

  resetServiceState('gm');
  const z1 = Service.addMapZone({ x: 100, y: 100, w: 160, h: 120, fx: 'flow', tone: 'cyan' });
  assert.ok(z1 && z1.id);
  assert.equal(Service.state.mapZones.length, 1);

  const updated = Service.updateMapZone(z1.id, { fx: 'sparks', tone: 'amber' });
  assert.equal(updated.fx, 'sparks');
  assert.equal(updated.tone, 'amber');

  const dup = Service.duplicateMapZone(z1.id);
  assert.ok(dup && dup.id !== z1.id);
  assert.equal(Service.state.mapZones.length, 2);

  assert.equal(Service.undo(), true);
  assert.equal(Service.state.mapZones.length, 1);
  assert.equal(Service.redo(), true);
  assert.equal(Service.state.mapZones.length, 2);

  assert.equal(Service.setStageLayer('zones'), 'zones');
  assert.equal(Service.setZoneDrawShape('poly'), 'poly');
  assert.equal(Service.setStageLayer('select'), 'select');
  assert.equal(Service.setStageSelectFilter('zones'), 'zones');

  Service.setSelectedMapZoneIds([z1.id]);
  assert.deepEqual(Service.state.selectedMapZoneIds, [z1.id]);

  const delRes = Service.deleteSelectedScenery();
  assert.deepEqual(delRes, { walls: 0, lights: 0, zones: 1, total: 1 });
  assert.equal(Service.state.mapZones.length, 1);
  assert.equal(Service.state.mapZones[0].id, dup.id);

  assert.equal(Service.deleteMapZone(dup.id), true);
  assert.equal(Service.state.mapZones.length, 0);
});

test('S1-RED: P2P zero-leak redaction and applyFullWorldState scene preservation for mapZones', () => {
  const state = resetServiceState('gm');
  state.playerInvites = [{ id: 'inv-p1', label: 'Jugador 1', tokenIds: [] }];
  state.mapZones = [
    normalizeMapZone({ id: 'z-vis', x: 100, y: 100, w: 200, h: 200, hidden: false }, 'bastion'),
    normalizeMapZone({ id: 'z-hid', x: 350, y: 100, w: 150, h: 150, hidden: true }, 'bastion'),
    normalizeMapZone({ id: 'z-other', x: 100, y: 100, w: 150, h: 150, hidden: false }, 'crypt')
  ];

  assert.deepEqual(
    Selector.getActiveMapZones(state, { includeHidden: true }).map((z) => z.id),
    ['z-vis', 'z-hid']
  );
  assert.deepEqual(
    Selector.getActiveMapZones(state, { includeHidden: false }).map((z) => z.id),
    ['z-vis']
  );

  const gmWorld = Selector.extractSerializableWorld(state, { includePrivateGm: true });
  assert.equal(gmWorld.mapZones.length, 3);

  const playerWorld = Selector.extractWorldForSeat(state, 'inv-p1');
  assert.deepEqual(
    playerWorld.mapZones.map((z) => z.id),
    ['z-vis']
  );

  Service.applyFullWorldState(playerWorld, true);
  assert.deepEqual(
    Service.state.mapZones.map((z) => z.id).sort(),
    ['z-hid', 'z-other', 'z-vis']
  );
});

test('S3-RED: duplicateCustomMap clones mapZones for duplicated scene', () => {
  const state = resetServiceState('gm');
  state.customMaps = [
    { key: 'map_src', name: 'Src', imageUrl: 'data:image/png;base64,a', isCustom: true }
  ];
  state.mapZones = [
    normalizeMapZone({ id: 'z-src', x: 120, y: 140, w: 200, h: 160, fx: 'flow', tone: 'cyan' }, 'map_src')
  ];

  const copy = Service.duplicateCustomMap('map_src');
  assert.ok(copy && copy.key && copy.key !== 'map_src');
  const cloned = Service.state.mapZones.filter((z) => z.sceneKey === copy.key);
  assert.equal(cloned.length, 1);
  assert.notEqual(cloned[0].id, 'z-src');
  assert.equal(cloned[0].fx, 'flow');
  assert.equal(cloned[0].tone, 'cyan');
  assert.equal(cloned[0].x, 120);
  assert.equal(cloned[0].y, 140);
});

test('S3-RED: translateMapZonesBatch moves zones via Service without mutating originals and enforces GM role', () => {
  const state = resetServiceState('gm');
  const z1 = Service.addMapZone({ x: 100, y: 100, w: 120, h: 120 });
  const orig = JSON.parse(JSON.stringify(z1));

  const movedCount = Service.translateMapZonesBatch([orig], 40, -20);
  assert.equal(movedCount, 1);
  assert.equal(state.mapZones[0].x, 140);
  assert.equal(state.mapZones[0].y, 80);
  assert.equal(orig.x, 100);
  assert.equal(orig.y, 100);

  state.role = 'player';
  assert.equal(Service.translateMapZonesBatch([orig], 10, 10), 0);
  assert.equal(state.mapZones[0].x, 140);
});

test('S3-RED: deleteSelectedScenery enforces GM role guard', () => {
  const state = resetServiceState('player');
  state.walls = [{ id: 'w1', x1: 0, y1: 0, x2: 100, y2: 0 }];
  state.mapLights = [{ id: 'l1', x: 50, y: 50, sceneKey: 'bastion' }];
  state.mapZones = [normalizeMapZone({ id: 'z1', x: 10, y: 10, w: 80, h: 80 }, 'bastion')];
  state.selectedWallIds = ['w1'];
  state.selectedMapLightIds = ['l1'];
  state.selectedMapZoneIds = ['z1'];

  const res = Service.deleteSelectedScenery();
  assert.deepEqual(res, { walls: 0, lights: 0, zones: 0, total: 0 });
  assert.equal(state.walls.length, 1);
  assert.equal(state.mapLights.length, 1);
  assert.equal(state.mapZones.length, 1);
});
