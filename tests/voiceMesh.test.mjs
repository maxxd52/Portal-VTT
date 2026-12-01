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

function createMockTrack(kind = 'audio') {
  return {
    kind,
    enabled: true,
    readyState: 'live',
    stopped: false,
    stop() {
      this.stopped = true;
      this.readyState = 'ended';
    }
  };
}

function createMockStream(tracks = [createMockTrack('audio')]) {
  return {
    _tracks: tracks,
    getAudioTracks() {
      return this._tracks.filter((t) => t.kind === 'audio');
    },
    getTracks() {
      return [...this._tracks];
    }
  };
}

function createMockMediaCall(remotePeerId, metadata = {}) {
  const handlers = new Map();
  return {
    peer: remotePeerId,
    metadata,
    open: true,
    closed: false,
    answeredWith: null,
    on(evt, fn) {
      if (!handlers.has(evt)) handlers.set(evt, []);
      handlers.get(evt).push(fn);
    },
    emit(evt, payload) {
      for (const fn of handlers.get(evt) || []) fn(payload);
    },
    answer(stream) {
      this.answeredWith = stream;
    },
    close() {
      if (this.closed) return;
      this.closed = true;
      this.open = false;
      this.emit('close');
    }
  };
}

function createMockAudioElement() {
  return {
    srcObject: null,
    autoplay: false,
    playsInline: false,
    volume: 1,
    muted: false,
    paused: true,
    played: false,
    play() {
      this.paused = false;
      this.played = true;
      return Promise.resolve();
    },
    pause() {
      this.paused = true;
    }
  };
}

const {
  shouldInitiateCall,
  computeVoiceDialPlan,
  computeSpeakingState,
  normalizeVoicePrefs,
  sanitizeVoiceStatePayload,
  optimizeOpusVoiceSdp,
  normalizeIceServers,
  DEFAULT_ICE_SERVERS
} = await import('../js/utils/audioMeshModel.js?v=20261201a1');

const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261201a1');
const { Service } = await import('../js/core/service.js?v=20261201a1');
const { createInitialState } = await import('../js/core/model.js?v=20261201a1');

function resetVoiceEnv(role = 'gm', isHostGm = role === 'gm') {
  Service.state = createInitialState();
  Service.state.role = role;
  Service.state.isHostGm = isHostGm;
  Service.listeners = [];
  Service.peers = new Map();
  Service.clientId = 'c-self';
  Service.leaveVoice({ broadcast: false });
  if (Service.voicePeers instanceof Map) Service.voicePeers.clear();
  globalThis.localStorage.removeItem('portal_voice_prefs_v1');
}

test('shouldInitiateCall enforces deterministic lexical tie-breaker and rejects empty/equal IDs', () => {
  assert.equal(shouldInitiateCall('peer-a', 'peer-b'), true);
  assert.equal(shouldInitiateCall('peer-b', 'peer-a'), false);
  assert.equal(shouldInitiateCall('peer-a', 'peer-a'), false);
  assert.equal(shouldInitiateCall('', 'peer-b'), false);
  assert.equal(shouldInitiateCall('peer-a', ''), false);
});

test('computeVoiceDialPlan dials eligible joined peers and hangs up departed or when local left', () => {
  const voicePeers = new Map([
    ['c-1', { clientId: 'c-1', peerId: 'peer-a', joined: true }],
    ['c-2', { clientId: 'c-2', peerId: 'peer-c', joined: true }],
    ['c-3', { clientId: 'c-3', peerId: 'peer-d', joined: false }]
  ]);

  const plan = computeVoiceDialPlan({
    localPeerId: 'peer-b',
    localJoined: true,
    voicePeers,
    activeCallPeerIds: ['peer-c', 'peer-z']
  });

  // peer-b < peer-c -> dial peer-c, but peer-c is already active -> skip
  // peer-b > peer-a -> wait for peer-a to dial us -> skip
  // peer-z is not in joined voicePeers -> hang up
  assert.deepEqual(plan.toDial, []);
  assert.deepEqual(plan.toHangup, ['peer-z']);

  const plan2 = computeVoiceDialPlan({
    localPeerId: 'peer-0',
    localJoined: true,
    voicePeers,
    activeCallPeerIds: []
  });
  assert.deepEqual(plan2.toDial, [
    { clientId: 'c-1', peerId: 'peer-a' },
    { clientId: 'c-2', peerId: 'peer-c' }
  ]);
  assert.deepEqual(plan2.toHangup, []);

  const planLeft = computeVoiceDialPlan({
    localPeerId: 'peer-0',
    localJoined: false,
    voicePeers,
    activeCallPeerIds: ['peer-a', 'peer-c']
  });
  assert.deepEqual(planLeft.toDial, []);
  assert.deepEqual(planLeft.toHangup, ['peer-a', 'peer-c']);
});

