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

const {
  computeTokenAudioProfile,
  shouldCoalesceImpact,
  normalizeAudioPrefs,
  TabletopAudio
} = await import('../js/services/tabletopAudio.js?v=20261129a4');

const {
  normalizeSoundTheme,
  resolveSoundAssetCandidates,
  computeSamplePlaybackRate,
  getThemeProceduralDoorProfile
} = await import('../js/utils/soundPackModel.js?v=20261129a4');

const { createInitialState } = await import('../js/core/model.js?v=20261129a4');
const { Service } = await import('../js/core/service.js?v=20261129a4');

test('computeTokenAudioProfile lowers pitch and deepens weight/decay as token size grows, with anti-fatigue jitter', () => {
  const std = computeTokenAudioProfile(1, 0.5);
  const large = computeTokenAudioProfile(2, 0.5);
  const colossal = computeTokenAudioProfile(4, 0.5);

  assert.ok(colossal.bodyFreqHz < large.bodyFreqHz && large.bodyFreqHz < std.bodyFreqHz);
  assert.ok(colossal.snapFreqHz < std.snapFreqHz);
  assert.ok(colossal.gain > large.gain && large.gain > std.gain);
  assert.ok(colossal.decaySec > std.decaySec);
  assert.equal(std.subGain, 0, 'standard token should not add heavy sub-thump');
  assert.ok(large.subGain > 0 && colossal.subGain > large.subGain, 'large/colossal tokens add deep sub-thump');

  // Random jitter produces subtle non-robotic pitch & volume variations
  const lowJitter = computeTokenAudioProfile(1, 0.0);
  const highJitter = computeTokenAudioProfile(1, 1.0);
  assert.notEqual(lowJitter.bodyFreqHz, highJitter.bodyFreqHz);
  assert.notEqual(lowJitter.gain, highJitter.gain);
  const ratio = highJitter.bodyFreqHz / lowJitter.bodyFreqHz;
  assert.ok(ratio > 1.05 && ratio < 1.25, `expected subtle pitch jitter ratio, got ${ratio}`);
});

test('shouldCoalesceImpact merges rapid simultaneous drops within window and allows distinct drops', () => {
  assert.equal(shouldCoalesceImpact(0, 100, 45), false);
  assert.equal(shouldCoalesceImpact(100, 120, 45), true);
  assert.equal(shouldCoalesceImpact(100, 144, 45), true);
  assert.equal(shouldCoalesceImpact(100, 150, 45), false);
});

test('TabletopAudio normalizes, persists volume/mute preferences, and safely no-ops without WebAudio', () => {
  assert.deepEqual(normalizeAudioPrefs(null), { volume: 0.75, muted: false });
  assert.deepEqual(normalizeAudioPrefs({ volume: 3, muted: 1 }), { volume: 1, muted: true });
  assert.deepEqual(normalizeAudioPrefs({ volume: -0.5, muted: false }), { volume: 0, muted: false });

  globalThis.localStorage._store.clear();
  TabletopAudio.loadPrefs();
  assert.equal(TabletopAudio.getEffectiveVolume(), 0.75);

  TabletopAudio.setVolume(0.4);
  assert.equal(TabletopAudio.getEffectiveVolume(), 0.4);

  TabletopAudio.toggleMute();
  assert.equal(TabletopAudio.getPrefs().muted, true);
  assert.equal(TabletopAudio.getEffectiveVolume(), 0);

  // Reloading from localStorage restores persisted preferences
  TabletopAudio._prefs = { volume: 1, muted: false };
  TabletopAudio.loadPrefs();
  assert.deepEqual(TabletopAudio.getPrefs(), { volume: 0.4, muted: true });

  // Calling playback methods in Node (no AudioContext) never throws
  assert.doesNotThrow(() => {
    TabletopAudio.setMuted(false);
    TabletopAudio.playTokenPickup(1);
    TabletopAudio.playTokenSlideTick(1);
    TabletopAudio.playTokenDrop(3);
    TabletopAudio.playWoodTap(0.5);
  });
});

