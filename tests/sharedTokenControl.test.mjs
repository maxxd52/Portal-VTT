import test from 'node:test';
import assert from 'node:assert/strict';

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
const { getSeatAllowedTokenIds } = await import('../js/utils/worldRedaction.js?v=20261227a1');

function buildSharedControlState() {
  const state = createInitialState();
  state.role = 'gm';
  state.playerInvites = [
    { id: 'inv-1', label: 'Jugador 1', tokenIds: ['tok-a'] },
    { id: 'inv-2', label: 'Jugador 2', tokenIds: ['tok-b'] }
  ];
  state.tokens = [
    { id: 'tok-a', name: 'A', isAlly: true, hp: 10, maxHp: 10, stats: { str: 14 }, inventory: [{ name: 'Daga' }] },
    { id: 'tok-b', name: 'B', isAlly: true, hp: 12, maxHp: 12, stats: { str: 16 }, inventory: [{ name: 'Hacha' }] },
    { id: 'tok-ship', name: 'Carreta', isAlly: true, sharedControl: true, hp: 30, maxHp: 30, stats: { str: 18 }, inventory: [{ name: 'Provisiones' }] },
    { id: 'tok-hidden', name: 'Oculto', isAlly: true, hidden: true, sharedControl: true, hp: 10, maxHp: 10 },
    { id: 'tok-enemy', name: 'Enemigo', isAlly: false, sharedControl: true, hp: 20, maxHp: 20, stats: { str: 18 } }
  ];
  return state;
}

test('getSeatAllowedTokenIds and getPlayerAssignedTokenIds grant sharedControl only to seated players on visible allies', () => {
  const state = buildSharedControlState();

  const seat1 = getSeatAllowedTokenIds(state, 'inv-1');
  assert.deepEqual(seat1.sort(), ['tok-a', 'tok-ship']);

  const seat2 = getSeatAllowedTokenIds(state, 'inv-2');
  assert.deepEqual(seat2.sort(), ['tok-b', 'tok-ship']);

  // Spectator / unknown seat never gets sharedControl
  assert.deepEqual(getSeatAllowedTokenIds(state, 'unknown-seat'), []);
  const specState = { ...state, role: 'player', activeInviteId: '' };
  assert.deepEqual(Selector.getPlayerAssignedTokenIds(specState), []);

  const playerState = { ...state, role: 'player', activeInviteId: 'inv-1' };
  assert.deepEqual(Selector.getPlayerAssignedTokenIds(playerState).sort(), ['tok-a', 'tok-ship']);
});

test('extractWorldForSeat unredacts sharedControl ally for seated player and keeps non-owned/enemy redacted', () => {
  const state = buildSharedControlState();
  const world = Selector.extractWorldForSeat(state, 'inv-1');
  const byId = new Map(world.tokens.map((t) => [t.id, t]));

  assert.equal(byId.get('tok-ship')?._redacted, undefined);
  assert.deepEqual(byId.get('tok-ship')?.inventory, [{ name: 'Provisiones' }]);

  assert.equal(byId.get('tok-b')?._redacted, true);
  assert.equal(byId.get('tok-enemy')?._redacted, true);
  assert.equal(byId.has('tok-hidden'), false);
});

test('Service.toggleTokenSharedControl enforces GM authority and clears on enemy allegiance', () => {
  const prevState = Service.state;
  try {
    Service.state = buildSharedControlState();
    Service.notify = () => {};

    assert.equal(Service.toggleTokenSharedControl('tok-a'), true);
    assert.equal(Service.state.tokens.find((t) => t.id === 'tok-a').sharedControl, true);

    Service.toggleTokenAlly('tok-a');
    assert.equal(Service.state.tokens.find((t) => t.id === 'tok-a').isAlly, false);
    assert.equal(Service.state.tokens.find((t) => t.id === 'tok-a').sharedControl, false);

    Service.state.role = 'player';
    Service.state.activeInviteId = 'inv-2';
    assert.equal(Service.toggleTokenSharedControl('tok-b'), false);
    assert.equal(Boolean(Service.state.tokens.find((t) => t.id === 'tok-b').sharedControl), false);
  } finally {
    Service.state = prevState;
  }
});

test('applyPlayerTokensSync ignores sharedControl tampering and allows seated player to sync sharedControl token', () => {
  const prevState = Service.state;
  const prevNet = Service.isHostNetwork;
  try {
    Service.state = buildSharedControlState();
    Service.isHostNetwork = () => true;
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    Service.applyPlayerTokensSync({
      seatKey: 'inv-1',
      tokens: [
        { id: 'tok-a', sharedControl: true, hp: 9 },
        { id: 'tok-ship', hp: 22 }
      ]
    });

    const tokA = Service.state.tokens.find((t) => t.id === 'tok-a');
    const tokShip = Service.state.tokens.find((t) => t.id === 'tok-ship');
    assert.equal(Boolean(tokA.sharedControl), false);
    assert.equal(tokA.hp, 9);
    assert.equal(tokShip.hp, 22);
  } finally {
    Service.isHostNetwork = prevNet;
    Service.state = prevState;
  }
});
