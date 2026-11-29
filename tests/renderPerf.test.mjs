import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};

const { CanvasViewMethods } = await import('../js/ui/canvasView.js?v=20261128a1');
const { CanvasLightingViewMethods } = await import('../js/ui/canvasLightingView.js?v=20261128a1');
const { CanvasAtmosphereViewMethods } = await import('../js/ui/canvasAtmosphereView.js?v=20261128a1');
const { resolveGridBlendConfig } = await import('../js/utils/tabletopMaterial.js?v=20261128a1');
const { Selector } = await import('../js/core/selector.js?v=20261128a1');
const { createInitialState } = await import('../js/core/model.js?v=20261128a1');

function createMockCtx() {
  const calls = [];
  const grad = { addColorStop() {} };
  return {
    calls,
    filter: 'none',
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    imageSmoothingEnabled: false,
    imageSmoothingQuality: 'low',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    scale(x, y) { calls.push(['scale', x, y]); },
    translate(x, y) { calls.push(['translate', x, y]); },
    clearRect(x, y, w, h) { calls.push(['clearRect', x, y, w, h]); },
    fillRect(x, y, w, h) { calls.push(['fillRect', x, y, w, h]); },
    beginPath() { calls.push(['beginPath']); },
    closePath() {},
    moveTo() {},
    lineTo() {},
    rect() {},
    roundRect() {},
    arc() {},
    clip() {},
    fill() { calls.push(['fill']); },
    stroke() { calls.push(['stroke']); },
    setLineDash() {},
    drawImage(...args) { calls.push(['drawImage', ...args]); },
    createRadialGradient() { return grad; },
    createLinearGradient() { return grad; },
    createPattern() { return {}; },
    createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
    putImageData() {}
  };
}

function createMockCanvas(width = 2400, height = 1600) {
  const classes = new Set();
  const ctx = createMockCtx();
  return {
    width,
    height,
    style: {},
    classList: {
      add(...c) { c.forEach((k) => classes.add(k)); },
      remove(...c) { c.forEach((k) => classes.delete(k)); },
      toggle(k, force) {
        if (force === undefined) {
          if (classes.has(k)) classes.delete(k);
          else classes.add(k);
        } else if (force) classes.add(k);
        else classes.delete(k);
      },
      contains(k) { return classes.has(k); }
    },
    getContext() { return ctx; },
    _ctx: ctx
  };
}

function withMockDocument(fn) {
  const prevDoc = globalThis.document;
  const created = [];
  globalThis.document = {
    createElement(tag) {
      if (tag === 'canvas') {
        const c = createMockCanvas(300, 150);
        created.push(c);
        return c;
      }
      return { style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } };
    }
  };
  try {
    return fn(created);
  } finally {
    globalThis.document = prevDoc;
  }
}

test('grid opacity reaches 100% in resolveGridBlendConfig and index.html slider', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /id="rngMapGridOpacity"[^>]*max="100"/);

  const dark = resolveGridBlendConfig({ opacity: 1, color: 'dark' }, 'slate');
  const light = resolveGridBlendConfig({ opacity: 1, color: 'light' }, 'slate');
  const autoDark = resolveGridBlendConfig({ opacity: 1, color: 'auto' }, 'slate');
  assert.match(dark.darkStroke, /rgba\(15, 23, 42, 1\)/);
  assert.match(light.lightStroke, /rgba\(226, 232, 240, 0\.92\)|rgba\(226, 232, 240, 1\)/);
  assert.match(autoDark.darkStroke, /rgba\(8, 13, 24, 0\.95\)|rgba\(8, 13, 24, 1\)/);
});

test('HTML uses full-res default fogCanvas (2400x1600) and async customMapImg decoding', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /<canvas id="fogCanvas" width="2400" height="1600">/);
  assert.match(html, /<img id="customMapImg"[^>]*decoding="async"/);
});

