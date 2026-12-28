/* ==========================================================================
   VIEW EVENTS: GLOBAL HUD, RAIL, STAGE & OVERLAY EVENT BINDINGS
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { TabletopAudio } from '../services/tabletopAudio.js?v=20261227a1';
import { shouldAllowNativeContextMenu } from '../utils/contextMenuModel.js?v=20261227a1';

export const ViewEventsMethods = {
  bindEvents() {
    this.bindPortalLobbyEvents();
    this.bindBoardEvents();
    this.bindAudioControlEvents?.();
    this.bindUnifiedTooltips?.();
    this.bindHorizontalScrollBars?.();

    // Selector de Escena / Mesas Enlazadas (dentro de Sala)
    this.els.mapSelector.addEventListener('change', async (e) => {
      const val = e.target.value;
      if (val.startsWith('shelf:')) {
        const modId = val.replace('shelf:', '');
        const entry = (Service.state.shelfModules || []).find((m) => m.id === modId);
        if (entry) {
          this.showActionToast(`Descargando "${entry.title}"...`);
          try {
            await Service.loadRemoteCartridge(entry);
            this.showActionToast(`Mesa "${entry.title}" cargada.`);
          } catch (err) {
            this.showActionToast(err.message || 'Error al descargar cartucho.');
          }
        }
        return;
      }
      Service.changeMap(val);
    });

    this.els.btnRoleGM.addEventListener('click', () => Service.setRole('gm'));
    this.els.btnRolePlayer.addEventListener('click', () => Service.setRole('player'));

    this.els.btnToggleSheet.addEventListener('click', () => {
      if (Service.state.role === 'player') {
        const assigned = Selector.getPlayerAssignedTokenIds(Service.state);
        if (assigned.length && !assigned.includes(Service.state.selectedTokenId)) {
          Service.state.selectedTokenId = assigned[0];
        }
      } else if (!Service.state.selectedTokenId && Service.state.tokens.length) {
        Service.state.selectedTokenId = Service.state.tokens[0].id;
      }
      Service.state.sheetOpen = !Service.state.sheetOpen;
      if (Service.state.sheetOpen) Service.state.gmScreenOpen = false;
      Service.notify({ skipVaultSave: true, skipPeerSync: true });
    });
    this.els.btnCloseSheet.addEventListener('click', () => {
      Service.state.sheetOpen = false;
      Service.notify({ skipVaultSave: true, skipPeerSync: true });
    });

    this.els.btnToggleJournal?.addEventListener('click', () => {
      Service.toggleJournal();
    });
    this.els.btnCloseJournalDrawer?.addEventListener('click', () => {
      Service.toggleJournal(false);
    });

    this.els.btnToggleTokenDrawer.addEventListener('click', () => {
      const nextOpen = !Service.state.drawerOpen;
      Service.state.drawerOpen = nextOpen;
      if (nextOpen) {
        Service.state.journalOpen = false;
      }
      Service.notify();
    });
    this.els.btnCloseTokenDrawer.addEventListener('click', () => {
      Service.state.drawerOpen = false;
      Service.notify();
    });

    this.els.mobileBottomNav?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mobile-tab]');
      if (!btn) return;
      this.activateMobileTab?.(btn.dataset.mobileTab);
    });

    this.bindDrawerResize(this.els.characterSheetDrawer, 'left', 'portal_sheet_width');
    this.bindDrawerResize(this.els.tokenDrawer, 'right', 'portal_compendium_width');
    this.bindDrawerResize(this.els.journalDrawer, 'right', 'portal_journal_width');
    this.bindGmScreenEvents();

    this.els.btnToggleCombat.addEventListener('click', (e) => {
      e.stopPropagation();
      const combatActive = Boolean(Service.state.combat?.active);
      if (Service.state.role === 'gm' && !combatActive) {
        Service.startCombat();
        this.setCombatPopoverOpen?.(true);
        return;
      }
      if (combatActive) {
        const isOpen = this.els.combatTrackerPopover?.classList.contains('is-open');
        this.setCombatPopoverOpen?.(!isOpen);
      }
    });
    this.els.btnToggleCombatVisibility?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (Service.state.role !== 'gm') return;
      const curPublic = Service.state.systemConfig?.combatTrackerPublic !== false;
      Service.updateSystemConfig({ combatTrackerPublic: !curPublic });
    });
    this.els.btnPrevTurn?.addEventListener('click', (e) => {
      e.stopPropagation();
      Service.prevCombatTurn();
    });
    this.els.btnToggleAddCombatant?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (Service.state.role !== 'gm') return;
      this.combatAddOpen = !this.combatAddOpen;
      this.renderCombatTracker(Service.state);
    });
    this.els.btnNextTurn.addEventListener('click', (e) => {
      e.stopPropagation();
      Service.nextCombatTurn();
    });
    this.els.btnEndCombat.addEventListener('click', () => {
      this.combatAddOpen = false;
      this.setCombatPopoverOpen?.(false);
      Service.endCombat();
    });

    this.els.rulerShapeSeg.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ruler-shape]');
      if (!btn) return;
      Service.state.rulerShape = btn.dataset.rulerShape;
      Service.notify();
    });

    this.els.btnRulerPin?.addEventListener('click', () => {
      const next = Service.setRulerPinMode(!Service.state.rulerPinMode);
      this.showActionToast(next ? 'Fijar armado: la siguiente área quedará en el mapa.' : 'Fijar cancelado.');
    });

    this.els.btnRulerClearTemplates?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!Service.isHostNetwork?.()) {
        const count = Service.clearTacticalTemplates();
        if (count > 0) this.showActionToast(`🗑 ${count} plantilla(s) eliminada(s).`);
        return;
      }
      const rect = this.els.btnRulerClearTemplates.getBoundingClientRect();
      this.openClearTemplatesContextMenu?.(rect.left + rect.width / 2, rect.bottom + 6);
    });

    this.els.drawColorRow?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-draw-color]');
      if (!btn) return;
      Service.setDrawColor(btn.dataset.drawColor);
    });

    this.els.btnClearDrawStrokes?.addEventListener('click', () => {
      const cleared = Service.clearStrokes();
      if (cleared > 0) {
        this.showActionToast('🗑 Trazos del marcador borrados');
      }
    });

    this.els.stageLayerSeg?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-stage-layer]');
      if (!btn) return;
      Service.setStageLayer(btn.dataset.stageLayer);
    });

    this.els.zoneDrawShapeSeg?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-zone-shape]');
      if (!btn) return;
      Service.setZoneDrawShape(btn.dataset.zoneShape);
    });

    this.els.btnStageToggleAllLights?.addEventListener('click', () => {
      const lights = Selector.getActiveMapLights(Service.state, { includeDisabled: true });
      if (lights.length === 0) return;
      const anyEnabled = lights.some((l) => l.enabled !== false);
      const count = Service.setAllSceneMapLightsEnabled(!anyEnabled);
      if (count > 0) {
        this.showActionToast(!anyEnabled ? `💡 ${count} luces encendidas` : `🌙 ${count} luces apagadas`);
      }
    });

    this.els.wallDrawToolSeg?.addEventListener('click', (e) => {
      const doorBtn = e.target.closest('[data-wall-mode="door"]');
      if (doorBtn) {
        Service.setWallMode('door');
        return;
      }
      const kindBtn = e.target.closest('[data-wall-kind]');
      if (!kindBtn) return;
      if (Service.state.wallMode !== 'draw') Service.setWallMode('draw');
      Service.applyWallKind(kindBtn.dataset.wallKind);
    });

    this.els.stageSelectFilterSeg?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-select-filter]');
      if (!btn) return;
      Service.setStageSelectFilter(btn.dataset.selectFilter);
    });

    this.els.btnSelectToggleLights?.addEventListener('click', () => {
      const selLightIds = Array.isArray(Service.state.selectedMapLightIds) ? Service.state.selectedMapLightIds : [];
      if (selLightIds.length === 0) return;
      const selSet = new Set(selLightIds);
      const selectedLights = Selector.getActiveMapLights(Service.state, { includeDisabled: true }).filter((l) => selSet.has(l.id));
      const anyEnabled = selectedLights.some((l) => l.enabled !== false);
      const count = Service.setSelectedMapLightsEnabled(!anyEnabled, selLightIds);
      if (count > 0) {
        this.showActionToast(!anyEnabled ? `💡 ${count} luz${count > 1 ? 'ces' : ''} encendida${count > 1 ? 's' : ''}` : `🌙 ${count} luz${count > 1 ? 'ces' : ''} apagada${count > 1 ? 's' : ''}`);
      }
    });

    this.els.btnWallDeleteSelected?.addEventListener('click', () => {
      const res = Service.deleteSelectedScenery();
      if (res.total > 0) {
        if (res.walls > 0 && res.lights === 0) {
          this.showActionToast(res.walls > 1 ? `🗑 ${res.walls} muros eliminados` : '🗑 Muro eliminado');
        } else if (res.lights > 0 && res.walls === 0) {
          this.showActionToast(res.lights > 1 ? `🗑 ${res.lights} luces eliminadas` : '🗑 Luz eliminada');
        } else {
          this.showActionToast(`🗑 ${res.total} elementos eliminados`);
        }
      }
    });

    this.els.btnCloseNoteModal.addEventListener('click', () => this.closeNoteModal());
    let noteBackdropPointerDown = false;
    this.els.noteEditorModal.addEventListener('pointerdown', (e) => {
      noteBackdropPointerDown = e.target === this.els.noteEditorModal;
    });
    this.els.noteEditorModal.addEventListener('click', (e) => {
      const shouldClose = noteBackdropPointerDown && e.target === this.els.noteEditorModal;
      noteBackdropPointerDown = false;
      if (shouldClose) this.closeNoteModal();
    });
    this.els.btnDeleteNote.addEventListener('click', () => {
      if (this.editingNoteCtx?.id) {
        Service.deleteMapNote(this.editingNoteCtx.id);
        this.showActionToast('Nota eliminada.');
      }
      this.closeNoteModal();
    });
    this.els.noteEditorForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = this.els.inpNoteTitle.value.trim();
      if (!title) return;
      const body = this.els.inpNoteBody.value.trim();
      const gmOnly = this.els.chkNoteGmOnly.checked;
      if (this.editingNoteCtx?.id) {
        Service.updateMapNote(this.editingNoteCtx.id, { title, body, gmOnly });
        this.showActionToast('Nota actualizada.');
      } else if (this.editingNoteCtx) {
        Service.addMapNote(this.editingNoteCtx.x, this.editingNoteCtx.y, title, body, gmOnly);
        this.showActionToast('Nota fijada en el escenario.');
      }
      this.closeNoteModal();
    });

    this.els.btnOpenOptions?.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !this.els.optionsPopover?.classList.contains('is-open');
      if (willOpen) this.closeFloatingOverlays({ except: 'optionsPopover' });
      this.els.optionsPopover?.classList.toggle('is-open', willOpen);
      this.syncPopoverTriggerStates?.();
    });
    this.els.btnOptReturnLobby?.addEventListener('click', () => {
      this.els.optionsPopover?.classList.remove('is-open');
      this.syncPopoverTriggerStates?.();
      this.showPortalLobby();
    });
    this.els.btnOptOpenSystem?.addEventListener('click', () => {
      this.els.optionsPopover?.classList.remove('is-open');
      this.syncPopoverTriggerStates?.();
      this.openSystemModal();
    });
    this.els.btnCloseSystemModal?.addEventListener('click', () => {
      this.els.systemModal?.classList.remove('is-open');
    });
    this.els.systemModal?.addEventListener('click', (e) => {
      if (e.target === this.els.systemModal) this.els.systemModal.classList.remove('is-open');
    });
    this.els.btnOptOpenRoom?.addEventListener('click', () => {
      this.els.optionsPopover?.classList.remove('is-open');
      this.syncPopoverTriggerStates?.();
      this.renderRoomModal(Service.state);
      this.els.roomModal?.classList.add('is-open');
    });
    this.els.btnOptOpenSync?.addEventListener('click', () => {
      this.els.optionsPopover?.classList.remove('is-open');
      this.syncPopoverTriggerStates?.();
      this.renderSyncModal(Service.state);
      this.els.syncModal?.classList.add('is-open');
    });
    this.els.uiScaleSeg?.querySelectorAll('[data-ui-scale]').forEach((btn) => {
      btn.addEventListener('click', () => {
        Service.setUiScale(btn.dataset.uiScale);
        requestAnimationFrame(() => {
          (this._drawerClearanceUpdaters || []).forEach((fn) => fn());
        });
      });
    });
    this.els.railsSwapSeg?.querySelectorAll('[data-rails-swapped]').forEach((btn) => {
      btn.addEventListener('click', () => {
        Service.setRailsSwapped(btn.dataset.railsSwapped === 'true');
        requestAnimationFrame(() => {
          (this._drawerClearanceUpdaters || []).forEach((fn) => fn());
        });
      });
    });
    this.els.rngAudioVolume?.addEventListener('input', (e) => {
      const pct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
      TabletopAudio.setVolume(pct / 100);
      this.syncAudioControlsUi?.();
    });
    this.els.btnToggleAudioMute?.addEventListener('click', () => {
      TabletopAudio.toggleMute();
      this.syncAudioControlsUi?.();
      if (!TabletopAudio.getPrefs().muted) TabletopAudio.playTokenPickup(1);
    });
    this.els.graphicsQualitySeg?.querySelectorAll('[data-graphics-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setGraphicsQuality?.(btn.dataset.graphicsQuality);
      });
    });
    this.els.optionsPopover?.querySelectorAll('[data-theme-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        Service.setTheme(btn.dataset.themePick);
      });
    });
    document.addEventListener(
      'pointerdown',
      (e) => {
        const closed = this.dismissFloatingOverlaysForTarget(e.target);
        if (
          closed &&
          e.button === 0 &&
          e.target?.closest?.('#vttStage') &&
          !e.target?.closest?.('.portal-panel')
        ) {
          this._suppressStagePointerDownOnce = true;
        }
      },
      true
    );

    document.addEventListener('contextmenu', (e) => {
      if (e.defaultPrevented) return;
      if (!shouldAllowNativeContextMenu(e.target)) {
        e.preventDefault();
      }
    });

    // 4. Ficha Izquierda Acciones
    this.bindSheetEvents();

    this.bindCompendiumEvents();

    // 6. Bandeja de Dados 3D y Presencia de Mesa
    this.bindPresenceEvents();
    this.bindDiceEvents();
    this.bindModalEvents();
    this.bindModalA11yFocusTrap?.();
    this.bindTokenEditorEvents();
    this.bindTokenInspectEvents?.();
    this.bindJournalEvents?.();
    this.bindJournalShareEvents?.();
    this.bindJournalPresentationEvents?.();
    this.bindMapGridEditorEvents();
    Service.onBeforeSceneChange = (nextStatePreview) => this.beginSceneDarken?.(nextStatePreview);
  }
};
