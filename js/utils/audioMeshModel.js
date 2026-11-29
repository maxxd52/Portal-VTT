/* ==========================================================================
   AUDIO MESH MODEL: PURE WEBRTC VOICE MESH, VAD HYSTERESIS & PREFS
   Zero DOM access, zero side effects — safe for Node unit tests.
   ========================================================================== */

export const DEFAULT_ICE_SERVERS = Object.freeze([
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
]);

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Deterministic glare-free tie-breaker: the lexically smaller peerId dials.
 */
export function shouldInitiateCall(localPeerId, remotePeerId) {
  const a = String(localPeerId || '').trim();
  const b = String(remotePeerId || '').trim();
  if (!a || !b || a === b) return false;
  return a < b;
}

/**
 * Computes which remote peers to dial and which active calls to hang up.
 */
export function computeVoiceDialPlan({
  localPeerId = '',
  localJoined = false,
  voicePeers = new Map(),
  activeCallPeerIds = []
} = {}) {
  const activeSet = new Set(Array.from(activeCallPeerIds || []).filter(Boolean));
  const peerEntries =
    voicePeers instanceof Map
      ? Array.from(voicePeers.values())
      : Array.isArray(voicePeers)
        ? voicePeers
        : [];

  if (!localJoined || !localPeerId) {
    return {
      toDial: [],
      toHangup: Array.from(activeSet)
    };
  }

  const joinedByPeerId = new Map();
  for (const entry of peerEntries) {
    if (!entry || !entry.joined) continue;
    const pid = String(entry.peerId || '').trim();
    if (!pid || pid === localPeerId) continue;
    joinedByPeerId.set(pid, entry);
  }

  const toDial = [];
  for (const [remotePeerId, entry] of joinedByPeerId.entries()) {
    if (activeSet.has(remotePeerId)) continue;
    if (shouldInitiateCall(localPeerId, remotePeerId)) {
      toDial.push({
        clientId: String(entry.clientId || ''),
        peerId: remotePeerId
      });
    }
  }

  const toHangup = [];
  for (const activePeerId of activeSet) {
    if (!joinedByPeerId.has(activePeerId)) {
      toHangup.push(activePeerId);
    }
  }

  return { toDial, toHangup };
}

/**
 * Normalizes persisted voice/music mixer preferences.
 */
export function normalizeVoicePrefs(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const rawVoice = Number(obj.voiceVolume);
  const rawMusic = Number(obj.musicVolume);
  const voiceVolume = Number.isFinite(rawVoice) ? Number(clamp(rawVoice, 0, 1).toFixed(2)) : 1;
  const musicVolume = Number.isFinite(rawMusic) ? Number(clamp(rawMusic, 0, 1).toFixed(2)) : 0.55;
  return {
    voiceVolume,
    musicVolume,
    deafened: Boolean(obj.deafened),
    inputDeviceId: String(obj.inputDeviceId || '').trim()
  };
}

/**
 * Hysteresis gate for local voice activity detection (VAD).
 */
export function computeSpeakingState(rmsLevel, currentlySpeaking = false, opts = {}) {
  const rms = Number(rmsLevel);
  if (!Number.isFinite(rms) || rms < 0) return false;
  const openThreshold = Number.isFinite(Number(opts.openThreshold)) ? Number(opts.openThreshold) : 0.035;
  const closeThreshold = Number.isFinite(Number(opts.closeThreshold)) ? Number(opts.closeThreshold) : 0.018;
  return currentlySpeaking ? rms > closeThreshold : rms >= openThreshold;
}

/**
 * Sanitizes incoming VOICE_STATE DataChannel payloads.
 */
export function sanitizeVoiceStatePayload(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const clientId = String(msg.clientId || '').trim();
  if (!clientId) return null;
  return {
    clientId,
    peerId: String(msg.peerId || '').trim(),
    seatKey: String(msg.seatKey || '').trim(),
    joined: Boolean(msg.joined),
    muted: Boolean(msg.muted),
    speaking: Boolean(msg.speaking)
  };
}
