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

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add(...cls) { cls.forEach((c) => set.add(c)); },
    remove(...cls) { cls.forEach((c) => set.delete(c)); },
    toggle(c, force) {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) set.add(c);
      else set.delete(c);
      return Boolean(force);
    },
    contains(c) { return set.has(c); }
  };
}

function makeMockEl(initialClasses = []) {
  const attrs = new Map();
  return {
    classList: makeClassList(initialClasses),
    textContent: '',
    innerHTML: '',
    value: '',
    title: '',
    disabled: false,
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    querySelectorAll() { return []; }
  };
}

function createMockAudioElement({ rejectPlay = false } = {}) {
  return {
    src: '',
    srcObject: null,
    crossOrigin: null,
    loop: false,
    volume: 1,
    muted: false,
    currentTime: 0,
    paused: true,
    played: false,
    play() {
      if (rejectPlay) {
        return Promise.reject(Object.assign(new Error('NotAllowedError'), { name: 'NotAllowedError' }));
      }
      this.paused = false;
      this.played = true;
      return Promise.resolve();
    },
    pause() {
      this.paused = true;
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
    answered: false,
    answeredWith: undefined,
    on(evt, fn) {
      if (!handlers.has(evt)) handlers.set(evt, []);
      handlers.get(evt).push(fn);
    },
    emit(evt, payload) {
      for (const fn of handlers.get(evt) || []) fn(payload);
    },
    answer(stream) {
      this.answered = true;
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

const {
  normalizeAudioSourceUrl,
  detectUnsupportedStreamHost,
  extractTrackTitleFromSource,
  sanitizeMusicStatePayload,
  computeSyncedPlaybackTime
} = await import('../js/utils/musicModel.js?v=20261130a3');

const { Service } = await import('../js/core/service.js?v=20261130a3');
const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261130a3');
const { createInitialState } = await import('../js/core/model.js?v=20261130a3');
const { AudioControlViewMethods } = await import('../js/ui/audioControlView.js?v=20261130a3');

function resetMusicEnv(role = 'gm', isHostGm = role === 'gm') {
  Service.state = createInitialState();
  Service.state.role = role;
  Service.state.isHostGm = isHostGm;
  Service.listeners = [];
  Service.peers = new Map();
  Service.clientId = 'c-self';
  Service.stopMusic({ broadcast: false });
  if (Array.isArray(Service.musicTracks)) Service.musicTracks.length = 0;
}

test('musicModel normalizes Dropbox/GitHub URLs, flags YouTube/Spotify, and extracts titles', () => {
  assert.equal(
    normalizeAudioSourceUrl('https://www.dropbox.com/s/abc123/tavern.mp3?dl=0'),
    'https://dl.dropboxusercontent.com/s/abc123/tavern.mp3?dl=1'
  );
  assert.equal(
    normalizeAudioSourceUrl('https://github.com/user/repo/blob/main/audio/boss.ogg'),
    'https://raw.githubusercontent.com/user/repo/main/audio/boss.ogg'
  );
  assert.equal(normalizeAudioSourceUrl('javascript:alert(1)'), '');

  assert.ok(detectUnsupportedStreamHost('https://www.youtube.com/embed/dQw4w9WgXcQ').includes('pestaña'));
  assert.ok(detectUnsupportedStreamHost('https://youtu.be/dQw4w9WgXcQ').length > 0);
  assert.ok(detectUnsupportedStreamHost('https://open.spotify.com/track/123').length > 0);
  assert.equal(detectUnsupportedStreamHost('https://example.com/music/forest_theme.mp3'), '');

  assert.equal(extractTrackTitleFromSource('https://example.com/audio/Dark%20Dungeon_01.mp3?token=99'), 'Dark Dungeon 01');
  assert.equal(extractTrackTitleFromSource('tavern-ambience.ogg'), 'tavern ambience');

  const clean = sanitizeMusicStatePayload({
    mode: 'url',
    playing: true,
    loop: 1,
    title: 'Tavern',
    sourceUrl: 'https://example.com/tavern.mp3',
    positionSec: 12.5,
    sentAtMs: 1000
  });
  assert.deepEqual(clean, {
    mode: 'url',
    playing: true,
    loop: true,
    title: 'Tavern',
    sourceUrl: 'https://example.com/tavern.mp3',
    positionSec: 12.5,
    sentAtMs: 1000
  });

  const synced = computeSyncedPlaybackTime(10, 1000, true, 4000);
  assert.equal(synced, 13);
  assert.equal(computeSyncedPlaybackTime(10, 1000, false, 4000), 10);
});

test('Service music lifecycle: URL add/reject, play/pause/stop, player receiveMusicState, P2P receive-only call, and tab capture', async () => {
  resetMusicEnv('gm', true);
  const sent = [];
  const origSend = RealtimeBridge.send;
  const origCallPeer = RealtimeBridge.callPeer;
  const origAudio = globalThis.Audio;
  const origNavigator = globalThis.navigator;

  const createdAudios = [];
  let rejectNextPlay = false;
  globalThis.Audio = function MockAudio() {
    const el = createMockAudioElement({ rejectPlay: false });
    el.play = () => {
      if (rejectNextPlay) {
        return Promise.reject(Object.assign(new Error('NotAllowedError'), { name: 'NotAllowedError' }));
      }
      el.paused = false;
      el.played = true;
      return Promise.resolve();
    };
    createdAudios.push(el);
    return el;
  };
  RealtimeBridge.send = (payload) => sent.push(payload);

  const outgoingCalls = [];
  RealtimeBridge.callPeer = (remotePeerId, stream, metadata) => {
    const c = createMockMediaCall(remotePeerId, metadata);
    outgoingCalls.push({ remotePeerId, stream, metadata, call: c });
    return c;
  };

  try {
    // Reject YouTube URL with friendly guidance
    const yt = Service.addMusicUrl('https://www.youtube.com/embed/abc123');
    assert.equal(yt, null);
    assert.ok(Service.getMusicSnapshot().error.includes('pestaña'));

    // Accept direct MP3 URL
    const track = Service.addMusicUrl('https://example.com/audio/Boss_Battle.mp3');
    assert.ok(track && track.id);
    assert.equal(track.title, 'Boss Battle');

    // Play URL track -> broadcasts MUSIC_STATE
    sent.length = 0;
    const ok = await Service.playMusicTrack(track.id);
    assert.equal(ok, true);
    assert.equal(Service.getMusicSnapshot().playing, true);
    assert.equal(Service.getMusicSnapshot().mode, 'url');
    assert.ok(sent.some((m) => m.kind === 'MUSIC_STATE' && m.playing === true && m.sourceUrl === 'https://example.com/audio/Boss_Battle.mp3'));

    // Toggle play/pause
    await Service.toggleMusicPlayPause();
    assert.equal(Service.getMusicSnapshot().playing, false);

    // Stop music
    sent.length = 0;
    Service.stopMusic();
    assert.equal(Service.getMusicSnapshot().mode, 'idle');
    assert.ok(sent.some((m) => m.kind === 'MUSIC_STATE' && m.mode === 'idle' && m.playing === false));

    // Player receives MUSIC_STATE in url mode
    resetMusicEnv('player', false);
    Service.setMusicVolume(0.4);
    Service.receiveMusicState({
      kind: 'MUSIC_STATE',
      mode: 'url',
      playing: true,
      loop: true,
      title: 'Tavern',
      sourceUrl: 'https://example.com/tavern.mp3',
      positionSec: 0,
      sentAtMs: Date.now()
    });
    assert.equal(Service.getMusicSnapshot().playing, true);
    assert.equal(Service.getMusicSnapshot().title, 'Tavern');
    const playerUrlAudio = createdAudios[createdAudios.length - 1];
    assert.equal(playerUrlAudio.src, 'https://example.com/tavern.mp3');
    assert.equal(playerUrlAudio.volume, 0.4);

    // Player receives P2P music MediaConnection (receive-only, no mic) and handles autoplay block
    rejectNextPlay = true;
    const inMusicCall = createMockMediaCall('peer-gm', { kind: 'music' });
    Service.handleIncomingMediaCall(inMusicCall);
    assert.equal(inMusicCall.answered, true);
    assert.equal(inMusicCall.answeredWith, undefined);
    inMusicCall.emit('stream', { getAudioTracks: () => [{ kind: 'audio' }], getTracks: () => [{ kind: 'audio' }] });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(Service.getMusicSnapshot().autoplayBlocked, true);

    // Unlock music playback clears autoplayBlocked
    rejectNextPlay = false;
    await Service.unlockMusicPlayback();
    assert.equal(Service.getMusicSnapshot().autoplayBlocked, false);

    // GM tab audio capture stops video tracks and streams audio P2P
    resetMusicEnv('gm', true);
    Service.peers.set('c-p1', { clientId: 'c-p1', peerId: 'peer-p1', role: 'player' });
    let videoStopped = false;
    const fakeTabStream = {
      getVideoTracks: () => [{ kind: 'video', stop() { videoStopped = true; } }],
      getAudioTracks: () => [{ kind: 'audio', onended: null, stop() {} }],
      getTracks() { return [...this.getVideoTracks(), ...this.getAudioTracks()]; }
    };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          async getDisplayMedia() {
            return fakeTabStream;
          }
        }
      }
    });
    const tabOk = await Service.startTabAudioCapture();
    assert.equal(tabOk, true);
    assert.equal(videoStopped, true, 'Video tracks from getDisplayMedia must be stopped immediately');
    assert.equal(Service.getMusicSnapshot().mode, 'tab');
    assert.equal(outgoingCalls.length, 1);
    assert.equal(outgoingCalls[0].metadata?.kind, 'music');
  } finally {
    Service.stopMusic({ broadcast: false });
    RealtimeBridge.send = origSend;
    RealtimeBridge.callPeer = origCallPeer;
    globalThis.Audio = origAudio;
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNavigator });
  }
});

