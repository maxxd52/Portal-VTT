/* ==========================================================================
   HUD OVERLAY VIEW: HUD CONTROLS, FLOATING OVERLAY DISMISSAL & ESC/SPACE
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261224c2';
import { Service } from '../core/service.js?v=20261224c2';
import { renderUiLineIcon } from '../utils/uiIcons.js?v=20261224c2';
import { resolveContextualHint } from '../utils/tooltipModel.js?v=20261224c2';
import {
  computeHorizontalWheelScrollDelta,
  reconcileMobileSurface,
  resolveMobileActiveTab
} from '../utils/mobileShellModel.js?v=20261224c2';
import { normalizeWallKind } from '../utils/wallGeometry.js?v=20261224c2';
import { computeNextFocusIndex } from '../utils/a11yModel.js?v=20261224c2';

const MODAL_PRIORITY_IDS = [
  'journalShareModal',
  'journalPresentationModal',
  'handoutModal',
  'tokenInspectModal',
  'noteEditorModal',
  'mapGridModal',
  'tokenEditorModal',
  'compendiumEditorModal',
  'journalEditorModal',
  'sheetNotesModal',
  'systemModal',
  'roomModal',
  'syncModal',
  'netTelemetryModal'
];

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

export const HudOverlayViewMethods = {
  renderHudControls(state) {
    if (this.els.btnBrandLobby) {
      this.els.btnBrandLobby.title = `Volver a Portales · ${state.room.moduleTitle || 'Portal'} (${state.room.code})`;
    }
    if (this.els.lblActiveTokensCount) {
      this.els.lblActiveTokensCount.textContent = String(state.tokens.length);
    }
    if (this.els.lblSyncBadge) {
      this.els.lblSyncBadge.textContent = String(Service.getActivePeers().length);
    }

    if (this.els.shelfDropdownGroup) {
      const shelf = state.shelfModules || [];
      this.els.shelfDropdownGroup.innerHTML = shelf.length
        ? shelf.map((m) => `<option value="shelf:${m.id}">📦 ${m.title}</option>`).join('')
        : `<option value="" disabled>(Sin enlaces externos aún)</option>`;
    }

    const isPlayer = state.role === 'player';
    const isSpectator = Selector.isSpectator(state);
    this.els.btnToggleTokenDrawer?.classList.toggle('hidden', isPlayer);
    this.els.btnToggleGmScreen?.classList.toggle('hidden', isPlayer);
    this.els.btnToggleTokenDrawer?.classList.toggle('portal-btn-active', Boolean(!isPlayer && state.drawerOpen));
    this.els.btnToggleGmScreen?.classList.toggle('portal-btn-active', Boolean(!isPlayer && state.gmScreenOpen));
    this.els.btnOptOpenSystem?.classList.toggle('hidden', isPlayer);
    const trackerVisibleToPlayer = Boolean(state.combat?.active) && state.systemConfig?.combatTrackerPublic !== false;
    this.els.btnToggleCombat?.classList.toggle('hidden', isPlayer && !trackerVisibleToPlayer);
    const showQuickNextTurn = !isPlayer && Boolean(state.combat?.active);
    this.els.btnNextTurn?.classList.toggle('hidden', !showQuickNextTurn);
    this.els.btnNextTurn?.classList.toggle('flex', showQuickNextTurn);
    this.els.btnToggleSheet?.classList.toggle('hidden', isSpectator);
    this.els.diceTrayBar?.classList.toggle('hidden', isSpectator);
    this.els.diceTrayBar?.classList.toggle('flex', !isSpectator);

    this.els.roleSwitchGroup?.classList.toggle('hidden', !state.isHostGm);
    this.els.btnRoleGM.classList.toggle('is-active', !isPlayer);
    this.els.btnRolePlayer.classList.toggle('is-active', isPlayer);
    if (this.els.uiScaleSeg) {
      const curScale = Service.uiScale || 'normal';
      this.els.uiScaleSeg.querySelectorAll('[data-ui-scale]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.uiScale === curScale);
      });
    }
    if (this.els.lblUiScalePct) {
      this.els.lblUiScalePct.textContent = `${Math.round((Service.getUiScale?.() || 1) * 100)}%`;
    }
    this.syncAudioControlsUi?.();
    this.syncGraphicsQualityUi?.();
    if (this.els.railsSwapSeg) {
      const swappedStr = Service.railsSwapped ? 'true' : 'false';
      this.els.railsSwapSeg.querySelectorAll('[data-rails-swapped]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.railsSwapped === swappedStr);
      });
    }
    if (this.els.btnToggleCombat) {
      this.els.btnToggleCombat.classList.toggle('portal-btn-active', Boolean(state.combat?.active));
    }
    if (this.els.rulerShapePill) {
      const showRuler = state.tool === 'ruler';
      this.els.rulerShapePill.classList.toggle('hidden', !showRuler);
      this.els.rulerShapePill.classList.toggle('flex', showRuler);
      const shape = state.rulerShape || 'line';
      this.els.rulerShapeSeg.querySelectorAll('[data-ruler-shape]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.rulerShape === shape);
      });
      if (this.els.btnRulerPin) {
        const pinOn = Boolean(state.rulerPinMode);
        this.els.btnRulerPin.classList.toggle('is-active', pinOn);
        this.els.btnRulerPin.classList.toggle('portal-btn-accent', pinOn);
      }
      if (this.els.btnRulerClearTemplates) {
        const isHost = Service.isHostNetwork?.() ?? !isPlayer;
        const selfSeat = String(state.activeInviteId || '').trim();
        const activeZones = Selector.getActiveMapZones(state, { includeHidden: isHost });
        const clearableCount = activeZones.filter(
          (z) => z && z.category === 'template' && (isHost || (selfSeat && z.ownerSeatId === selfSeat))
        ).length;
        this.els.btnRulerClearTemplates.classList.toggle('hidden', clearableCount === 0);
      }
    }
    if (this.els.drawToolPill) {
      const showDraw = !isPlayer && !isSpectator && state.tool === 'draw';
      this.els.drawToolPill.classList.toggle('hidden', !showDraw);
      this.els.drawToolPill.classList.toggle('flex', showDraw);
      const curColor = state.drawColor || '#ef4444';
      this.els.drawColorRow?.querySelectorAll('[data-draw-color]').forEach((b) => {
        const active = b.dataset.drawColor === curColor;
        b.classList.toggle('border-white', active);
        b.classList.toggle('scale-110', active);
        b.classList.toggle('border-transparent', !active);
      });
      if (this.els.btnClearDrawStrokes) {
        const strokeCount = Array.isArray(state.strokes) ? state.strokes.length : 0;
        this.els.btnClearDrawStrokes.disabled = strokeCount === 0;
      }
    }
    if (this.els.wallModePill) {
      const showWall = !isPlayer && !isSpectator && state.tool === 'wall';
      this.els.wallModePill.classList.toggle('hidden', !showWall);
      this.els.wallModePill.classList.toggle('flex', showWall);
      const stageLayer =
        state.stageLayer === 'lights'
          ? 'lights'
          : state.stageLayer === 'zones'
            ? 'zones'
            : state.stageLayer === 'select'
              ? 'select'
              : 'walls';
      this.els.stageLayerSeg?.querySelectorAll('[data-stage-layer]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.stageLayer === stageLayer);
      });
      this.els.stageWallsControls?.classList.toggle('hidden', stageLayer !== 'walls');
      this.els.stageWallsControls?.classList.toggle('flex', stageLayer === 'walls');
      this.els.stageLightsControls?.classList.toggle('hidden', stageLayer !== 'lights');
      this.els.stageLightsControls?.classList.toggle('flex', stageLayer === 'lights');
      this.els.stageZonesControls?.classList.toggle('hidden', stageLayer !== 'zones');
      this.els.stageZonesControls?.classList.toggle('flex', stageLayer === 'zones');
      this.els.stageSelectControls?.classList.toggle('hidden', stageLayer !== 'select');
      this.els.stageSelectControls?.classList.toggle('flex', stageLayer === 'select');

      const zoneShape = state.zoneDrawShape === 'poly' ? 'poly' : 'rect';
      this.els.zoneDrawShapeSeg?.querySelectorAll('[data-zone-shape]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.zoneShape === zoneShape);
      });
      const sceneZones = Selector.getActiveMapZones(state, { includeHidden: true });
      if (this.els.lblStageZonesCount) {
        this.els.lblStageZonesCount.textContent =
          sceneZones.length === 1 ? '1 zona' : `${sceneZones.length} zonas`;
      }

      const sceneLights = Selector.getActiveMapLights(state, { includeDisabled: true });
      if (this.els.lblStageLightsCount) {
        this.els.lblStageLightsCount.textContent =
          sceneLights.length === 1 ? '1 luz' : `${sceneLights.length} luces`;
      }
      if (this.els.btnStageToggleAllLights) {
        const anyEnabled = sceneLights.some((l) => l.enabled !== false);
        this.els.btnStageToggleAllLights.disabled = sceneLights.length === 0;
        this.els.btnStageToggleAllLights.textContent = anyEnabled ? 'Apagar todas' : 'Encender todas';
      }

      const wMode = stageLayer === 'select' ? 'select' : state.wallMode === 'door' ? 'door' : 'draw';
      const drawKind = normalizeWallKind(state.wallDrawKind || 'wall');
      this.els.wallDrawToolSeg?.querySelectorAll('.portal-seg-btn').forEach((b) => {
        const isActive =
          wMode === 'door'
            ? b.dataset.wallMode === 'door'
            : b.dataset.wallKind === drawKind;
        b.classList.toggle('is-active', isActive);
      });

      const selectFilter =
        state.stageSelectFilter === 'walls'
          ? 'walls'
          : state.stageSelectFilter === 'lights'
            ? 'lights'
            : state.stageSelectFilter === 'zones'
              ? 'zones'
              : state.stageSelectFilter === 'tiles'
                ? 'tiles'
                : 'all';
      this.els.stageSelectFilterSeg?.querySelectorAll('[data-select-filter]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.selectFilter === selectFilter);
      });

      const selWallIds = Array.isArray(state.selectedWallIds) ? state.selectedWallIds : [];
      const selWallSet = new Set(selWallIds);
      const selectedWalls = (state.walls || []).filter((w) => w && selWallSet.has(w.id));
      const selLightIds = Array.isArray(state.selectedMapLightIds) ? state.selectedMapLightIds : [];
      const selLightSet = new Set(selLightIds);
      const selectedLights = sceneLights.filter((l) => l && selLightSet.has(l.id));
      const selZoneIds = Array.isArray(state.selectedMapZoneIds) ? state.selectedMapZoneIds : [];
      const selZoneSet = new Set(selZoneIds);
      const selectedZones = sceneZones.filter((z) => z && selZoneSet.has(z.id));
      const selTileIds = Array.isArray(state.selectedMapTileIds) ? state.selectedMapTileIds : [];
      const selTileSet = new Set(selTileIds);
      const selectedTiles = Selector.getActiveMapTiles(state, { includeHidden: true }).filter((t) => t && selTileSet.has(t.id));
      const wallCount = selectedWalls.length;
      const lightCount = selectedLights.length;
      const zoneCount = selectedZones.length;
      const tileCount = selectedTiles.length;
      const totalCount = wallCount + lightCount + zoneCount + tileCount;

      if (this.els.btnSelectToggleLights) {
        const showLightToggle = stageLayer === 'select' && lightCount > 0 && wallCount === 0 && zoneCount === 0 && tileCount === 0;
        this.els.btnSelectToggleLights.classList.toggle('hidden', !showLightToggle);
        if (showLightToggle) {
          const anyEnabled = selectedLights.some((l) => l.enabled !== false);
          this.els.btnSelectToggleLights.innerHTML = `${renderUiLineIcon('bulb', 'w-3.5 h-3.5 shrink-0')}<span>${anyEnabled ? 'Apagar' : 'Encender'}</span>`;
        }
      }

      if (this.els.btnWallDeleteSelected) {
        this.els.btnWallDeleteSelected.disabled = totalCount === 0;
      }
      if (this.els.lblWallSelectCount) {
        this.els.lblWallSelectCount.textContent = totalCount > 0 ? `Eliminar (${totalCount})` : 'Eliminar';
      }
    }

    this.reconcileMobileHudSurfaces?.(state);

    const selTok = Selector.getSelectedToken(state);
    const sheetOpen = Boolean(!isSpectator && state.sheetOpen && selTok && Service.canControlToken(selTok));
    const leftOpen = Boolean(sheetOpen || (!isPlayer && state.gmScreenOpen));
    const rightOpen = Boolean((!isPlayer && state.drawerOpen) || state.journalOpen);

    this.els.btnToggleSheet?.classList.toggle('portal-btn-active', sheetOpen);
    this.els.btnToggleJournal?.classList.toggle('portal-btn-active', Boolean(state.journalOpen));
    if (this.els.lblJournalUnread) {
      const unread = Number(Service.journalUnreadCount) || 0;
      this.els.lblJournalUnread.textContent = String(unread);
      this.els.lblJournalUnread.classList.toggle('hidden', unread <= 0);
    }
    this.els.leftEdgeRail?.classList.toggle('hidden', isSpectator);
    this.els.leftEdgeRail?.classList.toggle('is-hidden-by-drawer', leftOpen);
    this.els.rightEdgeRail?.classList.toggle('is-hidden-by-drawer', rightOpen);

    this.els.characterSheetDrawer.classList.toggle('is-open', sheetOpen);
    if (!sheetOpen && this.els.sheetNotesModal?.classList.contains('is-open')) {
      this.closeSheetNotesEditor?.();
    }
    this.els.tokenDrawer.classList.toggle('is-open', Boolean(!isPlayer && state.drawerOpen));
    if (isPlayer && this.els.compendiumEditorModal?.classList.contains('is-open')) {
      this.closeAllCompendiumForms?.();
    }
    this.els.gmScreenDrawer?.classList.toggle('is-open', Boolean(!isPlayer && state.gmScreenOpen));
    this.els.journalDrawer?.classList.toggle('is-open', Boolean(state.journalOpen));

    const mobileDrawerOpen =
      typeof window !== 'undefined' &&
      window.innerWidth < 768 &&
      Boolean(leftOpen || rightOpen);
    if (typeof document !== 'undefined') {
      document.body?.classList?.toggle('is-mobile-drawer-open', mobileDrawerOpen);
    }
    if (mobileDrawerOpen && this.els.vttActionToast?.classList?.contains('is-open')) {
      this.els.vttActionToast.classList.remove('is-open');
      clearTimeout(this._toastTimer);
    }

    if (this.els.stageContextHintPill) {
      const hint = isSpectator || mobileDrawerOpen ? null : resolveContextualHint(state);
      this.els.stageContextHintPill.classList.toggle('hidden', !hint);
      this.els.stageContextHintPill.classList.toggle('inline-flex', Boolean(hint));
      if (hint) {
        if (this.els.stageContextHintText) this.els.stageContextHintText.textContent = hint.text;
        if (this.els.stageContextHintKbd) {
          this.els.stageContextHintKbd.textContent = hint.shortcut || '';
          this.els.stageContextHintKbd.classList.toggle('hidden', !hint.shortcut);
        }
      }
    }
    this.syncPopoverTriggerStates?.(state);
  },

  syncPopoverTriggerStates(state = Service.state) {
    const els = this.els || {};
    const pairs = [
      ['optionsPopover', 'btnOpenOptions'],
      ['audioControlPopover', 'btnToggleAudioPopover'],
      ['chatDrawer', 'btnToggleChatDrawer'],
      ['diceHistoryPopover', 'btnDiceHistory'],
      ['diceStylePopover', 'btnDiceCustomize']
    ];
    for (const [popKey, btnKey] of pairs) {
      const btn = els[btnKey];
      if (!btn) continue;
      const isOpen = Boolean(els[popKey]?.classList?.contains('is-open'));
      btn.classList?.toggle('portal-btn-active', isOpen);
      btn.setAttribute?.('aria-expanded', isOpen ? 'true' : 'false');
    }
    if (els.btnToggleCombat) {
      const combatPopOpen = Boolean(els.combatTrackerPopover?.classList?.contains('is-open'));
      els.btnToggleCombat.setAttribute?.('aria-expanded', combatPopOpen ? 'true' : 'false');
      els.btnToggleCombat.classList?.toggle(
        'portal-btn-active',
        Boolean(state?.combat?.active) || combatPopOpen
      );
    }
    this.syncMobileBottomNav?.(state);
  },

  bindHorizontalWheelScroll(el) {
    if (!el || el._hscrollWheelBound) return;
    el._hscrollWheelBound = true;
    el.addEventListener(
      'wheel',
      (e) => {
        const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
        if (activeEl && e.target === activeEl && activeEl.tagName === 'INPUT' && activeEl.type === 'number') {
          return;
        }
        const delta = computeHorizontalWheelScrollDelta({
          deltaX: e.deltaX,
          deltaY: e.deltaY,
          deltaMode: e.deltaMode,
          clientWidth: el.clientWidth,
          scrollWidth: el.scrollWidth
        });
        if (!delta) return;
        e.preventDefault();
        e.stopPropagation();
        el.scrollLeft += delta;
      },
      { passive: false }
    );
  },

  bindHorizontalScrollBars() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('[data-hscroll-bar]').forEach((el) => {
      this.bindHorizontalWheelScroll(el);
    });
  },

  reconcileMobileHudSurfaces(state = Service.state) {
    if (!state || typeof window === 'undefined' || window.innerWidth >= 768) return null;
    const isPlayer = state.role === 'player';
    const isSpectator = Selector.isSpectator(state);
    const selTok = Selector.getSelectedToken(state);
    const effectiveSheetOpen = Boolean(!isSpectator && state.sheetOpen && selTok && Service.canControlToken(selTok));
    const effectiveGmScreenOpen = Boolean(!isPlayer && state.gmScreenOpen);
    const effectiveDrawerOpen = Boolean(!isPlayer && state.drawerOpen);
    const effectiveJournalOpen = Boolean(state.journalOpen);

    const res = reconcileMobileSurface({
      prevSurface: this._lastMobileSurface || null,
      sheetOpen: effectiveSheetOpen,
      gmScreenOpen: effectiveGmScreenOpen,
      journalOpen: effectiveJournalOpen,
      drawerOpen: effectiveDrawerOpen,
      diceOpen: Boolean(this._mobileDiceOpen)
    });
    this._lastMobileSurface = res.activeSurface;

    if (res.changed) {
      if (state.sheetOpen && !res.sheetOpen) state.sheetOpen = false;
      if (state.gmScreenOpen && !res.gmScreenOpen) state.gmScreenOpen = false;
      if (state.journalOpen && !res.journalOpen) state.journalOpen = false;
      if (state.drawerOpen && !res.drawerOpen) state.drawerOpen = false;
      this._mobileDiceOpen = res.diceOpen;
      if (res.activeSurface && res.activeSurface !== 'dice') {
        this.closeFloatingOverlays?.();
        this.dismissFreeRollCard?.();
      }
    }
    return res;
  },

  syncMobileBottomNav(state = Service.state) {
    const els = this.els || {};
    const nav = els.mobileBottomNav;
    if (!nav) return;

    const reconciled = this.reconcileMobileHudSurfaces?.(state);

    const isPlayer = state?.role === 'player';
    const isSpectator = Selector.isSpectator(state);
    nav.classList?.toggle('hidden', isSpectator);
    nav.classList?.toggle('grid-cols-3', isPlayer);
    nav.classList?.toggle('grid-cols-5', !isPlayer);

    const diceOpen = reconciled ? reconciled.diceOpen : Boolean(this._mobileDiceOpen);
    els.diceDockContainer?.classList?.toggle('is-mobile-open', diceOpen);

    const selTok = Selector.getSelectedToken(state);
    const effectiveSheetOpen = Boolean(!isSpectator && state?.sheetOpen && selTok && Service.canControlToken(selTok));
    const effectiveGmScreenOpen = Boolean(!isPlayer && state?.gmScreenOpen);
    const effectiveDrawerOpen = Boolean(!isPlayer && state?.drawerOpen);
    const activeTab = resolveMobileActiveTab(
      {
        ...state,
        sheetOpen: effectiveSheetOpen,
        gmScreenOpen: effectiveGmScreenOpen,
        drawerOpen: effectiveDrawerOpen
      },
      { diceOpen }
    );
    nav.querySelectorAll?.('[data-mobile-tab]').forEach((btn) => {
      const tab = btn.dataset.mobileTab;
      const gmOnly = tab === 'gmScreen' || tab === 'vault';
      btn.classList?.toggle('hidden', gmOnly && isPlayer);
      const active = Boolean(activeTab && tab === activeTab);
      btn.classList?.toggle('is-active', active);
      if (active) btn.setAttribute?.('aria-current', 'page');
      else btn.removeAttribute?.('aria-current');
    });

    if (els.lblMobileJournalUnread) {
      const jUnread = Number(Service.journalUnreadCount) || 0;
      els.lblMobileJournalUnread.textContent = jUnread > 9 ? '9+' : String(jUnread);
      els.lblMobileJournalUnread.classList?.toggle('hidden', jUnread <= 0);
    }
  },

  switchToMobileDiceForRoll() {
    const state = Service.state;
    if (!state) return;
    state.sheetOpen = false;
    state.gmScreenOpen = false;
    state.journalOpen = false;
    state.drawerOpen = false;
    this._mobileDiceOpen = true;
    this._lastMobileSurface = 'dice';
    if (typeof document !== 'undefined') {
      document.body?.classList?.remove('is-mobile-drawer-open');
    }
    this.closeFloatingOverlays?.();
    this.els?.characterSheetDrawer?.classList?.remove('is-open');
    this.els?.tokenDrawer?.classList?.remove('is-open');
    this.els?.gmScreenDrawer?.classList?.remove('is-open');
    this.els?.journalDrawer?.classList?.remove('is-open');
    this.syncMobileBottomNav?.(state);
  },

  activateMobileTab(tab) {
    const state = Service.state;
    if (!tab) return;
    if (tab === 'gmScreen') {
      if (state.role === 'player') return;
      const next = !state.gmScreenOpen;
      if (next) {
        state.sheetOpen = false;
        state.journalOpen = false;
        state.drawerOpen = false;
        this._mobileDiceOpen = false;
        this._lastMobileSurface = 'gmScreen';
        this.closeFloatingOverlays?.();
        this.dismissFreeRollCard?.();
      } else {
        this._lastMobileSurface = null;
      }
      Service.toggleGmScreen(next);
      return;
    }
    if (tab === 'sheet') {
      if (state.role === 'player') {
        const assigned = Selector.getPlayerAssignedTokenIds(state);
        if (assigned.length && !assigned.includes(state.selectedTokenId)) {
          state.selectedTokenId = assigned[0];
        }
      } else if (!state.selectedTokenId && state.tokens.length) {
        state.selectedTokenId = state.tokens[0].id;
      }
      const selTok = Selector.getSelectedToken(state);
      if (!selTok || !Service.canControlToken(selTok)) {
        state.sheetOpen = false;
        this.showActionToast?.('No hay fichas disponibles en esta escena.');
        Service.notify({ skipVaultSave: true, skipPeerSync: true });
        return;
      }
      const next = !state.sheetOpen;
      state.sheetOpen = next;
      if (next) {
        state.journalOpen = false;
        state.gmScreenOpen = false;
        state.drawerOpen = false;
        this._mobileDiceOpen = false;
        this._lastMobileSurface = 'sheet';
        this.closeFloatingOverlays?.();
        this.dismissFreeRollCard?.();
      } else {
        this._lastMobileSurface = null;
      }
      Service.notify({ skipVaultSave: true, skipPeerSync: true });
      return;
    }
    if (tab === 'dice') {
      const next = !this._mobileDiceOpen;
      this._mobileDiceOpen = next;
      if (next) {
        state.sheetOpen = false;
        state.journalOpen = false;
        state.drawerOpen = false;
        state.gmScreenOpen = false;
        this._lastMobileSurface = 'dice';
        this.closeFloatingOverlays?.();
      } else {
        this._lastMobileSurface = null;
      }
      Service.notify({ skipVaultSave: true, skipPeerSync: true });
      return;
    }
    if (tab === 'journal') {
      const next = !state.journalOpen;
      if (next) {
        state.sheetOpen = false;
        state.drawerOpen = false;
        state.gmScreenOpen = false;
        this._mobileDiceOpen = false;
        this._lastMobileSurface = 'journal';
        this.closeFloatingOverlays?.();
        this.dismissFreeRollCard?.();
      } else {
        this._lastMobileSurface = null;
      }
      Service.toggleJournal(next);
      return;
    }
    if (tab === 'vault') {
      if (state.role === 'player') return;
      const next = !state.drawerOpen;
      state.drawerOpen = next;
      if (next) {
        state.sheetOpen = false;
        state.journalOpen = false;
        state.gmScreenOpen = false;
        this._mobileDiceOpen = false;
        this._lastMobileSurface = 'vault';
        this.closeFloatingOverlays?.();
        this.dismissFreeRollCard?.();
      } else {
        this._lastMobileSurface = null;
      }
      Service.notify({ skipVaultSave: true, skipPeerSync: true });
    }
  },

  _getModalClosers() {
    const els = this.els || {};
    const state = Service.state;
    const modalClosers = [
      [
        () => els.journalShareModal?.classList.contains('is-open') || Boolean(this.journalShareNoteId),
        () => this.closeJournalShareModal?.()
      ],
      [
        () => els.journalPresentationModal?.classList.contains('is-open') || Boolean(state.activeJournalPresentation),
        () => {
          els.journalPresentationModal?.classList.remove('is-open');
          Service.closeJournalPresentation(false);
        }
      ],
      [
        () => els.handoutModal?.classList.contains('is-open') || Boolean(state.activeHandout?.url),
        () => {
          els.handoutModal?.classList.remove('is-open');
          Service.closeHandout(false);
        }
      ],
      [
        () => els.tokenInspectModal?.classList.contains('is-open') || Boolean(state.inspectTokenId),
        () => {
          els.tokenInspectModal?.classList.remove('is-open');
          Service.closeTokenInspection();
        }
      ],
      [
        () => Boolean(els.noteEditorModal?.classList.contains('is-open')),
        () => this.closeNoteModal?.()
      ],
      [() => els.mapGridModal?.classList.contains('is-open'), () => this.closeMapGridEditor?.()],
      [() => els.tokenEditorModal?.classList.contains('is-open'), () => this.closeTokenEditor?.()],
      [() => els.compendiumEditorModal?.classList.contains('is-open'), () => this.closeAllCompendiumForms?.()],
      [
        () => els.journalEditorModal?.classList.contains('is-open') || Boolean(this.journalDraftNote),
        () => this.cancelDraftJournalNote?.()
      ],
      [() => els.sheetNotesModal?.classList.contains('is-open'), () => this.closeSheetNotesEditor?.()]
    ];
    for (const id of ['systemModal', 'roomModal', 'syncModal']) {
      modalClosers.push([
        () => els[id]?.classList.contains('is-open'),
        () => els[id]?.classList.remove('is-open')
      ]);
    }
    return modalClosers;
  },

  /**
   * Close all floating popovers, context menus, and transient overlays except any keys in `except`.
   * Returns true if at least one overlay was open and closed.
   */
  closeFloatingOverlays({ except = null } = {}) {
    const els = this.els || {};
    const skip = new Set(
      Array.isArray(except) ? except : except instanceof Set ? except : except ? [except] : []
    );
    let closedAny = false;

    if (!skip.has('contextMenu') && els.contextIconMenu?.classList.contains('is-open')) {
      this.hideContextMenu ? this.hideContextMenu() : els.contextIconMenu.classList.remove('is-open');
      closedAny = true;
    }
    for (const key of ['optionsPopover', 'profilePopover', 'playerTokenPickerPopover', 'audioControlPopover']) {
      if (!skip.has(key) && els[key]?.classList.contains('is-open')) {
        els[key].classList.remove('is-open');
        closedAny = true;
      }
    }
    const controlledOverlays = [
      ['combatTrackerPopover', els.combatTrackerPopover, (open) => this.setCombatPopoverOpen?.(open)],
      ['chatDrawer', els.chatDrawer, (open) => this.setChatDrawerOpen?.(open), () => Boolean(Service.chatOpen)],
      ['diceHistoryPopover', els.diceHistoryPopover, (open) => this.setDiceHistoryOpen?.(open)],
      ['diceStylePopover', els.diceStylePopover, (open) => this.setDicePopoverOpen?.(open)]
    ];
    for (const [key, el, setter, extraCheck] of controlledOverlays) {
      if (skip.has(key)) continue;
      if (el?.classList.contains('is-open') || extraCheck?.()) {
        setter(false);
        el?.classList.remove('is-open');
        closedAny = true;
      }
    }
    if (!skip.has('portalSelect') && this.isPortalSelectOpen?.()) {
      this.closePortalSelect?.(false);
      closedAny = true;
    }
    this.syncPopoverTriggerStates?.();
    return closedAny;
  },

  /**
   * Dismiss any floating overlays whose container or toggle button does not contain `target`.
   */
  dismissFloatingOverlaysForTarget(target) {
    const el = target && typeof target.closest === 'function' ? target : target?.parentElement;
    if (!el) return false;

    const selectOwner = el.closest('.portal-select-popover') ? this._portalSelectTarget : null;
    const matches = (selector) => Boolean(el.closest(selector) || selectOwner?.closest?.(selector));

    const except = [];
    if (matches('#contextIconMenu')) except.push('contextMenu');
    if (matches('#optionsPopover, #btnOpenOptions')) except.push('optionsPopover');
    if (matches('#profilePopover, [data-seat-avatar]')) except.push('profilePopover');
    if (matches('#playerTokenPickerPopover, [data-seat-avatar]')) except.push('playerTokenPickerPopover');
    if (matches('#combatTrackerPopover, #btnToggleCombat, #btnNextTurn')) except.push('combatTrackerPopover');
    if (matches('#chatDrawer, #btnToggleChatDrawer, [data-seat-avatar]')) except.push('chatDrawer');
    if (matches('#audioControlPopover, #btnToggleAudioPopover, #btnVoiceQuickMic')) except.push('audioControlPopover');
    if (matches('#diceHistoryPopover, #btnDiceHistory')) except.push('diceHistoryPopover');
    if (matches('#diceStylePopover, #btnDiceCustomize')) except.push('diceStylePopover');
    if (this._portalSelectPop?.contains?.(el) || this._portalSelectTarget?.contains?.(el)) {
      except.push('portalSelect');
    }
    return this.closeFloatingOverlays({ except });
  },

  /**
   * Close active UI layers from top to bottom on Escape:
   * 1) blocking modals/presentations, 2) floating popovers/chat/temp tools, 3) side drawers.
   */
  handleEscapeKey() {
    const els = this.els || {};
    const state = Service.state;
    if (this.closePortalSelect?.(true)) {
      return 'popover';
    }
    if (this.customTokenItemsPickerOpen) {
      this.setCustomTokenItemsPickerOpen?.(false);
      return 'popover';
    }
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) && typeof active.blur === 'function') {
      active.blur();
    }

    for (const [isOpen, close] of this._getModalClosers()) {
      if (isOpen()) {
        close();
        return 'modal';
      }
    }

    let closedOverlay = false;
    let needsNotify = false;

    if (this.closeFloatingOverlays()) {
      closedOverlay = true;
    }
    if (this.zonePolyDraft) {
      this.zonePolyDraft = null;
      this.renderVectorOverlay?.(state);
      closedOverlay = true;
    }
    if (Array.isArray(state.selectedMapZoneIds) && state.selectedMapZoneIds.length > 0) {
      state.selectedMapZoneIds = [];
      closedOverlay = true;
      needsNotify = true;
    }
    if (Array.isArray(state.selectedMapTileIds) && state.selectedMapTileIds.length > 0) {
      state.selectedMapTileIds = [];
      closedOverlay = true;
      needsNotify = true;
    }
    if (state.wallAnchor) {
      state.wallAnchor = null;
      closedOverlay = true;
      needsNotify = true;
    }
    if (Array.isArray(state.selectedWallIds) && state.selectedWallIds.length > 0) {
      state.selectedWallIds = [];
      state.wallSelectBox = null;
      closedOverlay = true;
      needsNotify = true;
    }
    if (Array.isArray(state.selectedTokenIds) && state.selectedTokenIds.length > 1) {
      state.selectedTokenIds = state.selectedTokenId ? [state.selectedTokenId] : [];
      state.tokenSelectBox = null;
      closedOverlay = true;
      needsNotify = true;
    }
    if (Array.isArray(state.dice?.hand) && state.dice.hand.length > 0) {
      Service.clearDiceHand();
      closedOverlay = true;
      needsNotify = false;
    }
    if (state.activeSequence || state.tool === 'areaSelect') {
      Service.clearActiveSequence();
      closedOverlay = true;
      needsNotify = false;
    }
    if (!closedOverlay && state.tool && state.tool !== 'select') {
      Service.setTool('select');
      closedOverlay = true;
      needsNotify = false;
    }
    if (closedOverlay) {
      if (needsNotify) Service.notify({ skipVaultSave: true, skipPeerSync: true });
      return 'overlay';
    }

    if (state.sheetOpen || state.gmScreenOpen || state.drawerOpen || state.journalOpen) {
      state.sheetOpen = false;
      state.gmScreenOpen = false;
      state.drawerOpen = false;
      state.journalOpen = false;
      Service._minimizedDrawersSnapshot = null;
      Service.notify({ skipVaultSave: true, skipPeerSync: true });
      return 'drawers';
    }
    return null;
  },

  /**
   * Toggle temporary minimization of side drawers on Space when no modal, chat, or text input is active.
   */
  handleSpaceKey() {
    const els = this.els || {};
    if (this._getModalClosers().some(([isOpen]) => isOpen())) return null;
    if (Service.chatOpen || els.chatDrawer?.classList.contains('is-open')) return null;

    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (active && active.tagName === 'BUTTON' && typeof active.blur === 'function') {
      active.blur();
    }
    return Service.toggleDrawersMinimize();
  },

  /**
   * Return the highest-priority currently open modal element, or null.
   */
  getTopmostOpenModalEl() {
    const els = this.els || {};
    for (const id of MODAL_PRIORITY_IDS) {
      const el = els[id];
      if (el && el.classList?.contains('is-open')) return el;
    }
    return null;
  },

  /**
   * Bind dialog semantics, focus trapping on Tab, and focus restoration on close.
   */
  bindModalA11yFocusTrap() {
    if (this._modalA11yTrapBound || typeof document === 'undefined') return;
    this._modalA11yTrapBound = true;

    const els = this.els || {};
    const getVisibleFocusables = (root) =>
      Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
        (el) => el.offsetParent !== null || el.getClientRects().length > 0
      );

    let lastOpenModal = this.getTopmostOpenModalEl();
    let returnFocusEl = null;

    const syncActiveModal = () => {
      const currentModal = this.getTopmostOpenModalEl();
      if (currentModal === lastOpenModal) return;

      if (currentModal && !lastOpenModal) {
        const active = document.activeElement;
        returnFocusEl = active && active !== document.body && !currentModal.contains(active) ? active : null;
      }

      if (currentModal && currentModal !== lastOpenModal) {
        if (!currentModal.hasAttribute('tabindex')) currentModal.setAttribute('tabindex', '-1');
        requestAnimationFrame(() => {
          if (!currentModal.classList.contains('is-open')) return;
          if (currentModal.contains(document.activeElement)) return;
          const focusables = getVisibleFocusables(currentModal);
          const target = focusables[0] || currentModal;
          target?.focus?.({ preventScroll: true });
        });
      } else if (!currentModal && lastOpenModal) {
        const target = returnFocusEl;
        returnFocusEl = null;
        if (target && target.isConnected && typeof target.focus === 'function') {
          requestAnimationFrame(() => target.focus({ preventScroll: true }));
        }
      }

      lastOpenModal = currentModal;
    };

    const observer = typeof MutationObserver !== 'undefined' ? new MutationObserver(syncActiveModal) : null;
    for (const id of MODAL_PRIORITY_IDS) {
      const modalEl = els[id];
      if (!modalEl) continue;
      if (!modalEl.hasAttribute('role')) modalEl.setAttribute('role', 'dialog');
      if (!modalEl.hasAttribute('aria-modal')) modalEl.setAttribute('aria-modal', 'true');
      observer?.observe(modalEl, { attributes: true, attributeFilter: ['class'] });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const modalEl = this.getTopmostOpenModalEl?.();
      if (!modalEl) return;
      const focusables = getVisibleFocusables(modalEl);
      if (focusables.length === 0) {
        e.preventDefault();
        modalEl.focus?.({ preventScroll: true });
        return;
      }
      const curIdx = focusables.indexOf(document.activeElement);
      const nextIdx = computeNextFocusIndex(curIdx, focusables.length, e.shiftKey ? 'prev' : 'next');
      if (nextIdx >= 0 && focusables[nextIdx]) {
        e.preventDefault();
        focusables[nextIdx].focus({ preventScroll: true });
      }
    });
  }
};
