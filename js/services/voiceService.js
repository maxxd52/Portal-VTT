/* ==========================================================================
   VOICE SERVICE: OPT-IN P2P WEBRTC FULL-MESH VOICE CHAT & PREFS
   ========================================================================== */

import {
  computeSpeakingState,
  computeVoiceDialPlan,
  normalizeVoicePrefs,
  optimizeOpusVoiceSdp,
  sanitizeVoiceStatePayload
} from '../utils/audioMeshModel.js?v=20261130a3';
import { RealtimeBridge } from './realtimeBridge.js?v=20261130a3';

const VOICE_PREFS_STORAGE_KEY = 'portal_voice_prefs_v1';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export const VoiceServiceMethods = {
  _ensureVoiceState() {
    if (!this.voiceState) {
      this.voiceState = {
        joined: false,
        joining: false,
        muted: false,
        speaking: false,
        autoplayBlocked: false,
        error: ''
      };
    }
    if (!this.voicePrefs) {
      this.voicePrefs = this.loadVoicePrefs();
    }
    if (!(this.voicePeers instanceof Map)) this.voicePeers = new Map();
    if (!(this._voiceCalls instanceof Map)) this._voiceCalls = new Map();
    if (!(this._voiceRemoteAudio instanceof Map)) this._voiceRemoteAudio = new Map();
    if (!(this._voiceRetryTimers instanceof Map)) this._voiceRetryTimers = new Map();
    if (!(this._voiceRetryCounts instanceof Map)) this._voiceRetryCounts = new Map();
  },

  loadVoicePrefs() {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(VOICE_PREFS_STORAGE_KEY) : null;
      if (raw) {
        this.voicePrefs = normalizeVoicePrefs(JSON.parse(raw));
        return { ...this.voicePrefs };
      }
    } catch (_) {}
    this.voicePrefs = normalizeVoicePrefs(null);
    return { ...this.voicePrefs };
  },

  _saveVoicePrefs() {
    this._ensureVoiceState();
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(VOICE_PREFS_STORAGE_KEY, JSON.stringify(this.voicePrefs));
      }
    } catch (_) {}
  },

  getVoicePrefs() {
    this._ensureVoiceState();
    return { ...this.voicePrefs };
  },

  setVoiceVolume(nextVol) {
    this._ensureVoiceState();
    this.voicePrefs = normalizeVoicePrefs({ ...this.voicePrefs, voiceVolume: nextVol });
    if (this.voicePrefs.voiceVolume > 0 && this.voicePrefs.deafened && Number(nextVol) > 0) {
      this.voicePrefs.deafened = false;
    }
    this._saveVoicePrefs();
    this._applyRemoteAudioSettings();
    this.unlockVoicePlayback?.();
    this.notify({ skipVaultSave: true });
    return { ...this.voicePrefs };
  },

  setMusicVolume(nextVol) {
    this._ensureVoiceState();
    this.voicePrefs = normalizeVoicePrefs({ ...this.voicePrefs, musicVolume: nextVol });
    this._saveVoicePrefs();
    this.applyMusicVolume?.();
    this.notify({ skipVaultSave: true });
    return { ...this.voicePrefs };
  },

  getVoiceSnapshot() {
    this._ensureVoiceState();
    return {
      joined: Boolean(this.voiceState.joined),
      joining: Boolean(this.voiceState.joining),
      muted: Boolean(this.voiceState.muted),
      deafened: Boolean(this.voicePrefs.deafened),
      speaking: Boolean(this.voiceState.speaking),
      autoplayBlocked: Boolean(this.voiceState.autoplayBlocked),
      error: String(this.voiceState.error || ''),
      localPeerId: RealtimeBridge.getLocalPeerId(),
      peers: Array.from(this.voicePeers.values()).map((p) => ({ ...p })),
      prefs: { ...this.voicePrefs }
    };
  },

  async joinVoice({ deviceId } = {}) {
    this._ensureVoiceState();
    if (this.voiceState.joined) return true;
    if (this.voiceState.joining) return false;

    const audioAccess = this.getTableAudioAccess?.();
    if (audioAccess && !audioAccess.allowed) {
      this.voiceState.error =
        audioAccess.reason === 'host-requires-pro'
          ? 'El audio en mesa requiere que el GM tenga plan mensual.'
          : 'El audio entre jugadores requiere plan mensual (Pro).';
      this.notify({ skipVaultSave: true });
      return false;
    }

    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
      this.voiceState.error = 'Este navegador no soporta micrófono WebRTC.';
      this.notify({ skipVaultSave: true });
      return false;
    }

    this.voiceState.joining = true;
    this.voiceState.error = '';
    this.notify({ skipVaultSave: true });

    const chosenDevice = deviceId !== undefined ? String(deviceId || '').trim() : this.voicePrefs.inputDeviceId;
    const audioConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    };
    if (chosenDevice) audioConstraints.deviceId = { exact: chosenDevice };

    const joinSeq = (this._voiceJoinSeq = (this._voiceJoinSeq || 0) + 1);
    try {
      const stream = await mediaDevices.getUserMedia({ audio: audioConstraints });
      if (joinSeq !== this._voiceJoinSeq) {
        for (const track of stream?.getTracks?.() || []) {
          try { track.stop(); } catch (_) {}
        }
        return false;
      }
      this._voiceLocalStream = stream;
      this.voiceState.joining = false;
      this.voiceState.joined = true;
      this.voiceState.muted = false;
      this.voiceState.speaking = false;
      this.voiceState.error = '';

      if (chosenDevice !== this.voicePrefs.inputDeviceId) {
        this.voicePrefs = normalizeVoicePrefs({ ...this.voicePrefs, inputDeviceId: chosenDevice });
        this._saveVoicePrefs();
      }

      this._startLocalVoiceVad();
      this.broadcastVoiceState();
      this.reconcileVoiceMesh();
      this.unlockVoicePlayback?.();
      this.notify({ skipVaultSave: true });
      return true;
    } catch (err) {
      this.voiceState.joining = false;
      this.voiceState.joined = false;
      const errName = err?.name || '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        this.voiceState.error = 'Permiso de micrófono denegado.';
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        this.voiceState.error = 'No se encontró ningún micrófono.';
      } else {
        this.voiceState.error = err?.message || 'No se pudo iniciar el micrófono.';
      }
      this.notify({ skipVaultSave: true });
      return false;
    }
  },

  leaveVoice({ broadcast = true } = {}) {
    this._ensureVoiceState();
    this._voiceJoinSeq = (this._voiceJoinSeq || 0) + 1;
    const wasJoined = this.voiceState.joined;
    this._stopLocalVoiceVad();

    if (this._voiceLocalStream) {
      for (const track of this._voiceLocalStream.getTracks?.() || []) {
        try { track.stop(); } catch (_) {}
      }
      this._voiceLocalStream = null;
    }

    for (const timer of this._voiceRetryTimers.values()) {
      clearTimeout(timer);
    }
    this._voiceRetryTimers.clear();
    this._voiceRetryCounts.clear();

    for (const peerId of Array.from(this._voiceCalls.keys())) {
      this._detachVoiceCall(peerId);
    }

    this.voiceState.joined = false;
    this.voiceState.joining = false;
    this.voiceState.muted = false;
    this.voiceState.speaking = false;
    this.voiceState.autoplayBlocked = false;

    if (broadcast && wasJoined) {
      this.broadcastVoiceState();
    }
    if (wasJoined) {
      this.notify({ skipVaultSave: true });
    }
  },

  setVoiceMuted(muted) {
    this._ensureVoiceState();
    const next = Boolean(muted);
    this.voiceState.muted = next;
    if (next) this.voiceState.speaking = false;
    if (this._voiceLocalStream) {
      for (const track of this._voiceLocalStream.getAudioTracks?.() || []) {
        track.enabled = !next;
      }
    }
    this.broadcastVoiceState();
    this.notify({ skipVaultSave: true });
    return next;
  },

  toggleVoiceMute() {
    this._ensureVoiceState();
    return this.setVoiceMuted(!this.voiceState.muted);
  },

  setVoiceDeafened(deafened) {
    this._ensureVoiceState();
    const next = Boolean(deafened);
    this.voicePrefs = normalizeVoicePrefs({ ...this.voicePrefs, deafened: next });
    this._saveVoicePrefs();
    this._applyRemoteAudioSettings();
    this.notify({ skipVaultSave: true });
    return next;
  },

  toggleVoiceDeafen() {
    this._ensureVoiceState();
    return this.setVoiceDeafened(!this.voicePrefs.deafened);
  },

  broadcastVoiceState() {
    this._ensureVoiceState();
    const netIsGm = this.isHostNetwork?.() ?? this.state?.role === 'gm';
    RealtimeBridge.send({
      kind: 'VOICE_STATE',
      clientId: this.clientId,
      peerId: RealtimeBridge.getLocalPeerId(),
      seatKey: netIsGm ? 'gm' : (this.getSelfSeatKey?.() || ''),
      joined: Boolean(this.voiceState.joined),
      muted: Boolean(this.voiceState.muted),
      speaking: Boolean(this.voiceState.speaking)
    });
  },

  handleVoicePeerOpen() {
    this._ensureVoiceState();
    if (!this.voiceState.joined) return;
    this.broadcastVoiceState();
    this.reconcileVoiceMesh();
  },

  receiveVoiceState(msg) {
    this._ensureVoiceState();
    const clean = sanitizeVoiceStatePayload(msg);
    if (!clean || clean.clientId === this.clientId) return;

    const prev = this.voicePeers.get(clean.clientId) || {};
    const justJoined = !prev.joined && clean.joined;

    if (!clean.joined) {
      this.voicePeers.delete(clean.clientId);
    } else {
      this.voicePeers.set(clean.clientId, {
        ...clean,
        peerId: clean.peerId || prev.peerId || ''
      });
    }

    if (justJoined && this.voiceState.joined) {
      this.broadcastVoiceState();
    }

    this.reconcileVoiceMesh();
    this.notify({ skipVaultSave: true });
  },

  handleVoicePeerLeft(clientId) {
    this._ensureVoiceState();
    if (!clientId || !this.voicePeers.has(clientId)) return;
    this.voicePeers.delete(clientId);
    this.reconcileVoiceMesh();
    this.notify({ skipVaultSave: true });
  },

  reconcileVoiceMesh() {
    this._ensureVoiceState();
    const plan = computeVoiceDialPlan({
      localPeerId: RealtimeBridge.getLocalPeerId(),
      localJoined: this.voiceState.joined,
      voicePeers: this.voicePeers,
      activeCallPeerIds: Array.from(this._voiceCalls.keys())
    });

    for (const peerId of plan.toHangup) {
      this._detachVoiceCall(peerId);
    }

    if (!this._voiceLocalStream) return;
    for (const target of plan.toDial) {
      const call = RealtimeBridge.callPeer(target.peerId, this._voiceLocalStream, {
        kind: 'voice',
        clientId: this.clientId
      }, {
        sdpTransform: optimizeOpusVoiceSdp
      });
      if (call) {
        this._attachVoiceCall(target.peerId, call, { clientId: target.clientId });
      }
    }
  },

  handleIncomingMediaCall(call) {
    this._ensureVoiceState();
    if (!call) return;
    const meta = call.metadata && typeof call.metadata === 'object' ? call.metadata : {};
    const kind = meta.kind || 'voice';
    if (kind === 'music') {
      this.handleIncomingMusicCall?.(call);
      return;
    }
    if (kind !== 'voice') return;
    if (!this.voiceState.joined || !this._voiceLocalStream) {
      try { call.close(); } catch (_) {}
      return;
    }
    const remotePeerId = String(call.peer || '').trim();
    if (!remotePeerId) return;
    try {
      call.answer(this._voiceLocalStream, { sdpTransform: optimizeOpusVoiceSdp });
      this._attachVoiceCall(remotePeerId, call, { clientId: meta.clientId || '' });
    } catch (_) {
      try { call.close(); } catch (_) {}
    }
  },

  _attachVoiceCall(remotePeerId, call, meta = {}) {
    this._ensureVoiceState();
    this._detachVoiceCall(remotePeerId);
    this._voiceCalls.set(remotePeerId, { call, clientId: meta.clientId || '' });
    RealtimeBridge.trackMediaCall(`voice:${remotePeerId}`, call);

    call.on('stream', (remoteStream) => {
      this._attachRemoteStream(remotePeerId, remoteStream);
    });
    call.on('close', () => {
      this._cleanupVoiceCallRef(remotePeerId, call);
    });
    call.on('error', () => {
      this._cleanupVoiceCallRef(remotePeerId, call);
    });
  },

  _cleanupVoiceCallRef(remotePeerId, call) {
    const entry = this._voiceCalls?.get(remotePeerId);
    if (!entry || entry.call !== call) return;
    this._voiceCalls.delete(remotePeerId);
    this._detachRemoteStream(remotePeerId);
    this._scheduleVoiceRetryIfNeeded(remotePeerId);
  },

  _scheduleVoiceRetryIfNeeded(remotePeerId) {
    this._ensureVoiceState();
    if (!this.voiceState?.joined || !remotePeerId) return;
    const stillJoined = Array.from(this.voicePeers.values()).some(
      (p) => p?.joined && p?.peerId === remotePeerId
    );
    if (!stillJoined) return;
    const attempts = this._voiceRetryCounts.get(remotePeerId) || 0;
    if (attempts >= 3 || this._voiceRetryTimers.has(remotePeerId)) return;
    this._voiceRetryCounts.set(remotePeerId, attempts + 1);
    const timer = setTimeout(() => {
      this._voiceRetryTimers.delete(remotePeerId);
      if (this.voiceState?.joined) this.reconcileVoiceMesh();
    }, 1500);
    if (typeof timer?.unref === 'function') timer.unref();
    this._voiceRetryTimers.set(remotePeerId, timer);
  },

  _detachVoiceCall(remotePeerId) {
    if (!remotePeerId || !(this._voiceCalls instanceof Map)) return;
    const retryTimer = this._voiceRetryTimers?.get(remotePeerId);
    if (retryTimer) {
      clearTimeout(retryTimer);
      this._voiceRetryTimers.delete(remotePeerId);
    }
    const entry = this._voiceCalls.get(remotePeerId);
    this._voiceCalls.delete(remotePeerId);
    RealtimeBridge.closeMediaCall(`voice:${remotePeerId}`);
    if (entry?.call) {
      try { entry.call.close(); } catch (_) {}
    }
    this._detachRemoteStream(remotePeerId);
  },

  _ensureVoiceAudioSink() {
    if (typeof document === 'undefined' || !document.body) return null;
    let sink = document.getElementById?.('portalVoiceAudioSink');
    if (!sink && typeof document.createElement === 'function') {
      sink = document.createElement('div');
      sink.id = 'portalVoiceAudioSink';
      sink.setAttribute?.('aria-hidden', 'true');
      if (sink.style) sink.style.display = 'none';
      document.body.appendChild(sink);
    }
    return sink || null;
  },

  _armVoiceAutoplayRetry() {
    if (this._voiceAutoplayRetryArmed || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return;
    }
    this._voiceAutoplayRetryArmed = true;
    const retry = () => {
      this._voiceAutoplayRetryArmed = false;
      window.removeEventListener?.('pointerdown', retry, true);
      window.removeEventListener?.('keydown', retry, true);
      this.unlockVoicePlayback?.();
    };
    window.addEventListener('pointerdown', retry, { capture: true, once: true });
    window.addEventListener('keydown', retry, { capture: true, once: true });
  },

  async unlockVoicePlayback() {
    this._ensureVoiceState();
    let anyBlocked = false;
    for (const audioEl of this._voiceRemoteAudio.values()) {
      if (typeof audioEl?.play !== 'function') continue;
      try {
        await audioEl.play();
      } catch (_) {
        anyBlocked = true;
      }
    }
    this.voiceState.autoplayBlocked = anyBlocked;
    if (anyBlocked) this._armVoiceAutoplayRetry();
    this.notify({ skipVaultSave: true });
    return !anyBlocked;
  },

  _attachRemoteStream(remotePeerId, stream) {
    this._ensureVoiceState();
    this._detachRemoteStream(remotePeerId);
    this._voiceRetryCounts?.delete(remotePeerId);
    if (!stream) return;

    let audioEl = null;
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      audioEl = document.createElement('audio');
      audioEl.setAttribute?.('autoplay', '');
      audioEl.setAttribute?.('playsinline', '');
      if (audioEl.style) audioEl.style.display = 'none';
      const sink = this._ensureVoiceAudioSink();
      sink?.appendChild?.(audioEl);
    } else if (typeof Audio === 'function') {
      audioEl = new Audio();
    }
    if (!audioEl) return;

    audioEl.autoplay = true;
    audioEl.playsInline = true;
    audioEl.srcObject = stream;
    audioEl.volume = clamp(this.voicePrefs.voiceVolume, 0, 1);
    audioEl.muted = Boolean(this.voicePrefs.deafened);
    this._voiceRemoteAudio.set(remotePeerId, audioEl);

    const playPromise = audioEl.play?.();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        this.voiceState.autoplayBlocked = true;
        this._armVoiceAutoplayRetry();
        this.notify({ skipVaultSave: true });
      });
    }
  },

  _detachRemoteStream(remotePeerId) {
    if (!remotePeerId || !(this._voiceRemoteAudio instanceof Map)) return;
    const audioEl = this._voiceRemoteAudio.get(remotePeerId);
    this._voiceRemoteAudio.delete(remotePeerId);
    if (audioEl) {
      try { audioEl.pause?.(); } catch (_) {}
      try { audioEl.srcObject = null; } catch (_) {}
      try { audioEl.remove?.(); } catch (_) {}
    }
  },

  _applyRemoteAudioSettings() {
    this._ensureVoiceState();
    const vol = clamp(this.voicePrefs.voiceVolume, 0, 1);
    const deafened = Boolean(this.voicePrefs.deafened);
    for (const audioEl of this._voiceRemoteAudio.values()) {
      audioEl.volume = vol;
      audioEl.muted = deafened;
    }
  },

  _startLocalVoiceVad() {
    this._stopLocalVoiceVad();
    if (typeof window === 'undefined' || !this._voiceLocalStream) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (typeof AudioCtx !== 'function') return;
    try {
      const ctx = new AudioCtx();
      const src = ctx.createMediaStreamSource(this._voiceLocalStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      this._voiceAudioCtx = ctx;
      this._voiceVadTimer = setInterval(() => {
        if (!this.voiceState?.joined || this.voiceState.muted) {
          if (this.voiceState?.speaking) {
            this.voiceState.speaking = false;
            this.broadcastVoiceState();
            this.notify({ skipVaultSave: true });
          }
          return;
        }
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        const nextSpeaking = computeSpeakingState(rms, this.voiceState.speaking);
        if (nextSpeaking !== this.voiceState.speaking) {
          this.voiceState.speaking = nextSpeaking;
          this.broadcastVoiceState();
          this.notify({ skipVaultSave: true });
        }
      }, 120);
      if (typeof this._voiceVadTimer?.unref === 'function') this._voiceVadTimer.unref();
    } catch (_) {}
  },

  _stopLocalVoiceVad() {
    if (this._voiceVadTimer) {
      clearInterval(this._voiceVadTimer);
      this._voiceVadTimer = null;
    }
    if (this._voiceAudioCtx) {
      try { this._voiceAudioCtx.close?.(); } catch (_) {}
      this._voiceAudioCtx = null;
    }
  }
};