test('S1-RED: soundPackModel normalizes themes, resolves candidate URLs with slate fallback, and differentiates door profiles', () => {
  assert.equal(normalizeSoundTheme('light'), 'parchment');
  assert.equal(normalizeSoundTheme('scifi'), 'scifi');
  assert.equal(normalizeSoundTheme('horror'), 'horror');
  assert.equal(normalizeSoundTheme('unknown-theme'), 'slate');

  assert.deepEqual(resolveSoundAssetCandidates('horror', 'door_open'), [
    'assets/audio/packs/horror/door_open.ogg',
    'assets/audio/packs/horror/door_open.mp3',
    'assets/audio/packs/slate/door_open.ogg',
    'assets/audio/packs/slate/door_open.mp3'
  ]);
  assert.deepEqual(resolveSoundAssetCandidates('slate', 'door_close'), [
    'assets/audio/packs/slate/door_close.ogg',
    'assets/audio/packs/slate/door_close.mp3'
  ]);
  assert.deepEqual(resolveSoundAssetCandidates('fantasy', 'non_existent_event'), []);

  const rateLow = computeSamplePlaybackRate(0, 0.06);
  const rateHigh = computeSamplePlaybackRate(1, 0.06);
  assert.ok(rateLow < 1 && rateHigh > 1);
  assert.ok(rateLow >= 0.85 && rateHigh <= 1.15);

  const horrorDoor = getThemeProceduralDoorProfile('horror', 'open');
  const scifiDoor = getThemeProceduralDoorProfile('scifi', 'open');
  const fantasyDoor = getThemeProceduralDoorProfile('fantasy', 'open');
  const slateDoor = getThemeProceduralDoorProfile('slate', 'open');

  assert.equal(horrorDoor.style, 'creak');
  assert.equal(scifiDoor.style, 'pneumatic');
  assert.equal(fantasyDoor.style, 'heavy_wood');
  assert.equal(slateDoor.style, 'neutral');
  assert.ok(horrorDoor.durationSec > slateDoor.durationSec);
  assert.ok(scifiDoor.noiseFreqHz > horrorDoor.noiseFreqHz);
});

test('S1-RED: TabletopAudio tracks active theme, safely handles playDoorSfx in Node, and caches failed sample URLs', async () => {
  TabletopAudio.setTheme('horror');
  assert.equal(TabletopAudio.getTheme(), 'horror');
  TabletopAudio.setTheme('light');
  assert.equal(TabletopAudio.getTheme(), 'parchment');

  assert.doesNotThrow(() => {
    TabletopAudio.playDoorSfx('open');
    TabletopAudio.playDoorSfx('close');
    TabletopAudio.playDoorSfx('locked');
  });

  // Simulate preload with 404 fetch: never throws and records failed URLs without retrying
  const origFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return { ok: false, status: 404 };
  };
  try {
    TabletopAudio._failedUrls?.clear?.();
    TabletopAudio._bufferCache?.clear?.();
    const fakeCtx = { decodeAudioData: async () => ({}) };
    await TabletopAudio._preloadSample(fakeCtx, 'scifi', 'door_open');
    const firstCalls = fetchCalls;
    assert.ok(firstCalls >= 2, 'should probe theme and fallback candidate URLs');
    await TabletopAudio._preloadSample(fakeCtx, 'scifi', 'door_open');
    assert.equal(fetchCalls, firstCalls, 'failed 404 URLs must not be retried');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('S1-RED: Service.setTheme syncs TabletopAudio and toggleDoor / toggleDoorLocked emit door SFX', () => {
  Service.listeners = [];
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.isHostGm = true;
  Service.state.walls = [
    { id: 'w-door-1', x1: 100, y1: 100, x2: 200, y2: 100, kind: 'wall', door: 'normal', open: false, locked: false }
  ];

  Service.setTheme('scifi');
  assert.equal(TabletopAudio.getTheme(), 'scifi');

  const played = [];
  const origPlayDoor = TabletopAudio.playDoorSfx;
  TabletopAudio.playDoorSfx = (action, theme) => {
    played.push({ action, theme });
  };
  try {
    Service.toggleDoor('w-door-1');
    Service.toggleDoor('w-door-1');
    Service.toggleDoorLocked('w-door-1');

    // Player clicking a locked door triggers 'locked' SFX
    Service.state.role = 'player';
    Service.toggleDoor('w-door-1');

    assert.deepEqual(played, [
      { action: 'open', theme: 'scifi' },
      { action: 'close', theme: 'scifi' },
      { action: 'locked', theme: 'scifi' },
      { action: 'locked', theme: 'scifi' }
    ]);
  } finally {
    TabletopAudio.playDoorSfx = origPlayDoor;
  }
});