test('computeSpeakingState applies hysteresis thresholds cleanly', () => {
  assert.equal(computeSpeakingState(0.01, false), false);
  assert.equal(computeSpeakingState(0.035, false), true);
  assert.equal(computeSpeakingState(0.025, true), true);
  assert.equal(computeSpeakingState(0.018, true), false);
  assert.equal(computeSpeakingState(NaN, true), false);
});

test('normalizeVoicePrefs clamps volumes and provides defaults', () => {
  assert.deepEqual(normalizeVoicePrefs(null), {
    voiceVolume: 1,
    musicVolume: 0.55,
    deafened: false,
    inputDeviceId: ''
  });
  assert.deepEqual(
    normalizeVoicePrefs({ voiceVolume: 1.8, musicVolume: -0.4, deafened: true, inputDeviceId: 'mic-1' }),
    {
      voiceVolume: 1,
      musicVolume: 0,
      deafened: true,
      inputDeviceId: 'mic-1'
    }
  );
});

test('sanitizeVoiceStatePayload normalizes incoming VOICE_STATE packet', () => {
  const clean = sanitizeVoiceStatePayload({
    clientId: 'c-1',
    peerId: 'p-1',
    seatKey: 'inv-1',
    joined: true,
    muted: 1,
    speaking: 0
  });
  assert.deepEqual(clean, {
    clientId: 'c-1',
    peerId: 'p-1',
    seatKey: 'inv-1',
    joined: true,
    muted: true,
    speaking: false
  });
  assert.equal(sanitizeVoiceStatePayload({}), null);
});

test('RealtimeBridge manages media handlers, callPeer metadata, incoming calls, and disconnect cleanup', () => {
  const origPeer = globalThis.window.Peer;
  const createdPeers = [];
  const sentCalls = [];

  globalThis.window.Peer = class MockPeer {
    constructor(id, opts) {
      this.id = id || 'peer-auto-1';
      this.opts = opts;
      this.destroyed = false;
      this._handlers = new Map();
      createdPeers.push(this);
    }
    on(evt, fn) {
      if (!this._handlers.has(evt)) this._handlers.set(evt, []);
      this._handlers.get(evt).push(fn);
    }
    emit(evt, arg) {
      for (const fn of this._handlers.get(evt) || []) fn(arg);
    }
    connect() {
      return { open: true, on() {}, send() {}, close() {} };
    }
    call(remoteId, stream, options) {
      const c = createMockMediaCall(remoteId, options?.metadata || {});
      sentCalls.push({ remoteId, stream, options, call: c });
      return c;
    }
    destroy() {
      this.destroyed = true;
    }
  };

  try {
    let openedId = '';
    let incomingCall = null;
    RealtimeBridge.setMediaHandlers({
      onPeerOpen: (id) => { openedId = id; },
      onIncomingCall: (call) => { incomingCall = call; }
    });
    RealtimeBridge.connect('MESA99', () => {}, () => 'gm');

    const peer = createdPeers[0];
    assert.ok(peer, 'Peer instance should be created');
    assert.ok(Array.isArray(peer.opts?.config?.iceServers), 'Peer should receive ICE servers config');

    peer.emit('open', 'portal-vtt-mesa99-gm');
    assert.equal(openedId, 'portal-vtt-mesa99-gm');
    assert.equal(RealtimeBridge.getLocalPeerId(), 'portal-vtt-mesa99-gm');

    const dummyStream = createMockStream();
    const outCall = RealtimeBridge.callPeer('peer-remote-1', dummyStream, { kind: 'voice', clientId: 'c-self' });
    assert.ok(outCall);
    assert.equal(sentCalls[0].options?.metadata?.kind, 'voice');

    const inCall = createMockMediaCall('peer-remote-2', { kind: 'voice' });
    peer.emit('call', inCall);
    assert.equal(incomingCall, inCall);

    RealtimeBridge.trackMediaCall('voice:peer-remote-1', outCall);
    RealtimeBridge.disconnect();
    assert.equal(outCall.closed, true, 'disconnect() must close tracked media calls');
    assert.equal(RealtimeBridge.getLocalPeerId(), '', 'disconnect() must clear localPeerId');
  } finally {
    RealtimeBridge.disconnect();
    RealtimeBridge.setMediaHandlers({});
    globalThis.window.Peer = origPeer;
  }
});

