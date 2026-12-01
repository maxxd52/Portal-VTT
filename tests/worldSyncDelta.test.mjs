import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '' },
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

const { compactWorldForSeatWire, hydrateWorldFromWire } = await import('../js/utils/worldSyncDelta.js?v=20261201a1');
const { Service } = await import('../js/core/service.js?v=20261201a1');
const { createInitialState } = await import('../js/core/model.js?v=20261201a1');
const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261201a1');

function makeBigDataUrl(tag, repeat = 400) {
  return `data:image/webp;base64,${tag}_${'ABCD1234'.repeat(repeat)}`;
}

function makeWireWorld() {
  const mapImg = makeBigDataUrl('MAP', 500);
  const maskImg = makeBigDataUrl('MASK', 300);
  const tokAImg = makeBigDataUrl('TOKA', 250);
  const tokBImg = makeBigDataUrl('TOKB', 250);
  return {
    _redactedWorld: true,
    customMapUrl: mapImg,
    exploredMask: maskImg,
    exploredRev: 4,
    mediaAssets: {
      m_tokA: { id: 'm_tokA', url: tokAImg, label: 'Hero', kind: 'token', createdAt: 1 },
      m_note: { id: 'm_note', url: makeBigDataUrl('NOTE', 150), label: 'Clue', kind: 'journal', createdAt: 2 }
    },
    tokens: [
      { id: 'tA', name: 'Hero', mediaId: 'm_tokA', imageUrl: tokAImg, x: 100, y: 100 },
      { id: 'tB', name: 'Goblin', mediaId: '', imageUrl: tokBImg, x: 200, y: 200 }
    ]
  };
}

test('first sync deduplicates token.imageUrl via _imageFromMediaId and hydrates identically', () => {
  const world = makeWireWorld();
  const { world: compacted, savedBytes, nextCache } = compactWorldForSeatWire(world, null, { forceFull: true });

  assert.equal(compacted.tokens[0].imageUrl, undefined);
  assert.equal(compacted.tokens[0]._imageFromMediaId, 'm_tokA');
  assert.equal(compacted.tokens[1].imageUrl, world.tokens[1].imageUrl);
  assert.equal(compacted.customMapUrl, world.customMapUrl);
  assert.ok(savedBytes >= 2000);
  assert.equal(nextCache.hasSyncedFull, true);

  const { world: hydrated, cacheMiss } = hydrateWorldFromWire(compacted, {});
  assert.equal(cacheMiss, false);
  assert.equal(hydrated.tokens[0].imageUrl, world.tokens[0].imageUrl);
  assert.equal(hydrated.tokens[0]._imageFromMediaId, undefined);
  assert.equal(hydrated.customMapUrl, world.customMapUrl);
});

test('second incremental sync strips unchanged map, mask, mediaAssets, and token images (>90% reduction)', () => {
  const world1 = makeWireWorld();
  const first = compactWorldForSeatWire(world1, null, { forceFull: true });
  const { world: clientState1 } = hydrateWorldFromWire(first.world, {});

  const world2 = makeWireWorld();
  world2.tokens[0].x = 180;
  const second = compactWorldForSeatWire(world2, first.nextCache, { forceFull: false });

  const fullSize = JSON.stringify(world2).length;
  const wireSize = JSON.stringify(second.world).length;
  assert.ok(wireSize < fullSize * 0.1, `Expected <10% wire size, got ${wireSize}/${fullSize}`);
  assert.equal(second.world.customMapUrl, undefined);
  assert.ok(second.world._keepMapUrlHash);
  assert.equal(second.world.exploredMask, undefined);
  assert.ok(second.world._keepExploredMaskHash);
  assert.equal(second.world.mediaAssets.m_tokA.url, undefined);
  assert.ok(second.world.mediaAssets.m_tokA._keepUrlHash);
  assert.equal(second.world.tokens[1].imageUrl, undefined);
  assert.ok(second.world.tokens[1]._keepImageHash);

  const { world: hydrated2, cacheMiss } = hydrateWorldFromWire(second.world, clientState1);
  assert.equal(cacheMiss, false);
  assert.equal(hydrated2.customMapUrl, world2.customMapUrl);
  assert.equal(hydrated2.exploredMask, world2.exploredMask);
  assert.equal(hydrated2.mediaAssets.m_tokA.url, world2.mediaAssets.m_tokA.url);
  assert.equal(hydrated2.mediaAssets.m_note.url, world2.mediaAssets.m_note.url);
  assert.equal(hydrated2.tokens[0].imageUrl, world2.tokens[0].imageUrl);
  assert.equal(hydrated2.tokens[1].imageUrl, world2.tokens[1].imageUrl);
  assert.equal(hydrated2.tokens[0].x, 180);
});

