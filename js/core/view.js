/* ==========================================================================
   VIEW: RENDERIZADO DE LIENZOS, COMPENDIO, FICHA IZQUIERDA Y MENÚ CONTEXTUAL
   ========================================================================== */

import { BrowserVault } from '../services/browserVault.js?v=20261227a1';
import { Dice3DEngine } from '../services/dice3dEngine.js?v=20261227a1';
import { GmHostLock } from '../services/gmHostLock.js?v=20261227a1';
import { TabletopAudio } from '../services/tabletopAudio.js?v=20261227a1';
import { RealtimeBridge } from '../services/realtimeBridge.js?v=20261227a1';
import { Selector } from './selector.js?v=20261227a1';
import { Service } from './service.js?v=20261227a1';
import { AudioControlViewMethods } from '../ui/audioControlView.js?v=20261227a1';
import { BoardOverlayViewMethods } from '../ui/boardOverlayView.js?v=20261227a1';
import { BoardViewMethods } from '../ui/boardView.js?v=20261227a1';
import { CanvasViewMethods } from '../ui/canvasView.js?v=20261227a1';
import { CombatTrackerViewMethods } from '../ui/combatTrackerView.js?v=20261227a1';
import { CompendiumViewMethods } from '../ui/compendiumView.js?v=20261227a1';
import { CompendiumPropPacksViewMethods } from '../ui/compendiumPropPacksView.js?v=20261227a1';
import { CompendiumEventsViewMethods } from '../ui/compendiumEventsView.js?v=20261227a1';
import { CompendiumFormsViewMethods } from '../ui/compendiumFormsView.js?v=20261227a1';
import { ContextMenuViewMethods } from '../ui/contextMenuView.js?v=20261227a1';
import { TokenContextMenuViewMethods } from '../ui/tokenContextMenuView.js?v=20261227a1';
import { resolveItemBadgeStyle } from '../utils/compendiumCardModel.js?v=20261227a1';
import { DiceViewMethods } from '../ui/diceView.js?v=20261227a1';
import { collectViewElements, ITEM_ICON_DEFS, TOKEN_STATUS_SYMBOLS } from '../ui/domCache.js?v=20261227a1';
import { GmScreenViewMethods } from '../ui/gmScreenView.js?v=20261227a1';
import { GmScreenWidgetsViewMethods } from '../ui/gmScreenWidgetsView.js?v=20261227a1';
import { GmScreenConfigViewMethods } from '../ui/gmScreenConfigView.js?v=20261227a1';
import { HudOverlayViewMethods } from '../ui/hudOverlayView.js?v=20261227a1';
import { FormulaHelperViewMethods } from '../ui/formulaHelperView.js?v=20261227a1';
import { ItemCreatorViewMethods } from '../ui/itemCreatorView.js?v=20261227a1';
import { JournalPresentationViewMethods } from '../ui/journalPresentationView.js?v=20261227a1';
import { JournalShareViewMethods } from '../ui/journalShareView.js?v=20261227a1';
import { JournalViewMethods } from '../ui/journalView.js?v=20261227a1';
import { MapGridEditorViewMethods } from '../ui/mapGridEditorView.js?v=20261227a1';
import { MapTilesViewMethods } from '../ui/mapTilesView.js?v=20261227a1';
import { TileContextMenuViewMethods } from '../ui/tileContextMenuView.js?v=20261227a1';
import { ModalsViewMethods } from '../ui/modalsView.js?v=20261227a1';
import { PortalLobbyViewMethods } from '../ui/portalLobbyView.js?v=20261227a1';
import { PortalSelectViewMethods } from '../ui/portalSelectView.js?v=20261227a1';
import { PresenceViewMethods } from '../ui/presenceView.js?v=20261227a1';
import { SequenceViewMethods } from '../ui/sequenceView.js?v=20261227a1';
import { SheetViewMethods } from '../ui/sheetView.js?v=20261227a1';
import { SheetBlocksViewMethods } from '../ui/sheetBlocksView.js?v=20261227a1';
import { SheetInventoryViewMethods } from '../ui/sheetInventoryView.js?v=20261227a1';
import { SheetResourcesViewMethods } from '../ui/sheetResourcesView.js?v=20261227a1';
import { SystemOptionsViewMethods } from '../ui/systemOptionsView.js?v=20261227a1';
import { TokenEditorViewMethods } from '../ui/tokenEditorView.js?v=20261227a1';
import { TokenInspectViewMethods } from '../ui/tokenInspectView.js?v=20261227a1';
import { TokenPhysicsViewMethods } from '../ui/tokenPhysicsView.js?v=20261227a1';
import { TooltipViewMethods } from '../ui/tooltipView.js?v=20261227a1';
import { ViewEventsMethods } from '../ui/viewEvents.js?v=20261227a1';
import { buildSceneTransitionSignature } from '../utils/sceneTransitionModel.js?v=20261227a1';