test('Service voice lifecycle: joinVoice, mute, deafen, receiveVoiceState, leaveVoice, and error handling', async () => {
  resetVoiceEnv('gm', true);
  const sent = [];
  const origSend = RealtimeBridge.send;
  const origGetLocalPeerId = RealtimeBridge.getLocalPeerId;
  const origCallPeer = RealtimeBridge.callPeer;
  const origNavigator = globalThis.navigator;
  const origAudio = globalThis.Audio;

  const mockTrack = createMockTrack('audio');
  const mockStream = createMockStream([mockTrack]);
  let capturedConstraints = null;
  const audioElements = [];
  const dialedCalls = [];

  RealtimeBridge.send = (payload) => sent.push(payload);
  RealtimeBridge.getLocalPeerId = () => 'peer-aaa';
  RealtimeBridge.callPeer = (remotePeerId, stream, metadata) => {
    const c = createMockMediaCall(remotePeerId, metadata);
    dialedCalls.push({ remotePeerId, stream, metadata, call: c });
    return c;
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        async getUserMedia(constraints) {
          capturedConstraints = constraints;
          return mockStream;
        }
      }
    }
  });
  globalThis.Audio = function MockAudio() {
    const el = createMockAudioElement();
    audioElements.push(el);
    return el;
  };

  try {
    const joined = await Service.joinVoice();
    assert.equal(joined, true);
    assert.deepEqual(capturedConstraints, {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });
    assert.equal(Service.getVoiceSnapshot().joined, true);
    assert.ok(sent.some((m) => m.kind === 'VOICE_STATE' && m.joined === true && m.peerId === 'peer-aaa'));

    // Toggle mute flips track.enabled and broadcasts VOICE_STATE
    sent.length = 0;
    const isMuted = Service.toggleVoiceMute();
    assert.equal(isMuted, true);
    assert.equal(mockTrack.enabled, false);
    assert.ok(sent.some((m) => m.kind === 'VOICE_STATE' && m.muted === true));

    // Remote peer joins with peer-bbb (> peer-aaa -> we dial)
    Service.receiveVoiceState({
      kind: 'VOICE_STATE',
      clientId: 'c-remote',
      peerId: 'peer-bbb',
      seatKey: 'inv-1',
      joined: true,
      muted: false,
      speaking: false
    });
    assert.equal(dialedCalls.length, 1);
    assert.equal(dialedCalls[0].remotePeerId, 'peer-bbb');

    // Simulate remote stream arriving and toggle deafen
    const remoteStream = createMockStream([createMockTrack('audio')]);
    dialedCalls[0].call.emit('stream', remoteStream);
    assert.equal(audioElements.length, 1);
    assert.equal(audioElements[0].srcObject, remoteStream);
    assert.equal(audioElements[0].muted, false);

    const deafened = Service.toggleVoiceDeafen();
    assert.equal(deafened, true);
    assert.equal(audioElements[0].muted, true);

    // Remote peer leaves -> call closed
    Service.receiveVoiceState({
      kind: 'VOICE_STATE',
      clientId: 'c-remote',
      peerId: 'peer-bbb',
      joined: false
    });
    assert.equal(dialedCalls[0].call.closed, true);

    // Local leave stops mic track and broadcasts joined: false
    sent.length = 0;
    Service.leaveVoice();
    assert.equal(mockTrack.stopped, true);
    assert.equal(Service.getVoiceSnapshot().joined, false);
    assert.ok(sent.some((m) => m.kind === 'VOICE_STATE' && m.joined === false));

    // Graceful permission denial
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          async getUserMedia() {
            const err = new Error('Permission denied');
            err.name = 'NotAllowedError';
            throw err;
          }
        }
      }
    });
    const denied = await Service.joinVoice();
    assert.equal(denied, false);
    assert.equal(Service.getVoiceSnapshot().joined, false);
    assert.ok(Service.getVoiceSnapshot().error.length > 0);
  } finally {
    Service.leaveVoice({ broadcast: false });
    RealtimeBridge.send = origSend;
    RealtimeBridge.getLocalPeerId = origGetLocalPeerId;
    RealtimeBridge.callPeer = origCallPeer;
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNavigator });
    globalThis.Audio = origAudio;
  }
});

