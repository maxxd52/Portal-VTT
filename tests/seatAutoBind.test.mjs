import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', href: 'https://portal-vtt.pages.dev/app?room=PORTAL-TEST&role=player' },
  innerWidth: 1280,
  innerHeight: 720,
  history: {
    replaceState() {}
  }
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

const { createInitialState } = await import('../js/core/model.js?v=20261130a3');
const { Service } = await import('../js/core/service.js?v=20261130a3');
const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261130a3');

function setupGmHost() {
  RealtimeBridge.disconnect();
  Service.cancelAllTokenGlides();
  Service.listeners = [];
  Service.peers = new Map();
  Service.playerPrimaryTokens = new Map();
  Service.clearSeatSyncCache?.();
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.isHostGm = true;
  Service.state.tokens = [
    { id: 'tok-natasha', name: 'Natasha', isAlly: true, hp: 24, maxHp: 24, x: 200, y: 200 }
  ];
  Service.state.playerInvites = [{ id: 'inv-1', label: 'Enlace 1', tokenIds: [] }];
}

function attachMockPeerConn(clientId, inviteId = '') {
  const sent = [];
  const conn = { open: true, send: (d) => sent.push(d) };
  RealtimeBridge.hostConns.add(conn);
  RealtimeBridge.registerPeerMeta(conn, {
    clientId,
    inviteId,
    seatKey: inviteId || `peer:${clientId}`,
    role: 'player'
  });
  return { conn, sent };
}

test('unbound peer auto-binds when GM assigns protagonist to Enlace 1', async () => {
  setupGmHost();
  const { sent } = attachMockPeerConn('c-mobile', '');
  Service.updatePeerPresence({ clientId: 'c-mobile', role: 'player', inviteId: '' });

  await Service.toggleInviteCharacter('inv-1', 'tok-natasha');

  const assignMsg = sent.find((m) => m.kind === 'ASSIGN_SEAT');
  assert.ok(assignMsg, 'Host should send ASSIGN_SEAT to unbound peer');
  assert.equal(assignMsg.inviteId, 'inv-1');
  assert.equal(assignMsg.targetClientId, 'c-mobile');
  assert.equal(Service.peers.get('c-mobile')?.inviteId, 'inv-1');

  const worldMsg = [...sent].reverse().find((m) => m.kind === 'WORLD_SYNC' && m.targetSeatKey === 'inv-1');
  assert.ok(worldMsg, 'Host should send WORLD_SYNC for the newly bound seat');
  const natasha = worldMsg.world.tokens.find((t) => t.id === 'tok-natasha');
  assert.ok(natasha);
  assert.equal(natasha._redacted, undefined);

  RealtimeBridge.disconnect();
});

test('cartridge load overwrites playerInvites and rebinds stale inviteId to cartridge Enlace 1', async () => {
  setupGmHost();
  const { sent } = attachMockPeerConn('c-mobile', 'inv-old');
  Service.updatePeerPresence({ clientId: 'c-mobile', role: 'player', inviteId: 'inv-old' });

  await Service.loadModulePackage({
    world: {
      moduleTitle: 'Anatema',
      playerInvites: [{ id: 'inv-cart-1', label: 'Enlace 1', tokenIds: ['tok-natasha'] }],
      tokens: [{ id: 'tok-natasha', name: 'Natasha', isAlly: true, hp: 24, maxHp: 24, x: 200, y: 200 }]
    }
  });

  const assignMsgs = sent.filter((m) => m.kind === 'ASSIGN_SEAT');
  const assignMsg = assignMsgs[assignMsgs.length - 1];
  assert.ok(assignMsg, 'Host should rebind stale inviteId after cartridge load');
  assert.equal(assignMsg.inviteId, 'inv-cart-1');
  assert.equal(Service.peers.get('c-mobile')?.inviteId, 'inv-cart-1');

  RealtimeBridge.disconnect();
});

test('late joiner without &invite= auto-binds to free Enlace 1 that already has tokens', () => {
  setupGmHost();
  Service.state.playerInvites = [{ id: 'inv-1', label: 'Enlace 1', tokenIds: ['tok-natasha'] }];
  const { sent } = attachMockPeerConn('c-late', '');

  Service.updatePeerPresence({ clientId: 'c-late', role: 'player', inviteId: '' });

  const assignMsg = sent.find((m) => m.kind === 'ASSIGN_SEAT');
  assert.ok(assignMsg);
  assert.equal(assignMsg.inviteId, 'inv-1');
  assert.equal(Service.peers.get('c-late')?.inviteId, 'inv-1');

  RealtimeBridge.disconnect();
});

test('never steals an already occupied invite seat', () => {
  setupGmHost();
  Service.state.playerInvites = [{ id: 'inv-1', label: 'Enlace 1', tokenIds: ['tok-natasha'] }];
  attachMockPeerConn('c-p1', 'inv-1');
  Service.updatePeerPresence({ clientId: 'c-p1', role: 'player', inviteId: 'inv-1' });

  const { sent: sentP2 } = attachMockPeerConn('c-p2', '');
  Service.updatePeerPresence({ clientId: 'c-p2', role: 'player', inviteId: '' });

  const assignP2 = sentP2.find((m) => m.kind === 'ASSIGN_SEAT');
  assert.equal(assignP2, undefined);
  assert.equal(Service.peers.get('c-p2')?.inviteId, '');

  RealtimeBridge.disconnect();
});

test('client applyAssignedSeat updates activeInviteId and requests full sync', () => {
  RealtimeBridge.disconnect();
  Service.listeners = [];
  Service.state = createInitialState();
  Service.state.role = 'player';
  Service.state.isHostGm = false;
  Service.state.activeInviteId = '';

  const sent = [];
  RealtimeBridge.clientConn = { open: true, send: (d) => sent.push(d) };

  const applied = Service.applyAssignedSeat('inv-1');
  assert.equal(applied, true);
  assert.equal(Service.state.activeInviteId, 'inv-1');

  const ping = sent.find((m) => m.kind === 'PRESENCE_PING');
  const syncReq = sent.find((m) => m.kind === 'SYNC_REQUEST');
  assert.ok(ping);
  assert.equal(ping.inviteId, 'inv-1');
  assert.ok(syncReq);
  assert.equal(syncReq.inviteId, 'inv-1');
  assert.equal(syncReq.forceFull, true);

  RealtimeBridge.disconnect();
});
