import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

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

const { createInitialState } = await import('../js/core/model.js?v=20261220a1');
const { Service } = await import('../js/core/service.js?v=20261220a1');
const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261220a1');

function resetState(role = 'gm', isHostGm = role === 'gm') {
  Service.cancelAllTokenGlides();
  Service.listeners = [];
  Service.state = createInitialState();
  Service.state.role = role;
  Service.state.isHostGm = isHostGm;
  return Service.state;
}

const {
  normalizeMapZone,
  buildTacticalTemplateZoneSpec,
  canEditMapZone,
  groupTacticalTemplatesByOwner,
  getZoneVirtualWallSegments,
  getZoneVirtualLight
} = await import('../js/utils/mapZoneModel.js?v=20261220a1');

test('S1: normalizeMapZone preserves backward compatibility and defaults tactical/vision fields', () => {
  const legacy = normalizeMapZone({ id: 'z1', x: 100, y: 120, w: 200, h: 150, tone: 'amber', fx: 'sparks' }, 'bastion');
  assert.equal(legacy.category, 'scenery');
  assert.equal(legacy.ownerSeatId, '');
  assert.equal(legacy.ownerLabel, '');
  assert.equal(legacy.templateShape, '');
  assert.equal(legacy.borderWall, 'none');
  assert.equal(legacy.emitLight, false);
  assert.equal(legacy.lightRadiusMeters, 9);

  const migrated = normalizeMapZone({ id: 'z2', x: 0, y: 0, w: 80, h: 80, vision: 'block_sight' });
  assert.equal(migrated.borderWall, 'wall');
});

test('S1: buildTacticalTemplateZoneSpec builds circle, cone, cube, line and rejects <12px drag', () => {
  assert.equal(buildTacticalTemplateZoneSpec({ shape: 'circle', x1: 100, y1: 100, x2: 105, y2: 105 }), null);

  const circle = buildTacticalTemplateZoneSpec({
    shape: 'circle',
    x1: 500,
    y1: 500,
    x2: 660,
    y2: 500,
    tone: 'amber',
    fx: 'sparks',
    ownerSeatId: 'inv-1',
    ownerLabel: 'Ana'
  });
  assert.equal(circle.category, 'template');
  assert.equal(circle.templateShape, 'circle');
  assert.equal(circle.shape, 'poly');
  assert.equal(circle.points.length, 24);
  assert.equal(circle.ownerSeatId, 'inv-1');
  assert.equal(circle.ownerLabel, 'Ana');

  const cone = buildTacticalTemplateZoneSpec({ shape: 'cone', x1: 300, y1: 300, x2: 500, y2: 300 });
  assert.equal(cone.templateShape, 'cone');
  assert.equal(cone.shape, 'poly');
  assert.ok(cone.points.length >= 6);

  const cube = buildTacticalTemplateZoneSpec({ shape: 'cube', x1: 400, y1: 400, x2: 280, y2: 320, cellSize: 80 });
  assert.equal(cube.templateShape, 'cube');
  assert.equal(cube.shape, 'rect');
  assert.equal(cube.w, 120);
  assert.equal(cube.h, 120);
  assert.equal(cube.x, 280);
  assert.equal(cube.y, 280);

  const line = buildTacticalTemplateZoneSpec({ shape: 'line', x1: 100, y1: 200, x2: 400, y2: 200, cellSize: 80 });
  assert.equal(line.templateShape, 'line');
  assert.equal(line.shape, 'poly');
  assert.equal(line.points.length, 4);
});

test('S1: canEditMapZone enforces host vs owner vs scenery permissions', () => {
  const scenery = normalizeMapZone({ id: 's1', x: 10, y: 10, w: 100, h: 100 });
  const tplAna = normalizeMapZone({ id: 't1', category: 'template', ownerSeatId: 'inv-1', ownerLabel: 'Ana', x: 10, y: 10, w: 100, h: 100 });

  assert.equal(canEditMapZone(scenery, { isHost: true, seatId: '' }), true);
  assert.equal(canEditMapZone(scenery, { isHost: false, seatId: 'inv-1' }), false);
  assert.equal(canEditMapZone(tplAna, { isHost: true, seatId: '' }), true);
  assert.equal(canEditMapZone(tplAna, { isHost: false, seatId: 'inv-1' }), true);
  assert.equal(canEditMapZone(tplAna, { isHost: false, seatId: 'inv-2' }), false);
});

