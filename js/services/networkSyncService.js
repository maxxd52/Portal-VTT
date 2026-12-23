/* ==========================================================================
   NETWORK SYNC SERVICE: P2P PRESENCE, WORLD/TOKEN SYNC & REMOTE TOKEN GLIDE
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261223a3';
import { DriveUrlHelper } from '../utils/driveUrlHelper.js?v=20261223a3';
import {
  DEFAULT_DARKVISION_METERS,
  resolveTokenLightMeters
} from '../utils/lightingModel.js?v=20261223a3';
import { clampTokenSize } from '../utils/tokenTemplateSync.js?v=20261223a3';
import { getSeatAllowedTokenIds, hashMediaSource } from '../utils/worldRedaction.js?v=20261223a3';
import { compactWorldForSeatWire } from '../utils/worldSyncDelta.js?v=20261223a3';
import { RealtimeBridge } from './realtimeBridge.js?v=20261223a3';

export const NetworkSyncServiceMethods = {
  updatePeerPresence(peer) {
    if (!peer || !peer.clientId || peer.clientId === this.clientId) return;
    if (peer.leaving) {
      this.peers.delete(peer.clientId);
      const leavingSeat = peer.inviteId || `peer:${peer.clientId}`;
      this.clearSeatSyncCache?.(leavingSeat);
      this.handleVoicePeerLeft?.(peer.clientId);
    } else {
      const prev = this.peers.get(peer.clientId) || {};
      const inviteId = peer.inviteId !== undefined ? String(peer.inviteId || '') : (prev.inviteId || '');
      const primaryTokenId = peer.primaryTokenId !== undefined ? String(peer.primaryTokenId || '') : (prev.primaryTokenId || '');
      const peerId = peer.peerId !== undefined ? String(peer.peerId || '') : (prev.peerId || '');
      if (inviteId && primaryTokenId) {
        if (!(this.playerPrimaryTokens instanceof Map)) this.playerPrimaryTokens = new Map();
        this.playerPrimaryTokens.set(inviteId, primaryTokenId);
      }
      this.peers.set(peer.clientId, {
        clientId: peer.clientId,
        role: peer.role || 'player',
        inviteId,
        primaryTokenId,
        peerId,
        profile: peer.profile && typeof peer.profile === 'object' ? peer.profile : (prev.profile || null),
        lastSeen: Date.now()
      });
      if (peerId && prev.peerId !== peerId) {
        if (this.isHostNetwork()) {
          const seatKey = inviteId || `peer:${peer.clientId}`;
          this.syncMusicToPeer?.(peerId, seatKey);
        }
        if (this.voiceState?.joined) {
          this.broadcastVoiceState?.();
        }
      }
      if (this.isHostNetwork() && peer.role !== 'gm') {
        this.reconcileUnboundPlayerSeats?.();
      }
    }
    this.pruneStalePeers();
    this.notify({ skipVaultSave: true });
  },

  pruneStalePeers() {
    const now = Date.now();
    for (const [id, p] of this.peers.entries()) {
      if (now - p.lastSeen > 26000) {
        this.peers.delete(id);
        const staleSeat = p?.inviteId || `peer:${id}`;
        this.clearSeatSyncCache?.(staleSeat);
        this.handleVoicePeerLeft?.(id);
      }
    }
  },

  isHostNetwork() {
    return Boolean(this.state && (this.state.isHostGm || this.state.role === 'gm'));
  },

  getNetworkTelemetry() {
    return RealtimeBridge.getTelemetrySnapshot();
  },

  async getFullNetworkTelemetry() {
    return RealtimeBridge.collectWebRtcStats();
  },

  resetNetworkTelemetry() {
    RealtimeBridge.resetTelemetry();
  },

  getActivePeers() {
    this.pruneStalePeers();
    const netIsGm = this.isHostNetwork();
    const selfInviteId = netIsGm ? '' : (this.state.activeInviteId || '');
    const selfPrimary = selfInviteId && this.playerPrimaryTokens instanceof Map
      ? (this.playerPrimaryTokens.get(selfInviteId) || '')
      : '';
    return [
      {
        clientId: this.clientId,
        role: netIsGm ? 'gm' : 'player',
        inviteId: selfInviteId,
        primaryTokenId: selfPrimary,
        profile: netIsGm ? this.getLocalProfile() : null,
        self: true
      },
      ...Array.from(this.peers.values())
    ];
  },

  _applyAuthoritativeGlideTargetsToWorld(world) {
    if (!world || !Array.isArray(world.tokens) || !(this.tokenGlides instanceof Map) || this.tokenGlides.size === 0) {
      return world;
    }
    for (const tok of world.tokens) {
      if (!tok || !tok.id) continue;
      const glide = this.tokenGlides.get(tok.id);
      if (glide && Number.isFinite(glide.targetX) && Number.isFinite(glide.targetY)) {
        tok.x = glide.targetX;
        tok.y = glide.targetY;
      }
    }
    return world;
  },

  clearSeatSyncCache(seatKey = null) {
    if (!(this._seatSyncCaches instanceof Map)) {
      this._seatSyncCaches = new Map();
      return;
    }
    if (seatKey) this._seatSyncCaches.delete(seatKey);
    else this._seatSyncCaches.clear();
  },

  reconcileUnboundPlayerSeats({ preferredInviteId = '', allowEmptyTokenInvites = false } = {}) {
    if (!this.isHostNetwork()) return [];
    const invites = Selector.getPlayerInvites(this.state);
    if (!invites.length) return [];
    const inviteIdSet = new Set(invites.map((i) => i.id).filter(Boolean));

    const occupiedInviteIds = new Set();
    const unboundPeers = [];
    for (const peer of this.peers instanceof Map ? this.peers.values() : []) {
      if (!peer || peer.role === 'gm') continue;
      if (peer.inviteId && inviteIdSet.has(peer.inviteId)) {
        occupiedInviteIds.add(peer.inviteId);
      } else {
        unboundPeers.push(peer);
      }
    }
    if (unboundPeers.length === 0) return [];

    const hasTokens = (inv) => Array.isArray(inv?.tokenIds) && inv.tokenIds.length > 0;
    const freePool = invites.filter((inv) => inv?.id && !occupiedInviteIds.has(inv.id));
    if (freePool.length === 0) return [];

    const orderedPool = [];
    if (preferredInviteId) {
      const pref = freePool.find((i) => i.id === preferredInviteId);
      if (pref && (allowEmptyTokenInvites || hasTokens(pref))) {
        orderedPool.push(pref);
      }
    }
    for (const inv of freePool) {
      if (!orderedPool.includes(inv) && hasTokens(inv)) orderedPool.push(inv);
    }
    for (const inv of freePool) {
      if (!orderedPool.includes(inv) && !hasTokens(inv)) orderedPool.push(inv);
    }

    const assignments = [];
    for (const peer of unboundPeers) {
      const hasStaleInvite = Boolean(peer.inviteId);
      const nextIdx = orderedPool.findIndex((inv) => allowEmptyTokenInvites || hasStaleInvite || hasTokens(inv));
      if (nextIdx < 0) break;
      const [invite] = orderedPool.splice(nextIdx, 1);
      const oldSeatKey = peer.inviteId || `peer:${peer.clientId}`;

      RealtimeBridge.send({
        kind: 'ASSIGN_SEAT',
        targetSeatKey: oldSeatKey,
        targetClientId: peer.clientId,
        inviteId: invite.id
      });

      peer.inviteId = invite.id;
      RealtimeBridge.rebindClientSeat(peer.clientId, invite.id, oldSeatKey);
      this.clearSeatSyncCache(oldSeatKey);
      this.clearSeatSyncCache(invite.id);
      this.syncWorldToPeers(invite.id, { forceFull: true });
      assignments.push({ clientId: peer.clientId, inviteId: invite.id });
    }

    return assignments;
  },

  applyAssignedSeat(inviteId) {
    if (this.isHostNetwork()) return false;
    const nextId = String(inviteId || '').trim();
    if (!nextId || this.state.activeInviteId === nextId) return false;
    this.state.activeInviteId = nextId;
    try {
      if (typeof window !== 'undefined' && window.location?.href && window.history?.replaceState) {
        const url = new URL(window.location.href);
        url.searchParams.set('invite', nextId);
        window.history.replaceState(null, '', url.toString());
      }
    } catch (_) {}

    const primaryTokenId =
      this.playerPrimaryTokens instanceof Map ? (this.playerPrimaryTokens.get(nextId) || '') : '';
    RealtimeBridge.send({
      kind: 'PRESENCE_PING',
      clientId: this.clientId,
      role: 'player',
      inviteId: nextId,
      seatKey: nextId,
      primaryTokenId,
      peerId: RealtimeBridge.getLocalPeerId(),
      profile: null
    });
    RealtimeBridge.send({
      kind: 'SYNC_REQUEST',
      forceFull: true,
      clientId: this.clientId,
      role: 'player',
      inviteId: nextId,
      seatKey: nextId
    });
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return true;
  },

  _sendCompactedWorld(cacheKey, msgMeta, rawWorld, forceFull = false) {
    if (!(this._seatSyncCaches instanceof Map)) this._seatSyncCaches = new Map();
    const prevCache = forceFull ? null : (this._seatSyncCaches.get(cacheKey) || null);
    const { world, savedBytes, nextCache } = compactWorldForSeatWire(rawWorld, prevCache, { forceFull });
    this._seatSyncCaches.set(cacheKey, nextCache);
    if (savedBytes > 0) {
      RealtimeBridge.recordTelemetrySavings('WORLD_SYNC', savedBytes);
    }
    RealtimeBridge.send({
      kind: 'WORLD_SYNC',
      ...msgMeta,
      world
    });
  },

  syncWorldToPeers(targetSeatKey = null, { forceFull = false, fromSyncRequest = false } = {}) {
    if (!this.isHostNetwork()) return;
    this.syncHostEntitlementsToRoom?.();
    if (targetSeatKey && targetSeatKey !== 'gm') {
      if (!(this._lastFullSyncAt instanceof Map)) this._lastFullSyncAt = new Map();
      const now = Date.now();
      const lastFullAt = this._lastFullSyncAt.get(targetSeatKey) || 0;
      const effectiveForceFull = fromSyncRequest && forceFull && (now - lastFullAt < 1500) ? false : forceFull;
      if (effectiveForceFull) {
        this._lastFullSyncAt.set(targetSeatKey, now);
      }
      const rawWorld = this._applyAuthoritativeGlideTargetsToWorld(
        Selector.extractWorldForSeat(this.state, targetSeatKey)
      );
      this._sendCompactedWorld(targetSeatKey, { targetSeatKey }, rawWorld, effectiveForceFull);
      return;
    }
    const seats = new Set(Selector.getPlayerInvites(this.state).map((i) => i.id).filter(Boolean));
    for (const peer of this.peers instanceof Map ? this.peers.values() : []) {
      if (peer && peer.role !== 'gm') {
        const s = peer.inviteId || `peer:${peer.clientId}`;
        if (s) seats.add(s);
      }
    }
    if (RealtimeBridge.seatConns instanceof Map) {
      for (const meta of RealtimeBridge.seatConns.values()) {
        if (meta && meta.role !== 'gm' && meta.seatKey) seats.add(meta.seatKey);
      }
    }
    for (const seat of seats) {
      const rawWorld = this._applyAuthoritativeGlideTargetsToWorld(Selector.extractWorldForSeat(this.state, seat));
      this._sendCompactedWorld(seat, { targetSeatKey: seat }, rawWorld, forceFull);
    }
    const spectatorWorld = this._applyAuthoritativeGlideTargetsToWorld(Selector.extractSerializableWorld(this.state));
    this._sendCompactedWorld('__spectator__', { spectatorOnly: true }, spectatorWorld, forceFull);
  },

  syncPlayerOwnedTokensToHost() {
    if (this.isHostNetwork() || this.state.role !== 'player') return;
    const seatKey = this.getSelfSeatKey();
    const owned = (this.state.tokens || []).filter((t) => this.canControlToken(t));
    const payloadHash = hashMediaSource(JSON.stringify(owned));
    if (payloadHash && this._lastPlayerTokensPayloadHash === payloadHash) {
      return;
    }
    this._lastPlayerTokensPayloadHash = payloadHash;

    if (!(this._lastPlayerTokenImageHashes instanceof Map)) {
      this._lastPlayerTokenImageHashes = new Map();
    }
    let savedBytes = 0;
    const wireTokens = JSON.parse(JSON.stringify(owned)).map((tok) => {
      if (!tok || !tok.id) return tok;
      const imgUrl = typeof tok.imageUrl === 'string' ? tok.imageUrl : '';
      if (imgUrl && (imgUrl.length >= 256 || imgUrl.startsWith('data:'))) {
        const imgHash = hashMediaSource(imgUrl);
        if (imgHash && this._lastPlayerTokenImageHashes.get(tok.id) === imgHash) {
          delete tok.imageUrl;
          savedBytes += imgUrl.length;
        } else if (imgHash) {
          this._lastPlayerTokenImageHashes.set(tok.id, imgHash);
        }
      }
      return tok;
    });

    if (savedBytes > 0) {
      RealtimeBridge.recordTelemetrySavings('PLAYER_TOKENS_SYNC', savedBytes);
    }

    RealtimeBridge.send({
      kind: 'PLAYER_TOKENS_SYNC',
      hostOnly: true,
      seatKey,
      inviteId: this.state.activeInviteId || '',
      clientId: this.clientId,
      tokens: wireTokens
    });
  },

  applyPlayerTokensSync(msg) {
    if (!this.isHostNetwork() || !msg || !Array.isArray(msg.tokens)) return false;
    const seatKey = String(msg.seatKey || msg.inviteId || '');
    const allowedIds = new Set(getSeatAllowedTokenIds(this.state, seatKey));
    if (allowedIds.size === 0) return false;
    const byId = new Map((this.state.tokens || []).map((t) => [t.id, t]));
    let changed = false;

    for (const incoming of msg.tokens) {
      if (!incoming || !incoming.id || !allowedIds.has(incoming.id)) continue;
      const target = byId.get(incoming.id);
      if (!target || incoming._redacted) continue;
      const nextPatch = {};
      if (incoming.name !== undefined) nextPatch.name = String(incoming.name || target.name).trim() || target.name;
      if (incoming.role !== undefined) nextPatch.role = String(incoming.role || '');
      if (incoming.color !== undefined) nextPatch.color = String(incoming.color || target.color);
      if (incoming.imageUrl !== undefined) {
        const safeImage = DriveUrlHelper.toDirectImageUrl(incoming.imageUrl) || String(incoming.imageUrl || '').trim();
        nextPatch.imageUrl = safeImage;
        nextPatch.mediaId = safeImage ? this.registerMediaAsset(safeImage, { label: nextPatch.name || target.name, kind: 'token' }) : '';
      }
      if (incoming.publicDescription !== undefined) nextPatch.publicDescription = String(incoming.publicDescription || '');
      if (incoming.privateNotes !== undefined) nextPatch.privateNotes = String(incoming.privateNotes || '');
      if (incoming.hp !== undefined) nextPatch.hp = Math.max(0, Number(incoming.hp) || 0);
      if (incoming.maxHp !== undefined) nextPatch.maxHp = Math.max(1, Number(incoming.maxHp) || 1);
      if (incoming.ac !== undefined) nextPatch.ac = Math.max(1, Number(incoming.ac) || 10);
      if (incoming.level !== undefined) nextPatch.level = Math.max(1, Math.min(20, Number(incoming.level) || 1));
      if (incoming.speed !== undefined) nextPatch.speed = String(incoming.speed || '30 ft');
      if (incoming.stats && typeof incoming.stats === 'object') nextPatch.stats = incoming.stats;
      if (incoming.scores !== undefined) nextPatch.scores = incoming.scores;
      if (incoming.saveProfs && typeof incoming.saveProfs === 'object') nextPatch.saveProfs = incoming.saveProfs;
      if (Array.isArray(incoming.skills)) nextPatch.skills = incoming.skills;
      if (Array.isArray(incoming.traits)) nextPatch.traits = incoming.traits;
      if (Array.isArray(incoming.resources)) nextPatch.resources = incoming.resources;
      if (Array.isArray(incoming.inventory)) nextPatch.inventory = incoming.inventory;
      if (incoming.texts && typeof incoming.texts === 'object') nextPatch.texts = incoming.texts;
      if (Array.isArray(incoming.conditions)) nextPatch.conditions = incoming.conditions;
      if (incoming.auraRadius !== undefined) nextPatch.auraRadius = Number(incoming.auraRadius) || 0;
      if (incoming.size !== undefined) nextPatch.size = clampTokenSize(incoming.size, target.size || 1);
      if (incoming.visionMeters !== undefined) nextPatch.visionMeters = incoming.visionMeters;
      if (incoming.lightMeters !== undefined) nextPatch.lightMeters = Math.max(0, Math.min(60, Number(incoming.lightMeters) || 0));
      if (incoming.darkvisionMeters !== undefined) {
        const n = Number(incoming.darkvisionMeters);
        const dv = Number.isFinite(n) ? Math.round(Math.max(0, Math.min(60, n)) * 100) / 100 : 0;
        nextPatch.darkvisionMeters = dv;
        nextPatch.darkvision = dv > 0;
      } else if (incoming.darkvision !== undefined) {
        nextPatch.darkvision = Boolean(incoming.darkvision);
        nextPatch.darkvisionMeters = nextPatch.darkvision ? DEFAULT_DARKVISION_METERS : 0;
      }
      if (Array.isArray(incoming.hpPips)) nextPatch.hpPips = incoming.hpPips;

      let tokenChanged = false;
      for (const [k, v] of Object.entries(nextPatch)) {
        const prevVal = target[k];
        const equal =
          prevVal === v ||
          (typeof prevVal === 'object' && typeof v === 'object' && JSON.stringify(prevVal) === JSON.stringify(v));
        if (!equal) {
          tokenChanged = true;
          break;
        }
      }
      if (!tokenChanged) continue;
      Object.assign(target, nextPatch);
      const layerPatch = {};
      if (nextPatch.lightMeters !== undefined) layerPatch.lightMeters = nextPatch.lightMeters;
      if (nextPatch.darkvisionMeters !== undefined) {
        layerPatch.darkvisionMeters = nextPatch.darkvisionMeters;
        layerPatch.darkvision = nextPatch.darkvision;
      }
      if (Object.keys(layerPatch).length > 0) {
        this.propagateTokenPatchToSceneLayers(target.id, layerPatch);
      }
      changed = true;
    }

    if (!changed) return false;
    this.syncWorldToPeers();
    this.notify({ redrawFog: true, skipPeerSync: true });
    return true;
  },

  cancelTokenGlide(tokenId) {
    if (!tokenId || !(this.tokenGlides instanceof Map)) return;
    const active = this.tokenGlides.get(tokenId);
    if (!active) return;
    if (active.rafId != null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(active.rafId);
    }
    this.tokenGlides.delete(tokenId);
  },

  cancelAllTokenGlides() {
    if (!(this.tokenGlides instanceof Map)) {
      this.tokenGlides = new Map();
      return;
    }
    for (const entry of this.tokenGlides.values()) {
      if (entry?.rafId != null && typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(entry.rafId);
      }
    }
    this.tokenGlides.clear();
  },

  isTokenGliding(tokenId) {
    return Boolean(tokenId && this.tokenGlides instanceof Map && this.tokenGlides.has(tokenId));
  },

  getTokenGlideVisual(tokenId) {
    if (!tokenId || !(this.tokenGlides instanceof Map)) return null;
    const entry = this.tokenGlides.get(tokenId);
    if (!entry) return null;
    return {
      lift: entry.lift || 0,
      scale: entry.scale || 1
    };
  },

  applyRemoteTokenMove(msg) {
    if (!msg || !msg.tokenId) return false;
    if (msg.clientId && msg.clientId === this.clientId) return false;
    if (this.isHostNetwork()) {
      const peerEntry = msg.clientId && this.peers instanceof Map ? this.peers.get(msg.clientId) : null;
      const senderSeat = peerEntry?.inviteId || msg.seatKey || msg.inviteId || '';
      const allowedIds = getSeatAllowedTokenIds(this.state, senderSeat);
      if (!allowedIds.includes(msg.tokenId)) return false;
    }
    const tok = (this.state.tokens || []).find((t) => t.id === msg.tokenId);
    if (!tok) return false;
    if (this._recentLocalMoves instanceof Map) this._recentLocalMoves.delete(tok.id);
    const rawX = Number(msg.x);
    const rawY = Number(msg.y);
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return false;

    const targetX = Math.max(40, Math.min(2360, rawX));
    const targetY = Math.max(40, Math.min(1560, rawY));
    if (!(this.tokenGlides instanceof Map)) this.tokenGlides = new Map();
    this.cancelTokenGlide(tok.id);

    const polyline = [{ x: tok.x, y: tok.y }];
    if (Array.isArray(msg.path) && msg.path.length >= 2) {
      const sanitized = [];
      for (const p of msg.path) {
        if (!p || typeof p !== 'object') continue;
        const px = Number(p.x);
        const py = Number(p.y);
        if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
        sanitized.push({
          x: Math.max(40, Math.min(2360, px)),
          y: Math.max(40, Math.min(1560, py))
        });
      }
      for (let i = 0; i < sanitized.length; i++) {
        const pt = sanitized[i];
        if (i === 0 && Math.hypot(pt.x - tok.x, pt.y - tok.y) < 40) continue;
        const prev = polyline[polyline.length - 1];
        if (Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 2) {
          polyline.push(pt);
        }
      }
    }

    const last = polyline[polyline.length - 1];
    if (Math.hypot(targetX - last.x, targetY - last.y) <= 2) {
      polyline[polyline.length - 1] = { x: targetX, y: targetY };
    } else {
      polyline.push({ x: targetX, y: targetY });
    }

    const glidePath = polyline.length >= 3 ? Selector.smoothMovePath(polyline) : polyline;
    const totalDist = Selector.getPolylineLength(glidePath);
    const raf = typeof globalThis.requestAnimationFrame === 'function' ? globalThis.requestAnimationFrame.bind(globalThis) : null;
    if (!raf || totalDist < 4) {
      tok.x = targetX;
      tok.y = targetY;
      this.notify({ tokensOnly: true, redrawFog: true, skipVaultSave: !this.isHostNetwork(), skipPeerSync: true });
      return true;
    }

    const duration = Selector.computeTokenGlideDuration(totalDist, this.state.grid?.cellSize);
    const affectsFog = Boolean(this.state.dynamicLighting) && (tok.isAlly !== false || resolveTokenLightMeters(tok) > 0);
    const distFactor = Math.min(1, Math.max(0.45, totalDist / 320));
    const nowFn = () => (typeof globalThis.performance?.now === 'function' ? globalThis.performance.now() : Date.now());
    let startTime = null;
    let lastFogAt = -Infinity;
    const entry = { rafId: null, targetX, targetY, lift: 0, scale: 1 };
    this.tokenGlides.set(tok.id, entry);

    const step = (ts) => {
      if (this.tokenGlides.get(tok.id) !== entry) return;
      const liveTok = (this.state.tokens || []).find((t) => t.id === tok.id);
      if (!liveTok) {
        this.tokenGlides.delete(tok.id);
        return;
      }
      const now = typeof ts === 'number' && Number.isFinite(ts) ? ts : nowFn();
      if (startTime === null) startTime = now;
      const rawT = Math.max(0, Math.min(1, (now - startTime) / duration));
      if (rawT >= 1) {
        this.tokenGlides.delete(tok.id);
        liveTok.x = targetX;
        liveTok.y = targetY;
        this.notify({ tokensOnly: true, redrawFog: affectsFog, skipVaultSave: !this.isHostNetwork(), skipPeerSync: true });
        return;
      }
      const eased = Selector.easeTokenGlide(rawT);
      const pt = Selector.samplePointAlongPath(glidePath, eased);
      if (pt) {
        liveTok.x = pt.x;
        liveTok.y = pt.y;
      }
      const liftWave = Math.sin(Math.PI * rawT);
      entry.lift = Number((liftWave * 5.5 * distFactor).toFixed(2));
      entry.scale = Number((1 + liftWave * 0.08 * distFactor).toFixed(4));
      const shouldRedrawFog = affectsFog && (now - lastFogAt >= 32);
      if (shouldRedrawFog) lastFogAt = now;
      this.notify({ tokensOnly: true, redrawFog: shouldRedrawFog, skipVaultSave: true, skipPeerSync: true });
      entry.rafId = raf(step);
    };

    entry.rafId = raf(step);
    return true;
  }
};
