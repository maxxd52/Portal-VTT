import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' },
  innerWidth: 1280,
  innerHeight: 720
};
globalThis.document = globalThis.document || { activeElement: null };

const { createInitialState } = await import('../js/core/model.js?v=20261126a3');
const { Service } = await import('../js/core/service.js?v=20261126a3');
const { View } = await import('../js/core/view.js?v=20261126a3');
const { dedupePolygonDraftPoints, normalizeMapZone } = await import('../js/utils/mapZoneModel.js?v=20261126a3');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    toggle: (c, force) => {
      const next = typeof force === 'boolean' ? force : !set.has(c);
      if (next) set.add(c);
      else set.delete(c);
      return next;
    },
    contains: (c) => set.has(c)
  };
}

function makeMockCanvas() {
  const calls = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    clearRect: (...args) => calls.push(['clearRect', ...args]),
    save: () => calls.push(['save']),
    restore: () => calls.push(['restore']),
    beginPath: () => calls.push(['beginPath']),
    moveTo: (...args) => calls.push(['moveTo', ...args]),
    lineTo: (...args) => calls.push(['lineTo', ...args]),
    closePath: () => calls.push(['closePath']),
    roundRect: (...args) => calls.push(['roundRect', ...args]),
    fill: () => calls.push(['fill']),
    fillRect: (...args) => calls.push(['fillRect', ...args]),
    stroke: () => calls.push(['stroke']),
    setLineDash: (d) => calls.push(['setLineDash', d]),
    fillText: (txt, x, y) => calls.push(['fillText', txt, x, y]),
    clip: () => calls.push(['clip'])
  };
  return {
    canvas: {
      width: 2400,
      height: 1600,
      getContext: () => ctx
    },
    calls
  };
}

test('S2-RED: index.html and styles.css wire #zoneCanvas below tokens/fog and Escenografía -> Zonas UI', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');

  const wallShadowIdx = html.indexOf('id="wallShadowCanvas"');
  const zoneIdx = html.indexOf('id="zoneCanvas"');
  const tokensIdx = html.indexOf('id="tokensLayer"');
  const fogIdx = html.indexOf('id="fogCanvas"');
  assert.ok(wallShadowIdx > 0 && zoneIdx > wallShadowIdx && tokensIdx > zoneIdx && fogIdx > tokensIdx);

  assert.match(html, /data-stage-layer="zones"/);
  assert.match(html, /id="stageZonesControls"/);
  assert.match(html, /id="zoneDrawShapeSeg"/);
  assert.match(html, /data-zone-shape="rect"/);
  assert.match(html, /data-zone-shape="poly"/);
  assert.match(html, /data-select-filter="zones"/);

  assert.match(css, /#zoneCanvas\s*\{[^}]*pointer-events:\s*none/);
});

test('S2-RED: View.drawZoneCanvas renders perimeter & animated zones without text labels, skips redundant redraws, and enforces hidden rules', () => {
  const { canvas, calls } = makeMockCanvas();
  View.els = { zoneCanvas: canvas };
  View._lastZoneRenderSig = '';
  View.hoveredMapZoneId = null;

  const state = createInitialState();
  state.role = 'gm';
  state.mapId = 'bastion';
  state.activeMapKey = 'bastion';
  state.tool = 'select';
  state.mapZones = [
    normalizeMapZone({ id: 'z1', shape: 'rect', x: 100, y: 100, w: 200, h: 140, fx: 'perimeter' }, 'bastion'),
    normalizeMapZone(
      {
        id: 'z2',
        shape: 'poly',
        hidden: true,
        fx: 'perimeter',
        points: [
          { x: 400, y: 100 },
          { x: 560, y: 120 },
          { x: 500, y: 260 }
        ]
      },
      'bastion'
    )
  ];

  // 1) Renders perimeter zones as pure border-only (zero fill, zero fillText)
  View.drawZoneCanvas(state);
  assert.equal(calls.filter((c) => c[0] === 'clearRect').length, 1);
  assert.equal(calls.some((c) => c[0] === 'fillText'), false);
  assert.equal(calls.some((c) => c[0] === 'fill'), false);
  const strokeCountGm = calls.filter((c) => c[0] === 'stroke').length;
  assert.equal(strokeCountGm, 2);

  // 2) Calling drawZoneCanvas again with identical state skips redundant clear/redraw
  View.drawZoneCanvas(state);
  assert.equal(calls.filter((c) => c[0] === 'clearRect').length, 1);

  // 3) Player role hides hidden:true zone (only 1 stroke drawn)
  state.role = 'player';
  View.drawZoneCanvas(state);
  assert.equal(calls.filter((c) => c[0] === 'clearRect').length, 2);
  const totalStrokes = calls.filter((c) => c[0] === 'stroke').length;
  assert.equal(totalStrokes - strokeCountGm, 1);
});