test('changing customMapUrl or exploredMask invalidates only that field hash', () => {
  const world1 = makeWireWorld();
  const first = compactWorldForSeatWire(world1, null, { forceFull: true });
  const { world: clientState1 } = hydrateWorldFromWire(first.world, {});

  const world2 = makeWireWorld();
  world2.exploredMask = makeBigDataUrl('NEW_MASK', 300);
  const second = compactWorldForSeatWire(world2, first.nextCache);

  assert.equal(second.world.customMapUrl, undefined);
  assert.equal(second.world.exploredMask, world2.exploredMask);
  assert.equal(second.world._keepExploredMaskHash, undefined);

  const { world: hydrated2, cacheMiss } = hydrateWorldFromWire(second.world, clientState1);
  assert.equal(cacheMiss, false);
  assert.equal(hydrated2.customMapUrl, world1.customMapUrl);
  assert.equal(hydrated2.exploredMask, world2.exploredMask);
});

test('zero-leak revocation: removed mediaAssets are never carried over from currentState', () => {
  const world1 = makeWireWorld();
  const first = compactWorldForSeatWire(world1, null, { forceFull: true });
  const { world: clientState1 } = hydrateWorldFromWire(first.world, {});

  const world2 = makeWireWorld();
  delete world2.mediaAssets.m_note;
  const second = compactWorldForSeatWire(world2, first.nextCache);
  const { world: hydrated2, cacheMiss } = hydrateWorldFromWire(second.world, clientState1);

  assert.equal(cacheMiss, false);
  assert.equal(hydrated2.mediaAssets.m_note, undefined);
  assert.ok(hydrated2.mediaAssets.m_tokA.url);
});

test('cache-miss self-heal: compacted world on empty clientState flags cacheMiss=true', () => {
  const world1 = makeWireWorld();
  const first = compactWorldForSeatWire(world1, null, { forceFull: true });
  const second = compactWorldForSeatWire(makeWireWorld(), first.nextCache);

  const { cacheMiss } = hydrateWorldFromWire(second.world, {});
  assert.equal(cacheMiss, true);
});

test('syncPlayerOwnedTokensToHost skips identical consecutive payloads and strips unchanged imageUrl', () => {
  RealtimeBridge.disconnect();
  RealtimeBridge.resetTelemetry();

  const sent = [];
  RealtimeBridge.clientConn = { open: true, send: (d) => sent.push(d) };

  Service.state = createInitialState();
  Service.state.role = 'player';
  Service.state.isHostGm = false;
  Service.state.activeInviteId = 'inv-1';
  Service.state.playerInvites = [{ id: 'inv-1', label: 'P1', tokenIds: ['tok-1'] }];
  Service.state.tokens = [
    { id: 'tok-1', name: 'Lyra', isAlly: true, hp: 20, maxHp: 20, imageUrl: makeBigDataUrl('LYRA', 200) }
  ];
  Service._lastPlayerTokenImageHashes = new Map();
  Service._lastPlayerTokensPayloadHash = '';

  Service.syncPlayerOwnedTokensToHost();
  assert.equal(sent.length, 1);
  assert.ok(sent[0].tokens[0].imageUrl);

  // Identical state -> should skip completely
  Service.syncPlayerOwnedTokensToHost();
  assert.equal(sent.length, 1);

  // HP changed, imageUrl unchanged -> sends without imageUrl
  Service.state.tokens[0].hp = 15;
  Service.syncPlayerOwnedTokensToHost();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].tokens[0].hp, 15);
  assert.equal(sent[1].tokens[0].imageUrl, undefined);

  RealtimeBridge.disconnect();
  RealtimeBridge.resetTelemetry();
});