test('S4-RED: late joiner receives one-shot VOICE_STATE re-broadcast from already-joined peer', async () => {
  resetVoiceEnv('gm', true);
  const sent = [];
  const origSend = RealtimeBridge.send;
  const origGetLocalPeerId = RealtimeBridge.getLocalPeerId;
  const origCallPeer = RealtimeBridge.callPeer;
  const origNavigator = globalThis.navigator;

  RealtimeBridge.send = (p) => sent.push(p);
  RealtimeBridge.getLocalPeerId = () => 'peer-zzz';
  RealtimeBridge.callPeer = (id, s, m) => createMockMediaCall(id, m);
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { async getUserMedia() { return createMockStream(); } } }
  });

  try {
    await Service.joinVoice();
    sent.length = 0;

    // Newly joined peer with smaller peerId -> we must re-broadcast VOICE_STATE once
    Service.receiveVoiceState({
      kind: 'VOICE_STATE',
      clientId: 'c-late',
      peerId: 'peer-aaa',
      seatKey: 'inv-2',
      joined: true,
      muted: false,
      speaking: false
    });
    assert.equal(sent.filter((m) => m.kind === 'VOICE_STATE').length, 1);

    // Subsequent mute update from same peer -> must NOT re-broadcast (no ping-pong)
    sent.length = 0;
    Service.receiveVoiceState({
      kind: 'VOICE_STATE',
      clientId: 'c-late',
      peerId: 'peer-aaa',
      seatKey: 'inv-2',
      joined: true,
      muted: true,
      speaking: false
    });
    assert.equal(sent.filter((m) => m.kind === 'VOICE_STATE').length, 0);
  } finally {
    Service.leaveVoice({ broadcast: false });
    RealtimeBridge.send = origSend;
    RealtimeBridge.getLocalPeerId = origGetLocalPeerId;
    RealtimeBridge.callPeer = origCallPeer;
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNavigator });
  }
});

test('S4-RED: RealtimeBridge.disconnect() invokes onDisconnect callback', () => {
  let disconnectedCount = 0;
  RealtimeBridge.setMediaHandlers({
    onDisconnect: () => { disconnectedCount += 1; }
  });
  RealtimeBridge.disconnect();
  assert.equal(disconnectedCount, 1);
  RealtimeBridge.setMediaHandlers({});
});

test('SliceB-RED: optimizeOpusVoiceSdp injects/updates DTX + 32kbps mono idempotently and ignores non-Opus SDP', () => {
  const sdpWithFmtp = [
    'v=0',
    'm=audio 9 UDP/TLS/RTP/SAVPF 111 0',
    'a=rtpmap:111 opus/48000/2',
    'a=fmtp:111 minptime=10;useinbandfec=1',
    'a=rtpmap:0 PCMU/8000'
  ].join('\r\n');

  const optimized = optimizeOpusVoiceSdp(sdpWithFmtp);
  assert.ok(optimized.includes('\r\n'));
  assert.ok(optimized.includes('a=fmtp:111 minptime=10;useinbandfec=1;usedtx=1;maxaveragebitrate=32000;stereo=0'));
  assert.equal(optimizeOpusVoiceSdp(optimized), optimized, 'SDP transform must be idempotent');

  const sdpWithoutFmtp = [
    'v=0',
    'a=rtpmap:109 opus/48000/2',
    'a=sendrecv'
  ].join('\n');
  const injected = optimizeOpusVoiceSdp(sdpWithoutFmtp);
  assert.equal(
    injected,
    [
      'v=0',
      'a=rtpmap:109 opus/48000/2',
      'a=fmtp:109 usedtx=1;maxaveragebitrate=32000;stereo=0;useinbandfec=1',
      'a=sendrecv'
    ].join('\n')
  );

  const nonOpusSdp = 'v=0\na=rtpmap:0 PCMU/8000\n';
  assert.equal(optimizeOpusVoiceSdp(nonOpusSdp), nonOpusSdp);
});

