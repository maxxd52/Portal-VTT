import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' },
  innerWidth: 1280,
  innerHeight: 720
};
globalThis.document = globalThis.document || { activeElement: null };

const { createInitialState } = await import('../js/core/model.js?v=20261130a2');
const { Service } = await import('../js/core/service.js?v=20261130a2');
const { View } = await import('../js/core/view.js?v=20261130a2');
const { MAP_ZONE_FX, normalizeMapZone } = await import('../js/utils/mapZoneModel.js?v=20261130a2');
const { buildMapZoneMenuSpec } = await import('../js/utils/contextMenuModel.js?v=20261130a2');
const { resolveZoneFxFrameBudget, drawZoneFxInBounds } = await import('../js/utils/zoneFxEngine.js?v=20261130a2');

function makeMockCtx() {
  const calls = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    clearRect: (...a) => calls.push(['clearRect', ...a]),
    save: () => calls.push(['save']),
    restore: () => calls.push(['restore']),
    beginPath: () => calls.push(['beginPath']),
    moveTo: (...a) => calls.push(['moveTo', ...a]),
    lineTo: (...a) => calls.push(['lineTo', ...a]),
    arc: (...a) => calls.push(['arc', ...a]),
    rect: (...a) => calls.push(['rect', ...a]),
    roundRect: (...a) => calls.push(['roundRect', ...a]),
    closePath: () => calls.push(['closePath']),
    fill: () => calls.push(['fill']),
    stroke: () => calls.push(['stroke']),
    fillRect: (...a) => calls.push(['fillRect', ...a]),
    setLineDash: (d) => calls.push(['setLineDash', d]),
    clip: () => calls.push(['clip'])
  };
  return { ctx, calls };
}

test('S3-RED: buildMapZoneMenuSpec builds compact header, hidden toggle, duplicate, and danger delete', () => {
  const visibleZone = normalizeMapZone({ id: 'z1', hidden: false, fx: 'flow', tone: 'cyan' });
  const spec1 = buildMapZoneMenuSpec(visibleZone);
  assert.equal(spec1.header.title, 'Zona de escenario');
  assert.equal(spec1.header.subtitle, 'Fluido');
  const ids1 = spec1.sections.flat().map((i) => i.id);
  assert.deepEqual(ids1, ['toggle-hidden', 'duplicate-zone', 'delete-zone']);
  assert.equal(spec1.sections.flat().find((i) => i.id === 'delete-zone')?.danger, true);

  const hiddenZone = normalizeMapZone({ id: 'z2', hidden: true, fx: 'sparks', tone: 'amber' });
  const spec2 = buildMapZoneMenuSpec(hiddenZone);
  assert.match(spec2.header.subtitle, /Brasas/);
  assert.match(spec2.header.subtitle, /Solo DJ/);
  assert.equal(spec2.sections.flat().find((i) => i.id === 'toggle-hidden')?.label, 'Mostrar a jugadores');
});

test('S4-RED: resolveZoneFxFrameBudget scales FPS & density across graphics tiers', () => {
  const high = resolveZoneFxFrameBudget('high');
  const bal = resolveZoneFxFrameBudget('balanced');
  const low = resolveZoneFxFrameBudget('low');
  assert.ok(high.minFrameMs < bal.minFrameMs && bal.minFrameMs < low.minFrameMs);
  assert.ok(high.densityScale > bal.densityScale && bal.densityScale > low.densityScale);
});

test('S4-RED: drawZoneFxInBounds draws deterministic 2D FX for all behaviors without NaN and skips perimeter', () => {
  for (const fx of MAP_ZONE_FX.filter((f) => f !== 'perimeter')) {
    const { ctx, calls } = makeMockCtx();
    const zone = normalizeMapZone({ id: `z-${fx}`, x: 100, y: 120, w: 220, h: 160, fx, tone: 'amber' });
    drawZoneFxInBounds(ctx, zone, 1250, { densityScale: 0.7 });
    assert.ok(calls.length > 0, `${fx} should emit draw calls`);
    for (const c of calls) {
      for (const arg of c.slice(1)) {
        if (typeof arg === 'number') {
          assert.equal(Number.isFinite(arg), true, `${fx} emitted non-finite arg in ${c[0]}`);
        }
      }
    }
  }

  const { ctx: perimCtx, calls: perimCalls } = makeMockCtx();
  drawZoneFxInBounds(perimCtx, normalizeMapZone({ id: 'z-perim', x: 50, y: 50, w: 120, h: 120, fx: 'perimeter' }), 1250);
  assert.equal(perimCalls.length, 0);
});

