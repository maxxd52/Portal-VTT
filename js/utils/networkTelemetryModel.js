/* ==========================================================================
   NETWORK TELEMETRY MODEL: PURE PAYLOAD & WEBRTC STATS AGGREGATION
   Zero DOM access, zero side effects — safe for Node unit tests.
   ========================================================================== */

const utf8Encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;

/**
 * Estimates UTF-8 byte length of a string or JSON-serializable payload.
 * @param {any} payload
 * @returns {number}
 */
export function estimatePayloadBytes(payload) {
  if (payload === undefined || payload === null) return 0;
  try {
    const str = typeof payload === 'string' ? payload : JSON.stringify(payload);
    if (!str) return 0;
    if (utf8Encoder) return utf8Encoder.encode(str).length;
    return str.length;
  } catch (_) {
    return 0;
  }
}

/**
 * Creates a fresh telemetry accumulator state.
 * @param {number} [nowMs]
 */
export function createTelemetryState(nowMs = Date.now()) {
  return {
    startedAt: Number.isFinite(nowMs) ? nowMs : Date.now(),
    txBytes: 0,
    rxBytes: 0,
    txCount: 0,
    rxCount: 0,
    savedBytes: 0,
    savedCount: 0,
    byKind: {}
  };
}

/**
 * Records a transmitted, received, or deduplicated-saved packet into state.
 * @param {object} state
 * @param {object} entry
 */
export function recordTelemetryPacket(
  state,
  { direction, kind = 'UNKNOWN', bytes = 0, savedBytes = 0, nowMs = Date.now() } = {}
) {
  if (!state || typeof state !== 'object') return state;
  if (!state.byKind || typeof state.byKind !== 'object') state.byKind = {};

  const safeKind = String(kind || 'UNKNOWN').trim() || 'UNKNOWN';
  const safeBytes = Math.max(0, Math.round(Number(bytes) || 0));
  const safeSaved = Math.max(0, Math.round(Number(savedBytes) || 0));
  const ts = Number.isFinite(nowMs) ? nowMs : Date.now();

  if (!state.byKind[safeKind]) {
    state.byKind[safeKind] = {
      kind: safeKind,
      txBytes: 0,
      rxBytes: 0,
      txCount: 0,
      rxCount: 0,
      maxTxBytes: 0,
      maxRxBytes: 0,
      savedBytes: 0,
      lastAt: ts
    };
  }

  const bucket = state.byKind[safeKind];
  bucket.lastAt = ts;

  if (direction === 'tx') {
    state.txBytes += safeBytes;
    state.txCount += 1;
    bucket.txBytes += safeBytes;
    bucket.txCount += 1;
    if (safeBytes > bucket.maxTxBytes) bucket.maxTxBytes = safeBytes;
  } else if (direction === 'rx') {
    state.rxBytes += safeBytes;
    state.rxCount += 1;
    bucket.rxBytes += safeBytes;
    bucket.rxCount += 1;
    if (safeBytes > bucket.maxRxBytes) bucket.maxRxBytes = safeBytes;
  }

  if (safeSaved > 0) {
    state.savedBytes += safeSaved;
    state.savedCount += 1;
    bucket.savedBytes += safeSaved;
  }

  return state;
}

/**
 * Summarizes an RTCStatsReport iterable/array into transport route and byte totals.
 * @param {Iterable<any>} statsEntries
 */