test('Offscreen fog canvases scale per graphics profile (high 2400x1600 direct, balanced 1800x1200 + 900x600, low 1200x800 + 600x400) without ctx.filter blur', async () => {
  const { resolveGraphicsProfile } = await import('../js/utils/graphicsProfileModel.js?v=20261128a1');
  withMockDocument(() => {
    let activeTier = 'high';
    const view = Object.assign({}, CanvasViewMethods, CanvasLightingViewMethods, {
      els: {
        fogCanvas: createMockCanvas(2400, 1600),
        customMapImg: null
      },
      getGraphicsProfile() { return resolveGraphicsProfile(activeTier); },
      getActiveMapBounds() { return { x: 0, y: 0, width: 2400, height: 1600 }; },
      drawMinimalistDoorIcon() {},
      isPointExplored() { return false; }
    });

    const state = createInitialState();
    state.dynamicLighting = true;
    state.role = 'player';
    state.tokens = [{ id: 't1', x: 400, y: 400, size: 1, isAlly: true, visionRadius: 300 }];
    state.mapLights = [{ id: 'l1', sceneKey: 'bastion', x: 500, y: 500, radiusMeters: 6, enabled: true }];
    state.sceneLighting = { bastion: { ambient: 'night' } };

    // High: 2400x1600, no softMask
    let baseFog = view.getFogBaseCanvas('slate', 1);
    assert.equal(baseFog.width, 2400);
    assert.equal(baseFog.height, 1600);
    let staticFog = view.getStaticFogCanvas();
    assert.equal(staticFog.width, 2400);
    assert.equal(staticFog.height, 1600);
    assert.equal(view.getSoftMaskCanvas(), null);
    view.drawFogCanvas(state, 1000);
    assert.equal(staticFog._ctx.filter, 'none');
    assert.equal(view.getStaticDarknessCanvas()._ctx.filter, 'none');
    assert.equal(view.els.fogCanvas._ctx.filter, 'none');

    // Balanced: 1800x1200, softMask 900x600
    activeTier = 'balanced';
    baseFog = view.getFogBaseCanvas('slate', 1);
    assert.equal(baseFog.width, 1800);
    assert.equal(baseFog.height, 1200);
    staticFog = view.getStaticFogCanvas();
    assert.equal(staticFog.width, 1800);
    assert.equal(staticFog.height, 1200);
    const balancedMask = view.getSoftMaskCanvas();
    assert.equal(balancedMask.width, 900);
    assert.equal(balancedMask.height, 600);

    // Low: 1200x800, softMask 600x400
    activeTier = 'low';
    baseFog = view.getFogBaseCanvas('slate', 1);
    assert.equal(baseFog.width, 1200);
    assert.equal(baseFog.height, 800);
    staticFog = view.getStaticFogCanvas();
    assert.equal(staticFog.width, 1200);
    assert.equal(staticFog.height, 800);
    const lowMask = view.getSoftMaskCanvas();
    assert.equal(lowMask.width, 600);
    assert.equal(lowMask.height, 400);
    view.drawFogCanvas(state, 1000);
    assert.equal(staticFog._ctx.filter, 'none');
    assert.equal(view.getStaticDarknessCanvas()._ctx.filter, 'none');
    assert.equal(view.els.fogCanvas._ctx.filter, 'none');

    // Missing fogCanvas guard
    view.els.fogCanvas = null;
    assert.doesNotThrow(() => view.drawFogCanvas(state, 1000));
  });
});