test('S1: groupTacticalTemplatesByOwner groups only template zones by ownerSeatId', () => {
  const zones = [
    normalizeMapZone({ id: 's1', category: 'scenery', x: 0, y: 0, w: 80, h: 80 }),
    normalizeMapZone({ id: 't1', category: 'template', ownerSeatId: 'inv-1', ownerLabel: 'Ana', x: 0, y: 0, w: 80, h: 80 }),
    normalizeMapZone({ id: 't2', category: 'template', ownerSeatId: 'inv-1', ownerLabel: 'Ana', x: 80, y: 0, w: 80, h: 80 }),
    normalizeMapZone({ id: 't3', category: 'template', ownerSeatId: '', ownerLabel: 'DJ', x: 160, y: 0, w: 80, h: 80 })
  ];
  const groups = groupTacticalTemplatesByOwner(zones);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.find((g) => g.ownerSeatId === 'inv-1'), { ownerSeatId: 'inv-1', ownerLabel: 'Ana', count: 2 });
  assert.deepEqual(groups.find((g) => g.ownerSeatId === ''), { ownerSeatId: '', ownerLabel: 'DJ', count: 1 });
});

test('S1: getZoneVirtualWallSegments and getZoneVirtualLight respect hidden, borderWall, and emitLight', () => {
  const zBlock = normalizeMapZone({ id: 'zb', x: 100, y: 100, w: 80, h: 80, borderWall: 'wall', emitLight: true, tone: 'amber', fx: 'sparks', lightRadiusMeters: 12 });
  const segs = getZoneVirtualWallSegments(zBlock);
  assert.equal(segs.length, 4);
  assert.equal(segs[0].kind, 'wall');
  assert.equal(segs[0].sourceZoneId, 'zb');

  const vLight = getZoneVirtualLight(zBlock);
  assert.ok(vLight);
  assert.equal(vLight.sourceZoneId, 'zb');
  assert.equal(vLight.radiusMeters, 12);
  assert.equal(vLight.tone, 'warm');
  assert.equal(vLight.animation, 'flame');

  const zHidden = normalizeMapZone({ ...zBlock, hidden: true });
  assert.deepEqual(getZoneVirtualWallSegments(zHidden), []);
  assert.equal(getZoneVirtualLight(zHidden), null);
});

test('S2: Service.pinTacticalTemplate and selective clearTacticalTemplates preserve scenery and other owners', () => {
  const state = resetState('gm', true);
  Service.addMapZone({ id: 'scenery-river', category: 'scenery', x: 50, y: 50, w: 200, h: 100 });
  const gmTpl = Service.pinTacticalTemplate({ shape: 'circle', x1: 400, y1: 400, x2: 520, y2: 400, tone: 'amber', fx: 'sparks' });
  assert.equal(gmTpl.category, 'template');
  assert.equal(gmTpl.ownerSeatId, '');

  // Simulate player templates on host
  Service.applyRemoteZoneTemplateOp({
    kind: 'ZONE_TEMPLATE_OP',
    op: 'add',
    seatId: 'inv-ana',
    ownerLabel: 'Ana',
    spec: { shape: 'rect', x: 600, y: 200, w: 120, h: 120, templateShape: 'cube', vision: 'block_sight', category: 'scenery' }
  });
  Service.applyRemoteZoneTemplateOp({
    kind: 'ZONE_TEMPLATE_OP',
    op: 'add',
    seatId: 'inv-luis',
    ownerLabel: 'Luis',
    spec: { shape: 'rect', x: 800, y: 200, w: 120, h: 120, templateShape: 'cube' }
  });

  const anaTpl = state.mapZones.find((z) => z.ownerSeatId === 'inv-ana');
  assert.ok(anaTpl);
  // Anti-spoof: player cannot force borderWall: 'wall' or category: 'scenery'
  assert.equal(anaTpl.borderWall, 'none');
  assert.equal(anaTpl.category, 'template');

  // Clear only Ana's templates
  const removedAna = Service.clearTacticalTemplates({ ownerSeatId: 'inv-ana' });
  assert.equal(removedAna, 1);
  assert.equal(state.mapZones.some((z) => z.ownerSeatId === 'inv-ana'), false);
  assert.equal(state.mapZones.some((z) => z.ownerSeatId === 'inv-luis'), true);
  assert.equal(state.mapZones.some((z) => z.id === 'scenery-river'), true);

  // Clear all remaining templates (still preserves scenery)
  const removedAll = Service.clearTacticalTemplates();
  assert.equal(removedAll, 2);
  assert.equal(state.mapZones.length, 1);
  assert.equal(state.mapZones[0].id, 'scenery-river');
});

test('S2: applyRemoteZoneTemplateOp enforces ownership and player template cap', () => {
  const state = resetState('gm', true);
  Service.addMapZone({ id: 'gm-scenery', category: 'scenery', x: 20, y: 20, w: 100, h: 100 });

  for (let i = 0; i < 10; i++) {
    Service.applyRemoteZoneTemplateOp({
      kind: 'ZONE_TEMPLATE_OP',
      op: 'add',
      seatId: 'inv-1',
      ownerLabel: 'Ana',
      spec: { shape: 'rect', x: 100 + i * 20, y: 100, w: 80, h: 80, templateShape: 'cube' }
    });
  }
  assert.equal(state.mapZones.filter((z) => z.ownerSeatId === 'inv-1').length, 8);

  // Other player cannot delete Ana's template or GM scenery
  const anaId = state.mapZones.find((z) => z.ownerSeatId === 'inv-1').id;
  assert.equal(Service.applyRemoteZoneTemplateOp({ op: 'delete', zoneId: anaId, seatId: 'inv-2' }), false);
  assert.equal(Service.applyRemoteZoneTemplateOp({ op: 'delete', zoneId: 'gm-scenery', seatId: 'inv-1' }), false);
  assert.equal(Service.applyRemoteZoneTemplateOp({ op: 'delete', zoneId: anaId, seatId: 'inv-1' }), true);
  assert.equal(state.mapZones.some((z) => z.id === anaId), false);
});