test('S4-RED: View.drawZoneCanvas clips animated zones and hides border in normal play', () => {
  const { ctx, calls } = makeMockCtx();
  View.els = { zoneCanvas: { width: 2400, height: 1600, getContext: () => ctx } };
  View._lastZoneRenderSig = '';

  const state = createInitialState();
  state.role = 'gm';
  state.tool = 'select';
  state.mapId = 'bastion';
  state.activeMapKey = 'bastion';
  state.mapZones = [
    normalizeMapZone({ id: 'z-flow', x: 100, y: 100, w: 200, h: 150, fx: 'flow', tone: 'slate' }, 'bastion')
  ];

  View.drawZoneCanvas(state, { nowMs: 1000, force: true });
  assert.equal(calls.some((c) => c[0] === 'clip'), true);
  assert.equal(calls.some((c) => c[0] === 'setLineDash'), false);
  // Neutral Cristal + flow should NOT paint a solid color wash over underlying textures
  assert.equal(calls.some((c) => c[0] === 'fillRect'), false);
});

test('S4-RED: syncZoneFxLoop schedules exactly one RAF per tick without exponential doubling', () => {
  const { ctx } = makeMockCtx();
  View.els = { zoneCanvas: { width: 2400, height: 1600, getContext: () => ctx } };
  View._lastZoneRenderSig = '';
  View._zoneFxRafId = 0;

  const state = createInitialState();
  state.role = 'gm';
  state.mapId = 'bastion';
  state.activeMapKey = 'bastion';
  state.mapZones = [
    normalizeMapZone({ id: 'z-flow', x: 100, y: 100, w: 200, h: 150, fx: 'flow' }, 'bastion')
  ];
  Service.state = state;

  const origRaf = globalThis.requestAnimationFrame;
  const origCancel = globalThis.cancelAnimationFrame;
  let nextId = 1;
  let queued = [];
  globalThis.requestAnimationFrame = (cb) => {
    const id = nextId++;
    queued.push({ id, cb });
    return id;
  };
  globalThis.cancelAnimationFrame = () => {};

  try {
    View.drawZoneCanvas(state);
    assert.equal(queued.length, 1);

    const first = queued.shift();
    first.cb(100);
    assert.equal(queued.length, 1, 'Tick 1 must schedule exactly 1 next RAF');

    const second = queued.shift();
    second.cb(200);
    assert.equal(queued.length, 1, 'Tick 2 must schedule exactly 1 next RAF');
  } finally {
    View._zoneFxRafId = 0;
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancel;
  }
});

test('S4-RED: bubbles distributes uniformly across all quadrants of a tall zone', () => {
  const { ctx, calls } = makeMockCtx();
  const zone = normalizeMapZone({ id: 'z-tall-bub', x: 100, y: 100, w: 300, h: 600, fx: 'bubbles', tone: 'rose' });

  for (const ms of [0, 600, 1200, 1800]) {
    drawZoneFxInBounds(ctx, zone, ms, { densityScale: 1 });
  }

  const pts = calls.filter((c) => c[0] === 'arc').map((c) => ({ x: c[1], y: c[2] }));
  assert.ok(pts.length >= 8, 'Expected multiple bubble/pop draw calls');
  assert.equal(pts.some((p) => p.x < 250 && p.y < 400), true, 'Top-left quadrant should have bubbles');
  assert.equal(pts.some((p) => p.x >= 250 && p.y < 400), true, 'Top-right quadrant should have bubbles');
  assert.equal(pts.some((p) => p.x < 250 && p.y >= 400), true, 'Bottom-left quadrant should have bubbles');
  assert.equal(pts.some((p) => p.x >= 250 && p.y >= 400), true, 'Bottom-right quadrant should have bubbles');
});

test('S4-RED: runes draws scattered glyphs across top and bottom halves without concentric dashed rings', () => {
  const { ctx, calls } = makeMockCtx();
  const zone = normalizeMapZone({ id: 'z-tall-runes', x: 100, y: 100, w: 240, h: 500, fx: 'runes', tone: 'amber' });

  for (const ms of [0, 900, 1800]) {
    drawZoneFxInBounds(ctx, zone, ms, { densityScale: 1 });
  }

  assert.equal(calls.some((c) => c[0] === 'setLineDash'), false, 'Should not draw concentric dashed rings');
  const ys = calls.filter((c) => c[0] === 'moveTo' || c[0] === 'arc').map((c) => c[2]);
  assert.equal(ys.some((y) => y < 350), true, 'Top half should contain runes/motes');
  assert.equal(ys.some((y) => y >= 350), true, 'Bottom half should contain runes/motes');
});