test('Empty tactical canvases collapse to 1x1 hidden and restore 2400x1600 when active', () => {
  const view = Object.assign({}, CanvasViewMethods, {
    els: {
      stage: { classList: { toggle() {} } },
      narrativeBackdropLayer: null,
      narrativeBackdropImg: null,
      customMapImg: createMockCanvas(1, 1),
      mapCanvas: createMockCanvas(2400, 1600),
      wallShadowCanvas: createMockCanvas(2400, 1600),
      drawCanvas: createMockCanvas(2400, 1600),
      boardGrainLayer: null,
      worldLayer: null
    },
    isDynamicShadowsEnabled() { return true; },
    ensureBoardGrainLayer() {},
    syncSceneAtmosphere() {},
    syncWeatherOverlay() {}
  });
  view.els.customMapImg.getAttribute = () => '';
  view.els.customMapImg.removeAttribute = () => {};
  view.els.customMapImg.addEventListener = () => {};

  const state = createInitialState();
  state.walls = [];
  state.strokes = [];
  state.mapId = 'custom';
  state.customMapUrl = 'data:image/webp;base64,AAA';

  view.drawMapCanvas(state);
  assert.equal(view.els.mapCanvas.classList.contains('hidden'), true);
  assert.equal(view.els.mapCanvas.width, 1);

  state.mapId = 'bastion';
  state.customMapUrl = '';
  view.drawMapCanvas(state);
  assert.equal(view.els.mapCanvas.classList.contains('hidden'), false);
  assert.equal(view.els.mapCanvas.width, 2400);

  view.drawWallShadowCanvas(state);
  assert.equal(view.els.wallShadowCanvas.classList.contains('hidden'), true);
  assert.equal(view.els.wallShadowCanvas.width, 1);

  state.walls = [{ id: 'w1', x1: 100, y1: 100, x2: 300, y2: 100, kind: 'wall' }];
  view.drawWallShadowCanvas(state);
  assert.equal(view.els.wallShadowCanvas.classList.contains('hidden'), false);
  assert.equal(view.els.wallShadowCanvas.width, 2400);

  view.drawStrokesCanvas(state);
  assert.equal(view.els.drawCanvas.classList.contains('hidden'), true);
  assert.equal(view.els.drawCanvas.width, 1);

  state.strokes = [{ color: '#fff', points: [{ x: 10, y: 10 }, { x: 20, y: 20 }] }];
  view.drawStrokesCanvas(state);
  assert.equal(view.els.drawCanvas.classList.contains('hidden'), false);
  assert.equal(view.els.drawCanvas.width, 2400);
});

test('prewarmActiveScene clears Selector._visPolyCache instead of stale this._visPolyCache', async () => {
  Selector._visPolyCache = new Map([['stale', []]]);
  Selector._visPolyCacheWallsSig = 'old';

  const view = Object.assign({}, CanvasAtmosphereViewMethods, {
    els: {},
    ensureBoardGrainLayer() {},
    syncBoardBoundsToDom() {},
    drawWallShadowCanvas() {},
    drawGridCanvas() {},
    drawFogCanvas() {},
    drawZoneCanvas() {},
    syncSceneAtmosphere() {},
    syncWeatherOverlay() {}
  });
  const state = createInitialState();
  state.tokens = [];
  await view.prewarmActiveScene(state, 10);
  assert.equal(Selector._visPolyCache.size, 0);
  assert.equal(Selector._visPolyCacheWallsSig, '');
});

const { BoardOverlayViewMethods } = await import('../js/ui/boardOverlayView.js?v=20261128a1');
const { TokenLayerViewMethods } = await import('../js/ui/tokenLayerView.js?v=20261128a1');

test('Selector.getActiveLightPolygons memoizes result and invalidates on light/token/wall changes', () => {
  const state = createInitialState();
  state.mapLights = [{ id: 'l1', sceneKey: 'empty', x: 300, y: 300, radiusMeters: 6, enabled: true }];
  state.tokens = [{ id: 't1', x: 500, y: 500, size: 1, lightRadius: 4, isAlly: true }];
  state.walls = [{ id: 'w1', x1: 200, y1: 200, x2: 200, y2: 400, kind: 'wall' }];

  const p1 = Selector.getActiveLightPolygons(state);
  const p2 = Selector.getActiveLightPolygons(state);
  assert.equal(p1, p2, 'Unchanged state should return identical cached array reference');

  state.tokens[0].x = 520;
  const p3 = Selector.getActiveLightPolygons(state);
  assert.notEqual(p3, p1, 'Moving light-emitting token must invalidate light polygon cache');

  const p4 = Selector.getActiveLightPolygons(state);
  assert.equal(p4, p3);

  state.mapLights[0].enabled = false;
  const p5 = Selector.getActiveLightPolygons(state);
  assert.notEqual(p5, p4, 'Disabling map light must invalidate light polygon cache');
});