test('SliceB-RED: normalizeIceServers validates TURN/STUN entries and falls back cleanly', () => {
  const custom = normalizeIceServers({
    iceServers: [
      { urls: 'turn:turn.cloudflare.com:3478?transport=udp', username: 'u1', credential: 'p1' },
      { urls: ['   ', 'turns:turn.cloudflare.com:5349?transport=tcp'] },
      { urls: '' },
      null
    ]
  });
  assert.deepEqual(custom, [
    { urls: 'turn:turn.cloudflare.com:3478?transport=udp', username: 'u1', credential: 'p1' },
    { urls: ['turns:turn.cloudflare.com:5349?transport=tcp'] }
  ]);

  assert.deepEqual(normalizeIceServers([]), DEFAULT_ICE_SERVERS);
  assert.deepEqual(normalizeIceServers(null), DEFAULT_ICE_SERVERS);
});

test('SliceB-RED: RealtimeBridge.resolveIceServers uses dynamic provider and falls back on error/empty/timeout', async () => {
  try {
    RealtimeBridge.setIceServerProvider(async (roomCode) => [
      { urls: `turn:cf.example/${roomCode}`, username: 'u', credential: 'c' }
    ]);
    const resolved = await RealtimeBridge.resolveIceServers('MESA99');
    assert.deepEqual(resolved, [{ urls: 'turn:cf.example/MESA99', username: 'u', credential: 'c' }]);

    RealtimeBridge.setIceServerProvider(async () => {
      throw new Error('network down');
    });
    assert.deepEqual(await RealtimeBridge.resolveIceServers('MESA99'), DEFAULT_ICE_SERVERS);

    RealtimeBridge.setIceServerProvider(async () => []);
    assert.deepEqual(await RealtimeBridge.resolveIceServers('MESA99'), DEFAULT_ICE_SERVERS);

    RealtimeBridge.setIceServerProvider(
      () => new Promise(() => {}),
      { timeoutMs: 25 }
    );
    assert.deepEqual(await RealtimeBridge.resolveIceServers('MESA99'), DEFAULT_ICE_SERVERS);

    RealtimeBridge.setIceServerProvider(null);
    assert.deepEqual(await RealtimeBridge.resolveIceServers('MESA99'), DEFAULT_ICE_SERVERS);
  } finally {
    RealtimeBridge.setIceServerProvider(null);
  }
});

test('SliceB-RED: VoiceService passes optimizeOpusVoiceSdp on outgoing dial and incoming answer', async () => {
  resetVoiceEnv('gm', true);
  const origSend = RealtimeBridge.send;
  const origGetLocalPeerId = RealtimeBridge.getLocalPeerId;
  const origCallPeer = RealtimeBridge.callPeer;
  const origNavigator = globalThis.navigator;

  const callArgs = [];
  RealtimeBridge.send = () => {};
  RealtimeBridge.getLocalPeerId = () => 'peer-aaa';
  RealtimeBridge.callPeer = (peerId, stream, meta, extra) => {
    callArgs.push({ peerId, meta, extra });
    return createMockMediaCall(peerId, meta);
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { async getUserMedia() { return createMockStream(); } } }
  });

  try {
    await Service.joinVoice();
    Service.receiveVoiceState({
      kind: 'VOICE_STATE',
      clientId: 'c-other',
      peerId: 'peer-zzz',
      seatKey: 'inv-1',
      joined: true,
      muted: false,
      speaking: false
    });

    assert.equal(callArgs.length, 1);
    assert.equal(callArgs[0].extra?.sdpTransform, optimizeOpusVoiceSdp);

    const incomingCall = createMockMediaCall('peer-mmm', { kind: 'voice', clientId: 'c-mmm' });
    let answerOpts = null;
    incomingCall.answer = (stream, opts) => {
      incomingCall.answeredWith = stream;
      answerOpts = opts;
    };
    Service.handleIncomingMediaCall(incomingCall);
    assert.equal(answerOpts?.sdpTransform, optimizeOpusVoiceSdp);
  } finally {
    Service.leaveVoice({ broadcast: false });
    RealtimeBridge.send = origSend;
    RealtimeBridge.getLocalPeerId = origGetLocalPeerId;
    RealtimeBridge.callPeer = origCallPeer;
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNavigator });
  }
});