test('S4-RED: flow draws flowing wave streaks across wide zones with zero circular arc calls and zero neutral wash', () => {
  const { ctx, calls } = makeMockCtx();
  const zone = normalizeMapZone({ id: 'z-wide-flow', x: 100, y: 100, w: 500, h: 180, fx: 'flow', tone: 'slate' });
  for (const ms of [0, 700, 1400, 2100]) {
    drawZoneFxInBounds(ctx, zone, ms, { densityScale: 1 });
  }

  assert.equal(calls.some((c) => c[0] === 'fillRect'), false, 'Neutral Cristal flow should not paint a wash');
  assert.equal(calls.some((c) => c[0] === 'arc'), false, 'Flow should use flowing wave streaks without circular arcs');
  const xs = calls.filter((c) => c[0] === 'moveTo').map((c) => c[1]);
  assert.equal(xs.some((x) => x < 350), true, 'Left half should have flow streaks');
  assert.equal(xs.some((x) => x >= 350), true, 'Right half should have flow streaks');
});

test('S4-RED: non-loop drawZoneCanvas never resets animated zone FX clock back to 0', () => {
  const { ctx } = makeMockCtx();
  View.els = { zoneCanvas: { width: 2400, height: 1600, getContext: () => ctx } };
  View._lastZoneRenderSig = '';
  View._lastZoneFxNowMs = 0;
  View._zoneFxRafId = 99;

  const state = createInitialState();
  state.role = 'gm';
  state.mapId = 'bastion';
  state.activeMapKey = 'bastion';
  state.mapZones = [
    normalizeMapZone({ id: 'z-flow', x: 100, y: 100, w: 200, h: 150, fx: 'flow', tone: 'slate' }, 'bastion')
  ];

  const seenNowMs = [];
  const origClipped = View.drawZoneFxClipped;
  View.drawZoneFxClipped = (_c, _z, nowMs) => {
    seenNowMs.push(nowMs);
  };

  try {
    View.drawZoneCanvas(state, { nowMs: 12500, force: true, fromLoop: true });
    // Simulate token drop/render calling drawZoneCanvas(state) without nowMs
    View.drawZoneCanvas(state);
    // Simulate signature change (e.g., token hover) calling drawZoneCanvas(state) without nowMs
    View.hoveredMapZoneId = 'other';
    View.drawZoneCanvas(state);

    assert.ok(seenNowMs.length >= 1);
    assert.equal(seenNowMs[0], 12500);
    for (const ms of seenNowMs) {
      assert.ok(ms >= 12500, `Expected monotonic nowMs >= 12500, got ${ms}`);
    }
  } finally {
    View.drawZoneFxClipped = origClipped;
    View._zoneFxRafId = 0;
    View.hoveredMapZoneId = null;
  }
});

test('S4-RED: drawZoneFxInBounds hoists ctx.save/restore outside particle loops', () => {
  for (const fx of ['bubbles', 'mist', 'runes', 'sparks']) {
    const { ctx, calls } = makeMockCtx();
    const zone = normalizeMapZone({ id: `z-opt-${fx}`, x: 50, y: 50, w: 500, h: 500, fx, tone: 'amber' });
    drawZoneFxInBounds(ctx, zone, 1500, { densityScale: 1 });
    const saveCount = calls.filter((c) => c[0] === 'save').length;
    assert.ok(saveCount <= 8, `${fx} should hoist save/restore (got ${saveCount} saves)`);
  }
});

test('S4-RED: View.drawZoneCanvas culls zones outside the visible camera viewport', () => {
  const { ctx, calls } = makeMockCtx();
  View.els = {
    zoneCanvas: { width: 2400, height: 1600, getContext: () => ctx },
    viewport: { clientWidth: 800, clientHeight: 600 }
  };
  View._lastZoneRenderSig = '';

  const state = createInitialState();
  state.role = 'gm';
  state.tool = 'select';
  state.mapId = 'bastion';
  state.activeMapKey = 'bastion';
  state.camera = { x: 0, y: 0, zoom: 1 };
  state.mapZones = [
    normalizeMapZone({ id: 'z-in', x: 100, y: 100, w: 150, h: 150, fx: 'perimeter' }, 'bastion'),
    normalizeMapZone({ id: 'z-out', x: 1800, y: 1200, w: 150, h: 150, fx: 'perimeter' }, 'bastion')
  ];

  View.drawZoneCanvas(state, { force: true });
  const rectCount = calls.filter((c) => c[0] === 'roundRect' || c[0] === 'rect').length;
  assert.equal(rectCount, 1, 'Off-screen zone should be culled');
});