test('AudioControlViewMethods.renderAudioControlUI hides GM music deck for players and renders music slider', () => {
  resetMusicEnv('gm', true);
  const els = {
    btnVoiceQuickMic: makeMockEl(['hidden']),
    btnToggleAudioPopover: makeMockEl(),
    audioLiveDot: makeMockEl(['hidden']),
    audioControlPopover: makeMockEl(),
    lblAudioStatus: makeMockEl(),
    btnAudioJoinVoice: makeMockEl(),
    audioVoiceActiveRow: makeMockEl(['hidden']),
    btnAudioMuteMic: makeMockEl(),
    btnAudioDeafen: makeMockEl(),
    btnAudioLeaveVoice: makeMockEl(),
    lblAudioVoiceError: makeMockEl(['hidden']),
    rngVoiceVolume: makeMockEl(),
    lblVoiceVolumePct: makeMockEl(),
    rngSfxVolume: makeMockEl(),
    lblSfxVolumePct: makeMockEl(),
    btnToggleSfxMute: makeMockEl(),
    rngMusicVolume: makeMockEl(),
    lblMusicVolumePct: makeMockEl(),
    lblMusicNowPlaying: makeMockEl(),
    btnAudioUnlockMusic: makeMockEl(['hidden']),
    audioGmMusicDeck: makeMockEl(),
    btnMusicPlayPause: makeMockEl(),
    btnMusicLoop: makeMockEl(),
    btnMusicStop: makeMockEl(),
    lblMusicError: makeMockEl(['hidden']),
    audioMusicTrackList: makeMockEl()
  };

  const ctx = { els, ...AudioControlViewMethods, escapeHtml: (s) => String(s ?? '') };

  Service.setMusicVolume(0.55);
  ctx.renderAudioControlUI();
  assert.equal(els.audioGmMusicDeck.classList.contains('hidden'), false);
  assert.equal(els.rngMusicVolume.value, '55');
  assert.equal(els.lblMusicVolumePct.textContent, '55%');

  Service.state.role = 'player';
  ctx.renderAudioControlUI();
  assert.equal(els.audioGmMusicDeck.classList.contains('hidden'), true);
});