export function summarizeWebRtcStats(statsEntries) {
  const localCandidates = new Map();
  const remoteCandidates = new Map();
  const candidatePairs = [];
  let audioTxBytes = 0;
  let audioRxBytes = 0;
  let dcTxBytes = 0;
  let dcRxBytes = 0;
  let dcMessagesSent = 0;
  let dcMessagesReceived = 0;

  if (statsEntries && typeof statsEntries[Symbol.iterator] === 'function') {
    for (const stat of statsEntries) {
      if (!stat || typeof stat !== 'object') continue;
      if (stat.type === 'local-candidate' && stat.id) {
        localCandidates.set(stat.id, stat);
      } else if (stat.type === 'remote-candidate' && stat.id) {
        remoteCandidates.set(stat.id, stat);
      } else if (stat.type === 'candidate-pair') {
        candidatePairs.push(stat);
      } else if (stat.type === 'outbound-rtp' && (stat.kind === 'audio' || stat.mediaType === 'audio')) {
        audioTxBytes += Math.max(0, Number(stat.bytesSent) || 0);
      } else if (stat.type === 'inbound-rtp' && (stat.kind === 'audio' || stat.mediaType === 'audio')) {
        audioRxBytes += Math.max(0, Number(stat.bytesReceived) || 0);
      } else if (stat.type === 'data-channel') {
        dcTxBytes += Math.max(0, Number(stat.bytesSent) || 0);
        dcRxBytes += Math.max(0, Number(stat.bytesReceived) || 0);
        dcMessagesSent += Math.max(0, Number(stat.messagesSent) || 0);
        dcMessagesReceived += Math.max(0, Number(stat.messagesReceived) || 0);
      }
    }
  }

  const activePair =
    candidatePairs.find(
      (p) =>
        p.state === 'succeeded' &&
        (p.nominated || p.selected || (Number(p.bytesSent) || 0) + (Number(p.bytesReceived) || 0) > 0)
    ) ||
    candidatePairs.find((p) => p.state === 'succeeded') ||
    null;

  let transportMode = 'unknown';
  let localCandidateType = '';
  let remoteCandidateType = '';
  let rttMs = null;

  if (activePair) {
    const lc = activePair.localCandidateId ? localCandidates.get(activePair.localCandidateId) : null;
    const rc = activePair.remoteCandidateId ? remoteCandidates.get(activePair.remoteCandidateId) : null;
    localCandidateType = String(lc?.candidateType || '');
    remoteCandidateType = String(rc?.candidateType || '');
    if (localCandidateType === 'relay' || remoteCandidateType === 'relay') {
      transportMode = 'turn-relay';
    } else if (localCandidateType || remoteCandidateType) {
      transportMode = 'p2p-direct';
    }
    if (Number.isFinite(activePair.currentRoundTripTime)) {
      rttMs = Math.max(0, Math.round(activePair.currentRoundTripTime * 1000));
    }
  }

  return {
    transportMode,
    localCandidateType,
    remoteCandidateType,
    rttMs,
    audioTxBytes,
    audioRxBytes,
    dcTxBytes,
    dcRxBytes,
    dcMessagesSent,
    dcMessagesReceived
  };
}

/**
 * Formats a byte count into human-readable B / KB / MB.
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Produces an immutable snapshot of DataChannel and WebRTC telemetry.
 * @param {object} state
 * @param {object} [opts]
 */
export function buildTelemetrySnapshot(
  state,
  { rtcPeers = [], activeDataPeers = 0, activeMediaCalls = 0, nowMs = Date.now() } = {}
) {
  const safeState = state && typeof state === 'object' ? state : createTelemetryState(nowMs);
  const startedAt = Number.isFinite(safeState.startedAt) ? safeState.startedAt : nowMs;
  const uptimeSec = Math.max(0, Math.round((nowMs - startedAt) / 1000));

  const kinds = Object.values(safeState.byKind || {})
    .map((b) => ({ ...b }))
    .sort((a, b) => b.txBytes + b.rxBytes - (a.txBytes + a.rxBytes));

  const peerList = Array.isArray(rtcPeers) ? rtcPeers.map((p) => ({ ...p })) : [];
  let directCount = 0;
  let relayCount = 0;
  let audioTxBytes = 0;
  let audioRxBytes = 0;
  let dcTxBytes = 0;
  let dcRxBytes = 0;
  const rtts = [];

  for (const p of peerList) {
    if (p.transportMode === 'turn-relay') relayCount += 1;
    else if (p.transportMode === 'p2p-direct') directCount += 1;
    audioTxBytes += Math.max(0, Number(p.audioTxBytes) || 0);
    audioRxBytes += Math.max(0, Number(p.audioRxBytes) || 0);
    dcTxBytes += Math.max(0, Number(p.dcTxBytes) || 0);
    dcRxBytes += Math.max(0, Number(p.dcRxBytes) || 0);
    if (Number.isFinite(p.rttMs)) rtts.push(p.rttMs);
  }

  const avgRttMs = rtts.length > 0 ? Math.round(rtts.reduce((acc, v) => acc + v, 0) / rtts.length) : null;

  return {
    uptimeSec,
    txBytes: Math.max(0, Number(safeState.txBytes) || 0),
    rxBytes: Math.max(0, Number(safeState.rxBytes) || 0),
    txCount: Math.max(0, Number(safeState.txCount) || 0),
    rxCount: Math.max(0, Number(safeState.rxCount) || 0),
    savedBytes: Math.max(0, Number(safeState.savedBytes) || 0),
    savedCount: Math.max(0, Number(safeState.savedCount) || 0),
    activeDataPeers: Math.max(0, Number(activeDataPeers) || 0),
    activeMediaCalls: Math.max(0, Number(activeMediaCalls) || 0),
    kinds,
    rtcSummary: {
      usingTurn: relayCount > 0,
      directCount,
      relayCount,
      audioTxBytes,
      audioRxBytes,
      dcTxBytes,
      dcRxBytes,
      rttMs: avgRttMs,
      peers: peerList
    }
  };
}
