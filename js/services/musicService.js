/* ==========================================================================
   MUSIC SERVICE: GM MUSIC DECK, P2P AUDIO STREAMING & SYNCED URL PLAYBACK
   ========================================================================== */

import {
  computeSyncedPlaybackTime,
  detectUnsupportedStreamHost,
  extractTrackTitleFromSource,
  normalizeAudioSourceUrl,
  sanitizeMusicStatePayload
} from '../utils/musicModel.js?v=20261130a3';
import { RealtimeBridge } from './realtimeBridge.js?v=20261130a3';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export const MusicServiceMethods = {
  _ensureMusicState() {
    if (!this.musicState) {
      this.musicState = {
        mode: 'idle',
        playing: false,
        loop: true,
        activeTrackId: '',
        title: '',
        sourceUrl: '',
        error: '',
        autoplayBlocked: false
      };
    }
    if (!Array.isArray(this.musicTracks)) this.musicTracks = [];
    if (!(this._musicOutgoingCalls instanceof Map)) this._musicOutgoingCalls = new Map();
  },

  getMusicSnapshot() {
    this._ensureMusicState();
    return {
      ...this.musicState,
      tracks: this.musicTracks.map((t) => ({ id: t.id, title: t.title, kind: t.kind }))
    };
  },

  _getMusicVolumeValue() {
    const prefs = this.getVoicePrefs?.() || { musicVolume: 0.55 };
    return clamp(Number(prefs.musicVolume ?? 0.55), 0, 1);
  },

  applyMusicVolume() {
    const vol = this._getMusicVolumeValue();
    if (this._gmMusicAudio) this._gmMusicAudio.volume = vol;
    if (this._gmMusicUrlAudio) this._gmMusicUrlAudio.volume = vol;
    if (this._remoteMusicUrlAudio) this._remoteMusicUrlAudio.volume = vol;
    if (this._remoteMusicP2pAudio) this._remoteMusicP2pAudio.volume = vol;
  },

  async unlockMusicPlayback() {
    this._ensureMusicState();
    const target = this._remoteMusicP2pAudio || this._remoteMusicUrlAudio;
    if (!target) {
      this.musicState.autoplayBlocked = false;
      this.notify({ skipVaultSave: true });
      return true;
    }
    try {
      await target.play?.();
      this.musicState.autoplayBlocked = false;
      this.notify({ skipVaultSave: true });
      return true;
    } catch (_) {
      this.musicState.autoplayBlocked = true;
      this.notify({ skipVaultSave: true });
      return false;
    }
  },

  addMusicFile(file) {
    this._ensureMusicState();
    if (!file) return null;
    this.musicState.error = '';
    const objectUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(file)
      : '';
    if (!objectUrl) {
      this.musicState.error = 'No se pudo cargar el archivo de audio en este navegador.';
      this.notify({ skipVaultSave: true });
      return null;
    }
    const track = {
      id: `mus-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title: extractTrackTitleFromSource(file.name || 'Archivo local'),
      kind: 'file',
      sourceUrl: objectUrl,
      objectUrl
    };
    this.musicTracks.push(track);
    this.notify({ skipVaultSave: true });
    return track;
  },

  addMusicUrl(rawUrl, customTitle = '') {
    this._ensureMusicState();
    this.musicState.error = '';
    const hostWarn = detectUnsupportedStreamHost(rawUrl);
    if (hostWarn) {
      this.musicState.error = hostWarn;
      this.notify({ skipVaultSave: true });
      return null;
    }
    const normalized = normalizeAudioSourceUrl(rawUrl);
    if (!normalized) {
      this.musicState.error = 'Ingresa un enlace directo válido (.mp3, .ogg, .wav).';
      this.notify({ skipVaultSave: true });
      return null;
    }
    const track = {
      id: `mus-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title: String(customTitle || '').trim() || extractTrackTitleFromSource(normalized),
      kind: 'url',
      sourceUrl: normalized
    };
    this.musicTracks.push(track);
    this.notify({ skipVaultSave: true });
    return track;
  },

  removeMusicTrack(trackId) {
    this._ensureMusicState();
    const idx = this.musicTracks.findIndex((t) => t.id === trackId);
    if (idx < 0) return false;
    const [removed] = this.musicTracks.splice(idx, 1);
    if (this.musicState.activeTrackId === trackId) {
      this.stopMusic();
    }
    if (removed?.objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try { URL.revokeObjectURL(removed.objectUrl); } catch (_) {}
    }
    this.notify({ skipVaultSave: true });
    return true;
  },

  _ensureGmMusicUrlAudio() {
    if (this._gmMusicUrlAudio) return this._gmMusicUrlAudio;
    if (typeof Audio !== 'function') return null;
    const el = new Audio();
    el.loop = Boolean(this.musicState?.loop ?? true);
    el.volume = this._getMusicVolumeValue();
    el.addEventListener?.('ended', () => {
      if (!el.loop && this.musicState && this.musicState.mode === 'url') {
        this.musicState.playing = false;
        this.broadcastMusicState();
        this.notify({ skipVaultSave: true });
      }
    });
    this._gmMusicUrlAudio = el;
    return el;
  },

  _getActiveGmMusicAudio() {
    if (this.musicState?.mode === 'url') return this._gmMusicUrlAudio || null;
    if (this.musicState?.mode === 'p2p') return this._gmMusicAudio || null;
    return null;
  },

  _ensureGmMusicDeck() {
    if (this._gmMusicAudio) return this._gmMusicAudio;
    if (typeof Audio !== 'function') return null;
    const el = new Audio();
    el.loop = Boolean(this.musicState?.loop ?? true);
    el.volume = this._getMusicVolumeValue();
    el.addEventListener?.('ended', () => {
      if (!el.loop && this.musicState) {
        this.musicState.playing = false;
        this.broadcastMusicState();
        this.notify({ skipVaultSave: true });
      }
    });
    this._gmMusicAudio = el;

    if (typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (typeof AudioCtx === 'function') {
        try {
          const ctx = new AudioCtx();
          const src = ctx.createMediaElementSource(el);
          const dest = ctx.createMediaStreamDestination();
          src.connect(dest);
          src.connect(ctx.destination);
          this._gmMusicCtx = ctx;
          this._gmMusicStream = dest.stream;
        } catch (_) {}
      }
    }
    return el;
  },

  _getActiveOutgoingMusicStream() {
    if (this.musicState?.mode === 'tab' && this._tabAudioStream) return this._tabAudioStream;
    if (this.musicState?.mode === 'p2p' && this._gmMusicStream) return this._gmMusicStream;
    return null;
  },

  _streamMusicToPeer(remotePeerId) {
    if (this.getTableAudioAccess && !this.getTableAudioAccess().allowed) return;
    const stream = this._getActiveOutgoingMusicStream();
    if (!remotePeerId || !stream) return;
    if (this._musicOutgoingCalls.has(remotePeerId)) return;
    const call = RealtimeBridge.callPeer(remotePeerId, stream, {
      kind: 'music',
      clientId: this.clientId
    });
    if (call) {
      this._musicOutgoingCalls.set(remotePeerId, call);
      RealtimeBridge.trackMediaCall(`music:${remotePeerId}`, call);
      call.on('close', () => {
        if (this._musicOutgoingCalls.get(remotePeerId) === call) {
          this._musicOutgoingCalls.delete(remotePeerId);
        }
      });
    }
  },

  _streamMusicToAllPeers() {
    const stream = this._getActiveOutgoingMusicStream();
    if (!stream || !(this.peers instanceof Map)) return;
    for (const peer of this.peers.values()) {
      if (peer?.peerId) this._streamMusicToPeer(peer.peerId);
    }
  },

  _closeAllOutgoingMusicCalls() {
    if (!(this._musicOutgoingCalls instanceof Map)) return;
    for (const [peerId, call] of this._musicOutgoingCalls.entries()) {
      RealtimeBridge.closeMediaCall(`music:${peerId}`);
      try { call.close(); } catch (_) {}
    }
    this._musicOutgoingCalls.clear();
  },

  _stopTabAudioTracks() {
    if (!this._tabAudioStream) return;
    for (const track of this._tabAudioStream.getTracks?.() || []) {
      try { track.stop(); } catch (_) {}
    }
    this._tabAudioStream = null;
  },

  async playMusicTrack(trackId) {
    this._ensureMusicState();
    if (!this.isHostNetwork?.()) return false;
    const audioAccess = this.getTableAudioAccess?.();
    if (audioAccess && !audioAccess.allowed) {
      this.musicState.error = 'La música compartida en mesa requiere plan mensual (Pro).';
      this.notify({ skipVaultSave: true });
      return false;
    }
    const track = this.musicTracks.find((t) => t.id === trackId);
    if (!track) return false;

    this._stopTabAudioTracks();
    this.musicState.error = '';
    this.musicState.activeTrackId = track.id;
    this.musicState.title = track.title;

    if (track.kind === 'file') {
      if (this._gmMusicUrlAudio) {
        try { this._gmMusicUrlAudio.pause?.(); } catch (_) {}
      }
      const el = this._ensureGmMusicDeck();
      this.musicState.mode = 'p2p';
      this.musicState.sourceUrl = '';
      if (el) {
        el.src = track.sourceUrl;
        el.loop = Boolean(this.musicState.loop);
        el.volume = this._getMusicVolumeValue();
        try {
          if (this._gmMusicCtx?.state === 'suspended') await this._gmMusicCtx.resume?.();
          await el.play?.();
        } catch (err) {
          this.musicState.error = err?.message || 'No se pudo reproducir el archivo.';
          this.notify({ skipVaultSave: true });
          return false;
        }
      }
      this.musicState.playing = true;
      this._streamMusicToAllPeers();
      this.broadcastMusicState();
      this.notify({ skipVaultSave: true });
      return true;
    }

    // URL track: play on plain Audio() (never bound to Web Audio) and sync via DataChannel MUSIC_STATE
    if (this._gmMusicAudio) {
      try { this._gmMusicAudio.pause?.(); } catch (_) {}
    }
    this._closeAllOutgoingMusicCalls();
    const urlEl = this._ensureGmMusicUrlAudio();
    this.musicState.mode = 'url';
    this.musicState.sourceUrl = track.sourceUrl;
    if (urlEl) {
      urlEl.src = track.sourceUrl;
      urlEl.loop = Boolean(this.musicState.loop);
      urlEl.volume = this._getMusicVolumeValue();
      try {
        await urlEl.play?.();
      } catch (err) {
        this.musicState.error = err?.message || 'No se pudo reproducir el enlace de audio.';
        this.notify({ skipVaultSave: true });
        return false;
      }
    }
    this.musicState.playing = true;
    this.broadcastMusicState();
    this.notify({ skipVaultSave: true });
    return true;
  },

  async startTabAudioCapture() {
    this._ensureMusicState();
    if (!this.isHostNetwork?.()) return false;
    const audioAccess = this.getTableAudioAccess?.();
    if (audioAccess && !audioAccess.allowed) {
      this.musicState.error = 'La música compartida en mesa requiere plan mensual (Pro).';
      this.notify({ skipVaultSave: true });
      return false;
    }
    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    if (!mediaDevices || typeof mediaDevices.getDisplayMedia !== 'function') {
      this.musicState.error = 'Este navegador no soporta captura de audio de pestaña.';
      this.notify({ skipVaultSave: true });
      return false;
    }

    const captureSeq = (this._musicCaptureSeq = (this._musicCaptureSeq || 0) + 1);
    try {
      const stream = await mediaDevices.getDisplayMedia({ video: true, audio: true });
      if (captureSeq !== this._musicCaptureSeq) {
        for (const track of stream?.getTracks?.() || []) {
          try { track.stop(); } catch (_) {}
        }
        return false;
      }
      for (const vTrack of stream.getVideoTracks?.() || []) {
        try { vTrack.stop(); } catch (_) {}
      }
      const audioTracks = stream.getAudioTracks?.() || [];
      if (audioTracks.length === 0) {
        this.musicState.error = 'Marca "Compartir audio de la pestaña" al elegirla.';
        this.notify({ skipVaultSave: true });
        return false;
      }

      if (this._gmMusicAudio) {
        try { this._gmMusicAudio.pause?.(); } catch (_) {}
      }
      if (this._gmMusicUrlAudio) {
        try { this._gmMusicUrlAudio.pause?.(); } catch (_) {}
      }
      this._stopTabAudioTracks();
      this._closeAllOutgoingMusicCalls();

      this._tabAudioStream = stream;
      audioTracks[0].onended = () => {
        if (this.musicState?.mode === 'tab') this.stopMusic();
      };

      this.musicState.mode = 'tab';
      this.musicState.playing = true;
      this.musicState.activeTrackId = '';
      this.musicState.title = 'Audio de pestaña';
      this.musicState.sourceUrl = '';
      this.musicState.error = '';

      this._streamMusicToAllPeers();
      this.broadcastMusicState();
      this.notify({ skipVaultSave: true });
      return true;
    } catch (err) {
      if (err?.name !== 'AbortError' && err?.name !== 'NotAllowedError') {
        this.musicState.error = err?.message || 'No se pudo capturar el audio de la pestaña.';
        this.notify({ skipVaultSave: true });
      }
      return false;
    }
  },

  async toggleMusicPlayPause() {
    this._ensureMusicState();
    if (!this.isHostNetwork?.()) return false;
    if (this.musicState.mode === 'idle') {
      if (this.musicTracks.length > 0) return this.playMusicTrack(this.musicTracks[0].id);
      return false;
    }
    if (this.musicState.mode === 'tab') {
      this.stopMusic();
      return false;
    }

    const nextPlaying = !this.musicState.playing;
    const activeEl = this._getActiveGmMusicAudio();
    if (activeEl) {
      if (nextPlaying) {
        try {
          if (this.musicState.mode === 'p2p' && this._gmMusicCtx?.state === 'suspended') {
            await this._gmMusicCtx.resume?.();
          }
          await activeEl.play?.();
        } catch (_) {}
      } else {
        activeEl.pause?.();
      }
    }
    this.musicState.playing = nextPlaying;
    this.broadcastMusicState();
    this.notify({ skipVaultSave: true });
    return nextPlaying;
  },

  toggleMusicLoop() {
    this._ensureMusicState();
    if (!this.isHostNetwork?.()) return this.musicState.loop;
    this.musicState.loop = !this.musicState.loop;
    if (this._gmMusicAudio) this._gmMusicAudio.loop = this.musicState.loop;
    if (this._gmMusicUrlAudio) this._gmMusicUrlAudio.loop = this.musicState.loop;
    if (this.musicState.mode === 'url') this.broadcastMusicState();
    this.notify({ skipVaultSave: true });
    return this.musicState.loop;
  },

  stopMusic({ broadcast = true } = {}) {
    this._ensureMusicState();
    this._musicCaptureSeq = (this._musicCaptureSeq || 0) + 1;
    const wasActive = this.musicState.mode !== 'idle' || this.musicState.playing;
    if (this._gmMusicAudio) {
      try { this._gmMusicAudio.pause?.(); } catch (_) {}
      try { this._gmMusicAudio.currentTime = 0; } catch (_) {}
    }
    if (this._gmMusicUrlAudio) {
      try { this._gmMusicUrlAudio.pause?.(); } catch (_) {}
      try { this._gmMusicUrlAudio.currentTime = 0; } catch (_) {}
    }
    this._stopTabAudioTracks();
    this._closeAllOutgoingMusicCalls();
    this._detachRemoteMusicAudio();

    this.musicState.mode = 'idle';
    this.musicState.playing = false;
    this.musicState.activeTrackId = '';
    this.musicState.title = '';
    this.musicState.sourceUrl = '';
    this.musicState.autoplayBlocked = false;

    if (broadcast && wasActive && this.isHostNetwork?.()) this.broadcastMusicState();
    if (wasActive) this.notify({ skipVaultSave: true });
  },

  broadcastMusicState(targetSeatKey = null) {
    this._ensureMusicState();
    if (!this.isHostNetwork?.()) return;
    const activeEl = this._getActiveGmMusicAudio();
    const payload = {
      kind: 'MUSIC_STATE',
      mode: this.musicState.mode,
      playing: Boolean(this.musicState.playing),
      loop: Boolean(this.musicState.loop),
      title: this.musicState.title || '',
      sourceUrl: this.musicState.mode === 'url' ? this.musicState.sourceUrl : '',
      positionSec: Number(activeEl?.currentTime) || 0,
      sentAtMs: Date.now()
    };
    if (targetSeatKey) {
      RealtimeBridge.sendToSeat(targetSeatKey, payload);
    } else {
      RealtimeBridge.send(payload);
    }
  },

  syncMusicToPeer(remotePeerId, targetSeatKey = null) {
    this._ensureMusicState();
    if (!this.isHostNetwork?.() || !remotePeerId) return;
    if (this.musicState.mode === 'p2p' || this.musicState.mode === 'tab') {
      this._streamMusicToPeer(remotePeerId);
    }
    if (this.musicState.mode !== 'idle') {
      this.broadcastMusicState(targetSeatKey);
    }
  },

  receiveMusicState(msg) {
    this._ensureMusicState();
    if (this.isHostNetwork?.()) return;
    const clean = sanitizeMusicStatePayload(msg);
    if (!clean) return;

    this.musicState.mode = clean.mode;
    this.musicState.playing = clean.playing;
    this.musicState.loop = clean.loop;
    this.musicState.title = clean.title;
    this.musicState.sourceUrl = clean.sourceUrl;

    if (clean.mode === 'idle') {
      this._detachRemoteMusicAudio();
      this.musicState.autoplayBlocked = false;
      this.notify({ skipVaultSave: true });
      return;
    }

    if (clean.mode === 'url' && clean.sourceUrl && typeof Audio === 'function') {
      if (!this._remoteMusicUrlAudio) {
        this._remoteMusicUrlAudio = new Audio();
      }
      const el = this._remoteMusicUrlAudio;
      if (el.src !== clean.sourceUrl) {
        el.src = clean.sourceUrl;
      }
      el.loop = clean.loop;
      el.volume = this._getMusicVolumeValue();
      const targetTime = computeSyncedPlaybackTime(clean.positionSec, clean.sentAtMs, clean.playing);
      if (Math.abs((el.currentTime || 0) - targetTime) > 1.5) {
        try { el.currentTime = targetTime; } catch (_) {}
      }
      if (clean.playing) {
        Promise.resolve(el.play?.()).then(() => {
          if (this.musicState) this.musicState.autoplayBlocked = false;
        }).catch(() => {
          if (this.musicState) {
            this.musicState.autoplayBlocked = true;
            this.notify({ skipVaultSave: true });
          }
        });
      } else {
        el.pause?.();
      }
    } else if (clean.mode !== 'url' && this._remoteMusicUrlAudio) {
      try { this._remoteMusicUrlAudio.pause?.(); } catch (_) {}
    }

    this.notify({ skipVaultSave: true });
  },

  handleIncomingMusicCall(call) {
    this._ensureMusicState();
    if (!call) return;
    if (this.isHostNetwork?.()) {
      try { call.close(); } catch (_) {}
      return;
    }
    const remotePeerId = String(call.peer || '').trim();
    if (!remotePeerId) return;
    try {
      if (this._remoteMusicCall && this._remoteMusicCall !== call) {
        try { this._remoteMusicCall.close(); } catch (_) {}
        this._detachRemoteMusicP2pAudio();
      }
      call.answer();
      this._remoteMusicCall = call;
      RealtimeBridge.trackMediaCall(`music-in:${remotePeerId}`, call);
      call.on('stream', (remoteStream) => {
        if (typeof Audio !== 'function' || !remoteStream) return;
        this._detachRemoteMusicP2pAudio();
        const el = new Audio();
        el.autoplay = true;
        el.playsInline = true;
        el.srcObject = remoteStream;
        el.volume = this._getMusicVolumeValue();
        this._remoteMusicP2pAudio = el;
        Promise.resolve(el.play?.()).then(() => {
          if (this.musicState) {
            this.musicState.autoplayBlocked = false;
            this.notify({ skipVaultSave: true });
          }
        }).catch(() => {
          if (this.musicState) {
            this.musicState.autoplayBlocked = true;
            this.notify({ skipVaultSave: true });
          }
        });
      });
      call.on('close', () => {
        if (this._remoteMusicCall === call) {
          this._remoteMusicCall = null;
          this._detachRemoteMusicP2pAudio();
        }
      });
    } catch (_) {
      try { call.close(); } catch (_) {}
    }
  },

  _detachRemoteMusicP2pAudio() {
    if (this._remoteMusicP2pAudio) {
      try { this._remoteMusicP2pAudio.pause?.(); } catch (_) {}
      try { this._remoteMusicP2pAudio.srcObject = null; } catch (_) {}
      this._remoteMusicP2pAudio = null;
    }
  },

  _detachRemoteMusicAudio() {
    this._detachRemoteMusicP2pAudio();
    if (this._remoteMusicUrlAudio) {
      try { this._remoteMusicUrlAudio.pause?.(); } catch (_) {}
      try { this._remoteMusicUrlAudio.src = ''; } catch (_) {}
      this._remoteMusicUrlAudio = null;
    }
    if (this._remoteMusicCall) {
      try { this._remoteMusicCall.close(); } catch (_) {}
      this._remoteMusicCall = null;
    }
  }
};
