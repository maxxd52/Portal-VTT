/* ==========================================================================
   SERVICE: LÓGICA DE NEGOCIO, MUTACIONES Y SINCRONIZACIÓN
   ========================================================================== */

import { AuthService } from '../services/authService.js?v=20261227a1';
import { BrowserVault } from '../services/browserVault.js?v=20261227a1';
import { ChatServiceMethods } from '../services/chatService.js?v=20261227a1';
import { CombatServiceMethods } from '../services/combatService.js?v=20261227a1';
import { CompendiumServiceMethods } from '../services/compendiumService.js?v=20261227a1';
import { DiceServiceMethods } from '../services/diceService.js?v=20261227a1';
import { GmScreenServiceMethods } from '../services/gmScreenService.js?v=20261227a1';
import { JournalRevealServiceMethods } from '../services/journalRevealService.js?v=20261227a1';
import { JournalServiceMethods } from '../services/journalService.js?v=20261227a1';
import { MediaRegistryServiceMethods } from '../services/mediaRegistryService.js?v=20261227a1';
import { MusicServiceMethods } from '../services/musicService.js?v=20261227a1';
import { NetworkSyncServiceMethods } from '../services/networkSyncService.js?v=20261227a1';
import { RealtimeBridge } from '../services/realtimeBridge.js?v=20261227a1';
import { SceneServiceMethods } from '../services/sceneService.js?v=20261227a1';
import { SceneryServiceMethods } from '../services/sceneryService.js?v=20261227a1';
import { SequenceServiceMethods } from '../services/sequenceService.js?v=20261227a1';
import { SystemServiceMethods } from '../services/systemService.js?v=20261227a1';
import { TabletopAudio } from '../services/tabletopAudio.js?v=20261227a1';
import { TileServiceMethods } from '../services/tileService.js?v=20261227a1';
import { TokenServiceMethods } from '../services/tokenService.js?v=20261227a1';
import { TokenSheetServiceMethods } from '../services/tokenSheetService.js?v=20261227a1';
import { VoiceServiceMethods } from '../services/voiceService.js?v=20261227a1';
import { WallServiceMethods } from '../services/wallService.js?v=20261227a1';
import { WorldLifecycleServiceMethods } from '../services/worldLifecycleService.js?v=20261227a1';
import { DriveUrlHelper } from '../utils/driveUrlHelper.js?v=20261227a1';
import { resolveTableAudioAccess, resolveTableMusicAccess } from '../utils/entitlementModel.js?v=20261227a1';
import { computeAdaptiveMaxZoom } from '../utils/tabletopMaterial.js?v=20261227a1';
import { syncLinkedProtagonistsToActorsInState } from '../utils/tokenTemplateSync.js?v=20261227a1';
import { normalizeWalls } from '../utils/wallGeometry.js?v=20261227a1';
import { WebPConverter } from '../utils/webpConverter.js?v=20261227a1';
import { createInitialState } from './model.js?v=20261227a1';
import { Selector } from './selector.js?v=20261227a1';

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
  roomTurnPass: '',

  ...ChatServiceMethods,
  ...CombatServiceMethods,
  ...CompendiumServiceMethods,
  ...DiceServiceMethods,
  ...GmScreenServiceMethods,
  ...JournalServiceMethods,
  ...JournalRevealServiceMethods,
  ...MediaRegistryServiceMethods,
  ...MusicServiceMethods,
  ...NetworkSyncServiceMethods,
  ...SceneServiceMethods,
  ...SceneryServiceMethods,
  ...SequenceServiceMethods,
  ...SystemServiceMethods,
  ...TileServiceMethods,
  ...TokenServiceMethods,
  ...TokenSheetServiceMethods,
  ...VoiceServiceMethods,
  ...WallServiceMethods,
  ...WorldLifecycleServiceMethods,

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
      mapZones: this.state.mapZones || [],
      mapTiles: this.state.mapTiles || []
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
    if (Array.isArray(snap.mapTiles)) {
      this.state.mapTiles = snap.mapTiles;
    }
    if (this.state.selectedTokenId && !this.state.tokens.some((t) => t.id === this.state.selectedTokenId)) {
      this.state.selectedTokenId = this.state.tokens[0] ? this.state.tokens[0].id : null;
    }
    this.notify({ redrawMap: true, redrawDraw: true, redrawFog: true });
    if (this.isHostNetwork()) this.syncWorldToPeers();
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
    const netIsGm = this.isHostNetwork();
    RealtimeBridge.send({
      kind: 'PRESENCE_PING',
      clientId: this.clientId,
      role: netIsGm ? 'gm' : 'player',
      inviteId: netIsGm ? '' : (this.state.activeInviteId || ''),
      profile: netIsGm ? this.getLocalProfile() : null
    });
    this.notify({ skipVaultSave: true });
    return this.getLocalProfile();
  },

  setPrimaryPlayerToken(tokenId) {
    const netIsGm = this.isHostNetwork();
    const inviteId = netIsGm ? '' : (this.state.activeInviteId || '');
    if (inviteId && tokenId) {
      if (!(this.playerPrimaryTokens instanceof Map)) this.playerPrimaryTokens = new Map();
      this.playerPrimaryTokens.set(inviteId, tokenId);
    }
    RealtimeBridge.send({
      kind: 'PRESENCE_PING',
      clientId: this.clientId,
      role: netIsGm ? 'gm' : 'player',
      inviteId,
      primaryTokenId: tokenId || '',
      profile: netIsGm ? this.getLocalProfile() : null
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
    if (forAll && this.isHostNetwork()) {
      RealtimeBridge.send({ kind: 'HANDOUT_CLOSE' });
    }
    this.notify({ skipVaultSave: true });
  },

  subscribe(fn) {
    this.listeners.push(fn);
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
    TabletopAudio.setTheme(this.state.theme);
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

  addMapNote(x, y, title, body = '', gmOnly = false, extra = {}) {
    if (!Array.isArray(this.state.notes)) this.state.notes = [];
    this.pushUndoSnapshot?.();
    const journalNoteId = String(extra?.journalNoteId || '').trim();
    const note = {
      id: `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      sceneKey: this.getActiveSceneKey(),
      x: Math.round(x),
      y: Math.round(y),
      title: String(title || 'Nota').trim(),
      body: String(body || '').trim(),
      gmOnly: Boolean(gmOnly),
      ...(journalNoteId ? { journalNoteId } : {})
    };
    this.state.notes.push(note);
    this.recordEvent('NOTA', note.title);
    this.notify();
    return note;
  },

  addJournalMapPin(noteId, x, y, { gmOnly = true } = {}) {
    if (this.state.role !== 'gm') return null;
    const j = this.ensureJournalState();
    const note = (j.gmNotes || []).find((n) => n && n.id === noteId);
    if (!note) return null;
    return this.addMapNote(x, y, note.title || 'Nota', '', gmOnly !== false, {
      journalNoteId: note.id
    });
  },

  updateMapNote(id, patch) {
    const note = (this.state.notes || []).find((n) => n.id === id);
    if (!note) return null;
    this.pushUndoSnapshot?.();
    Object.assign(note, patch);
    this.notify();
    return note;
  },

  deleteMapNote(id) {
    this.pushUndoSnapshot?.();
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
  },

  getAccountState() {
    return AuthService.getAccountState();
  },

  subscribeAccount(fn) {
    return AuthService.subscribe(fn);
  },

  initAccount(opts) {
    if (!this._accountSyncBound) {
      this._accountSyncBound = true;
      AuthService.subscribe(() => {
        if (this.syncHostEntitlementsToRoom()) {
          this.syncWorldToPeers?.();
        }
        this.notify({ skipVaultSave: true });
      });
    }
    return AuthService.init(undefined, opts).then((acct) => {
      this.syncHostEntitlementsToRoom();
      return acct;
    });
  },

  syncHostEntitlementsToRoom() {
    if (!this.isHostNetwork?.() || !this.state?.room) return false;
    const unlocked = Boolean(this.getAccountState()?.capabilities?.canUseVoice);
    if (this.state.room.hostTableAudioUnlocked === unlocked) return false;
    this.state.room.hostTableAudioUnlocked = unlocked;
    return true;
  },

  getTableAudioAccess() {
    return resolveTableAudioAccess({
      accountState: this.getAccountState(),
      isHostGm: Boolean(this.isHostNetwork?.()),
      hostTableAudioUnlocked: Boolean(this.state?.room?.hostTableAudioUnlocked)
    });
  },

  getTableMusicAccess() {
    return resolveTableMusicAccess({
      accountState: this.getAccountState(),
      isHostGm: Boolean(this.isHostNetwork?.()),
      hostTableMusicUnlocked: Boolean(this.state?.room?.hostTableAudioUnlocked)
    });
  },

  signInWithGoogle() {
    return AuthService.signInWithGoogle();
  },

  signOutAccount() {
    return AuthService.signOut();
  },

  getAuthIdToken(forceRefresh = false) {
    return AuthService.getIdToken(forceRefresh);
  },

  waitUntilAccountReady(timeoutMs = 1500) {
    return AuthService.waitUntilReady(timeoutMs);
  },

  setSimulatedAccountPlan(plan) {
    return AuthService.setSimulatedPlan(plan);
  },

  getRoomTurnPass() {
    return this.roomTurnPass || '';
  },

  setRoomTurnPass(pass) {
    const next = typeof pass === 'string' ? pass.trim() : '';
    if (this.roomTurnPass === next) return next;
    this.roomTurnPass = next;
    this.notify?.({ skipVaultSave: true, skipPeerSync: true });
    return this.roomTurnPass;
  }
};
