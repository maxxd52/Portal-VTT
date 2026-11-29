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

/**
 * Optimizes Opus fmtp parameters in a WebRTC SDP for low-bandwidth voice (DTX + 32 kbps mono).
 * Idempotent and preserves original line endings (\r\n vs \n).
 */
export function optimizeOpusVoiceSdp(sdp, opts = {}) {
  if (typeof sdp !== 'string' || !sdp.trim()) return sdp;
  const lineSep = sdp.includes('\r\n') ? '\r\n' : '\n';
  const lines = sdp.split(/\r?\n/);

  const rtpmapIdx = lines.findIndex((line) => /^a=rtpmap:(\d+)\s+opus\/48000(?:\/2)?$/i.test(line.trim()));
  if (rtpmapIdx < 0) return sdp;

  const ptMatch = lines[rtpmapIdx].trim().match(/^a=rtpmap:(\d+)\s+opus\/48000/i);
  const pt = ptMatch?.[1];
  if (!pt) return sdp;

  const maxAverageBitrate = Math.max(8000, Math.round(Number(opts.maxAverageBitrate) || 32000));
  const useDtx = opts.useDtx !== false ? '1' : '0';
  const stereo = opts.stereo === true ? '1' : '0';
  const useInbandFec = opts.useInbandFec !== false ? '1' : '0';

  const desiredParams = {
    usedtx: useDtx,
    maxaveragebitrate: String(maxAverageBitrate),
    stereo,
    useinbandfec: useInbandFec
  };

  const fmtpPrefix = `a=fmtp:${pt} `;
  const fmtpIdx = lines.findIndex((line) => line.startsWith(fmtpPrefix));

  if (fmtpIdx >= 0) {
    const rawParams = lines[fmtpIdx].slice(fmtpPrefix.length).trim();
    const parts = rawParams ? rawParams.split(';').map((p) => p.trim()).filter(Boolean) : [];
    const paramMap = new Map();
    for (const part of parts) {
      const eq = part.indexOf('=');
      if (eq > 0) {
        paramMap.set(part.slice(0, eq).trim().toLowerCase(), part.slice(eq + 1).trim());
      } else {
        paramMap.set(part, null);
      }
    }
    for (const [k, v] of Object.entries(desiredParams)) {
      paramMap.set(k, v);
    }
    const merged = Array.from(paramMap.entries()).map(([k, v]) => (v === null ? k : `${k}=${v}`));
    lines[fmtpIdx] = `${fmtpPrefix}${merged.join(';')}`;
  } else {
    const injected = Object.entries(desiredParams).map(([k, v]) => `${k}=${v}`).join(';');
    lines.splice(rtpmapIdx + 1, 0, `${fmtpPrefix}${injected}`);
  }

  return lines.join(lineSep);
}

/**
 * Validates and normalizes dynamic ICE servers (e.g. Cloudflare TURN) with STUN fallback.
 */
export function normalizeIceServers(rawServers, fallback = DEFAULT_ICE_SERVERS) {
  const list = Array.isArray(rawServers)
    ? rawServers
    : Array.isArray(rawServers?.iceServers)
      ? rawServers.iceServers
      : [];

  const valid = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const rawUrls = entry.urls;
    let urls = null;
    if (typeof rawUrls === 'string' && rawUrls.trim()) {
      urls = rawUrls.trim();
    } else if (Array.isArray(rawUrls)) {
      const cleanUrls = rawUrls.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean);
      if (cleanUrls.length > 0) urls = cleanUrls;
    }
    if (!urls) continue;

    const normalized = { urls };
    if (typeof entry.username === 'string' && entry.username.trim()) {
      normalized.username = entry.username.trim();
    }
    if (typeof entry.credential === 'string' && entry.credential.trim()) {
      normalized.credential = entry.credential.trim();
    }
    valid.push(normalized);
  }

  if (valid.length > 0) return valid;
  return Array.isArray(fallback) ? fallback.map((s) => ({ ...s })) : [...DEFAULT_ICE_SERVERS];
}