test('S4-RED: GM URL track never binds to AudioContext.createMediaElementSource', async () => {
  resetMusicEnv('gm', true);
  const origAudio = globalThis.Audio;
  const origAudioCtx = globalThis.window.AudioContext;
  const origSend = RealtimeBridge.send;

  let mediaSourceCalls = 0;
  globalThis.Audio = function MockAudio() { return createMockAudioElement(); };
  globalThis.window.AudioContext = class MockAudioCtx {
    createMediaElementSource() {
      mediaSourceCalls += 1;
      return { connect() {} };
    }
    createMediaStreamDestination() {
      return { stream: { getAudioTracks: () => [], getTracks: () => [] } };
    }
  };
  RealtimeBridge.send = () => {};

  try {
    const track = Service.addMusicUrl('https://example.com/ambient.mp3');
    await Service.playMusicTrack(track.id);
    assert.equal(mediaSourceCalls, 0, 'URL track must not bind to Web Audio MediaElementSource');
  } finally {
    Service.stopMusic({ broadcast: false });
    globalThis.Audio = origAudio;
    globalThis.window.AudioContext = origAudioCtx;
    RealtimeBridge.send = origSend;
  }
});

test('S4-RED: non-host cannot play/broadcast music and RealtimeBridge does not relay player MUSIC_STATE', async () => {
  resetMusicEnv('player', false);
  const sent = [];
  const origSend = RealtimeBridge.send;
  const origPeer = globalThis.window.Peer;
  RealtimeBridge.send = (p) => sent.push(p);

  try {
    const track = Service.addMusicUrl('https://example.com/boss.mp3');
    const played = await Service.playMusicTrack(track.id);
    assert.equal(played, false);
    assert.equal(sent.filter((m) => m.kind === 'MUSIC_STATE').length, 0);

    Service.broadcastMusicState();
    assert.equal(sent.filter((m) => m.kind === 'MUSIC_STATE').length, 0);

    // RealtimeBridge host must drop MUSIC_STATE relay when sender role is player
    const relayedToOther = [];
    const handlers = new Map();
    const playerConn = {
      open: true,
      on(evt, fn) { handlers.set(evt, fn); },
      send() {}
    };
    const otherConn = {
      open: true,
      send(data) { relayedToOther.push(data); }
    };
    globalThis.window.Peer = class MockPeer {
      constructor() { this._h = new Map(); }
      on(evt, fn) {
        if (!this._h.has(evt)) this._h.set(evt, []);
        this._h.get(evt).push(fn);
      }
      emit(evt, arg) { for (const fn of this._h.get(evt) || []) fn(arg); }
      destroy() {}
    };
    RealtimeBridge.connect('MESA88', () => {}, () => 'gm');
    RealtimeBridge.peer.emit('connection', playerConn);
    RealtimeBridge.hostConns.add(otherConn);
    RealtimeBridge.registerPeerMeta(playerConn, { role: 'player', seatKey: 'inv-1', clientId: 'c-p1' });

    handlers.get('data')({ kind: 'MUSIC_STATE', mode: 'url', playing: true, role: 'player', seatKey: 'inv-1' });
    assert.equal(relayedToOther.length, 0, 'Host must not relay MUSIC_STATE from non-GM peer');
  } finally {
    RealtimeBridge.disconnect();
    globalThis.window.Peer = origPeer;
    RealtimeBridge.send = origSend;
  }
});

