/* ==========================================================================
   P2P / BROADCAST + WEBRTC SYNC BRIDGE (LOCAL Y ONLINE ENTRE NAVEGADORES)
   ========================================================================== */

import { DEFAULT_ICE_SERVERS, normalizeIceServers } from '../utils/audioMeshModel.js?v=20261227a1';
import {
  buildTelemetrySnapshot,
  createTelemetryState,
  estimatePayloadBytes,
  recordTelemetryPacket,
  summarizeWebRtcStats
} from '../utils/networkTelemetryModel.js?v=20261227a1';

const HOST_ONLY_BROADCAST_KINDS = new Set([
  'WORLD_SYNC',
  'ASSIGN_SEAT',
  'MUSIC_STATE',
  'HANDOUT_SHOW',
  'HANDOUT_CLOSE',
  'PUBLIC_CLOCKS_SYNC',
  'JOURNAL_PRESENT',
  'JOURNAL_PRESENT_CLOSE',
  'JOURNAL_REVEALS_SYNC',
  'ROLL_REQUEST'
]);

export const RealtimeBridge = {
  channel: null,
  roomCode: '',
  onMessageCb: null,
  getRoleFn: () => 'gm',
  peer: null,
  localPeerId: '',
  hostConns: new Set(),
  seatConns: new Map(),
  mediaCalls: new Map(),
  onIncomingCallCb: null,
  onPeerOpenCb: null,
  onDisconnectCb: null,
  clientConn: null,
  pendingQueue: [],
  reconnectTimer: null,
  _dialTimer: null,
  _signalingTimer: null,
  _dialTimeoutMs: 6500,
  _clientMetaProvider: null,
  _unloadBound: false,
  _connectSeq: 0,
  _seenMsgIds: new Set(),
  _iceServerProvider: null,
  _iceProviderTimeoutMs: 2500,
  _telemetry: createTelemetryState(),

  resetTelemetry() {
    this._telemetry = createTelemetryState();
  },

  recordTelemetrySavings(kind, savedBytes) {
    const bytes = Math.max(0, Math.round(Number(savedBytes) || 0));
    if (bytes <= 0) return;
    recordTelemetryPacket(this._telemetry, {
      direction: 'saved',
      kind: kind || 'WORLD_SYNC',
      bytes: 0,
      savedBytes: bytes
    });
  },

  _getActiveDataPeerCount() {
    let count = 0;
    this.hostConns.forEach((c) => {
      if (c && c.open) count += 1;
    });
    if (this.clientConn && this.clientConn.open) count += 1;
    return count;
  },

  getTelemetrySnapshot() {
    return buildTelemetrySnapshot(this._telemetry, {
      activeDataPeers: this._getActiveDataPeerCount(),
      activeMediaCalls: this.mediaCalls instanceof Map ? this.mediaCalls.size : 0
    });
  },

  async collectWebRtcStats() {
    const pcEntries = [];
    const seen = new Set();
    const addPc = (pc, label) => {
      if (!pc || seen.has(pc) || typeof pc.getStats !== 'function') return;
      seen.add(pc);
      pcEntries.push({ pc, label });
    };

    this.hostConns.forEach((conn) => {
      const meta = this.seatConns instanceof Map ? this.seatConns.get(conn) : null;
      const label = meta?.seatKey ? `data:${meta.seatKey}` : `data:${conn?.peer || 'peer'}`;
      addPc(conn?.peerConnection, label);
    });
    if (this.clientConn) {
      addPc(this.clientConn?.peerConnection, 'data:host');
    }
    if (this.mediaCalls instanceof Map) {
      for (const [key, call] of this.mediaCalls.entries()) {
        addPc(call?.peerConnection, `media:${key}`);
      }
    }

    const rtcPeers = [];
    for (const { pc, label } of pcEntries) {
      try {
        const report = await pc.getStats();
        const entries = report && typeof report.values === 'function' ? Array.from(report.values()) : [];
        rtcPeers.push({ label, ...summarizeWebRtcStats(entries) });
      } catch (_) {}
    }

    return buildTelemetrySnapshot(this._telemetry, {
      rtcPeers,
      activeDataPeers: this._getActiveDataPeerCount(),
      activeMediaCalls: this.mediaCalls instanceof Map ? this.mediaCalls.size : 0
    });
  },

  setIceServerProvider(providerFn, { timeoutMs = 2500 } = {}) {
    this._iceServerProvider = typeof providerFn === 'function' ? providerFn : null;
    const parsedTimeout = Number(timeoutMs);
    this._iceProviderTimeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 2500;
  },

  setClientMetaProvider(providerFn) {
    this._clientMetaProvider = typeof providerFn === 'function' ? providerFn : null;
  },

  async resolveIceServers(roomCode = '') {
    if (typeof this._iceServerProvider !== 'function') {
      return DEFAULT_ICE_SERVERS.map((s) => ({ ...s }));
    }
    const timeoutMs = this._iceProviderTimeoutMs || 2500;
    let timerId = null;
    try {
      const result = await Promise.race([
        Promise.resolve().then(() => this._iceServerProvider(roomCode)),
        new Promise((_, reject) => {
          timerId = setTimeout(() => reject(new Error('ICE provider timeout')), timeoutMs);
        })
      ]);
      return normalizeIceServers(result, DEFAULT_ICE_SERVERS);
    } catch (_) {
      return DEFAULT_ICE_SERVERS.map((s) => ({ ...s }));
    } finally {
      if (timerId !== null) clearTimeout(timerId);
    }
  },

  getLocalPeerId() {
    return this.localPeerId || this.peer?.id || '';
  },

  setMediaHandlers({ onIncomingCall, onPeerOpen, onDisconnect } = {}) {
    this.onIncomingCallCb = typeof onIncomingCall === 'function' ? onIncomingCall : null;
    this.onPeerOpenCb = typeof onPeerOpen === 'function' ? onPeerOpen : null;
    this.onDisconnectCb = typeof onDisconnect === 'function' ? onDisconnect : null;
  },

  trackMediaCall(key, call) {
    if (!key || !call) return;
    if (!(this.mediaCalls instanceof Map)) this.mediaCalls = new Map();
    const prev = this.mediaCalls.get(key);
    if (prev && prev !== call) {
      try { prev.close(); } catch (_) {}
    }
    this.mediaCalls.set(key, call);
  },

  closeMediaCall(key) {
    if (!key || !(this.mediaCalls instanceof Map)) return;
    const call = this.mediaCalls.get(key);
    this.mediaCalls.delete(key);
    if (call) {
      try { call.close(); } catch (_) {}
    }
  },

  closeAllMediaCalls() {
    if (!(this.mediaCalls instanceof Map)) {
      this.mediaCalls = new Map();
      return;
    }
    for (const call of this.mediaCalls.values()) {
      try { call.close(); } catch (_) {}
    }
    this.mediaCalls.clear();
  },

  callPeer(remotePeerId, stream, metadata = {}, extraOptions = {}) {
    if (!remotePeerId || !stream || !this.peer || this.peer.destroyed) return null;
    try {
      const callOpts = { metadata };
      if (typeof extraOptions?.sdpTransform === 'function') {
        callOpts.sdpTransform = extraOptions.sdpTransform;
      }
      return this.peer.call(remotePeerId, stream, callOpts);
    } catch (_) {
      return null;
    }
  },

  registerPeerMeta(conn, meta = {}) {
    if (!conn) return;
    if (!(this.seatConns instanceof Map)) this.seatConns = new Map();
    const prev = this.seatConns.get(conn) || {};
    const inviteId = meta.inviteId !== undefined ? String(meta.inviteId || '') : (prev.inviteId || '');
    const clientId = meta.clientId !== undefined ? String(meta.clientId || '') : (prev.clientId || '');
    const role = meta.role !== undefined ? String(meta.role || 'player') : (prev.role || 'player');
    const explicitSeat = meta.seatKey !== undefined ? String(meta.seatKey || '') : '';
    const seatKey = explicitSeat || inviteId || (clientId ? `peer:${clientId}` : prev.seatKey || '');
    this.seatConns.set(conn, { seatKey, inviteId, clientId, role });
  },

  rebindClientSeat(clientId, nextInviteId, oldSeatKey = '') {
    if (!nextInviteId || !(this.seatConns instanceof Map)) return;
    for (const meta of this.seatConns.values()) {
      if (!meta) continue;
      if ((clientId && meta.clientId === clientId) || (oldSeatKey && meta.seatKey === oldSeatKey)) {
        meta.inviteId = nextInviteId;
        meta.seatKey = nextInviteId;
      }
    }
  },

  _checkAndMarkMsgId(msgId) {
    if (!msgId) return false;
    if (!(this._seenMsgIds instanceof Set)) this._seenMsgIds = new Set();
    if (this._seenMsgIds.has(msgId)) return true;
    this._seenMsgIds.add(msgId);
    if (this._seenMsgIds.size > 240) {
      const oldest = this._seenMsgIds.values().next().value;
      if (oldest) this._seenMsgIds.delete(oldest);
    }
    return false;
  },

  getHostPeerId(roomCode) {
    const clean = String(roomCode || 'MESA01').toLowerCase().replace(/[^a-z0-9]/g, '');
    return `portal-vtt-${clean || 'mesa01'}-gm`;
  },

  disconnect() {
    this._connectSeq += 1;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    clearTimeout(this._dialTimer);
    this._dialTimer = null;
    clearTimeout(this._signalingTimer);
    this._signalingTimer = null;
    this.closeAllMediaCalls();
    this.localPeerId = '';
    try { this.onDisconnectCb?.(); } catch (_) {}
    if (this.channel) {
      try {
        this.channel.close();
      } catch (_) {}
      this.channel = null;
    }
    this.hostConns.forEach((c) => {
      try { c.close(); } catch (_) {}
    });
    this.hostConns.clear();
    if (this.seatConns instanceof Map) this.seatConns.clear();
    if (this.clientConn) {
      try { this.clientConn.close(); } catch (_) {}
      this.clientConn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch (_) {}
      this.peer = null;
    }
    this.pendingQueue = [];
  },

  connect(roomCode, onMessage, getRoleFn = () => 'gm') {
    this.disconnect();
    const seq = this._connectSeq;
    this.roomCode = roomCode;
    this.onMessageCb = onMessage;
    this.getRoleFn = typeof getRoleFn === 'function' ? getRoleFn : () => 'gm';

    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(`portal_${roomCode}`);
      this.channel.onmessage = (ev) => {
        const data = ev.data;
        if (!data || !this.onMessageCb) return;
        if (data._msgId && this._checkAndMarkMsgId(data._msgId)) return;
        recordTelemetryPacket(this._telemetry, {
          direction: 'rx',
          kind: typeof data === 'object' ? (data.kind || 'UNKNOWN') : 'RAW',
          bytes: estimatePayloadBytes(data)
        });
        this.onMessageCb(data);
      };
    }

    if (typeof window !== 'undefined' && typeof window.Peer === 'function') {
      this.initPeerTransport(roomCode, seq);
    }
  },

  getClientReconnectDelayMs(attempt = 0) {
    return attempt <= 0 ? 700 : attempt === 1 ? 1500 : 2500;
  },

  initPeerTransport(roomCode, seq, forceClient = false, retryCount = 0) {
    if (seq !== this._connectSeq) return;
    const role = this.getRoleFn();
    const isHostRole = role === 'gm' && !forceClient;
    const hostPeerId = this.getHostPeerId(roomCode);

    if (typeof this._iceServerProvider !== 'function') {
      this._createPeerInstance(roomCode, seq, isHostRole, hostPeerId, DEFAULT_ICE_SERVERS, retryCount);
      return;
    }

    this.resolveIceServers(roomCode).then((iceServers) => {
      if (seq !== this._connectSeq) return;
      this._createPeerInstance(roomCode, seq, isHostRole, hostPeerId, iceServers, retryCount);
    });
  },

  _createPeerInstance(roomCode, seq, isHostRole, hostPeerId, iceServers, retryCount = 0) {
    if (seq !== this._connectSeq) return;
    if (!this._unloadBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this._unloadBound = true;
      const cleanupOnUnload = () => {
        if (this.peer && !this.peer.destroyed) {
          try { this.peer.destroy(); } catch (_) {}
        }
      };
      window.addEventListener('pagehide', cleanupOnUnload);
      window.addEventListener('beforeunload', cleanupOnUnload);
    }
    try {
      const peerConfig = { config: { iceServers, iceCandidatePoolSize: 4 } };
      const peer = isHostRole ? new window.Peer(hostPeerId, peerConfig) : new window.Peer(undefined, peerConfig);
      this.peer = peer;

      peer.on('call', (call) => {
        if (seq !== this._connectSeq) return;
        this.onIncomingCallCb?.(call);
      });

      if (isHostRole) {
        peer.on('open', (id) => {
          if (seq !== this._connectSeq) return;
          this.localPeerId = id || peer.id || hostPeerId;
          this.onPeerOpenCb?.(this.localPeerId);
        });

        peer.on('connection', (conn) => {
          this.hostConns.add(conn);
          conn.on('data', (data) => {
            if (!data || seq !== this._connectSeq) return;
            if (data._msgId && this._checkAndMarkMsgId(data._msgId)) return;
            recordTelemetryPacket(this._telemetry, {
              direction: 'rx',
              kind: typeof data === 'object' ? (data.kind || 'UNKNOWN') : 'RAW',
              bytes: estimatePayloadBytes(data)
            });
            if (typeof data === 'object' && (data.seatKey || data.inviteId || data.clientId || data.role)) {
              this.registerPeerMeta(conn, {
                seatKey: data.seatKey,
                inviteId: data.inviteId,
                clientId: data.clientId,
                role: 'player'
              });
            }
            if (typeof data === 'object' && HOST_ONLY_BROADCAST_KINDS.has(data.kind)) {
              return;
            }
            const handled = this.onMessageCb ? this.onMessageCb(data) : undefined;
            if (handled === false) return;
            if (data.hostOnly || data.targetSeatKey) return;
            if (data.kind === 'CHAT_MESSAGE' && data.message?.channel === 'whisper') {
              const wTarget =
                data.message.targetSeatKey ||
                data.message.targetInviteId ||
                (data.message.targetClientId ? `peer:${data.message.targetClientId}` : '');
              if (wTarget === 'gm') return;
              this.hostConns.forEach((other) => {
                if (other === conn || !other.open) return;
                const meta = this.seatConns instanceof Map ? this.seatConns.get(other) : null;
                if (!wTarget || (meta && (meta.seatKey === wTarget || meta.inviteId === wTarget))) {
                  try { other.send(data); } catch (_) {}
                }
              });
              return;
            }
            this.hostConns.forEach((other) => {
              if (other !== conn && other.open) {
                try { other.send(data); } catch (_) {}
              }
            });
          });
          conn.on('close', () => {
            this.hostConns.delete(conn);
            if (this.seatConns instanceof Map) this.seatConns.delete(conn);
          });
          conn.on('error', () => {
            this.hostConns.delete(conn);
            if (this.seatConns instanceof Map) this.seatConns.delete(conn);
          });
        });

        peer.on('disconnected', () => {
          if (seq !== this._connectSeq || peer.destroyed) return;
          clearTimeout(this._signalingTimer);
          this._signalingTimer = setTimeout(() => {
            if (seq !== this._connectSeq || peer.destroyed || !peer.disconnected) return;
            try { peer.reconnect(); } catch (_) {}
          }, 1000);
        });

        peer.on('error', (err) => {
          if (seq !== this._connectSeq) return;
          if (err && err.type === 'unavailable-id') {
            try { peer.destroy(); } catch (_) {}
            this.peer = null;
            if (retryCount < 5) {
              const delayMs = Math.min(2000, 900 + retryCount * 350);
              this.reconnectTimer = setTimeout(() => this.initPeerTransport(roomCode, seq, false, retryCount + 1), delayMs);
            } else {
              this.initPeerTransport(roomCode, seq, true, 0);
            }
          }
        });
      } else {
        let dialAttempts = 0;
        const dialHost = () => {
          if (seq !== this._connectSeq || !this.peer || this.peer.destroyed) return;
          if (this.peer.disconnected) {
            try { this.peer.reconnect(); } catch (_) {}
          }
          clearTimeout(this._dialTimer);
          this._dialTimer = null;
          const conn = peer.connect(hostPeerId, { reliable: true });
          this.clientConn = conn;
          let retried = false;
          const scheduleRetry = () => {
            if (retried || seq !== this._connectSeq) return;
            retried = true;
            clearTimeout(this._dialTimer);
            this._dialTimer = null;
            if (this.clientConn === conn) this.clientConn = null;
            clearTimeout(this.reconnectTimer);
            const delayMs = this.getClientReconnectDelayMs(dialAttempts);
            dialAttempts += 1;
            this.reconnectTimer = setTimeout(dialHost, delayMs);
          };
          const dialTimeout = Number(this._dialTimeoutMs) || 6500;
          this._dialTimer = setTimeout(() => {
            if (seq !== this._connectSeq || conn.open) return;
            try { conn.close(); } catch (_) {}
            scheduleRetry();
          }, dialTimeout);
          if (conn.peerConnection && typeof conn.peerConnection.addEventListener === 'function') {
            conn.peerConnection.addEventListener('iceconnectionstatechange', () => {
              if (seq !== this._connectSeq || conn.open) return;
              if (conn.peerConnection?.iceConnectionState === 'failed') {
                try { conn.close(); } catch (_) {}
                scheduleRetry();
              }
            });
          }
          conn.on('open', () => {
            if (seq !== this._connectSeq) return;
            clearTimeout(this._dialTimer);
            this._dialTimer = null;
            dialAttempts = 0;
            const meta = typeof this._clientMetaProvider === 'function' ? (this._clientMetaProvider() || {}) : {};
            try {
              conn.send({
                kind: 'SYNC_REQUEST',
                role: 'player',
                ...(meta.seatKey ? { seatKey: String(meta.seatKey) } : {}),
                ...(meta.inviteId ? { inviteId: String(meta.inviteId) } : {}),
                ...(meta.clientId ? { clientId: String(meta.clientId) } : {})
              });
            } catch (_) {}
            while (this.pendingQueue.length > 0) {
              const item = this.pendingQueue.shift();
              try { conn.send(item); } catch (_) {}
            }
          });
          conn.on('data', (data) => {
            if (!data || seq !== this._connectSeq || !this.onMessageCb) return;
            if (data._msgId && this._checkAndMarkMsgId(data._msgId)) return;
            recordTelemetryPacket(this._telemetry, {
              direction: 'rx',
              kind: typeof data === 'object' ? (data.kind || 'UNKNOWN') : 'RAW',
              bytes: estimatePayloadBytes(data)
            });
            this.onMessageCb(data);
          });
          conn.on('close', scheduleRetry);
          conn.on('error', scheduleRetry);
        };

        peer.on('open', (id) => {
          if (seq !== this._connectSeq) return;
          this.localPeerId = id || peer.id || '';
          this.onPeerOpenCb?.(this.localPeerId);
          dialHost();
        });
        peer.on('disconnected', () => {
          if (seq !== this._connectSeq || peer.destroyed) return;
          clearTimeout(this._signalingTimer);
          this._signalingTimer = setTimeout(() => {
            if (seq !== this._connectSeq || peer.destroyed || !peer.disconnected) return;
            try { peer.reconnect(); } catch (_) {}
          }, 800);
        });
        peer.on('error', () => {
          if (seq !== this._connectSeq) return;
          if (this.clientConn && this.clientConn.open) return;
          clearTimeout(this.reconnectTimer);
          const delayMs = this.getClientReconnectDelayMs(dialAttempts);
          dialAttempts += 1;
          this.reconnectTimer = setTimeout(dialHost, delayMs);
        });
      }
    } catch (_) {}
  },

  send(payload) {
    if (!payload) return;
    let wirePayload = payload;
    if (typeof payload === 'object') {
      const msgId = payload._msgId || `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      this._checkAndMarkMsgId(msgId);
      wirePayload = payload._msgId ? payload : { ...payload, _msgId: msgId };
    }
    const kind = typeof wirePayload === 'object' ? (wirePayload.kind || 'UNKNOWN') : 'RAW';
    const wireBytes = estimatePayloadBytes(wirePayload);
    let webrtcSends = 0;

    if (this.channel) {
      try {
        this.channel.postMessage(wirePayload);
      } catch (_) {}
    }
    const targetSeat = typeof wirePayload === 'object' ? String(wirePayload.targetSeatKey || '') : '';
    const hostOnly = typeof wirePayload === 'object' ? Boolean(wirePayload.hostOnly) : false;
    const spectatorOnly = typeof wirePayload === 'object' ? Boolean(wirePayload.spectatorOnly) : false;
    if (this.hostConns.size > 0 && !hostOnly) {
      this.hostConns.forEach((conn) => {
        if (!conn.open) return;
        const meta = this.seatConns instanceof Map ? this.seatConns.get(conn) : null;
        if (targetSeat) {
          if (!meta || (meta.seatKey !== targetSeat && meta.inviteId !== targetSeat)) return;
        } else if (spectatorOnly && meta && meta.seatKey) {
          return;
        }
        try {
          conn.send(wirePayload);
          webrtcSends += 1;
        } catch (_) {}
      });
    }
    if (this.clientConn) {
      if (this.clientConn.open) {
        try {
          this.clientConn.send(wirePayload);
          webrtcSends += 1;
        } catch (_) {}
      } else {
        if (this.pendingQueue.length > 25) this.pendingQueue.shift();
        this.pendingQueue.push(wirePayload);
      }
    }

    if (webrtcSends > 0) {
      for (let i = 0; i < webrtcSends; i += 1) {
        recordTelemetryPacket(this._telemetry, { direction: 'tx', kind, bytes: wireBytes });
      }
    } else if (this.channel) {
      recordTelemetryPacket(this._telemetry, { direction: 'tx', kind, bytes: wireBytes });
    }
  },

  sendToSeat(seatKey, payload) {
    if (!seatKey || !payload || typeof payload !== 'object') return;
    this.send({ ...payload, targetSeatKey: seatKey });
  },

  sendToHost(payload) {
    if (!payload || typeof payload !== 'object') return;
    this.send({ ...payload, hostOnly: true });
  }
};