test('VoiceService mounts remote <audio> in DOM sink, tracks autoplayBlocked, and unlocks on unlockVoicePlayback', async () => {
  resetVoiceEnv('gm', true);
  const origDocument = globalThis.document;
  const createdElements = [];
  const sinkChildren = [];
  let allowPlay = false;

  const mockSink = {
    id: 'portalVoiceAudioSink',
    style: {},
    setAttribute() {},
    appendChild(el) {
      sinkChildren.push(el);
    },
    removeChild(el) {
      const idx = sinkChildren.indexOf(el);
      if (idx >= 0) sinkChildren.splice(idx, 1);
    }
  };

  globalThis.document = {
    body: {
      appendChild() {}
    },
    getElementById(id) {
      return id === 'portalVoiceAudioSink' && createdElements.includes(mockSink) ? mockSink : null;
    },
    createElement(tag) {
      if (tag === 'div') {
        createdElements.push(mockSink);
        return mockSink;
      }
      const el = {
        tagName: tag.toUpperCase(),
        autoplay: false,
        playsInline: false,
        srcObject: null,
        volume: 1,
        muted: false,
        style: {},
        attrs: {},
        setAttribute(k, v) {
          this.attrs[k] = v;
        },
        remove() {
          mockSink.removeChild(this);
        },
        pause() {},
        async play() {
          if (!allowPlay) throw new Error('NotAllowedError');
        }
      };
      createdElements.push(el);
      return el;
    }
  };

  try {
    const stream = createMockStream();
    Service._attachRemoteStream('peer-remote-dom', stream);
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(sinkChildren.length, 1);
    assert.equal(sinkChildren[0].attrs.playsinline, '');
    assert.equal(sinkChildren[0].attrs.autoplay, '');
    assert.equal(Service.getVoiceSnapshot().autoplayBlocked, true);

    allowPlay = true;
    const unlocked = await Service.unlockVoicePlayback();
    assert.equal(unlocked, true);
    assert.equal(Service.getVoiceSnapshot().autoplayBlocked, false);

    Service._detachRemoteStream('peer-remote-dom');
    assert.equal(sinkChildren.length, 0);
  } finally {
    Service.leaveVoice({ broadcast: false });
    globalThis.document = origDocument;
  }
});

test('Service.setRoomTurnPass stores trimmed pass and notifies listeners', () => {
  let notified = 0;
  const listener = () => {
    notified += 1;
  };
  Service.subscribe(listener);
  try {
    Service.setRoomTurnPass('');
    notified = 0;
    const res = Service.setRoomTurnPass('  abc.123  ');
    assert.equal(res, 'abc.123');
    assert.equal(Service.getRoomTurnPass(), 'abc.123');
    assert.equal(notified, 1);
  } finally {
    Service.listeners = Service.listeners.filter((fn) => fn !== listener);
  }
});

test('leaveVoice() while getUserMedia is pending stops resolved MediaStream tracks and stays unjoined', async () => {
  Service.leaveVoice({ broadcast: false });
  const origNav = globalThis.navigator;
  let resolveStream = null;
  const mockStream = createMockStream();

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: () => new Promise((resolve) => { resolveStream = resolve; })
      }
    }
  });

  try {
    const joinPromise = Service.joinVoice();
    await new Promise((r) => setTimeout(r, 5));
    Service.leaveVoice({ broadcast: false });
    resolveStream(mockStream);
    const joined = await joinPromise;

    assert.equal(joined, false);
    assert.equal(Service.getVoiceSnapshot().joined, false);
    assert.equal(mockStream.getTracks()[0].stopped, true, 'Late resolved mic track must be stopped');
  } finally {
    Service.leaveVoice({ broadcast: false });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
  }
});
