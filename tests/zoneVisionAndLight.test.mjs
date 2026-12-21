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
const { Selector } = await import('../js/core/selector.js?v=20261220a1');
const { Service } = await import('../js/core/service.js?v=20261220a1');

function baseState() {
  const s = createInitialState();
  s.role = 'player';
  s.isHostGm = false;
  s.activeMapKey = 'bastion';
  s.mapId = 'bastion';
  s.dynamicLighting = true;
  s.sceneAmbientLight = 'day';
  s.walls = [];
  s.mapLights = [];
  s.mapZones = [];
  return s;
}

test('S4: borderWall="wall" blocks sight and player movement, while "terrain" allows passage and uses 2nd-hit sight', () => {
  const s = baseState();
  s.tokens = [
    { id: 'hero', name: 'Hero', isAlly: true, x: 200, y: 400, size: 1, visionMeters: 20 },
    { id: 'goblin', name: 'Goblin', isAlly: false, x: 800, y: 400, size: 1 }
  ];
  s.playerInvites = [{ id: 'inv-1', label: 'P1', tokenIds: ['hero'] }];
  s.activeInviteId = 'inv-1';
  s.mapZones = [
    { id: 'z-wall', sceneKey: 'bastion', shape: 'rect', x: 450, y: 200, w: 100, h: 400, borderWall: 'wall', hidden: false }
  ];

  // Solid wall border blocks sight across zone
  assert.equal(Selector.getVisibleTokensForSeat(s, 'inv-1').some((t) => t.id === 'goblin'), false);

  // Solid wall border blocks player token movement
  Service.state = s;
  Service.moveToken('hero', 600, 400, true);
  assert.ok(s.tokens[0].x < 450, 'Solid borderWall must block player movement');

  // Terrain (2nd-hit) allows player movement through zone
  s.tokens[0].x = 200;
  s.mapZones[0].borderWall = 'terrain';
  Service.moveToken('hero', 600, 400, true);
  assert.ok(s.tokens[0].x >= 550, 'Terrain borderWall must allow player movement');

  // Hidden zone does not block player sight
  s.mapZones[0].hidden = true;
  s.mapZones[0].borderWall = 'wall';
  assert.equal(Selector.getVisibleTokensForSeat(s, 'inv-1').some((t) => t.id === 'goblin'), true);
});

test('S4: Wall of Fire (borderWall="wall" + emitLight=true) radiates outward from perimeter and lights interior in darkness', () => {
  const s = baseState();
  s.sceneAmbientLight = 'darkness';
  s.tokens = [
    { id: 'hero', name: 'Hero', isAlly: true, x: 200, y: 400, size: 1, visionMeters: 30 },
    { id: 'goblin-out', name: 'GoblinOut', isAlly: false, x: 640, y: 400, size: 1 },
    { id: 'goblin-in', name: 'GoblinIn', isAlly: false, x: 480, y: 400, size: 1 }
  ];
  s.playerInvites = [{ id: 'inv-1', label: 'P1', tokenIds: ['hero'] }];
  s.activeInviteId = 'inv-1';
  s.mapZones = [
    {
      id: 'z-fire',
      sceneKey: 'bastion',
      shape: 'rect',
      x: 440,
      y: 260,
      w: 80,
      h: 280,
      tone: 'amber',
      fx: 'sparks',
      borderWall: 'wall',
      emitLight: true,
      lightRadiusMeters: 6,
      hidden: false
    }
  ];

  // Zero fake lightbulb pins emitted for lit zones
  assert.equal(Selector.getActiveMapLights(s).length, 0);

  // Single zone-area entry with zonePoly + edgeRadiusPx, radiating outward past own borderWall
  const lightPolys = Selector.getActiveLightPolygons(s);
  const firePolys = lightPolys.filter((lp) => lp.sourceZoneId === 'z-fire');
  assert.equal(firePolys.length, 1);
  assert.equal(firePolys[0].kind, 'zone-area');
  assert.ok(Array.isArray(firePolys[0].zonePoly) && firePolys[0].zonePoly.length === 4);
  assert.ok(firePolys[0].edgeRadiusPx > 0);
  assert.ok(
    Selector.isPointInPolygon({ x: 640, y: 400 }, firePolys[0].poly),
    'Zone-area clip polygon must radiate outward even when borderWall is wall'
  );

  s.mapZones[0].emitLight = false;
  assert.equal(Selector.getActiveLightPolygons(s).some((lp) => lp.sourceZoneId === 'z-fire'), false);
});

test('S4: contextMenuView exposes borderWall kinds and lightRadiusMeters stepper when emitLight is enabled', () => {
  const ctxSrc = fs.readFileSync(new URL('../js/ui/contextMenuView.js', import.meta.url), 'utf8');
  assert.match(ctxSrc, /data-ctx-zone-border/);
  assert.match(ctxSrc, /data-ctx-zone-light-step/);
  assert.match(ctxSrc, /stepDistanceMeters\(curLightRadius, dir/);
  assert.match(ctxSrc, /lightRadiusMeters:\s*nextR/);
});
