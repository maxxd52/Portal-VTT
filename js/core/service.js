/* ==========================================================================
   SERVICE: LÓGICA DE NEGOCIO, MUTACIONES Y SINCRONIZACIÓN
   ========================================================================== */

import { buildPresetWallsForMap } from '../data/compendium.js?v=20261126a3';
import { BrowserVault } from '../services/browserVault.js?v=20261126a3';
import { ChatServiceMethods } from '../services/chatService.js?v=20261126a3';
import { CombatServiceMethods } from '../services/combatService.js?v=20261126a3';
import { CompendiumServiceMethods } from '../services/compendiumService.js?v=20261126a3';
import { DiceServiceMethods } from '../services/diceService.js?v=20261126a3';
import { GmScreenServiceMethods } from '../services/gmScreenService.js?v=20261126a3';
import { JournalRevealServiceMethods } from '../services/journalRevealService.js?v=20261126a3';
import { JournalServiceMethods } from '../services/journalService.js?v=20261126a3';
import { MediaRegistryServiceMethods } from '../services/mediaRegistryService.js?v=20261126a3';
import { RealtimeBridge } from '../services/realtimeBridge.js?v=20261126a3';
import { SceneServiceMethods } from '../services/sceneService.js?v=20261126a3';
import { SceneryServiceMethods } from '../services/sceneryService.js?v=20261126a3';
import { SequenceServiceMethods } from '../services/sequenceService.js?v=20261126a3';
import { SystemServiceMethods } from '../services/systemService.js?v=20261126a3';
import { TokenServiceMethods } from '../services/tokenService.js?v=20261126a3';
import { TokenSheetServiceMethods } from '../services/tokenSheetService.js?v=20261126a3';
import { WallServiceMethods } from '../services/wallService.js?v=20261126a3';
import { DriveUrlHelper } from '../utils/driveUrlHelper.js';
import { computeAdaptiveMaxZoom } from '../utils/tabletopMaterial.js?v=20261126a3';
import { WebPConverter } from '../utils/webpConverter.js?v=20261126a3';
import { normalizeGridConfig } from '../utils/gridGeometry.js?v=20261126a3';
import { normalizeMapZone } from '../utils/mapZoneModel.js?v=20261126a3';
import { normalizeWeatherType } from '../utils/weatherEngine.js?v=20261126a3';
import {
  DEFAULT_DARKVISION_METERS,
  normalizeAmbientLight,
  normalizeMapLight,
  normalizeSceneLighting,
  normalizeVisionConfig,
  resolveTokenLightMeters
} from '../utils/lightingModel.js?v=20261126a3';
import { mergeAssignedTokensForScene } from '../utils/scenePartySync.js?v=20261126a3';
import {
  clampTokenSize,
  syncLinkedProtagonistsToActorsInState
} from '../utils/tokenTemplateSync.js?v=20261126a3';
import { normalizeWalls } from '../utils/wallGeometry.js?v=20261126a3';
import {
  getSeatAllowedTokenIds,
  mergeRedactedTokensPreservingGmPrivate,
  normalizeMediaAssets
} from '../utils/worldRedaction.js?v=20261126a3';
import { createInitialState, generateRoomCode, SYSTEM_PRESETS } from './model.js?v=20261126a3';
import { Selector } from './selector.js?v=20261126a3';

const PROFILE_STORAGE_KEY = 'portal_vtt_user_profile_v1';
const UI_SCALE_STORAGE_KEY = 'portal_vtt_ui_scale_v1';
const UI_SCALE_FACTORS = { normal: 1, comfortable: 1.12, large: 1.25 };
const RAILS_SWAP_STORAGE_KEY = 'portal_vtt_rails_swapped_v1';

const getOrCreateClientId = () => {
  try {
    let cid = sessionStorage.getItem('portal_client_id');
    if (!cid) {
      cid = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      sessionStorage.setItem('portal_client_id', cid);
    }
    return cid;
  } catch (_) {
    return `c-${Math.random().toString(36).slice(2, 8)}`;
  }
};