test('S2: non-host player pinTacticalTemplate and clearTacticalTemplates emit ZONE_TEMPLATE_OP', () => {
  const sent = [];
  const origSend = RealtimeBridge.send;
  RealtimeBridge.send = (payload) => sent.push(payload);
  try {
    const state = resetState('player', false);
    state.activeInviteId = 'inv-p1';
    state.playerInvites = [{ id: 'inv-p1', label: 'Kael' }];

    const tpl = Service.pinTacticalTemplate({ shape: 'circle', x1: 300, y1: 300, x2: 420, y2: 300 });
    assert.ok(tpl);
    assert.equal(tpl.ownerSeatId, 'inv-p1');
    assert.equal(tpl.ownerLabel, 'Kael');
    assert.equal(sent.some((m) => m.kind === 'ZONE_TEMPLATE_OP' && m.op === 'add'), true);

    const cleared = Service.clearTacticalTemplates();
    assert.equal(cleared, 1);
    assert.equal(sent.some((m) => m.kind === 'ZONE_TEMPLATE_OP' && m.op === 'clear' && m.seatId === 'inv-p1'), true);
  } finally {
    RealtimeBridge.send = origSend;
  }
});

test('S3: cone ruler preview uses curved SVG arc path and pointerup supports Shift + one-shot disarm', () => {
  const overlaySrc = fs.readFileSync(new URL('../js/ui/boardOverlayView.js', import.meta.url), 'utf8');
  assert.match(overlaySrc, /<path d="M \$\{x1\},\$\{y1\} L \$\{ax\},\$\{ay\} A \$\{dist\},\$\{dist\} 0 0,1 \$\{bx\},\$\{by\} Z"/);
  assert.match(overlaySrc, /<rect x="\$\{rx\}" y="\$\{ry\}" width="\$\{side\}" height="\$\{side\}" rx="12" ry="12"/);
  assert.match(overlaySrc, /const isPinPreview = Boolean\(state\.rulerPinMode\);/);

  const boardSrc = fs.readFileSync(new URL('../js/ui/boardView.js', import.meta.url), 'utf8');
  assert.match(boardSrc, /wasArmed \|\| e\?\.shiftKey/);
  assert.match(boardSrc, /if \(wasArmed\) Service\.setRulerPinMode\(false\);/);

  const hudSrc = fs.readFileSync(new URL('../js/ui/hudOverlayView.js', import.meta.url), 'utf8');
  assert.match(hudSrc, /const showRuler = state\.tool === 'ruler';/);

  const inputSrc = fs.readFileSync(new URL('../js/ui/boardInputView.js', import.meta.url), 'utf8');
  assert.match(inputSrc, /if \(!this\.ctxTargetTokenId\) \{[\s\S]*canEditMapZone\(z, \{ isHost, seatId \}\)/);
});

test('S2-rev: applyRemoteZoneTemplateOp rejects spoofed seatId for bound peer and duplicateMapZone triggers redrawFog', () => {
  const state = resetState('gm', true);
  Service.peers = new Map([['peer-ana', { clientId: 'peer-ana', inviteId: 'inv-ana' }]]);
  const tplLuis = Service.applyRemoteZoneTemplateOp({
    kind: 'ZONE_TEMPLATE_OP',
    op: 'add',
    seatId: 'inv-luis',
    ownerLabel: 'Luis',
    spec: { shape: 'rect', x: 100, y: 100, w: 80, h: 80, templateShape: 'cube' }
  });
  assert.equal(tplLuis, true);
  const luisId = state.mapZones[0].id;

  // Ana's clientId cannot spoof seatId='inv-luis' to delete Luis's template
  assert.equal(
    Service.applyRemoteZoneTemplateOp({ kind: 'ZONE_TEMPLATE_OP', op: 'delete', clientId: 'peer-ana', seatId: 'inv-luis', zoneId: luisId }),
    false
  );
  assert.equal(state.mapZones.length, 1);

  const litZone = Service.addMapZone({ id: 'z-lit', x: 200, y: 200, w: 100, h: 100, emitLight: true });
  const events = [];
  Service.subscribe((_st, opts) => events.push(opts));
  Service.duplicateMapZone(litZone.id);
  assert.equal(events.some((o) => o?.redrawFog === true && o?.redrawZones === true), true);
});