export const View = {
  els: {},
  ctxTargetTokenId: null,
  ctxWorldPos: { x: 400, y: 400 },
  hoverWorldPos: { x: 400, y: 400 },
  exploredCanvas: null,
  draggingTokenId: null,
  draggingInvUid: null,
  formulaTokens: [],
  activeSheetTab: 'attrs',
  selectedItemIcon: 'shield',
  selectedTokenColor: '#8b5cf6',
  selectedItemColor: '#8b5cf6',
  dismissedRoll: null,

  itemIconDefs: ITEM_ICON_DEFS,
  tokenStatusSymbols: TOKEN_STATUS_SYMBOLS,

  escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  ...AudioControlViewMethods,
  ...BoardOverlayViewMethods,
  ...BoardViewMethods,
  ...CombatTrackerViewMethods,
  ...ContextMenuViewMethods,
  ...TileContextMenuViewMethods,
  ...MapTilesViewMethods,
  ...TokenContextMenuViewMethods,
  ...CanvasViewMethods,
  ...CompendiumViewMethods,
  ...CompendiumPropPacksViewMethods,
  ...CompendiumEventsViewMethods,
  ...CompendiumFormsViewMethods,
  ...DiceViewMethods,
  ...GmScreenViewMethods,
  ...GmScreenWidgetsViewMethods,
  ...GmScreenConfigViewMethods,
  ...HudOverlayViewMethods,
  ...FormulaHelperViewMethods,
  ...ItemCreatorViewMethods,
  ...JournalPresentationViewMethods,
  ...JournalShareViewMethods,
  ...JournalViewMethods,
  ...MapGridEditorViewMethods,
  ...ModalsViewMethods,
  ...PortalLobbyViewMethods,
  ...PortalSelectViewMethods,
  ...PresenceViewMethods,
  ...SequenceViewMethods,
  ...SheetViewMethods,
  ...SheetBlocksViewMethods,
  ...SheetInventoryViewMethods,
  ...SheetResourcesViewMethods,
  ...SystemOptionsViewMethods,
  ...TokenEditorViewMethods,
  ...TokenInspectViewMethods,
  ...TokenPhysicsViewMethods,
  ...TooltipViewMethods,
  ...ViewEventsMethods,

  getItemCategory(kind, tok = null) {
    return Selector.resolveItemTabId(Service.state, kind, tok);
  },

  getDefaultItemIcon(kind) {
    const typeIcon = Selector.getItemTypeDef(Service.state, kind)?.icon;
    if (typeIcon && ITEM_ICON_DEFS[typeIcon]) return typeIcon;
    const cat = this.getItemCategory(kind);
    return cat === 'consumable' ? 'potion' : cat === 'ability' ? 'sparkle' : 'shield';
  },

  renderStatusSymbolSvg(keyOrIcon, sizeClass = 'w-3.5 h-3.5', state = Service.state) {
    const iconKey = TOKEN_STATUS_SYMBOLS[keyOrIcon]
      ? keyOrIcon
      : Selector.getStatusDef(state, keyOrIcon).icon;
    const def = TOKEN_STATUS_SYMBOLS[iconKey] || TOKEN_STATUS_SYMBOLS.mark;
    return `<svg class="${sizeClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${def.path}</svg>`;
  },

  renderItemIconSvg(iconKey, sizeClass = 'w-[18px] h-[18px]', strokeWidth = 2.15) {
    const def = ITEM_ICON_DEFS[iconKey] || ITEM_ICON_DEFS.shield;
    return `<svg class="${sizeClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${def[1]}</svg>`;
  },

  renderItemIconBadge(item, opts = {}) {
    const iconKey = item?.icon && ITEM_ICON_DEFS[item.icon] ? item.icon : this.getDefaultItemIcon(item?.kind);
    const color = item?.color || '#8b5cf6';
    const style = resolveItemBadgeStyle(opts.size);
    if (opts.interactive && item?.uid) {
      return `<button type="button" draggable="false" data-use-inv="${item.uid}" class="portal-item-use-btn ${style.boxClass} flex items-center justify-center flex-shrink-0" style="--item-color:${color}; background:${color}22; color:${color}; border-color:${color}55;" title="Usar / Tirar ${item.name || ''}" aria-label="Usar ${item.name || 'objeto'}">${this.renderItemIconSvg(iconKey, style.iconClass, style.strokeWidth)}</button>`;
    }
    const ringCss = style.ring ? ` box-shadow: inset 0 0 0 1px ${color}40;` : '';
    return `<span class="${style.boxClass} flex items-center justify-center flex-shrink-0" style="background:${color}22; color:${color};${ringCss}">${this.renderItemIconSvg(iconKey, style.iconClass, style.strokeWidth)}</span>`;
  },

  bindDrawerResize(drawerEl, side, storageKey) {
    if (!drawerEl) return;
    const getEffectiveSide = () => (Service.railsSwapped ? (side === 'left' ? 'right' : 'left') : side);
    const getScale = () => (typeof Service.getUiScale === 'function' ? Service.getUiScale() : 1);
    const minW = 320;
    const maxW = () => Math.max(minW, Math.min(520, Math.floor((window.innerWidth / getScale()) * 0.44)));
    const clampW = (w) => Math.max(minW, Math.min(maxW(), Math.round(w)));

    const saved = Number(localStorage.getItem(storageKey));
    if (Number.isFinite(saved) && saved >= minW) {
      drawerEl.style.width = `${clampW(saved)}px`;
    }

    const updateBottomClearance = () => {
      const tray = this.els.diceTrayBar;
      if (!tray) return;
      const dRect = drawerEl.getBoundingClientRect();
      const tRect = tray.getBoundingClientRect();
      if (dRect.width === 0 || tRect.width === 0) return;
      const overlaps = getEffectiveSide() === 'left'
        ? dRect.right + 12 > tRect.left
        : dRect.left - 12 < tRect.right;
      const scale = getScale();
      drawerEl.style.bottom = overlaps
        ? `${Math.max(16, Math.round((window.innerHeight - tRect.top + 12) / scale))}px`
        : '';
    };
    if (!Array.isArray(this._drawerClearanceUpdaters)) this._drawerClearanceUpdaters = [];
    this._drawerClearanceUpdaters.push(updateBottomClearance);
    requestAnimationFrame(updateBottomClearance);
    window.addEventListener('resize', updateBottomClearance);

    const isOnInnerEdge = (clientX) => {
      const rect = drawerEl.getBoundingClientRect();
      return getEffectiveSide() === 'left'
        ? rect.right - clientX <= 8 && rect.right - clientX >= -2
        : clientX - rect.left <= 8 && clientX - rect.left >= -2;
    };

    let resizing = false;
    let startX = 0;
    let startW = minW;

    drawerEl.addEventListener('pointermove', (e) => {
      if (resizing) return;
      drawerEl.style.cursor = isOnInnerEdge(e.clientX) ? 'ew-resize' : '';
    });
    drawerEl.addEventListener('pointerleave', () => {
      if (!resizing) drawerEl.style.cursor = '';
    });
    drawerEl.addEventListener('dblclick', (e) => {
      if (!isOnInnerEdge(e.clientX)) return;
      drawerEl.style.width = '';
      localStorage.removeItem(storageKey);
      updateBottomClearance();
    });
    drawerEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !isOnInnerEdge(e.clientX)) return;
      e.preventDefault();
      e.stopPropagation();
      resizing = true;
      startX = e.clientX;
      startW = drawerEl.getBoundingClientRect().width / getScale();
      document.body.style.cursor = 'ew-resize';
      document.body.style.userSelect = 'none';
    });

    window.addEventListener('pointermove', (e) => {
      if (!resizing) return;
      const delta = (getEffectiveSide() === 'left' ? e.clientX - startX : startX - e.clientX) / getScale();
      drawerEl.style.width = `${clampW(startW + delta)}px`;
      updateBottomClearance();
    });
    window.addEventListener('pointerup', () => {
      if (!resizing) return;
      resizing = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      drawerEl.style.cursor = '';
      localStorage.setItem(storageKey, String(Math.round(drawerEl.getBoundingClientRect().width / getScale())));
    });
  },

  applyUiScaleToDom() {
    const uiScaleKey = Service.uiScale || 'normal';
    const uiScaleFactor = typeof Service.getUiScale === 'function' ? Service.getUiScale() : 1;
    document.documentElement.setAttribute('data-ui-scale', uiScaleKey);
    document.documentElement.style.setProperty('--ui-scale', String(uiScaleFactor));
  },

  applyRailsSwappedToDom() {
    document.documentElement.setAttribute('data-rails-swapped', Service.railsSwapped ? 'true' : 'false');
  },

  syncAudioControlsUi() {
    const prefs = TabletopAudio.getPrefs();
    const effectivePct = Math.round((prefs.muted ? 0 : prefs.volume) * 100);
    if (this.els.rngAudioVolume) {
      this.els.rngAudioVolume.value = String(Math.round(prefs.volume * 100));
    }
    if (this.els.lblAudioVolumePct) {
      this.els.lblAudioVolumePct.textContent = prefs.muted ? 'Mute' : `${effectivePct}%`;
    }
    if (this.els.btnToggleAudioMute) {
      this.els.btnToggleAudioMute.textContent = prefs.muted ? 'Silenciado' : 'Activo';
      this.els.btnToggleAudioMute.classList.toggle('portal-btn-active', prefs.muted);
    }
    this.renderAudioControlUI?.();
  },

  syncGraphicsQualityUi() {
    const mode = this.graphicsQuality || 'auto';
    const profile = this.getGraphicsProfile?.();
    this.els.graphicsQualitySeg?.querySelectorAll('[data-graphics-quality]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.graphicsQuality === mode);
    });
    if (this.els.lblGraphicsQualityResolved && profile?.label) {
      this.els.lblGraphicsQualityResolved.textContent = profile.label;
    }
    this.applyGraphicsProfileToRuntime?.();
  },

  syncShadowModeUi() {
    this.syncGraphicsQualityUi();
  },

  async init() {
    this.clearExploredMemory();
    Service.setExploredMaskCapture(() => this.exportExploredMaskDataUrl());
    this.cacheElements();
    Service.loadUiScale();
    this.applyUiScaleToDom();
    Service.loadRailsSwapped();
    this.applyRailsSwappedToDom();
    TabletopAudio.loadPrefs();
    Service.loadVoicePrefs?.();
    this.loadGraphicsQuality?.();
    this.bindEvents();
    this.initPortalSelects?.();
    Service.subscribe((state, opts) => this.render(state, opts));

    const hasRoomParam = new URLSearchParams(window.location.search).has('room');
    const guestConnectedEarly = hasRoomParam && !Service.isHostNetwork();
    if (guestConnectedEarly) {
      this._guestInitialSyncReceived = false;
      RealtimeBridge.setMediaHandlers({
        onIncomingCall: (call) => Service.handleIncomingMediaCall(call),
        onPeerOpen: () => Service.handleVoicePeerOpen?.(),
        onDisconnect: () => {
          Service.leaveVoice?.({ broadcast: false });
          Service.voicePeers?.clear?.();
          Service.stopMusic?.({ broadcast: false });
        }
      });
      RealtimeBridge.setClientMetaProvider?.(() => ({
        seatKey: Service.state.activeInviteId || (Service.clientId ? `peer:${Service.clientId}` : ''),
        inviteId: Service.state.activeInviteId || '',
        clientId: Service.clientId || ''
      }));
      RealtimeBridge.connect(
        Service.state.room.code,
        (msg) => this.handleRealtimeMessage(msg),
        () => (Service.isHostNetwork() ? 'gm' : 'player')
      );
      this.startPresenceHeartbeat();
      this.showActionToast('Conectando con la mesa…');
    }

    Dice3DEngine.init(this.els.dice3dCanvas, {
      overlayEl: this.els.dice3dOverlay,
      trayEl: this.els.diceTrayBar
    });
    BrowserVault.requestPersistentStorage();
    const setSaveIndicator = (state, label) => {
      const badge = this.els?.vaultSaveBadge;
      if (!badge) return;
      badge.dataset.saveState = state;
      badge.title = label;
      badge.setAttribute('aria-label', label);
    };
    BrowserVault.onSaveError = () => {
      this._vaultSaveHasError = true;
      clearTimeout(this._vaultBadgeTimer);
      clearTimeout(this._vaultBadgeHideTimer);
      setSaveIndicator('error', 'Error al guardar localmente — Exporta tu .portal');
      this.showActionToast('Error al guardar en el navegador (espacio lleno o pestaña bloqueada). Exporta tu .portal.');
    };
    BrowserVault.onSaveStateChange = (saving) => {
      const badge = this.els?.vaultSaveBadge;
      if (!badge) return;
      clearTimeout(this._vaultBadgeTimer);
      clearTimeout(this._vaultBadgeHideTimer);
      if (saving) {
        this._vaultSaveHasError = false;
        if (badge.dataset.saveState === 'saving' || badge.dataset.saveState === 'saved') {
          setSaveIndicator('saving', 'Guardando…');
          return;
        }
        this._vaultBadgeTimer = setTimeout(() => {
          if (!BrowserVault.hasPendingSaves()) return;
          setSaveIndicator('saving', 'Guardando…');
          this._vaultBadgeShownAt = Date.now();
        }, 350);
      } else if (this._vaultSaveHasError) {
        return;
      } else if (badge.dataset.saveState === 'saving' || badge.dataset.saveState === 'error') {
        const minHold = badge.dataset.saveState === 'error'
          ? 0
          : Math.max(0, 350 - (Date.now() - (this._vaultBadgeShownAt || 0)));
        this._vaultBadgeHideTimer = setTimeout(() => {
          setSaveIndicator('saved', 'Guardado');
          this._vaultBadgeHideTimer = setTimeout(() => {
            setSaveIndicator('idle', 'Guardado localmente');
          }, 800);
        }, minHold);
      }
    };
    if (!hasRoomParam) {
      Service.loadDiceStyle();
      Service.loadUiScale();
      Service.loadRailsSwapped();
      const savedShelf = await BrowserVault.loadShelf();
      if (savedShelf) Service.state.shelfModules = savedShelf;
      this.render(Service.state, { redrawMap: true, redrawGrid: true, redrawDraw: true, redrawFog: true, skipSceneTransition: true });
      await this.showPortalLobby();
      return;
    }

    if (Service.isHostNetwork()) {
      const roomCode = Service.state.room.code;
      const acquired = await GmHostLock.acquire(roomCode);
      if (!acquired) {
        Service.state.isHostGm = false;
        Service.state.role = 'player';
        this.render(Service.state, { redrawMap: true, redrawGrid: true, redrawDraw: true, redrawFog: true, skipSceneTransition: true });
        await this.showPortalLobby();
        if (this.els.inpJoinPortalCode) this.els.inpJoinPortalCode.value = roomCode;
        if (this.els.selJoinPortalRole) this.els.selJoinPortalRole.value = 'player';
        this.showActionToast(
          `El portal ${roomCode} ya está abierto como GM en otra pestaña. Ciérrala o únete como Jugador/Espectador.`
        );
        return;
      }
    }

    await Service.restoreFromVault();

    if (Service.isHostNetwork() && Service.state.mapId === 'custom' && Service.state.customMapSourceUrl) {
      Service.refreshExternalMapFromSource();
    }

    if (!guestConnectedEarly) {
      RealtimeBridge.setMediaHandlers({
        onIncomingCall: (call) => Service.handleIncomingMediaCall(call),
        onPeerOpen: () => Service.handleVoicePeerOpen?.(),
        onDisconnect: () => {
          Service.leaveVoice?.({ broadcast: false });
          Service.voicePeers?.clear?.();
          Service.stopMusic?.({ broadcast: false });
        }
      });
      RealtimeBridge.setClientMetaProvider?.(() => ({
        seatKey: Service.state.activeInviteId || (Service.clientId ? `peer:${Service.clientId}` : ''),
        inviteId: Service.state.activeInviteId || '',
        clientId: Service.clientId || ''
      }));
      RealtimeBridge.connect(
        Service.state.room.code,
        (msg) => this.handleRealtimeMessage(msg),
        () => (Service.isHostNetwork() ? 'gm' : 'player')
      );
      this.startPresenceHeartbeat();
    }

    if (!guestConnectedEarly || !this._guestInitialSyncReceived) {
      this.render(Service.state, { redrawMap: true, redrawGrid: true, redrawDraw: true, redrawFog: true });
    }
  },

  startPresenceHeartbeat() {
    const sendPing = () => {
      const netIsGm = Service.isHostNetwork();
      const inviteId = netIsGm ? '' : (Service.state.activeInviteId || '');
      const primaryTokenId = inviteId && Service.playerPrimaryTokens instanceof Map
        ? (Service.playerPrimaryTokens.get(inviteId) || '')
        : '';
      RealtimeBridge.send({
        kind: 'PRESENCE_PING',
        clientId: Service.clientId,
        role: netIsGm ? 'gm' : 'player',
        inviteId,
        seatKey: netIsGm ? 'gm' : Service.getSelfSeatKey(),
        primaryTokenId,
        peerId: RealtimeBridge.getLocalPeerId(),
        profile: netIsGm ? Service.getLocalProfile() : null
      });
    };
    sendPing();
    if (!Service.isHostNetwork()) {
      const reqPayload = {
        kind: 'SYNC_REQUEST',
        clientId: Service.clientId,
        role: 'player',
        inviteId: Service.state.activeInviteId || '',
        seatKey: Service.getSelfSeatKey()
      };
      RealtimeBridge.send(reqPayload);
      clearTimeout(this._syncReqTimer);
      this._syncReqTimer = setTimeout(() => {
        if (!Service.isHostNetwork()) {
          RealtimeBridge.send({
            ...reqPayload,
            inviteId: Service.state.activeInviteId || '',
            seatKey: Service.getSelfSeatKey()
          });
        }
      }, 1200);
    }
    if (this._presenceTimer) clearInterval(this._presenceTimer);
    this._presenceTimer = setInterval(sendPing, 10000);
    if (!this._presenceUnloadBound) {
      this._presenceUnloadBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') BrowserVault.flushPendingSaves();
      });
      window.addEventListener('pagehide', () => {
        Service.leaveVoice?.({ broadcast: false });
        Service.stopMusic?.({ broadcast: false });
        BrowserVault.flushPendingSaves();
        GmHostLock.release();
      });
      window.addEventListener('beforeunload', (e) => {
        Service.leaveVoice?.({ broadcast: false });
        Service.stopMusic?.({ broadcast: false });
        RealtimeBridge.send({ kind: 'PRESENCE_BYE', clientId: Service.clientId, leaving: true });
        BrowserVault.flushPendingSaves();
        if (BrowserVault.hasPendingSaves()) {
          e.preventDefault();
          e.returnValue = '';
        }
      });
    }
  },

  handleRealtimeMessage(msg) {
    if (!msg) return;
    const netIsGm = Service.isHostNetwork();
    const selfSeat = Service.getSelfSeatKey();
    if (msg.targetSeatKey && msg.targetSeatKey !== selfSeat) return;
    if (msg.spectatorOnly && (netIsGm || (Service.state.role === 'player' && Service.state.activeInviteId))) return;
    if (msg.hostOnly && !netIsGm) return;

    if (msg.kind === 'WORLD_SYNC' && msg.world) {
      if (netIsGm) return;
      Service.applyFullWorldState(msg.world, true);
      if (!this._guestInitialSyncReceived) {
        this._guestInitialSyncReceived = true;
        this.showActionToast('Mesa sincronizada.');
      }
    } else if (msg.kind === 'ASSIGN_SEAT' && msg.inviteId) {
      if (!netIsGm && (!msg.targetClientId || msg.targetClientId === Service.clientId)) {
        Service.applyAssignedSeat(msg.inviteId);
      }
    } else if (msg.kind === 'PLAYER_TOKENS_SYNC') {
      Service.applyPlayerTokensSync(msg);
    } else if (msg.kind === 'DICE_ROLL' && msg.roll) {
      Service.receiveRemoteRoll(msg.roll);
    } else if (msg.kind === 'HANDOUT_SHOW' && msg.handout) {
      if (!netIsGm) {
        Service.state.activeHandout = msg.handout;
        Service.notify({ skipVaultSave: true });
      }
    } else if (msg.kind === 'HANDOUT_CLOSE') {
      if (!netIsGm) {
        Service.state.activeHandout = null;
        Service.notify({ skipVaultSave: true });
      }
    } else if (msg.kind === 'SYNC_REQUEST') {
      if (Service.isHostNetwork()) {
        const reqSeat = msg.seatKey || msg.inviteId || (msg.clientId ? `peer:${msg.clientId}` : null);
        Service.syncWorldToPeers(reqSeat, { forceFull: true, fromSyncRequest: true });
      }
    } else if (msg.kind === 'PRESENCE_PING') {
      const isNewPeer = msg.clientId && msg.clientId !== Service.clientId && !Service.peers.has(msg.clientId);
      Service.updatePeerPresence(msg);
      const now = Date.now();
      if (isNewPeer && Service.isHostNetwork() && now - (this._lastWorldSyncAt || 0) > 400) {
        this._lastWorldSyncAt = now;
        const pingSeat = msg.seatKey || msg.inviteId || (msg.clientId ? `peer:${msg.clientId}` : null);
        Service.syncWorldToPeers(pingSeat, { forceFull: true });
      }
    } else if (msg.kind === 'PRESENCE_BYE') {
      Service.updatePeerPresence({ ...msg, leaving: true });
    } else if (msg.kind === 'ROLL_REQUEST' && msg.request) {
      Service.receiveRollRequest(msg.request);
    } else if (msg.kind === 'ROLL_RESPONSE' && msg.response) {
      Service.receiveRollResponse(msg.response);
    } else if (msg.kind === 'ROLL_DISMISS' && msg.seatKey) {
      Service.dismissSeatRoll(msg.seatKey, msg.rollId || '', { broadcast: false });
    } else if (msg.kind === 'CHAT_MESSAGE' && msg.message) {
      Service.receiveChatMessage(msg.message);
    } else if (msg.kind === 'PUBLIC_CLOCKS_SYNC' && Array.isArray(msg.publicClocks)) {
      if (!netIsGm) {
        Service.state.publicClocks = msg.publicClocks;
        Service.notify({ skipVaultSave: true });
      }
    } else if (msg.kind === 'TOKEN_MOVE' && msg.tokenId) {
      return Service.applyRemoteTokenMove(msg);
    } else if (msg.kind === 'ZONE_TEMPLATE_OP') {
      return Service.applyRemoteZoneTemplateOp(msg);
    } else if (msg.kind === 'JOURNAL_PRESENT' && msg.note) {
      Service.receiveJournalPresentation(msg);
    } else if (msg.kind === 'JOURNAL_PRESENT_CLOSE') {
      Service.closeJournalPresentation(false);
    } else if (msg.kind === 'JOURNAL_REVEALS_SYNC' && msg.noteId) {
      Service.receiveJournalRevealsSync(msg);
    } else if (msg.kind === 'JOURNAL_PLAYER_SYNC') {
      Service.applyPlayerJournalSync(msg);
    } else if (msg.kind === 'VOICE_STATE') {
      Service.receiveVoiceState(msg);
    } else if (msg.kind === 'MUSIC_STATE') {
      Service.receiveMusicState(msg);
    }
  },

  cacheElements() {
    this.els = collectViewElements();
  },

  showActionToast(msg, durationMs = 2800) {
    if (!this.els?.vttActionToast) return;
    const ms = Number(durationMs);
    const timeoutMs = Number.isFinite(ms) && ms > 0 ? Math.min(10000, Math.round(ms)) : 2800;
    this.els.vttActionToast.textContent = msg;
    this.els.vttActionToast.classList.add('is-open');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.els.vttActionToast.classList.remove('is-open');
    }, timeoutMs);
  },

  showRoomToast(msg) {
    this.els.roomToastBox.textContent = msg;
    this.els.roomToastBox.classList.remove('hidden');
  },

  armInitialSceneCurtain() {
    this._lastSceneTransitionSig = '';
    this._pendingTransitionSeq = 0;
    const c = this.els?.sceneTransitionCurtain;
    if (!c) return;
    c.classList.remove('is-title-in', 'is-title-out');
    c.classList.add('is-backdrop-instant', 'is-backdrop-visible');
  },

  applyWorldCameraTransform(state) {
    if (!this.els?.worldLayer || !state?.camera) return;
    const sx = this._cameraShakeOffset?.x || 0;
    const sy = this._cameraShakeOffset?.y || 0;
    const dpr = Math.max(1, (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1);
    const tx = Math.round((state.camera.x + sx) * dpr) / dpr;
    const ty = Math.round((state.camera.y + sy) * dpr) / dpr;
    this.els.worldLayer.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${state.camera.zoom})`;
  },

  /* --------------------------------------------------------------------
     RENDERIZADO DE CAPAS Y PANELES
     -------------------------------------------------------------------- */
  render(state, opts = {}) {
    if (opts.cameraOnly) {
      this.applyWorldCameraTransform(state);
      this.drawZoneCanvas?.(state);
      return;
    }

    if (opts.tokensOnly) {
      if (opts.redrawFog) this.drawFogCanvas(state);
      this.renderTokensLayer(state);
      return;
    }

    document.documentElement.setAttribute('data-theme', state.theme);
    this.applyUiScaleToDom();
    this.applyRailsSwappedToDom();
    this.els.optionsPopover?.querySelectorAll('[data-theme-pick]').forEach((btn) => {
      btn.classList.toggle('portal-btn-active', btn.dataset.themePick === state.theme);
    });

    // Cámara
    this.applyWorldCameraTransform(state);

    const roleChanged = this._lastFogRole !== state.role;
    if (roleChanged) this._lastFogRole = state.role;
    const themeChanged = this._lastFogTheme !== state.theme;
    if (themeChanged) this._lastFogTheme = state.theme;
    const shouldRedrawFog = Boolean(opts.redrawFog || roleChanged || themeChanged);
    const sceneSig = buildSceneTransitionSignature(state);
    const skipTransition = Boolean(opts.skipSceneTransition);
    const isInitialLoad = !skipTransition && !this._lastSceneTransitionSig;
    const isSceneTransition = !skipTransition && (sceneSig !== this._lastSceneTransitionSig || this._pendingTransitionSeq > 0);
    if (isInitialLoad && this.els.sceneTransitionCurtain) {
      const c = this.els.sceneTransitionCurtain;
      c.classList.add('is-backdrop-instant', 'is-backdrop-visible');
    }

    if (opts.clearExplored) this.clearExploredMemory();
    else if (opts.syncExplored || shouldRedrawFog) this.syncExploredMemoryFromState(state);
    if (opts.redrawMap) this.drawMapCanvas(state);

    if (isSceneTransition) {
      this._lastSceneTransitionSig = sceneSig;
      this.triggerSceneTransition?.(state, { isInitialLoad });
      if (opts.redrawDraw) this.drawStrokesCanvas(state);
    } else {
      if (skipTransition && this._lastSceneTransitionSig) {
        this._lastSceneTransitionSig = sceneSig;
      }
      this.syncSceneAtmosphere?.(state);
      this.drawWallShadowCanvas?.(state);
      this.drawZoneCanvas?.(state);
      if (opts.redrawGrid) this.drawGridCanvas(state);
      if (opts.redrawDraw) this.drawStrokesCanvas(state);
      if (shouldRedrawFog) this.drawFogCanvas(state);
    }

    this.renderHudControls(state);
    this.renderAudioControlUI?.();
    this.renderCombatTracker(state);
    this.renderMapTiles(state);
    this.renderTokensLayer(state);
    this.renderMapNotes(state);
    this.renderMapLights(state);
    this.renderVectorOverlay(state);
    const prevDrawers = this._prevDrawerOpenState || { sheet: true, drawer: true, gmScreen: true, journal: true };
    if (state.sheetOpen || prevDrawers.sheet) this.renderCharacterSheet(state);
    if (state.drawerOpen || prevDrawers.drawer) this.renderCompendium(state);
    if (state.gmScreenOpen || prevDrawers.gmScreen) this.renderGmScreen(state);
    if (state.journalOpen || prevDrawers.journal) this.renderJournal?.(state);
    this._prevDrawerOpenState = {
      sheet: Boolean(state.sheetOpen),
      drawer: Boolean(state.drawerOpen),
      gmScreen: Boolean(state.gmScreenOpen),
      journal: Boolean(state.journalOpen)
    };
    this.renderPublicClocksBar(state);
    this.renderDiceReadout(state);
    this.renderSequenceUI(state);
    this.renderHandoutModal(state);
    this.renderTokenInspectModal?.(state);
    this.renderJournalPresentationModal?.(state);
    if (this.journalShareNoteId) this.renderJournalShareModal?.(state);
    if (this.els.systemModal?.classList.contains('is-open')) {
      this.renderSystemModal(state);
    }
  }
};