test('drawGridCanvas skips redundant redraws when signature is unchanged and collapses when disabled/0%', () => {
  const gridCanvas = createMockCanvas(2400, 1600);
  const view = Object.assign({}, CanvasViewMethods, {
    els: { gridCanvas },
    getActiveMapBounds() { return { x: 0, y: 0, width: 2400, height: 1600 }; }
  });
  const state = createInitialState();
  state.grid = { type: 'square', cellSize: 80, offsetX: 0, offsetY: 0, opacity: 0.4, snap: true, color: 'auto' };

  view.drawGridCanvas(state);
  const firstClearCount = gridCanvas._ctx.calls.filter((c) => c[0] === 'clearRect').length;
  assert.equal(firstClearCount, 1);

  view.drawGridCanvas(state);
  const secondClearCount = gridCanvas._ctx.calls.filter((c) => c[0] === 'clearRect').length;
  assert.equal(secondClearCount, 1, 'Second identical drawGridCanvas call must be skipped');

  state.grid.opacity = 1;
  view.drawGridCanvas(state);
  const thirdClearCount = gridCanvas._ctx.calls.filter((c) => c[0] === 'clearRect').length;
  assert.equal(thirdClearCount, 2, 'Changing grid opacity to 100% must trigger redraw');

  state.grid.opacity = 0;
  view.drawGridCanvas(state);
  assert.equal(gridCanvas.classList.contains('hidden'), true);
  assert.equal(gridCanvas.width, 1);
});

test('drawZoneCanvas uses dirty-rect clearRect on fromLoop ticks and collapses when empty', () => {
  const zoneCanvas = createMockCanvas(2400, 1600);
  const view = Object.assign({}, CanvasViewMethods, BoardOverlayViewMethods, {
    els: { zoneCanvas, viewport: null },
    drawZoneFxClipped() {},
    syncZoneFxLoop() {}
  });
  const state = createInitialState();
  state.role = 'gm';
  state.mapZones = [];

  view.drawZoneCanvas(state, { force: true });
  assert.equal(zoneCanvas.classList.contains('hidden'), true);
  assert.equal(zoneCanvas.width, 1);

  state.mapZones = [{ id: 'z1', sceneKey: 'empty', shape: 'rect', x: 100, y: 120, w: 200, h: 160, tone: 'arcane', fx: 'sparks' }];
  view.drawZoneCanvas(state, { force: true, fromLoop: false });
  assert.equal(zoneCanvas.classList.contains('hidden'), false);
  assert.equal(zoneCanvas.width, 2400);

  zoneCanvas._ctx.calls.length = 0;
  view.drawZoneCanvas(state, { nowMs: 1000, force: true, fromLoop: true, precomputedZones: state.mapZones });
  const clears = zoneCanvas._ctx.calls.filter((c) => c[0] === 'clearRect');
  assert.equal(clears.length, 1);
  assert.deepEqual(clears[0], ['clearRect', 92, 112, 216, 176]);
});

test('renderTokensLayer skips unchanged token DOM updates on repeat render', () => {
  const createdNodes = [];
  const makeNode = () => {
    let htmlWriteCount = 0;
    let widthWriteCount = 0;
    const classes = new Set();
    const child = () => ({
      style: {},
      dataset: {},
      classList: { toggle() {}, add() {}, remove() {} },
      textContent: ''
    });
    const hpFill = child();
    const nameBox = child();
    const avatarBox = child();
    const pieceBox = child();
    const condRow = child();
    const styleObj = {
      setProperty() {},
      removeProperty() {},
      set width(v) { widthWriteCount += 1; this._w = v; },
      get width() { return this._w || ''; }
    };
    const node = {
      dataset: {},
      style: styleObj,
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        toggle(c, f) { if (f) classes.add(c); else classes.delete(c); }
      },
      addEventListener() {},
      prepend() {},
      appendChild() {},
      remove() {},
      set innerHTML(v) { htmlWriteCount += 1; this._html = v; },
      get innerHTML() { return this._html || ''; },
      querySelector(sel) {
        if (sel === '.vtt-token-piece') return pieceBox;
        if (sel === '.vtt-token-conds') return condRow;
        if (sel === '.vtt-token-aura') return null;
        if (sel === '.vtt-token-light') return null;
        if (sel === '.vtt-token-avatar') return avatarBox;
        if (sel === '.vtt-token-name') return nameBox;
        if (sel === '.vtt-token-hp-fill') return hpFill;
        return null;
      },
      _stats: () => ({ htmlWriteCount, widthWriteCount })
    };
    createdNodes.push(node);
    return node;
  };

  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement() { return makeNode(); }
  };
  try {
    const tokensLayer = {
      querySelectorAll() { return createdNodes; },
      appendChild() {}
    };
    const view = Object.assign({}, TokenLayerViewMethods, {
      els: { tokensLayer },
      escapeHtml: (s) => String(s),
      renderStatusSymbolSvg: () => '',
      applyTokenPhysicsToElement() {},
      applyTokenDualShadows() {}
    });
    const state = createInitialState();
    state.tokens = [{ id: 't1', name: 'Hero', x: 200, y: 200, size: 1, hp: 10, maxHp: 10, color: '#8b5cf6', isAlly: true }];

    view.renderTokensLayer(state);
    assert.equal(createdNodes.length, 1);
    const afterFirst = createdNodes[0]._stats().widthWriteCount;
    assert.equal(afterFirst, 1);

    view.renderTokensLayer(state);
    assert.equal(createdNodes[0]._stats().widthWriteCount, 1, 'Unchanged token must skip style writes');

    state.tokens[0].x = 280;
    view.renderTokensLayer(state);
    assert.equal(createdNodes[0]._stats().widthWriteCount, 2, 'Moved token must update');
  } finally {
    globalThis.document = prevDoc;
  }
});

