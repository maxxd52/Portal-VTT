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

const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261227a1');

function createMockPeerEnv() {
  const createdPeers = [];
  class MockConn {
    constructor(peerId) {
      this.peer = peerId;
      this.open = false;
      this.closed = false;
      this.sent = [];
      this.handlers = new Map();
      this.peerConnection = {
        iceConnectionState: 'new',
        _listeners: new Map(),
        addEventListener(evt, fn) {
          if (!this._listeners.has(evt)) this._listeners.set(evt, []);
          this._listeners.get(evt).push(fn);
        },
        emit(evt) {
          (this._listeners.get(evt) || []).forEach((fn) => fn());
        }
      };
    }
    on(evt, fn) {
      if (!this.handlers.has(evt)) this.handlers.set(evt, []);
      this.handlers.get(evt).push(fn);
    }
    emit(evt, arg) {
      (this.handlers.get(evt) || []).forEach((fn) => fn(arg));
    }
    send(msg) {
      this.sent.push(msg);
    }
    close() {
      this.closed = true;
      this.open = false;
    }
  }

  class MockPeer {
    constructor(id, cfg) {
      this.id = id || `cli-${createdPeers.length + 1}`;
      this.cfg = cfg;
      this.destroyed = false;
      this.disconnected = false;
      this.reconnectCalls = 0;
      this.conns = [];
      this.handlers = new Map();
      createdPeers.push(this);
    }
    on(evt, fn) {
      if (!this.handlers.has(evt)) this.handlers.set(evt, []);
      this.handlers.get(evt).push(fn);
    }
    emit(evt, arg) {
      (this.handlers.get(evt) || []).forEach((fn) => fn(arg));
    }
    connect(targetId) {
      const c = new MockConn(targetId);
      this.conns.push(c);
      return c;
    }
    reconnect() {
      this.reconnectCalls += 1;
      this.disconnected = false;
    }
    destroy() {
      this.destroyed = true;
    }
  }

  return { MockPeer, createdPeers };
}

test('RealtimeBridge sets iceCandidatePoolSize: 4 and sends client seat meta on initial SYNC_REQUEST', () => {
  const prevPeer = globalThis.window.Peer;
  const { MockPeer, createdPeers } = createMockPeerEnv();
  globalThis.window.Peer = MockPeer;

  try {
    RealtimeBridge.setClientMetaProvider?.(() => ({ seatKey: 'inv-1', inviteId: 'inv-1', clientId: 'cli-1' }));
    RealtimeBridge.connect('ROOM01', () => {}, () => 'player');
    assert.equal(createdPeers.length, 1);
    const peer = createdPeers[0];
    assert.equal(peer.cfg?.config?.iceCandidatePoolSize, 4);

    peer.emit('open', peer.id);
    assert.equal(peer.conns.length, 1);
    const conn = peer.conns[0];
    conn.open = true;
    conn.emit('open');

    assert.deepEqual(conn.sent[0], {
      kind: 'SYNC_REQUEST',
      role: 'player',
      seatKey: 'inv-1',
      inviteId: 'inv-1',
      clientId: 'cli-1'
    });
  } finally {
    RealtimeBridge.disconnect();
    RealtimeBridge.setClientMetaProvider?.(null);
    globalThis.window.Peer = prevPeer;
  }
});

test('RealtimeBridge dial watchdog closes stalled connection and retries, and aborts immediately on ICE failed', async () => {
  const prevPeer = globalThis.window.Peer;
  const prevDialTimeout = RealtimeBridge._dialTimeoutMs;
  const prevDelay = RealtimeBridge.getClientReconnectDelayMs;
  const { MockPeer, createdPeers } = createMockPeerEnv();
  globalThis.window.Peer = MockPeer;
  RealtimeBridge._dialTimeoutMs = 25;
  RealtimeBridge.getClientReconnectDelayMs = () => 15;

  try {
    RealtimeBridge.connect('ROOM02', () => {}, () => 'player');
    const peer = createdPeers[0];
    peer.emit('open', peer.id);
    assert.equal(peer.conns.length, 1);
    const firstConn = peer.conns[0];

    await new Promise((r) => setTimeout(r, 70));
    assert.equal(firstConn.closed, true);
    assert.ok(peer.conns.length >= 2, 'should dial host again after watchdog timeout');

    const secondConn = peer.conns[1];
    secondConn.peerConnection.iceConnectionState = 'failed';
    secondConn.peerConnection.emit('iceconnectionstatechange');
    assert.equal(secondConn.closed, true);

    await new Promise((r) => setTimeout(r, 35));
    assert.ok(peer.conns.length >= 3, 'should retry immediately after ICE failed');
  } finally {
    RealtimeBridge.disconnect();
    RealtimeBridge._dialTimeoutMs = prevDialTimeout;
    RealtimeBridge.getClientReconnectDelayMs = prevDelay;
    globalThis.window.Peer = prevPeer;
  }
});

test('RealtimeBridge client auto-reconnects signaling on peer disconnected and host retries unavailable-id up to 5 times', async () => {
  const prevPeer = globalThis.window.Peer;
  const { MockPeer, createdPeers } = createMockPeerEnv();
  globalThis.window.Peer = MockPeer;

  try {
    RealtimeBridge.connect('ROOM03', () => {}, () => 'player');
    const clientPeer = createdPeers[0];
    clientPeer.disconnected = true;
    clientPeer.emit('disconnected');

    await new Promise((r) => setTimeout(r, 900));
    assert.ok(clientPeer.reconnectCalls >= 1, 'client peer should reconnect signaling');

    RealtimeBridge.disconnect();
    RealtimeBridge.getRoleFn = () => 'gm';
    const seq = RealtimeBridge._connectSeq;
    // Simulate retryCount = 3 (< 5) still keeping isHostRole = true
    RealtimeBridge.initPeerTransport('ROOM03', seq, false, 3);
    const hostPeer = createdPeers[createdPeers.length - 1];
    assert.equal(hostPeer.id, RealtimeBridge.getHostPeerId('ROOM03'));
  } finally {
    RealtimeBridge.disconnect();
    globalThis.window.Peer = prevPeer;
  }
});

test('RealtimeBridge keeps dialHost retry alive across peer disconnected and skips dial on error when conn is open', async () => {
  const prevPeer = globalThis.window.Peer;
  const prevDelay = RealtimeBridge.getClientReconnectDelayMs;
  const { MockPeer, createdPeers } = createMockPeerEnv();
  globalThis.window.Peer = MockPeer;
  RealtimeBridge.getClientReconnectDelayMs = () => 50;

  try {
    RealtimeBridge.connect('ROOM04', () => {}, () => 'player');
    const peer = createdPeers[0];
    peer.emit('open', peer.id);
    const conn1 = peer.conns[0];

    conn1.emit('error', new Error('fail'));
    peer.disconnected = true;
    peer.emit('disconnected');

    await new Promise((r) => setTimeout(r, 90));
    assert.ok(peer.conns.length >= 2, 'dialHost retry should not be cancelled by peer disconnected');

    const conn2 = peer.conns[peer.conns.length - 1];
    conn2.open = true;
    conn2.emit('open');
    const countBeforeError = peer.conns.length;
    peer.emit('error', new Error('transient broker error'));
    await new Promise((r) => setTimeout(r, 70));
    assert.equal(peer.conns.length, countBeforeError, 'should not redial when clientConn is already open');
  } finally {
    RealtimeBridge.disconnect();
    RealtimeBridge.getClientReconnectDelayMs = prevDelay;
    globalThis.window.Peer = prevPeer;
  }
});