export const Service = {
  state: createInitialState(),
  listeners: [],
  loadedMapImage: null,
  clientId: getOrCreateClientId(),
  peers: new Map(),
  playerPrimaryTokens: new Map(),
  chatMessages: [],
  chatBubbles: new Map(),
  chatOpen: false,
  chatUnreadCount: 0,
  chatUnreadTable: 0,
  chatUnreadBySeat: new Map(),
  chatTarget: { channel: 'table' },
  seatRolls: new Map(),
  seatRollAutoHideMs: 6000,
  _seatRollHideTimers: new Map(),
  expandedSeatRollKey: '',
  flyingRollId: null,
  flyingRollIds: new Set(),
  undoStack: [],
  redoStack: [],
  tokenGlides: new Map(),
  exploredMaskCaptureFn: null,
  uiScale: 'normal',
  railsSwapped: false,
  journalUnreadCount: 0,
  activeJournalNoteId: '',
  activeJournalNoteKind: '',
  _minimizedDrawersSnapshot: null,

  ...ChatServiceMethods,
  ...CombatServiceMethods,
  ...CompendiumServiceMethods,
  ...DiceServiceMethods,
  ...GmScreenServiceMethods,
  ...JournalServiceMethods,
  ...JournalRevealServiceMethods,
  ...MediaRegistryServiceMethods,
  ...SceneServiceMethods,
  ...SceneryServiceMethods,
  ...SequenceServiceMethods,
  ...SystemServiceMethods,
  ...TokenServiceMethods,
  ...TokenSheetServiceMethods,
  ...WallServiceMethods,

  clearSeatRollAutoHide(seatKey) {
    if (!seatKey || !(this._seatRollHideTimers instanceof Map)) return;
    const prev = this._seatRollHideTimers.get(seatKey);
    if (prev) {
      clearTimeout(prev);
      this._seatRollHideTimers.delete(seatKey);
    }
  },

  scheduleSeatRollAutoHide(seatKey, rollId = '', durationMs = this.seatRollAutoHideMs) {
    if (!seatKey || !(this.seatRolls instanceof Map)) return;
    if (!(this._seatRollHideTimers instanceof Map)) this._seatRollHideTimers = new Map();
    this.clearSeatRollAutoHide(seatKey);
    const cur = this.seatRolls.get(seatKey);
    if (!cur || (rollId && cur.rollId && cur.rollId !== rollId)) return;
    cur.autoHidden = false;
    const ms = Math.max(150, Number(durationMs) || 6000);
    const timer = setTimeout(() => {
      this._seatRollHideTimers.delete(seatKey);
      const active = this.seatRolls instanceof Map ? this.seatRolls.get(seatKey) : null;
      if (!active || (rollId && active.rollId && active.rollId !== rollId)) return;
      if (this.isRollFlying(active.rollId)) return;
      active.autoHidden = true;
      if (this.expandedSeatRollKey === seatKey) {
        const isHovered =
          typeof document !== 'undefined' &&
          typeof CSS !== 'undefined' &&
          Boolean(document.querySelector(`[data-seat-key="${CSS.escape(seatKey)}"]:hover`));
        if (!isHovered) {
          this.expandedSeatRollKey = '';
        }
      }
      this.notify({ skipVaultSave: true });
    }, ms);
    if (typeof timer?.unref === 'function') timer.unref();
    this._seatRollHideTimers.set(seatKey, timer);
  },

  markRollFlying(rollId) {
    if (!rollId) return;
    if (!(this.flyingRollIds instanceof Set)) this.flyingRollIds = new Set();
    this.flyingRollIds.add(rollId);
    this.flyingRollId = rollId;
  },

  clearRollFlying(rollId) {
    if (!(this.flyingRollIds instanceof Set)) this.flyingRollIds = new Set();
    if (rollId) this.flyingRollIds.delete(rollId);
    const remaining = Array.from(this.flyingRollIds);
    this.flyingRollId = remaining.length ? remaining[remaining.length - 1] : null;
    if (rollId && this.seatRolls instanceof Map) {
      for (const [seatKey, r] of this.seatRolls.entries()) {
        if (r && r.rollId === rollId) {
          this.scheduleSeatRollAutoHide(seatKey, rollId);
        }
      }
    }
  },

  isRollFlying(rollId) {
    if (!rollId) return false;
    if (this.flyingRollIds instanceof Set && this.flyingRollIds.has(rollId)) return true;
    return this.flyingRollId === rollId;
  },

  captureSnapshot() {
    return JSON.stringify({
      tokens: this.state.tokens || [],
      strokes: this.state.strokes || [],
      walls: this.state.walls || [],
      notes: this.state.notes || [],
      mapLights: this.state.mapLights || [],
      mapZones: this.state.mapZones || []
    });
  },

  pushUndoSnapshot() {
    this.undoStack.push(this.captureSnapshot());
    if (this.undoStack.length > 20) this.undoStack.shift();
    this.redoStack = [];
  },

  applySnapshot(raw) {
    if (!raw) return false;
    this.cancelAllTokenGlides();
    const snap = JSON.parse(raw);
    this.state.tokens = snap.tokens || [];
    this.state.strokes = snap.strokes || [];
    this.state.walls = normalizeWalls(snap.walls || []);
    this.state.notes = snap.notes || [];
    if (Array.isArray(snap.mapLights)) {
      this.state.mapLights = snap.mapLights;
    }
    if (Array.isArray(snap.mapZones)) {
      this.state.mapZones = snap.mapZones;
    }
    if (this.state.selectedTokenId && !this.state.tokens.some((t) => t.id === this.state.selectedTokenId)) {
      this.state.selectedTokenId = this.state.tokens[0] ? this.state.tokens[0].id : null;
    }
    this.notify({ redrawMap: true, redrawDraw: true, redrawFog: true });
    if (this.state.role === 'gm') this.syncWorldToPeers();
    return true;
  },

  undo() {
    if (this.undoStack.length === 0) return false;
    this.redoStack.push(this.captureSnapshot());
    return this.applySnapshot(this.undoStack.pop());
  },

  redo() {
    if (this.redoStack.length === 0) return false;
    this.undoStack.push(this.captureSnapshot());
    return this.applySnapshot(this.redoStack.pop());
  },

  canControlToken(tok) {
    if (!tok) return false;
    if (this.state.role === 'gm') return true;
    return Selector.getPlayerAssignedTokenIds(this.state).includes(tok.id);
  },

  propagateTokenPatchToSceneLayers(tokenId, patch = {}) {
    if (!tokenId || !patch || typeof patch !== 'object' || !this.state.sceneLayers) return;
    for (const layer of Object.values(this.state.sceneLayers)) {
      if (!layer || !Array.isArray(layer.tokens)) continue;
      for (const t of layer.tokens) {
        if (t && t.id === tokenId) Object.assign(t, patch);
      }
    }
  },

  getLocalProfile() {
    const fallbackName = this.state.role === 'gm' ? 'Director' : 'Jugador';
    let saved = {};
    try {
      const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (raw) saved = JSON.parse(raw) || {};
    } catch (_) {}
    return {
      name: String(saved.name || '').trim() || fallbackName,
      avatarUrl: String(saved.avatarUrl || '').trim(),
      color: String(saved.color || '#8b5cf6').trim() || '#8b5cf6',
      provider: saved.provider || 'local'
    };
  },

  updateLocalProfile(patch = {}) {
    const current = this.getLocalProfile();
    let saved = {};
    try {
      const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (raw) saved = JSON.parse(raw) || {};
    } catch (_) {}
    const next = {
      name: patch.name !== undefined ? String(patch.name || '').trim() : (saved.name || ''),
      avatarUrl: patch.avatarUrl !== undefined ? (DriveUrlHelper.toDirectImageUrl(patch.avatarUrl) || String(patch.avatarUrl || '').trim()) : current.avatarUrl,
      color: patch.color !== undefined ? (String(patch.color || '').trim() || current.color) : current.color,
      provider: patch.provider || current.provider || 'local'
    };
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(next));
    } catch (_) {}
    RealtimeBridge.send({
      kind: 'PRESENCE_PING',
      clientId: this.clientId,
      role: this.state.role || 'gm',
      inviteId: this.state.activeInviteId || '',
      profile: this.getLocalProfile()
    });
    this.notify({ skipVaultSave: true });
    return this.getLocalProfile();
  },

  setPrimaryPlayerToken(tokenId) {
    const inviteId = this.state.activeInviteId || '';
    if (inviteId && tokenId) {
      if (!(this.playerPrimaryTokens instanceof Map)) this.playerPrimaryTokens = new Map();
      this.playerPrimaryTokens.set(inviteId, tokenId);
    }
    RealtimeBridge.send({
      kind: 'PRESENCE_PING',
      clientId: this.clientId,
      role: this.state.role || 'gm',
      inviteId,
      primaryTokenId: tokenId || '',
      profile: this.state.role === 'gm' ? this.getLocalProfile() : null
    });
    this.notify({ skipVaultSave: true });
  },

  getPrimaryTokenForInvite(invite, tokensById = null) {
    if (!invite) return null;
    const ids = Array.isArray(invite.tokenIds) ? invite.tokenIds : [];
    const lookup = tokensById || new Map((this.state.tokens || []).map((t) => [t.id, t]));
    const assigned = ids.map((id) => lookup.get(id)).filter(Boolean);
    if (!assigned.length) return null;
    const chosenId = this.playerPrimaryTokens instanceof Map ? this.playerPrimaryTokens.get(invite.id) : '';
    const chosen = chosenId ? assigned.find((t) => t.id === chosenId) : null;
    if (chosen) return chosen;
    if (this.state.role === 'player' && this.state.activeInviteId === invite.id && this.state.selectedTokenId) {
      const sel = assigned.find((t) => t.id === this.state.selectedTokenId);
      if (sel) return sel;
    }
    return assigned[0];
  },

  getActiveSpeakerInfo() {
    if (this.state.role === 'gm') return this.getLocalProfile();
    const inv = Selector.getPlayerInvites(this.state).find((i) => i.id === this.state.activeInviteId);
    const primaryTok = this.getPrimaryTokenForInvite(inv);
    if (primaryTok) {
      return {
        name: primaryTok.name,
        avatarUrl: primaryTok.imageUrl || '',
        color: primaryTok.color || '#3b82f6'
      };
    }
    return {
      name: inv?.label || 'Jugador',
      avatarUrl: '',
      color: '#3b82f6'
    };
  },

  updatePeerPresence(peer) {
    if (!peer || !peer.clientId || peer.clientId === this.clientId) return;
    if (peer.leaving) {
      this.peers.delete(peer.clientId);
    } else {
      const prev = this.peers.get(peer.clientId) || {};
      const inviteId = peer.inviteId !== undefined ? String(peer.inviteId || '') : (prev.inviteId || '');
      const primaryTokenId = peer.primaryTokenId !== undefined ? String(peer.primaryTokenId || '') : (prev.primaryTokenId || '');
      if (inviteId && primaryTokenId) {
        if (!(this.playerPrimaryTokens instanceof Map)) this.playerPrimaryTokens = new Map();
        this.playerPrimaryTokens.set(inviteId, primaryTokenId);
      }
      this.peers.set(peer.clientId, {
        clientId: peer.clientId,
        role: peer.role || 'player',
        inviteId,
        primaryTokenId,
        profile: peer.profile && typeof peer.profile === 'object' ? peer.profile : (prev.profile || null),
        lastSeen: Date.now()
      });
    }
    this.pruneStalePeers();
    this.notify({ skipVaultSave: true });
  },

  pruneStalePeers() {
    const now = Date.now();
    for (const [id, p] of this.peers.entries()) {
      if (now - p.lastSeen > 26000) this.peers.delete(id);
    }
  },

  isHostNetwork() {
    return Boolean(this.state && (this.state.isHostGm || this.state.role === 'gm'));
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

  showHandout(url, title = 'Handout') {
    const cleanUrl = DriveUrlHelper.toDirectImageUrl(url) || String(url || '').trim();
    if (!cleanUrl) return;
    const cleanTitle = String(title || 'Handout').trim();
    const mediaId = this.registerMediaAsset?.(cleanUrl, { label: cleanTitle, kind: 'handout' }) || '';
    const handout = { url: cleanUrl, title: cleanTitle, mediaId };
    this.state.activeHandout = handout;
    RealtimeBridge.send({ kind: 'HANDOUT_SHOW', handout });
    this.notify({ skipVaultSave: true });
  },

  closeHandout(forAll = false) {
    this.state.activeHandout = null;
    if (forAll && this.state.role === 'gm') {
      RealtimeBridge.send({ kind: 'HANDOUT_CLOSE' });
    }
    this.notify({ skipVaultSave: true });
  },

  subscribe(fn) {
    this.listeners.push(fn);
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

  syncWorldToPeers(targetSeatKey = null) {
    if (!this.isHostNetwork()) return;
    if (targetSeatKey && targetSeatKey !== 'gm') {
      RealtimeBridge.send({
        kind: 'WORLD_SYNC',
        targetSeatKey,
        world: this._applyAuthoritativeGlideTargetsToWorld(Selector.extractWorldForSeat(this.state, targetSeatKey))
      });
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
      RealtimeBridge.send({
        kind: 'WORLD_SYNC',
        targetSeatKey: seat,
        world: this._applyAuthoritativeGlideTargetsToWorld(Selector.extractWorldForSeat(this.state, seat))
      });
    }
    RealtimeBridge.send({
      kind: 'WORLD_SYNC',
      spectatorOnly: true,
      world: this._applyAuthoritativeGlideTargetsToWorld(Selector.extractSerializableWorld(this.state))
    });
  },

  syncPlayerOwnedTokensToHost() {
    if (this.isHostNetwork() || this.state.role !== 'player') return;
    const seatKey = this.getSelfSeatKey();
    const owned = (this.state.tokens || []).filter((t) => this.canControlToken(t));
    RealtimeBridge.send({
      kind: 'PLAYER_TOKENS_SYNC',
      hostOnly: true,
      seatKey,
      inviteId: this.state.activeInviteId || '',
      clientId: this.clientId,
      tokens: JSON.parse(JSON.stringify(owned))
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

  notify(opts = {}) {
    const netHost = this.isHostNetwork();
    if (!opts.skipVaultSave && netHost) {
      syncLinkedProtagonistsToActorsInState(this.state);
      const roomCode = this.state.room.code;
      BrowserVault.scheduleRoomSave(
        roomCode,
        () => Selector.extractSerializableWorld(this.state, { includePrivateGm: true }),
        { immediate: Boolean(opts.flushVault || opts.redrawMap) }
      );
    } else if (!opts.skipVaultSave && !opts.skipPeerSync && !netHost && this.state.role === 'player') {
      this.syncPlayerOwnedTokensToHost();
    }
    this.listeners.forEach((fn) => fn(this.state, opts));
  },

  recordEvent(type, detail, { broadcast = true } = {}) {
    this.state.events.push({
      id: this.state.events.length + 1,
      ts: new Date().toLocaleTimeString(),
      type,
      detail
    });
    if (this.state.events.length > 200) {
      this.state.events.shift();
    }
    if (broadcast && this.isHostNetwork()) {
      this.syncWorldToPeers();
    }
  },

  getUiScale() {
    return UI_SCALE_FACTORS[this.uiScale] || 1;
  },

  loadUiScale() {
    let saved = '';
    try {
      saved = String(localStorage.getItem(UI_SCALE_STORAGE_KEY) || '').trim();
    } catch (_) {}
    this.uiScale = UI_SCALE_FACTORS[saved] ? saved : 'normal';
    return this.uiScale;
  },

  setUiScale(presetKey) {
    const next = UI_SCALE_FACTORS[presetKey] ? presetKey : 'normal';
    this.uiScale = next;
    try {
      localStorage.setItem(UI_SCALE_STORAGE_KEY, next);
    } catch (_) {}
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return UI_SCALE_FACTORS[next];
  },

  loadRailsSwapped() {
    let saved = false;
    try {
      saved = localStorage.getItem(RAILS_SWAP_STORAGE_KEY) === 'true';
    } catch (_) {}
    this.railsSwapped = saved;
    return this.railsSwapped;
  },

  setRailsSwapped(swapped) {
    const next = Boolean(swapped);
    this.railsSwapped = next;
    try {
      localStorage.setItem(RAILS_SWAP_STORAGE_KEY, next ? 'true' : 'false');
    } catch (_) {}
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return this.railsSwapped;
  },

  async restoreFromVault() {
    this.loadDiceStyle();
    this.loadUiScale();
    this.loadRailsSwapped();
    const savedShelf = await BrowserVault.loadShelf();
    if (savedShelf) this.state.shelfModules = savedShelf;

    if (this.state.role !== 'gm') return;
    const saved = await BrowserVault.loadRoom(this.state.room.code);
    if (saved && Array.isArray(saved.tokens)) {
      this.applyFullWorldState(saved, true);
    }
  },

  async createPortal({ title = '', ruleset = 'free', mapId = 'empty', dynamicLighting = true, showGrid = true } = {}) {
    this.cancelAllTokenGlides();
    const code = generateRoomCode();
    const next = createInitialState();
    next.role = 'gm';
    next.isHostGm = true;
    next.ruleset = 'free';
    this.applySystemPreset('free', next);
    next.room.code = code;
    next.room.moduleTitle = String(title || '').trim() || `Portal ${code}`;
    next.dynamicLighting = Boolean(dynamicLighting);
    next.rememberExplored = true;
    next.exploredMask = '';
    next.exploredRev = 0;
    next.grid = normalizeGridConfig({
      type: showGrid ? 'square' : 'none',
      opacity: showGrid ? 0.28 : 0,
      snap: Boolean(showGrid)
    });
    next.tokens = [];
    next.selectedTokenId = null;
    next.sheetOpen = false;

    next.mapId = 'empty';
    next.activeMapKey = 'empty';
    next.walls = [];
    next.sceneLighting = {
      [next.activeMapKey]: normalizeSceneLighting({
        dynamicLighting: Boolean(dynamicLighting),
        rememberExplored: true,
        exploredMask: '',
        exploredRev: 0
      })
    };

    this.state = next;
    this.loadedMapImage = null;
    this.undoStack = [];
    this.redoStack = [];
    this._minimizedDrawersSnapshot = null;
    await BrowserVault.saveRoom(code, Selector.extractSerializableWorld(this.state, { includePrivateGm: true }));
    this.notify({
      clearExplored: true,
      redrawMap: true,
      redrawGrid: true,
      redrawDraw: true,
      redrawFog: true,
      skipVaultSave: true
    });
    return code;
  },

  async openPortal(roomCode, role = 'gm') {
    const code = String(roomCode || '').trim().toUpperCase();
    if (!code) return;
    this.cancelAllTokenGlides();
    const next = createInitialState();
    next.role = role === 'player' ? 'player' : 'gm';
    next.isHostGm = next.role === 'gm';
    next.room.code = code;
    if (next.role === 'player') {
      Object.assign(next, { mapId: 'empty', activeMapKey: 'empty', walls: [], tokens: [], selectedTokenId: null, sheetOpen: false, drawerOpen: false });
    }
    this.state = next;
    this.loadedMapImage = null;
    this.undoStack = [];
    this.redoStack = [];
    this._minimizedDrawersSnapshot = null;
    await this.restoreFromVault();
    this.notify({
      syncExplored: true,
      redrawMap: true,
      redrawGrid: true,
      redrawDraw: true,
      redrawFog: true,
      skipVaultSave: true
    });
  },

  applyFullWorldState(world, silent = false) {
    if (!world) return;
    if (world._redactedWorld && this.isHostNetwork()) return;
    this.cancelAllTokenGlides();
    if (world.moduleTitle) this.state.room.moduleTitle = world.moduleTitle;
    this.state.ruleset = 'free';
    if (world.systemConfig && typeof world.systemConfig === 'object') {
      const curCfg = this.state.systemConfig || {};
      this.state.systemConfig = {
        ...curCfg,
        ...world.systemConfig,
        preset: 'free',
        enabledTabs: {
          ...(curCfg.enabledTabs || { skills: false, traits: false, inventory: true }),
          ...(world.systemConfig.enabledTabs || {})
        },
        customTabs: Array.isArray(world.systemConfig.customTabs) ? world.systemConfig.customTabs : [],
        sheetTabs: Array.isArray(world.systemConfig.sheetTabs) ? world.systemConfig.sheetTabs : null,
        sheetBlocks: Array.isArray(world.systemConfig.sheetBlocks) ? world.systemConfig.sheetBlocks : null,
        fixedRolls: Array.isArray(world.systemConfig.fixedRolls) ? world.systemConfig.fixedRolls : [],
        resourceSchema: Array.isArray(world.systemConfig.resourceSchema) ? world.systemConfig.resourceSchema : [],
        statusesSchema: Array.isArray(world.systemConfig.statusesSchema) ? world.systemConfig.statusesSchema : null,
        vision: normalizeVisionConfig(world.systemConfig.vision || curCfg.vision || {})
      };
      if (this.state.dice) {
        if (this.state.systemConfig.resultMode) this.state.dice.resultMode = this.state.systemConfig.resultMode;
        if (this.state.systemConfig.successThreshold) this.state.dice.successThreshold = this.state.systemConfig.successThreshold;
      }
    } else {
      if (!this.state.systemConfig || typeof this.state.systemConfig !== 'object') this.state.systemConfig = {};
      this.state.systemConfig.preset = 'free';
      this.state.systemConfig.vision = normalizeVisionConfig(this.state.systemConfig.vision || {});
    }
    if (Array.isArray(world.sheetSchema) && world.sheetSchema.length > 0) {
      this.state.sheetSchema = world.sheetSchema;
    }
    if (!Array.isArray(this.state.systemConfig.sheetBlocks)) {
      this.ensureGenericBlocksInitialized(true);
    }
    if (world.mapId) {
      const normalizedMapId = world.mapId === 'custom' || world.mapId === 'empty' ? world.mapId : 'empty';
      this.state.mapId = normalizedMapId;
      this.state.activeMapKey = normalizedMapId === 'custom'
        ? (world.activeMapKey || 'custom')
        : 'empty';
    } else if (world.activeMapKey) {
      this.state.activeMapKey = world.activeMapKey;
    }
    this.state.sceneMode = world.sceneMode === 'narrative' ? 'narrative' : 'tactical';
    this.state.sceneWeather = normalizeWeatherType(world.sceneWeather);
    if (world.mapGrids && typeof world.mapGrids === 'object') this.state.mapGrids = world.mapGrids;
    if (typeof world.dynamicLighting === 'boolean') this.state.dynamicLighting = world.dynamicLighting;
    if (world.sceneAmbientLight !== undefined) {
      this.state.sceneAmbientLight = normalizeAmbientLight(world.sceneAmbientLight, 'day');
    } else if (world.sceneLighting && typeof world.sceneLighting === 'object') {
      const activeKey = this.state.activeMapKey || this.state.mapId || 'empty';
      this.state.sceneAmbientLight = normalizeAmbientLight(world.sceneLighting[activeKey]?.ambient, 'day');
    } else {
      this.state.sceneAmbientLight = 'day';
    }
    if (typeof world.rememberExplored === 'boolean') {
      this.state.rememberExplored = world.rememberExplored;
    } else {
      this.state.rememberExplored = Selector.getSystemVisionConfig(this.state).rememberExplored;
    }
    this.state.exploredMask = typeof world.exploredMask === 'string' ? world.exploredMask : '';
    this.state.exploredRev = Math.max(0, Math.trunc(Number(world.exploredRev) || 0));
    if (Array.isArray(world.walls)) this.state.walls = normalizeWalls(world.walls);
    this.state.customMapUrl = world.customMapUrl || '';
    this.state.customMapSourceUrl = typeof world.customMapSourceUrl === 'string' ? world.customMapSourceUrl : '';
    if (this.state.customMapUrl) {
      this.loadExternalMapImage(this.state.customMapUrl);
    } else {
      this.loadedMapImage = null;
    }
    if (world.grid) this.state.grid = normalizeGridConfig({ ...this.state.grid, ...world.grid });
    else this.state.grid = normalizeGridConfig(this.state.grid);
    if (Array.isArray(world.customActors)) this.state.customActors = world.customActors;
    if (Array.isArray(world.customItems)) this.state.customItems = world.customItems;
    if (Array.isArray(world.customMaps)) this.state.customMaps = world.customMaps;
    if (world.compendiumFolders) {
      this.state.compendiumFolders = {
        actors: Array.isArray(world.compendiumFolders.actors) ? world.compendiumFolders.actors : [],
        items: Array.isArray(world.compendiumFolders.items) ? world.compendiumFolders.items : [],
        maps: Array.isArray(world.compendiumFolders.maps) ? world.compendiumFolders.maps : []
      };
    }
    if (world.compendiumFolderOverrides && typeof world.compendiumFolderOverrides === 'object') {
      const ov = world.compendiumFolderOverrides;
      this.state.compendiumFolderOverrides = {
        actors: ov.actors && typeof ov.actors === 'object' ? { ...ov.actors } : {},
        items: ov.items && typeof ov.items === 'object' ? { ...ov.items } : {},
        maps: ov.maps && typeof ov.maps === 'object' ? { ...ov.maps } : {}
      };
    }
    if (Array.isArray(world.tokens)) {
      const prevById = new Map((this.state.tokens || []).filter(Boolean).map((t) => [t.id, t]));
      const mergedTokens = this.isHostNetwork()
        ? mergeRedactedTokensPreservingGmPrivate(this.state.tokens, world.tokens)
        : world.tokens.map((t) => (t ? { ...t } : t));
      if (!this.isHostNetwork()) {
        const now = Date.now();
        for (const tok of mergedTokens) {
          if (!tok || !tok.id) continue;
          const prev = prevById.get(tok.id);
          if (prev && this.activeDragTokenId && tok.id === this.activeDragTokenId) {
            tok.x = prev.x;
            tok.y = prev.y;
            continue;
          }
          const recent = this._recentLocalMoves instanceof Map ? this._recentLocalMoves.get(tok.id) : null;
          if (recent) {
            if (now - recent.at > 1500) {
              this._recentLocalMoves.delete(tok.id);
            } else {
              const distToFrom = Math.hypot((Number(tok.x) || 0) - recent.fromX, (Number(tok.y) || 0) - recent.fromY);
              const distToTo = Math.hypot((Number(tok.x) || 0) - recent.toX, (Number(tok.y) || 0) - recent.toY);
              if (distToTo <= 2) {
                this._recentLocalMoves.delete(tok.id);
              } else if (distToFrom <= 18 || distToFrom < distToTo) {
                tok.x = recent.toX;
                tok.y = recent.toY;
              }
            }
          }
        }
      }
      this.state.tokens = mergedTokens;
    }
    if (Array.isArray(world.playerInvites)) this.state.playerInvites = world.playerInvites;
    if (Array.isArray(world.strokes)) this.state.strokes = world.strokes;
    if (Array.isArray(world.mapLights)) {
      const activeKey = this.getActiveSceneKey();
      const incoming = world.mapLights
        .filter((l) => l && l.id)
        .map((l) => normalizeMapLight(l, activeKey));
      if (this.state.role === 'gm' && world._redactedWorld && Array.isArray(this.state.mapLights)) {
        const preserved = this.state.mapLights.filter(
          (l) => l && (l.sceneKey !== activeKey || l.enabled === false) && !incoming.some((il) => il.id === l.id)
        );
        this.state.mapLights = [...incoming, ...preserved];
      } else {
        this.state.mapLights = incoming;
      }
    } else if (!silent) {
      this.state.mapLights = [];
    }
    if (Array.isArray(world.mapZones)) {
      const activeKey = this.getActiveSceneKey();
      const incoming = world.mapZones
        .filter((z) => z && z.id)
        .map((z) => normalizeMapZone(z, activeKey));
      if (this.state.role === 'gm' && world._redactedWorld && Array.isArray(this.state.mapZones)) {
        const preserved = this.state.mapZones.filter(
          (z) => z && (z.sceneKey !== activeKey || z.hidden === true) && !incoming.some((iz) => iz.id === z.id)
        );
        this.state.mapZones = [...incoming, ...preserved];
      } else {
        this.state.mapZones = incoming;
      }
    } else if (!silent) {
      this.state.mapZones = [];
    }
    if (Array.isArray(world.notes)) {
      if (this.state.role === 'gm' && Array.isArray(this.state.notes)) {
        const gmOnlyExisting = this.state.notes.filter((n) => n?.gmOnly && !world.notes.some((wn) => wn?.id === n.id));
        this.state.notes = [...world.notes, ...gmOnlyExisting];
      } else {
        this.state.notes = world.notes;
      }
    }
    if (this.state.role === 'gm') {
      if (world.mediaAssets && typeof world.mediaAssets === 'object') {
        const incomingAssets = normalizeMediaAssets(world.mediaAssets);
        this.state.mediaAssets = world.journal && Array.isArray(world.journal.gmNotes)
          ? incomingAssets
          : { ...(this.state.mediaAssets || {}), ...incomingAssets };
      }
      if (world.journal && Array.isArray(world.journal.gmNotes)) {
        this.state.journal = {
          gmFolders: Array.isArray(world.journal.gmFolders) ? world.journal.gmFolders : [],
          gmNotes: world.journal.gmNotes,
          playerJournals: world.journal.playerJournals && typeof world.journal.playerJournals === 'object'
            ? world.journal.playerJournals
            : {},
          receivedReveals: []
        };
      }
      this.syncAllMediaAssetsFromState?.();
    } else {
      if (world.mediaAssets && typeof world.mediaAssets === 'object') {
        this.state.mediaAssets = normalizeMediaAssets(world.mediaAssets);
      } else {
        this.state.mediaAssets = {};
      }
      const selfSeat = this.getSelfSeatKey();
      const prevJournal = this.state.journal || { gmFolders: [], gmNotes: [], playerJournals: {}, receivedReveals: [] };
      const incomingJ = world.journal && typeof world.journal === 'object' ? world.journal : null;
      const nextPjMap = {};
      if (incomingJ?.playerJournal && selfSeat) {
        nextPjMap[selfSeat] = incomingJ.playerJournal;
      } else if (selfSeat && prevJournal.playerJournals?.[selfSeat]) {
        nextPjMap[selfSeat] = prevJournal.playerJournals[selfSeat];
      }
      this.state.journal = {
        gmFolders: [],
        gmNotes: [],
        playerJournals: nextPjMap,
        receivedReveals: Array.isArray(incomingJ?.receivedReveals)
          ? incomingJ.receivedReveals
          : (Array.isArray(prevJournal.receivedReveals) ? prevJournal.receivedReveals : [])
      };
    }
    if (world.combat && typeof world.combat === 'object') {
      const rawIdx = Number(world.combat.turnIndex);
      this.state.combat = {
        active: Boolean(world.combat.active),
        round: Math.max(1, Math.trunc(Number(world.combat.round) || 1)),
        turnIndex: Number.isFinite(rawIdx) ? Math.trunc(rawIdx) : 0,
        order: Array.isArray(world.combat.order) ? world.combat.order : []
      };
    }
    if (this.state.role === 'gm') {
      if (world.sceneLayers && typeof world.sceneLayers === 'object') {
        this.state.sceneLayers = JSON.parse(JSON.stringify(world.sceneLayers));
      } else if (!silent) {
        this.state.sceneLayers = {};
      }
      if (world.sceneLighting && typeof world.sceneLighting === 'object') {
        this.state.sceneLighting = JSON.parse(JSON.stringify(world.sceneLighting));
      } else if (!silent) {
        this.state.sceneLighting = {};
      }
      if (!this.state.sceneLighting || typeof this.state.sceneLighting !== 'object') {
        this.state.sceneLighting = {};
      }
      const activeKey = this.getActiveSceneKey();
      this.state.sceneLighting[activeKey] = normalizeSceneLighting({
        dynamicLighting: this.state.dynamicLighting,
        rememberExplored: this.state.rememberExplored,
        exploredMask: this.state.exploredMask,
        exploredRev: this.state.exploredRev,
        ambient: this.state.sceneAmbientLight
      });
      if (world.gmScreen && typeof world.gmScreen === 'object') {
        this.state.gmScreen = JSON.parse(JSON.stringify(world.gmScreen));
      }
      const invites = Selector.getPlayerInvites(this.state);
      const assignedIds = invites.flatMap((inv) => (Array.isArray(inv?.tokenIds) ? inv.tokenIds : []));
      const curIds = new Set((this.state.tokens || []).map((t) => t.id));
      if (assignedIds.some((id) => id && !curIds.has(id))) {
        this.state.tokens = mergeAssignedTokensForScene({
          targetTokens: this.state.tokens,
          sourceTokens: this.state.tokens,
          sceneLayers: this.state.sceneLayers,
          playerInvites: invites,
          grid: this.state.grid,
          snapFn: (wx, wy, sz) => Selector.snapPosition(this.state, wx, wy, sz)
        });
      }
      this.state.publicClocks = Selector.getPublicClocks(this.state);
    } else {
      this.state.sceneLayers = {};
      this.state.sceneLighting = {};
      this.state.gmScreen = null;
      this.state.gmScreenOpen = false;
      if (Array.isArray(world.publicClocks)) {
        this.state.publicClocks = JSON.parse(JSON.stringify(world.publicClocks));
      }
    }
    if (this.state.role === 'player') {
      this.syncPlayerRoleState();
    } else {
      const keepSel = this.state.selectedTokenId && this.state.tokens.some((t) => t.id === this.state.selectedTokenId);
      if (!keepSel) {
        this.state.selectedTokenId = this.state.tokens[0] ? this.state.tokens[0].id : null;
      }
    }
    this.notify({
      syncExplored: true,
      redrawMap: true,
      redrawGrid: true,
      redrawDraw: true,
      redrawFog: true,
      skipVaultSave: silent
    });
  },

  setRole(role) {
    const nextRole = role === 'player' ? 'player' : 'gm';
    if (nextRole === 'gm' && !this.state.isHostGm) return false;
    if (nextRole === 'player' && this.state.role === 'gm') {
      this.state.publicClocks = Selector.getPublicClocks(this.state);
    }
    this.state.role = nextRole;
    if (this.state.role === 'player') {
      this.state.gmScreenOpen = false;
      this.state.drawerOpen = false;
      this.state.journalOpen = false;
      this.syncPlayerRoleState();
    } else {
      this.state.activeInviteId = '';
      this.state.journalOpen = false;
      this.state.publicClocks = Selector.getPublicClocks(this.state);
    }
    this.notify({ redrawFog: true, skipVaultSave: true, skipPeerSync: true });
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
  },

  setTool(tool) {
    const prevTool = this.state.tool;
    this.state.tool = tool;
    this.state.wallAnchor = null;
    if (tool !== 'wall') {
      this.state.selectedWallIds = [];
      this.state.selectedMapLightIds = [];
      this.state.selectedMapZoneIds = [];
      this.state.wallSelectBox = null;
    }
    this.notify({ redrawFog: prevTool === 'wall' || tool === 'wall' });
  },

  setDrawColor(color = '#ef4444') {
    const clean = String(color || '#ef4444').trim() || '#ef4444';
    this.state.drawColor = clean;
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return clean;
  },

  clearStrokes() {
    const count = Array.isArray(this.state.strokes) ? this.state.strokes.length : 0;
    if (count === 0) return 0;
    this.pushUndoSnapshot();
    this.state.strokes = [];
    this.recordEvent('TRAZO', 'Trazos limpiados');
    this.notify({ redrawDraw: true });
    return count;
  },

  toggleDynamicLighting() {
    const nextDyn = !this.state.dynamicLighting;
    this.recordEvent('LUZ_DINAMICA', nextDyn ? 'ON' : 'OFF', { broadcast: false });
    this.updateSceneLighting(this.getActiveSceneKey(), { dynamicLighting: nextDyn }, { broadcast: true });
  },

  setTheme(themeId) {
    const valid = ['slate', 'parchment', 'light', 'fantasy', 'scifi', 'horror'];
    this.state.theme = valid.includes(themeId) ? themeId : 'slate';
    this.notify({ redrawMap: true, redrawGrid: true });
  },

  toggleTheme() {
    this.setTheme(this.state.theme === 'slate' ? 'parchment' : 'slate');
  },

  getMaxCameraZoom() {
    const cellSize = Number(this.state?.grid?.cellSize) || 0;
    if (this.state?.mapId === 'custom') {
      const img = this.loadedMapImage;
      const iw = img?.naturalWidth || img?.width || 0;
      const ih = img?.naturalHeight || img?.height || 0;
      return computeAdaptiveMaxZoom(iw, ih, 2400, 1600, cellSize);
    }
    return computeAdaptiveMaxZoom(0, 0, 2400, 1600, cellSize);
  },

  setZoom(nextZoom, anchorX = window.innerWidth / 2, anchorY = window.innerHeight / 2) {
    const maxZoom = this.getMaxCameraZoom();
    const clamped = Math.min(maxZoom, Math.max(0.35, nextZoom));
    const ratio = clamped / this.state.camera.zoom;
    this.state.camera.x = anchorX - (anchorX - this.state.camera.x) * ratio;
    this.state.camera.y = anchorY - (anchorY - this.state.camera.y) * ratio;
    this.state.camera.zoom = clamped;
    this.notify({ skipVaultSave: true, skipPeerSync: true });
  },

  addMapNote(x, y, title, body = '', gmOnly = false) {
    if (!Array.isArray(this.state.notes)) this.state.notes = [];
    const note = {
      id: `note-${Date.now().toString(36)}`,
      sceneKey: this.getActiveSceneKey(),
      x: Math.round(x),
      y: Math.round(y),
      title: String(title || 'Nota').trim(),
      body: String(body || '').trim(),
      gmOnly: Boolean(gmOnly)
    };
    this.state.notes.push(note);
    this.recordEvent('NOTA', note.title);
    this.notify();
    return note;
  },

  updateMapNote(id, patch) {
    const note = (this.state.notes || []).find((n) => n.id === id);
    if (!note) return null;
    Object.assign(note, patch);
    this.notify();
    return note;
  },

  deleteMapNote(id) {
    this.state.notes = (this.state.notes || []).filter((n) => n.id !== id);
    this.notify();
  },

  compressImageFile(file, maxDim = WebPConverter.MAP_MAX_DIM, quality = WebPConverter.MAP_QUALITY) {
    if (!file || !String(file.type || '').startsWith('image/')) {
      return Promise.reject(new Error('Archivo no es una imagen'));
    }
    return WebPConverter.fileToWebPDataUrl(file, maxDim, quality);
  },

  triggerPing(wx, wy) {
    const ping = { id: `ping-${Date.now()}`, x: wx, y: wy, color: '#8b5cf6' };
    this.state.pings.push(ping);
    this.notify();
    setTimeout(() => {
      this.state.pings = this.state.pings.filter((p) => p.id !== ping.id);
      this.notify();
    }, 1400);
  },

  /**
   * Temporarily minimize any open side drawers into a session snapshot,
   * or restore the exact previous set if none are currently open.
   */
  toggleDrawersMinimize() {
    const s = this.state;
    if (!s) return null;
    const isGm = s.role === 'gm';
    const isSpectator = Selector.isSpectator(s);
    const selTok = Selector.getSelectedToken(s);
    const effectiveSheet = Boolean(!isSpectator && s.sheetOpen && selTok && this.canControlToken(selTok));
    const effectiveGm = Boolean(isGm && s.gmScreenOpen);
    const effectiveDrawer = Boolean(isGm && s.drawerOpen);
    const effectiveJournal = Boolean(s.journalOpen);

    if (effectiveSheet || effectiveGm || effectiveDrawer || effectiveJournal) {
      this._minimizedDrawersSnapshot = {
        sheetOpen: effectiveSheet,
        gmScreenOpen: effectiveGm,
        drawerOpen: effectiveDrawer,
        journalOpen: effectiveJournal,
        selectedTokenId: s.selectedTokenId || null
      };
      s.sheetOpen = false;
      s.gmScreenOpen = false;
      s.drawerOpen = false;
      s.journalOpen = false;
      this.notify({ skipVaultSave: true, skipPeerSync: true });
      return 'minimized';
    }

    const snap = this._minimizedDrawersSnapshot;
    if (!snap) return null;
    this._minimizedDrawersSnapshot = null;

    if (!isSpectator && snap.sheetOpen) {
      let targetTok = Selector.getSelectedToken(s);
      if (!targetTok || !this.canControlToken(targetTok)) {
        const snapTok = snap.selectedTokenId ? s.tokens.find((t) => t.id === snap.selectedTokenId) : null;
        if (snapTok && this.canControlToken(snapTok)) {
          s.selectedTokenId = snapTok.id;
          targetTok = snapTok;
        }
      }
      s.sheetOpen = Boolean(targetTok && this.canControlToken(targetTok));
    }
    if (isGm && snap.gmScreenOpen && !s.sheetOpen) s.gmScreenOpen = true;
    if (isGm && snap.drawerOpen) s.drawerOpen = true;
    if (snap.journalOpen && !(isGm && s.drawerOpen)) s.journalOpen = true;

    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return 'restored';
  }
};