const { CanvasPinsAndDoorsViewMethods } = await import('../js/ui/canvasPinsAndDoorsView.js?v=20261128a1');

test('renderVectorOverlay renders crisp SVG door icons with anti-spoiler filtering and wall blueprints', () => {
  const overlaySvg = { innerHTML: '' };
  const view = Object.assign({}, CanvasPinsAndDoorsViewMethods, BoardOverlayViewMethods, {
    els: { overlayVectorSvg: overlaySvg },
    hoverWorldPos: { x: 0, y: 0 },
    isPointExplored() { return false; }
  });

  const state = createInitialState();
  state.role = 'gm';
  state.tool = 'wall';
  state.stageLayer = 'walls';
  state.dynamicLighting = false;
  state.walls = [
    { id: 'w1', x1: 100, y1: 100, x2: 300, y2: 100, kind: 'wall' },
    { id: 'd1', x1: 300, y1: 100, x2: 380, y2: 100, kind: 'door', open: false },
    { id: 'd2', x1: 380, y1: 100, x2: 460, y2: 100, kind: 'wall', door: 'secret', open: false }
  ];

  view.renderVectorOverlay(state);
  assert.match(overlaySvg.innerHTML, /<line[^>]*x1="100"[^>]*y1="100"[^>]*x2="300"[^>]*y2="100"/);
  assert.match(overlaySvg.innerHTML, /data-door-icon="d1"/);
  assert.match(overlaySvg.innerHTML, /data-door-icon="d2"/);

  state.role = 'player';
  state.tool = 'select';
  view.renderVectorOverlay(state);
  assert.doesNotMatch(overlaySvg.innerHTML, /x1="100"[^>]*y1="100"[^>]*x2="300"/);
  assert.match(overlaySvg.innerHTML, /data-door-icon="d1"/);
  assert.doesNotMatch(overlaySvg.innerHTML, /data-door-icon="d2"/);
});

test('drawFogCanvas does not rasterize door icons or wall blueprints onto 1200x800 fogCanvas', () => {
  let doorIconDrawCalls = 0;
  withMockDocument(() => {
    const fogCanvas = createMockCanvas(1200, 800);
    const view = Object.assign({}, CanvasViewMethods, CanvasLightingViewMethods, {
      els: { fogCanvas, customMapImg: null },
      getActiveMapBounds() { return { x: 0, y: 0, width: 2400, height: 1600 }; },
      drawMinimalistDoorIcon() { doorIconDrawCalls += 1; },
      isPointExplored() { return false; },
      renderVectorOverlay() {}
    });

    const state = createInitialState();
    state.role = 'gm';
    state.tool = 'wall';
    state.dynamicLighting = false;
    state.walls = [
      { id: 'd1', x1: 100, y1: 100, x2: 180, y2: 100, kind: 'door', open: false }
    ];

    view.drawFogCanvas(state, 1000);
    assert.equal(doorIconDrawCalls, 0, 'drawFogCanvas must not draw door icons onto low-res fogCanvas');
    assert.equal(fogCanvas._ctx.calls.filter((c) => c[0] === 'stroke').length, 0, 'drawFogCanvas must not stroke wall blueprints');
  });
});