test('S2-RED: handleEscapeKey clears zonePolyDraft and selectedMapZoneIds', () => {
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.selectedMapZoneIds = ['z1'];
  Service.notify = () => {};
  View.els = {
    journalPresentationModal: { classList: makeClassList() },
    journalShareModal: { classList: makeClassList() },
    handoutModal: { classList: makeClassList() },
    tokenInspectModal: { classList: makeClassList() },
    noteEditorModal: { classList: makeClassList(['hidden']) },
    mapGridModal: { classList: makeClassList() },
    tokenEditorModal: { classList: makeClassList() },
    systemModal: { classList: makeClassList() },
    roomModal: { classList: makeClassList() },
    driveModal: { classList: makeClassList() },
    syncModal: { classList: makeClassList() }
  };
  View.zonePolyDraft = [{ x: 100, y: 100 }, { x: 200, y: 100 }];

  assert.equal(View.handleEscapeKey(), 'overlay');
  assert.equal(View.zonePolyDraft, null);
  assert.deepEqual(Service.state.selectedMapZoneIds, []);
});

test('S3-RED: drawZoneCanvas culls off-screen static zones initially and redraws them when panned into view', () => {
  const { canvas, calls } = makeMockCanvas();
  View.els = {
    zoneCanvas: canvas,
    viewport: { clientWidth: 400, clientHeight: 400 },
    worldLayer: { style: {} }
  };
  View._lastZoneRenderSig = '';
  View.hoveredMapZoneId = null;

  const state = createInitialState();
  state.role = 'gm';
  state.mapId = 'bastion';
  state.activeMapKey = 'bastion';
  state.tool = 'select';
  state.camera = { x: 0, y: 0, zoom: 1 };
  state.mapZones = [
    normalizeMapZone({ id: 'z-off', shape: 'rect', x: 1200, y: 800, w: 200, h: 140, fx: 'perimeter' }, 'bastion')
  ];

  View.drawZoneCanvas(state);
  assert.equal(calls.filter((c) => c[0] === 'stroke').length, 0);

  state.camera = { x: -1100, y: -700, zoom: 1 };
  View.render(state, { cameraOnly: true });
  assert.equal(calls.filter((c) => c[0] === 'stroke').length, 1);

  const clearsAfterPan = calls.filter((c) => c[0] === 'clearRect').length;
  View.render(state, { cameraOnly: true });
  assert.equal(calls.filter((c) => c[0] === 'clearRect').length, clearsAfterPan);
});

test('S3-RED: prewarmActiveScene redraws zones on tactical scene transition and clears #zoneCanvas on narrative scene', async () => {
  const { canvas, calls } = makeMockCanvas();
  View.els = { zoneCanvas: canvas };
  View._lastZoneRenderSig = '';
  View.hoveredMapZoneId = null;

  const origSyncBounds = View.syncBoardBoundsToDom;
  const origWalls = View.drawWallShadowCanvas;
  const origGrid = View.drawGridCanvas;
  const origFog = View.drawFogCanvas;
  const origAtmo = View.syncSceneAtmosphere;
  const origWeather = View.syncWeatherOverlay;
  const origGrain = View.ensureBoardGrainLayer;
  const origFogBase = View.getFogBaseCanvas;
  const origSyncLoop = View.syncZoneFxLoop;
  const origCreateElement = globalThis.document.createElement;

  globalThis.document.createElement = () => ({
    width: 512,
    height: 512,
    getContext: () => ({
      clearRect: () => {},
      fillRect: () => {},
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => {},
      drawImage: () => {}
    })
  });
  View.syncBoardBoundsToDom = () => {};
  View.drawWallShadowCanvas = () => {};
  View.drawGridCanvas = () => {};
  View.drawFogCanvas = () => {};
  View.syncSceneAtmosphere = () => {};
  View.syncWeatherOverlay = () => {};
  View.ensureBoardGrainLayer = () => {};
  View.getFogBaseCanvas = () => {};
  View.syncZoneFxLoop = () => {};

  try {
    const state = createInitialState();
    state.role = 'gm';
    state.mapId = 'bastion';
    state.activeMapKey = 'bastion';
    state.mapZones = [
      normalizeMapZone({ id: 'z-scene', shape: 'rect', x: 100, y: 100, w: 200, h: 140, fx: 'perimeter' }, 'bastion')
    ];

    await View.prewarmActiveScene(state, 50);
    assert.equal(calls.filter((c) => c[0] === 'stroke').length, 1);

    const clearsBefore = calls.filter((c) => c[0] === 'clearRect').length;
    const strokesBefore = calls.filter((c) => c[0] === 'stroke').length;
    state.sceneMode = 'narrative';
    await View.prewarmActiveScene(state, 50);
    assert.equal(calls.filter((c) => c[0] === 'clearRect').length, clearsBefore + 1);
    assert.equal(calls.filter((c) => c[0] === 'stroke').length, strokesBefore);
  } finally {
    View.syncBoardBoundsToDom = origSyncBounds;
    View.drawWallShadowCanvas = origWalls;
    View.drawGridCanvas = origGrid;
    View.drawFogCanvas = origFog;
    View.syncSceneAtmosphere = origAtmo;
    View.syncWeatherOverlay = origWeather;
    View.ensureBoardGrainLayer = origGrain;
    View.getFogBaseCanvas = origFogBase;
    View.syncZoneFxLoop = origSyncLoop;
    globalThis.document.createElement = origCreateElement;
  }
});

test('S3-RED: dedupePolygonDraftPoints collapses consecutive duplicate vertices from dblclick', () => {
  assert.equal(
    dedupePolygonDraftPoints([
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 100 }
    ]).length,
    2
  );
  assert.equal(
    dedupePolygonDraftPoints([
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 150, y: 220 },
      { x: 151, y: 220 }
    ]).length,
    3
  );
});