test('S4-RED: updatePeerPresence syncs music only once per new peerId using targetSeatKey', async () => {
  resetMusicEnv('gm', true);
  const sent = [];
  const origSend = RealtimeBridge.send;
  const origAudio = globalThis.Audio;
  globalThis.Audio = function MockAudio() { return createMockAudioElement(); };
  RealtimeBridge.send = (p) => sent.push(p);

  try {
    const track = Service.addMusicUrl('https://example.com/tavern.mp3');
    await Service.playMusicTrack(track.id);
    sent.length = 0;

    // First ping with peerId -> targeted MUSIC_STATE
    Service.updatePeerPresence({ clientId: 'c-p1', role: 'player', inviteId: 'inv-1', peerId: 'peer-p1' });
    const firstSyncs = sent.filter((m) => m.kind === 'MUSIC_STATE');
    assert.equal(firstSyncs.length, 1);
    assert.equal(firstSyncs[0].targetSeatKey, 'inv-1');

    // Repeated 10s ping with same peerId -> zero MUSIC_STATE broadcasts
    sent.length = 0;
    Service.updatePeerPresence({ clientId: 'c-p1', role: 'player', inviteId: 'inv-1', peerId: 'peer-p1' });
    assert.equal(sent.filter((m) => m.kind === 'MUSIC_STATE').length, 0);
  } finally {
    Service.stopMusic({ broadcast: false });
    globalThis.Audio = origAudio;
    RealtimeBridge.send = origSend;
  }
});

test('stopMusic() while getDisplayMedia is pending stops resolved stream tracks and handleIncomingMusicCall rejects on Host GM', async () => {
  resetMusicEnv('gm', true);
  const origNav = globalThis.navigator;
  let resolveCapture = null;
  let trackStopped = false;
  const mockCaptureStream = {
    getVideoTracks: () => [],
    getAudioTracks: () => [{ stop: () => { trackStopped = true; }, onended: null }],
    getTracks: () => [{ stop: () => { trackStopped = true; } }]
  };

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getDisplayMedia: () => new Promise((resolve) => { resolveCapture = resolve; })
      }
    }
  });

  try {
    const capturePromise = Service.startTabAudioCapture();
    await new Promise((r) => setTimeout(r, 5));
    Service.stopMusic({ broadcast: false });
    resolveCapture(mockCaptureStream);
    const ok = await capturePromise;

    assert.equal(ok, false);
    assert.equal(Service.getMusicSnapshot().mode, 'idle');
    assert.equal(trackStopped, true, 'Late resolved tab audio track must be stopped');

    // Host GM must reject incoming music calls
    const hostInCall = createMockMediaCall('peer-rogue', { kind: 'music' });
    Service.handleIncomingMusicCall(hostInCall);
    assert.equal(hostInCall.answered, false);
    assert.equal(hostInCall.closed, true);

    // Player replaces prior _remoteMusicCall cleanly
    resetMusicEnv('player', false);
    const firstCall = createMockMediaCall('peer-gm-1', { kind: 'music' });
    const secondCall = createMockMediaCall('peer-gm-2', { kind: 'music' });
    Service.handleIncomingMusicCall(firstCall);
    Service.handleIncomingMusicCall(secondCall);
    assert.equal(firstCall.closed, true, 'Previous incoming music call must be closed when replaced');
    assert.equal(secondCall.answered, true);
  } finally {
    Service.stopMusic({ broadcast: false });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
  }
});