const { resolveGraphicsProfile } = await import('../js/utils/graphicsProfileModel.js?v=20261128a1');
const { Dice3DEngine } = await import('../js/services/dice3dEngine.js?v=20261128a1');

test('resolveGraphicsProfile and Dice3DEngine apply 30fps cap in low tier and BoardOverlayView reads getGraphicsProfile', () => {
  const low = resolveGraphicsProfile('low');
  const balanced = resolveGraphicsProfile('balanced');
  const high = resolveGraphicsProfile('high');

  assert.equal(low.diceMinFrameMs, 33);
  assert.equal(balanced.diceMinFrameMs, 0);
  assert.equal(high.diceMinFrameMs, 0);

  Dice3DEngine.setGraphicsProfile(low);
  assert.equal(Dice3DEngine.minFrameMs, 33);
  Dice3DEngine.setGraphicsProfile(high);
  assert.equal(Dice3DEngine.minFrameMs, 0);

  const overlaySrc = fs.readFileSync(path.resolve('js/ui/boardOverlayView.js'), 'utf8');
  assert.doesNotMatch(overlaySrc, /getEffectiveGraphicsProfile/);
  assert.match(overlaySrc, /getGraphicsProfile\?\.\(\)\.tier/);
});

test('revision fixes: token drag release clears is-dragging, dirty-rect clips static zones, and canvasView has no orphaned imports', () => {
  const canvasSrc = fs.readFileSync(path.resolve('js/ui/canvasView.js'), 'utf8');
  assert.doesNotMatch(canvasSrc, /\bisDoorVisibleToSeat\b/);
  assert.doesNotMatch(canvasSrc, /\bnormalizeWallKind\b/);

  // Dirty-rect clip check on overlapping static + animated zones
  const zoneCanvas = createMockCanvas(2400, 1600);
  let clipCalls = 0;
  zoneCanvas._ctx.clip = () => { clipCalls += 1; };
  const zoneView = Object.assign({}, CanvasViewMethods, BoardOverlayViewMethods, {
    els: { zoneCanvas, viewport: null },
    drawZoneFxClipped() {},
    syncZoneFxLoop() {}
  });
  const zState = createInitialState();
  zState.role = 'gm';
  zState.mapZones = [
    { id: 'z-static', sceneKey: 'empty', shape: 'rect', x: 50, y: 50, w: 300, h: 300, tone: 'slate', fx: 'perimeter' },
    { id: 'z-anim', sceneKey: 'empty', shape: 'rect', x: 100, y: 120, w: 120, h: 120, tone: 'arcane', fx: 'sparks' }
  ];
  zoneView.drawZoneCanvas(zState, { force: true, fromLoop: false });
  clipCalls = 0;
  zoneView.drawZoneCanvas(zState, { nowMs: 1000, force: true, fromLoop: true, precomputedZones: zState.mapZones });
  assert.ok(clipCalls >= 1, 'Dirty-rect loop must clip to dirtyRects so overlapping static strokes do not stack');

  // Token drag release on same coordinates must clear is-dragging
  const createdNodes = [];
  const makeNode = () => {
    const classes = new Set();
    const child = () => ({ style: {}, dataset: {}, classList: { toggle() {}, add() {}, remove() {} }, textContent: '' });
    const node = {
      dataset: {},
      style: { setProperty() {}, removeProperty() {} },
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        toggle(c, f) { if (f) classes.add(c); else classes.delete(c); },
        contains(c) { return classes.has(c); }
      },
      addEventListener() {},
      prepend() {},
      appendChild() {},
      remove() {},
      innerHTML: '',
      querySelector(sel) {
        if (sel === '.vtt-token-piece' || sel === '.vtt-token-conds' || sel === '.vtt-token-avatar' || sel === '.vtt-token-name' || sel === '.vtt-token-hp-fill') {
          return child();
        }
        return null;
      }
    };
    createdNodes.push(node);
    return node;
  };
  const prevDoc = globalThis.document;
  globalThis.document = { createElement() { return makeNode(); } };
  try {
    const tokView = Object.assign({}, TokenLayerViewMethods, {
      els: { tokensLayer: { querySelectorAll() { return createdNodes; }, appendChild() {} } },
      escapeHtml: (s) => String(s),
      renderStatusSymbolSvg: () => '',
      applyTokenPhysicsToElement() {},
      applyTokenDualShadows() {}
    });
    const tState = createInitialState();
    tState.tokens = [{ id: 't1', name: 'Hero', x: 200, y: 200, size: 1, hp: 10, maxHp: 10, color: '#8b5cf6', isAlly: true }];
    tokView.draggingTokenId = 't1';
    tokView.renderTokensLayer(tState);
    assert.equal(createdNodes[0].classList.contains('is-dragging'), true);

    tokView.draggingTokenId = null;
    tokView.renderTokensLayer(tState);
    assert.equal(createdNodes[0].classList.contains('is-dragging'), false, 'Releasing token on same cell must clear is-dragging');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Dice3DEngine uses Texture Atlas (2 materials), cached BufferGeometry, and prewarmStyle', () => {
  assert.deepEqual(Dice3DEngine.computeAtlasGrid(20), { cols: 5, rows: 4 });
  assert.deepEqual(Dice3DEngine.computeAtlasGrid(6), { cols: 3, rows: 2 });
  assert.deepEqual(Dice3DEngine.computeAtlasGrid(12), { cols: 4, rows: 3 });
  assert.deepEqual(Dice3DEngine.computeAtlasGrid(4), { cols: 2, rows: 2 });

  const prevThree = globalThis.window.THREE;
  const prevDoc = globalThis.document;
  let disposedGeomCount = 0;

  class MockVec3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    clone() { return new MockVec3(this.x, this.y, this.z); }
    subVectors(a, b) { this.x = a.x - b.x; this.y = a.y - b.y; this.z = a.z - b.z; return this; }
    addVectors(a, b) { this.x = a.x + b.x; this.y = a.y + b.y; this.z = a.z + b.z; return this; }
    crossVectors(a, b) {
      this.x = a.y * b.z - a.z * b.y;
      this.y = a.z * b.x - a.x * b.z;
      this.z = a.x * b.y - a.y * b.x;
      return this;
    }
    multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
    normalize() {
      const len = Math.hypot(this.x, this.y, this.z) || 1;
      this.x /= len; this.y /= len; this.z /= len;
      return this;
    }
    dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
    length() { return Math.hypot(this.x, this.y, this.z); }
    sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
    add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    cross(v) { return this.crossVectors(this, v); }
    divideScalar(s) { return this.multiplyScalar(1 / (s || 1)); }
    addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
    fromBufferAttribute(attr, idx) {
      this.x = attr.array[idx * 3] || 0;
      this.y = attr.array[idx * 3 + 1] || 0;
      this.z = attr.array[idx * 3 + 2] || 0;
      return this;
    }
    distanceToSquared(v) {
      const dx = this.x - v.x; const dy = this.y - v.y; const dz = this.z - v.z;
      return dx * dx + dy * dy + dz * dz;
    }
  }

  globalThis.window.THREE = {
    Vector3: MockVec3,
    Color: class { constructor(c) { this.c = c; } },
    Matrix4: class { makeBasis() { return this; } transpose() { return this; } },
    Quaternion: class { setFromRotationMatrix() { return this; } },
    BufferAttribute: class { constructor(arr, size) { this.array = arr; this.itemSize = size; } },
    BufferGeometry: class {
      constructor() { this.attrs = {}; this.groups = []; this.userData = {}; }
      setAttribute(k, v) { this.attrs[k] = v; }
      addGroup(s, c, m) { this.groups.push({ start: s, count: c, materialIndex: m }); }
      computeVertexNormals() {}
      dispose() { disposedGeomCount += 1; }
    },
    CanvasTexture: class { constructor(cv) { this.image = cv; } },
    MeshStandardMaterial: class { constructor(opts) { Object.assign(this, opts); } dispose() {} },
    Mesh: class { constructor(geometry, material) { this.geometry = geometry; this.material = material; } },
    IcosahedronGeometry: class {
      constructor() {
        const pos = new Float32Array(20 * 3 * 3);
        for (let f = 0; f < 20; f++) {
          const b = f * 9;
          pos[b] = 0; pos[b + 1] = 1; pos[b + 2] = 0;
          pos[b + 3] = 1; pos[b + 4] = 0; pos[b + 5] = 0;
          pos[b + 6] = 0; pos[b + 7] = 0; pos[b + 8] = 1;
        }
        this.attributes = { position: { array: pos, count: 60 } };
      }
      getAttribute(k) { return this.attributes[k]; }
      clearGroups() {}
      toNonIndexed() { return this; }
      dispose() {}
    },
    BoxGeometry: class {
      constructor() {
        const pos = new Float32Array(6 * 2 * 3 * 3);
        for (let f = 0; f < 12; f++) {
          const b = f * 9;
          pos[b] = 0; pos[b + 1] = 1; pos[b + 2] = 0;
          pos[b + 3] = 1; pos[b + 4] = 0; pos[b + 5] = 0;
          pos[b + 6] = 0; pos[b + 7] = 0; pos[b + 8] = 1;
        }
        this.attributes = { position: { array: pos, count: 36 } };
      }
      getAttribute(k) { return this.attributes[k]; }
      clearGroups() {}
      toNonIndexed() { return this; }
      dispose() {}
    }
  };
  globalThis.document = {
    createElement() {
      const ctx = createMockCtx();
      ctx.measureText = () => ({ width: 12, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 2, actualBoundingBoxLeft: 6, actualBoundingBoxRight: 6 });
      ctx.strokeText = () => {};
      ctx.fillText = () => {};
      return { width: 128, height: 128, getContext: () => ctx };
    }
  };

  try {
    Dice3DEngine.textureCache.clear();
    Dice3DEngine.atlasCache?.clear?.();
    Dice3DEngine.geometryCache?.clear?.();

    const style = { bodyColor: '#8b5cf6', numberColor: '#ffffff', bevelColor: '#0f172a', bevelSize: 1 };
    const built = Dice3DEngine.buildNumberedDie(20, style, 19, null, true);

    assert.equal(Array.isArray(built.mesh.material), true);
    assert.equal(built.mesh.material.length, 2, 'd20 must use only 2 materials (target + atlas shared others) instead of 20');
    assert.equal(built.otherMaterials.length, 1);
    assert.equal(built.mesh.geometry.userData.cached, true);
    assert.equal(built.targetMaterial.map, built.otherMaterials[0].map, 'Both materials must share the same face atlas texture');
    assert.equal(built.targetMaterial.emissiveMap, built.targetMaterial.map);

    const group = { traverse(fn) { fn(built.mesh); } };
    Dice3DEngine.disposeObjectTree({ remove() {} }, group);
    assert.equal(disposedGeomCount, 0, 'disposeObjectTree must NOT dispose cached die BufferGeometry');

    Dice3DEngine.prewarmStyle(style);
    assert.ok(Dice3DEngine.atlasCache.size >= 2);
    const firstKey = [...Dice3DEngine.atlasCache.keys()][0];
    Dice3DEngine.buildNumberedDie(20, style, 19, null, true);
    const keysAfterHit = [...Dice3DEngine.atlasCache.keys()];
    assert.equal(keysAfterHit[keysAfterHit.length - 1], firstKey, 'atlasCache hit must refresh LRU order');

    const prevScene = Dice3DEngine.scene;
    const prevRenderer = Dice3DEngine.renderer;
    const prevCamera = Dice3DEngine.camera;
    const sceneChildren = new Set();
    let compiledWithMesh = false;
    Dice3DEngine.scene = { add(m) { sceneChildren.add(m); }, remove(m) { sceneChildren.delete(m); } };
    Dice3DEngine.camera = {};
    Dice3DEngine.renderer = { compile() { compiledWithMesh = sceneChildren.size > 0; } };
    Dice3DEngine.prewarmStyle(style);
    assert.equal(compiledWithMesh, true, 'prewarmStyle must add mesh to scene before renderer.compile');
    assert.equal(sceneChildren.size, 0, 'prewarmStyle must remove temporary mesh after compile');
    Dice3DEngine.scene = prevScene;
    Dice3DEngine.renderer = prevRenderer;
    Dice3DEngine.camera = prevCamera;
  } finally {
    globalThis.window.THREE = prevThree;
    globalThis.document = prevDoc;
  }
});
