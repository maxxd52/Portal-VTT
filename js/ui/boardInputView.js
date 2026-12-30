/* ==========================================================================
   BOARD INPUT VIEW: DBLCLICK, CONTEXT MENU, WHEEL, DRAG-AND-DROP & SHORTCUTS
   ========================================================================== */

import { COMPENDIUM_ACTORS, COMPENDIUM_ITEMS, COMPENDIUM_MAPS } from '../data/compendium.js?v=20261227a1';
import { CartridgePacker } from '../services/cartridgePacker.js?v=20261227a1';
import { WebPConverter } from '../utils/webpConverter.js?v=20261227a1';
import { normalizeGridConfig } from '../utils/gridGeometry.js?v=20261227a1';
import { resolveTokenDoubleClickAction } from '../utils/worldRedaction.js?v=20261227a1';
import { findWallNearPoint, resolveWallDrawPoint } from '../utils/wallGeometry.js?v=20261227a1';
import { findMapZoneAtPoint, canEditMapZone } from '../utils/mapZoneModel.js?v=20261227a1';
import { findMapTileAtPoint } from '../utils/mapTileModel.js?v=20261227a1';
import { resolveDropAction } from '../utils/compendiumDragModel.js?v=20261227a1';
import { isUvttFileName } from '../utils/uvttImporter.js?v=20261227a1';
import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';

export const BoardInputViewMethods = {
  async executeCompendiumDrop(dragSpec, { clientX = 0, clientY = 0, target = null } = {}) {
    if (
      !dragSpec ||
      (!dragSpec.startsWith('actor:') &&
        !dragSpec.startsWith('map:') &&
        !dragSpec.startsWith('item:') &&
        !dragSpec.startsWith('prop:') &&
        !dragSpec.startsWith('journal:'))
    ) {
      return { action: 'cancel' };
    }
    const inTokenDrawer = Boolean(target?.closest?.('#tokenDrawer'));
    const inUiChrome = Boolean(
      target?.closest?.('#tokenDrawer, #characterSheetDrawer, #gmScreenDrawer, #journalDrawer, header, nav, .portal-modal, .portal-context-menu')
    );
    const inStage = Boolean(target?.closest?.('#vttStage')) && !inUiChrome;
    const tokEl = target?.closest?.('[data-token-id]');
    const resolved = resolveDropAction({
      dragSpec,
      inStage,
      inTokenDrawer,
      tokenId: tokEl?.dataset?.tokenId || '',
      inCharacterSheet: Boolean(target?.closest?.('#characterSheetDrawer')),
      inMapNote: Boolean(target?.closest?.('[data-map-note]')),
      inMobileSheetTab: Boolean(target?.closest?.('#mobileBottomNav [data-mobile-tab="sheet"]')),
      inMobileGmScreenTab: Boolean(target?.closest?.('#mobileBottomNav [data-mobile-tab="gmScreen"]'))
    });

    if (resolved.action === 'activate_map') {
      const allMaps = [...(Service.state.customMaps || []), ...COMPENDIUM_MAPS];
      const mapTpl = allMaps.find((m) => m.key === resolved.key);
      await Service.activateMapTemplate(mapTpl || { key: resolved.key });
      this.showActionToast('Escenario cambiado.');
    } else if (resolved.action === 'place_prop') {
      const prop = (Service.state.customProps || []).find((p) => p && p.key === resolved.key);
      if (prop) {
        const worldPt = Selector.screenToWorld(Service.state, clientX, clientY);
        const cellSize = Service.state.grid?.cellSize || 80;
        const url = prop.imageUrl || Service.state.mediaAssets?.[prop.mediaId]?.url || '';
        Service.addMapTile({
          label: prop.name,
          imageUrl: url,
          mediaId: prop.mediaId,
          x: Math.round(worldPt.x),
          y: Math.round(worldPt.y),
          width: Math.round((prop.cellsW || 2) * cellSize),
          height: Math.round((prop.cellsH || 2) * cellSize),
          layer: prop.layer || 'under'
        });
        this.showActionToast(`Prop "${prop.name}" colocado.`);
      }
    } else if (resolved.action === 'spawn_actor') {
      const worldPt = Selector.screenToWorld(Service.state, clientX, clientY);
      const allActors = [...(Service.state.customActors || []), ...COMPENDIUM_ACTORS];
      const tpl = allActors.find((a) => a.key === resolved.key);
      if (tpl) {
        const existedBefore =
          tpl.isAlly !== false &&
          (Service.state.tokens || []).some((t) => t && t.isAlly !== false && t.actorKey === tpl.key);
        const spawned = await Service.spawnActorFromTemplate(tpl, worldPt.x, worldPt.y);
        this.showActionToast(
          existedBefore
            ? `${spawned?.name || tpl.name} reubicado en el tablero.`
            : `${spawned?.name || tpl.name} desplegado en el tablero.`
        );
      }
    } else if (resolved.action === 'equip_item' || resolved.action === 'equip_item_selected') {
      const targetId = resolved.action === 'equip_item' ? resolved.tokenId : Service.state.selectedTokenId;
      if (!targetId) {
        this.showActionToast('Selecciona un token primero para equipar el objeto.');
        return resolved;
      }
      const allItems = [...(Service.state.customItems || []), ...COMPENDIUM_ITEMS];
      const itemTpl = allItems.find((i) => i.key === resolved.key);
      if (itemTpl) {
        const targetTok = (Service.state.tokens || []).find((t) => t.id === targetId) || null;
        const destId = this.getItemCategory(itemTpl.kind, targetTok);
        const destObj = Selector.getSystemItemTabs(Service.state, targetTok).find((x) => x.id === destId);
        this.activeSheetTab = destObj?.mode === 'container' ? (destObj.tabId || 'attrs') : destId;
        if (destObj?.mode === 'container') {
          this.collapsedSheetContainers?.delete(destId);
          const destBlk = Selector.getSystemSheetBlocks(Service.state, targetTok).find((b) => b.id === destId);
          if (destBlk?.bandId) this.collapsedSheetRows?.delete(destBlk.bandId);
          this._flashContainerId = destId;
        }
        const res = Service.equipItemToToken(targetId, itemTpl);
        if (res) this.showActionToast(`${itemTpl.name} añadido a ${destObj?.label || res.token.name}.`);
      }
    } else if (resolved.action === 'pin_journal_note') {
      if (Service.state.role !== 'gm') return { action: 'cancel' };
      const worldPt = Selector.screenToWorld(Service.state, clientX, clientY);
      const pin = Service.addJournalMapPin(resolved.key, worldPt.x, worldPt.y);
      if (pin) this.showActionToast(`Pin "${pin.title}" colocado en el mapa (solo DJ).`);
    } else if (resolved.action === 'pin_gm_screen') {
      const pool =
        resolved.kind === 'actor'
          ? [...(Service.state.customActors || []), ...COMPENDIUM_ACTORS]
          : resolved.kind === 'item'
            ? [...(Service.state.customItems || []), ...COMPENDIUM_ITEMS]
            : [...(Service.state.customMaps || []), ...COMPENDIUM_MAPS];
      const entry = pool.find((x) => x.key === resolved.key);
      const title = entry?.name || resolved.key;
      const res = Service.pinToGmScreen({ kind: resolved.kind, key: resolved.key, title });
      if (res?.alreadyPinned) {
        this.showActionToast(`"${title}" ya está en ${res.tab.label}.`);
      } else if (res) {
        this.showActionToast(`"${title}" fijado en Pantalla del DJ.`);
      }
    }
    return resolved;
  },

  bindBoardAuxEvents({ getMovedDistance = () => 0 } = {}) {
    // Doble clic en un token abre su ficha de personaje (o cierra polígono de zona en dibujo)
    this.els.stage.addEventListener('dblclick', (e) => {
      if (Service.state.tool === 'wall' && Service.state.stageLayer === 'zones' && Array.isArray(this.zonePolyDraft)) {
        const pts = dedupePolygonDraftPoints(this.zonePolyDraft);
        if (pts.length < 3) return;
        this.zonePolyDraft = null;
        this.renderVectorOverlay(Service.state);
        const created = Service.addMapZone({ shape: 'poly', points: pts });
        if (created) {
          requestAnimationFrame(() => this.openMapZoneContextMenu?.(e.clientX, e.clientY, created));
        }
        return;
      }
      let tokenId = e.target.closest('[data-token-id]')?.dataset?.tokenId || null;
      if (!tokenId) {
        const worldPt = Selector.screenToWorld(Service.state, e.clientX, e.clientY);
        const cs = Number(Service.state.grid?.cellSize) || 80;
        const hit = [...(Service.state.tokens || [])].reverse().find((tok) => {
          if (tok.hidden && Service.state.role !== 'gm') return false;
          const radius = (cs * (tok.size || 1) * 0.84) / 2;
          return Math.hypot(worldPt.x - tok.x, worldPt.y - tok.y) <= radius;
        });
        if (hit) tokenId = hit.id;
      }
      if (!tokenId) return;
      const hitTok = Service.state.tokens.find((t) => t.id === tokenId);
      const action = resolveTokenDoubleClickAction(Service.state, hitTok, Service.canControlToken(hitTok));
      if (action === 'sheet') {
        Service.selectToken(tokenId, true);
      } else if (action === 'inspect') {
        Service.openTokenInspection(tokenId);
      }
    });

    // Menú Contextual de Iconos al Clic Derecho (si no hubo arrastre de cámara)
    this.els.stage.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this._suppressNextContextMenu) {
        this._suppressNextContextMenu = false;
        return;
      }
      if (getMovedDistance() > 6) return;
      if (Selector.isSpectator(Service.state)) return;
      if (Selector.isNarrativeScene(Service.state)) {
        if (Service.state.role !== 'gm') return;
        this.ctxTargetTokenId = null;
        this.openContextMenu(e.clientX, e.clientY);
        return;
      }
      if (Service.state.role === 'player' && this.ctxTargetTokenId) {
        const tok = Service.state.tokens.find((t) => t.id === this.ctxTargetTokenId);
        if (!tok || !Service.canControlToken(tok)) return;
      }
      if (Service.clearDiceHand()) return;
      if (Service.state.role === 'gm' && !this.ctxTargetTokenId) {
        const isWallTool = Service.state.tool === 'wall';
        const hitWall = findWallNearPoint(
          Service.state.walls,
          this.ctxWorldPos.x,
          this.ctxWorldPos.y,
          isWallTool ? 18 : 20,
          isWallTool ? {} : { doorModes: ['normal', 'secret'] }
        );
        if (hitWall) {
          const selIds = Array.isArray(Service.state.selectedWallIds) ? Service.state.selectedWallIds : [];
          let targetWalls = [hitWall];
          if (isWallTool && selIds.length > 0 && selIds.includes(hitWall.id)) {
            const idSet = new Set(selIds);
            targetWalls = (Service.state.walls || []).filter((w) => w && idSet.has(w.id));
          } else if (isWallTool && Service.state.wallMode === 'select') {
            Service.setSelectedWallIds([hitWall.id]);
          }
          this.openWallContextMenu?.(e.clientX, e.clientY, targetWalls);
          return;
        }
        if (isWallTool) {
          const hitZone = findMapZoneAtPoint(
            Selector.getActiveMapZones(Service.state, { includeHidden: true }),
            this.ctxWorldPos.x,
            this.ctxWorldPos.y
          );
          if (hitZone && Service.state.stageSelectFilter !== 'tiles') {
            this.openMapZoneContextMenu?.(e.clientX, e.clientY, hitZone);
            return;
          }
          const hitTile = findMapTileAtPoint(
            Selector.getActiveMapTiles(Service.state, { includeHidden: true }),
            this.ctxWorldPos.x,
            this.ctxWorldPos.y
          );
          if (hitTile) {
            this.openMapTileContextMenu?.(e.clientX, e.clientY, hitTile);
            return;
          }
          if (hitZone) {
            this.openMapZoneContextMenu?.(e.clientX, e.clientY, hitZone);
            return;
          }
        }
      }
      if (!this.ctxTargetTokenId) {
        const isHost = Service.isHostNetwork?.() ?? false;
        const seatId = isHost ? '' : String(Service.state.activeInviteId || '').trim();
        const activeTemplates = Selector.getActiveMapZones(Service.state, { includeHidden: isHost }).filter(
          (z) => z && z.category === 'template' && canEditMapZone(z, { isHost, seatId })
        );
        const hitTpl = findMapZoneAtPoint(activeTemplates, this.ctxWorldPos.x, this.ctxWorldPos.y);
        if (hitTpl) {
          this.openMapZoneContextMenu?.(e.clientX, e.clientY, hitTpl);
          return;
        }
      }
      if (this.ctxTargetTokenId) {
        const selIds = Array.isArray(Service.state.selectedTokenIds) ? Service.state.selectedTokenIds : [];
        if (selIds.length > 1 && selIds.includes(this.ctxTargetTokenId)) {
          const grpTokens = Service.getSelectedControllableTokens(selIds);
          if (grpTokens.length > 1) {
            this.openMultiTokenContextMenu?.(e.clientX, e.clientY, grpTokens);
            return;
          }
        }
      }
      this.openContextMenu(e.clientX, e.clientY);
    });

    // Zoom con rueda del ratón (Shift + Rueda rota Cono/Línea en selección de área)
    this.els.stage.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (Selector.isNarrativeScene(Service.state)) {
          return;
        }
        if (Service.state.tool === 'areaSelect' && e.shiftKey && Service.state.areaSelectConfig) {
          const cfg = Service.state.areaSelectConfig;
          const step = (e.deltaY < 0 ? -1 : 1) * (Math.PI / 12);
          Service.updateAreaSelectConfig({ angle: (cfg.angle || 0) + step });
          return;
        }
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        if (typeof this.nudgeCameraZoom === 'function') {
          this.nudgeCameraZoom(factor, e.clientX, e.clientY);
        } else {
          Service.setZoom(Service.state.camera.zoom * factor, e.clientX, e.clientY);
        }
      },
      { passive: false }
    );

    // 2. Drag & Drop Global sobre el tablero (Cartuchos .portal, Imágenes WebP y Elementos del Compendio)
    window.addEventListener('dragstart', (e) => {
      this._isInternalDrag = true;
      const card = e.target?.closest?.('[data-drag-spec]');
      if (card && e.dataTransfer) {
        this._activeDragSpec = card.dataset.dragSpec;
        e.dataTransfer.setData('text/plain', card.dataset.dragSpec);
        e.dataTransfer.setData('application/x-portal-drag', card.dataset.dragSpec);
      }
    });

    window.addEventListener('dragend', () => {
      this._isInternalDrag = false;
      this._activeDragSpec = '';
      this.els.dropModuleOverlay?.classList.add('hidden');
    });

    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (this._isInternalDrag) {
        this.els.dropModuleOverlay?.classList.add('hidden');
        return;
      }
      if (this.els.tokenEditorModal?.classList.contains('is-open') || this.els.mapGridModal?.classList.contains('is-open')) return;
      const types = Array.from(e.dataTransfer?.types || []);
      if (types.includes('Files') && !types.includes('application/x-portal-drag')) {
        this.els.dropModuleOverlay.classList.remove('hidden');
      }
    });

    window.addEventListener('dragleave', (e) => {
      if (e.clientX === 0 && e.clientY === 0) {
        this.els.dropModuleOverlay.classList.add('hidden');
      }
    });

    window.addEventListener('drop', async (e) => {
      e.preventDefault();
      const wasInternal = Boolean(this._isInternalDrag);
      this._isInternalDrag = false;
      this._activeDragSpec = '';
      this.els.dropModuleOverlay.classList.add('hidden');
      if (this.els.tokenEditorModal?.classList.contains('is-open') || this.els.mapGridModal?.classList.contains('is-open')) return;

      // 1. Priorizar elementos arrastrados desde el Compendio o Pantalla del DJ (actor:, map:, item:)
      const dragSpec = e.dataTransfer
        ? (e.dataTransfer.getData('application/x-portal-drag') || e.dataTransfer.getData('text/plain') || '')
        : '';
      if (
        dragSpec.startsWith('actor:') ||
        dragSpec.startsWith('map:') ||
        dragSpec.startsWith('item:') ||
        dragSpec.startsWith('prop:') ||
        dragSpec.startsWith('journal:')
      ) {
        await this.executeCompendiumDrop(dragSpec, {
          clientX: e.clientX,
          clientY: e.clientY,
          target: e.target
        });
        return;
      }

      if (wasInternal) return;

      // 2. Archivos externos soltados desde el sistema operativo (.dd2vtt / .uvtt / .portal / .json / Imágenes de mapa)
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file && isUvttFileName(file.name)) {
        if (!Service.isHostNetwork?.()) {
          this.showActionToast('Solo el DJ puede importar mapas.');
          return;
        }
        try {
          const rawText = await file.text();
          const res = await Service.importUvttMap(rawText, file.name, { activate: true });
          if (res?.entry) {
            const wallTotal = (res.stats?.wallCount || 0) + (res.stats?.terrainCount || 0);
            this.showActionToast(
              `Mapa "${res.entry.name}" importado (${wallTotal} muros, ${res.stats?.doorCount || 0} puertas, ${res.stats?.lightCount || 0} luces).`
            );
          }
        } catch (err) {
          this.showActionToast(err.message || 'Error al importar mapa UVTT.');
        }
        return;
      }

      if (file && /\.(portal|zip|json)$/i.test(file.name)) {
        try {
          const buffer = await file.arrayBuffer();
          const parsed = await CartridgePacker.parseCartridgeBuffer(buffer);
          await Service.loadModulePackage(parsed);
          this.showActionToast(`Cartucho "${Service.state.room.moduleTitle}" desplegado.`);
        } catch (err) {
          this.showActionToast(err.message || 'Error al abrir cartucho.');
        }
        return;
      }

      if (file && file.type && file.type.startsWith('image/')) {
        try {
          if (Service.state.role === 'gm' && Service.state.tool === 'wall') {
            const webpUrl = await WebPConverter.fileToWebPDataUrl(file, 1024, 0.88);
            const worldPt = Selector.screenToWorld(Service.state, e.clientX, e.clientY);
            const cellSize = Service.state.grid?.cellSize || 80;
            const defaultSize = Math.round(cellSize * 2.5);
            Service.addMapTile({
              label: file.name.replace(/\.[^/.]+$/, '') || 'Prop',
              imageUrl: webpUrl,
              x: Math.round(worldPt.x),
              y: Math.round(worldPt.y),
              width: defaultSize,
              height: defaultSize,
              layer: 'under'
            });
            Service.setStageLayer('select');
            this.showActionToast('Tile colocado — arrastra handles para ajustar.');
          } else {
            const webpUrl = await WebPConverter.fileToWebPDataUrl(file, WebPConverter.MAP_MAX_DIM, WebPConverter.MAP_QUALITY);
            Service.loadExternalMapImage(webpUrl);
            await Service.registerAndActivateDirectMap(webpUrl, file.name);
            this.showActionToast(`Mapa "${file.name}" optimizado a WebP.`);
          }
        } catch (err) {
          this.showActionToast(err.message || 'Error al procesar imagen WebP.');
        }
        return;
      }
    });

    // Dropzone global en la Ficha Izquierda (enrutado automático al contenedor designado)
    const sheetDropEl = this.els.characterSheetDrawer || this.els.sheetInventoryDropzone;
    if (sheetDropEl) {
      sheetDropEl.addEventListener('dragover', (e) => {
        if (!String(this._activeDragSpec || '').startsWith('item:')) return;
        e.preventDefault();
        sheetDropEl.classList.add('sheet-drop-active');
      });
      sheetDropEl.addEventListener('dragleave', (e) => {
        if (e.relatedTarget && sheetDropEl.contains(e.relatedTarget)) return;
        sheetDropEl.classList.remove('sheet-drop-active');
      });
      sheetDropEl.addEventListener('drop', (e) => {
        const dragSpec = (e.dataTransfer ? e.dataTransfer.getData('text/plain') : '') || this._activeDragSpec || '';
        if (!String(dragSpec).startsWith('item:')) return;
        e.preventDefault();
        e.stopPropagation();
        sheetDropEl.classList.remove('sheet-drop-active');
        if (Service.state.selectedTokenId) {
          const key = dragSpec.replace('item:', '');
          const allItems = [...(Service.state.customItems || []), ...COMPENDIUM_ITEMS];
          const itemTpl = allItems.find((i) => i.key === key);
          if (itemTpl) {
            const targetTok = Selector.getSelectedToken(Service.state);
            const destId = this.getItemCategory(itemTpl.kind, targetTok);
            const destObj = Selector.getSystemItemTabs(Service.state, targetTok).find((x) => x.id === destId);
            this.activeSheetTab = destObj?.mode === 'container' ? (destObj.tabId || 'attrs') : destId;
            if (destObj?.mode === 'container') {
              this.collapsedSheetContainers?.delete(destId);
              const destBlk = Selector.getSystemSheetBlocks(Service.state, targetTok).find((b) => b.id === destId);
              if (destBlk?.bandId) this.collapsedSheetRows?.delete(destBlk.bandId);
              this._flashContainerId = destId;
            }
            const res = Service.equipItemToToken(Service.state.selectedTokenId, itemTpl);
            if (res) this.showActionToast(`${itemTpl.name} añadido a ${destObj?.label || res.token.name}.`);
          }
        }
      });
    }

    // 7. Menú Contextual de Iconos
    this.els.contextIconMenu.addEventListener('click', (e) => {
      const toolBtn = e.target.closest('[data-ctx-tool]');
      if (toolBtn) {
        const nextTool = toolBtn.dataset.ctxTool;
        Service.setTool(nextTool);
        this.hideContextMenu();
      }
    });

    // 11. Atajos de Teclado
    document.addEventListener('keyup', (e) => {
      if (e.key === 'Alt' && Service.state.tool === 'wall') {
        this.wallFreehand = false;
        this.renderVectorOverlay(Service.state);
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Alt' && Service.state.tool === 'wall') {
        this.wallFreehand = true;
        this.renderVectorOverlay(Service.state);
      }
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        if (this.handleEscapeKey?.()) e.preventDefault();
        return;
      }
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName) || activeEl.isContentEditable)
      ) {
        return;
      }
      if ((e.code === 'Space' || e.key === ' ') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (!this._getModalClosers?.().some(([isOpen]) => isOpen()) && !Service.chatOpen && !this.els.chatDrawer?.classList.contains('is-open')) {
          e.preventDefault();
          this.handleSpaceKey?.();
        }
        return;
      }
      if (Selector.isSpectator(Service.state)) return;
      const arrowDirs = {
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0]
      };
      const arrowDir = arrowDirs[e.key];
      if (arrowDir && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (
          this._getModalClosers?.().some(([isOpen]) => isOpen()) ||
          document.querySelector('.portal-select-popover.is-open') ||
          this.els.chatDrawer?.classList.contains('is-open') ||
          Selector.isNarrativeScene(Service.state) ||
          Service.state.tool === 'wall'
        ) {
          return;
        }
        if (Service.getSelectedControllableTokens().length === 0) return;
        e.preventDefault();
        const now = Date.now();
        if (e.repeat && now - (this._lastArrowMoveAt || 0) < 120) return;
        this._lastArrowMoveAt = now;
        const [dx, dy] = arrowDir;
        this.hideContextMenu?.();
        Service.nudgeSelectedTokens(dx, dy);
        return;
      }
      const isPlayer = Service.state.role === 'player';
      if (
        !isPlayer &&
        (e.key === 'Delete' || e.key === 'Backspace') &&
        Service.state.tool === 'wall' &&
        ((Array.isArray(Service.state.selectedWallIds) && Service.state.selectedWallIds.length > 0) ||
          (Array.isArray(Service.state.selectedMapLightIds) && Service.state.selectedMapLightIds.length > 0) ||
          (Array.isArray(Service.state.selectedMapZoneIds) && Service.state.selectedMapZoneIds.length > 0) ||
          (Array.isArray(Service.state.selectedMapTileIds) && Service.state.selectedMapTileIds.length > 0))
      ) {
        e.preventDefault();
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
        return;
      }
      if (!isPlayer && (e.ctrlKey || e.metaKey) && Service.state.tool === 'wall') {
        if (k === 'c') {
          const n = Service.copySelectedWalls();
          if (n > 0) {
            e.preventDefault();
            this.showActionToast(n > 1 ? `📋 ${n} muros copiados` : '📋 Muro copiado');
            return;
          }
        } else if (k === 'v') {
          const grid = normalizeGridConfig(Service.state.grid);
          const pt = resolveWallDrawPoint(this.hoverWorldPos.x, this.hoverWorldPos.y, {
            grid,
            walls: Service.state.walls,
            freehand: Boolean(e.altKey)
          });
          const pasted = Service.pasteWallsAt(pt.x, pt.y);
          if (pasted.length > 0) {
            e.preventDefault();
            this.showActionToast(pasted.length > 1 ? `📌 ${pasted.length} muros pegados` : '📌 Muro pegado');
            return;
          }
        }
      }
      if (!isPlayer && (e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        const ok = e.shiftKey ? Service.redo() : Service.undo();
        if (ok) this.showActionToast(e.shiftKey ? '↪️ Rehacer' : '↩️ Deshacer');
        return;
      }
      if (!isPlayer && (e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault();
        if (Service.redo()) this.showActionToast('↪️ Rehacer');
        return;
      }
      if (Service.state.tool === 'areaSelect' && Service.state.areaSelectConfig) {
        const cfg = Service.state.areaSelectConfig;
        if (k === 'q') {
          Service.updateAreaSelectConfig({ angle: (cfg.angle || 0) - Math.PI / 12 });
          return;
        }
        if (k === 'e') {
          Service.updateAreaSelectConfig({ angle: (cfg.angle || 0) + Math.PI / 12 });
          return;
        }
        if (k === 'r') {
          Service.updateAreaSelectConfig({ angle: (cfg.angle || 0) + Math.PI / 4 });
          return;
        }
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (k === 'v' || k === 'h') Service.setTool('select');
      else if (k === 'r') Service.setTool('ruler');
      else if (!isPlayer && k === 'p') Service.setTool('draw');
      else if (!isPlayer && k === 'w') Service.setTool('wall');
      else if (k === 'g') Service.setTool('ping');
      else if (k === 'c') {
        if (isPlayer) {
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
      } else if (!isPlayer && k === 'n') {
        Service.state.gmScreenOpen = !Service.state.gmScreenOpen;
        if (Service.state.gmScreenOpen) Service.state.sheetOpen = false;
        Service.notify({ skipVaultSave: true, skipPeerSync: true });
      } else if (k === 'j') {
        Service.toggleJournal();
      } else if (!isPlayer && k === 'b') {
        const nextOpen = !Service.state.drawerOpen;
        Service.state.drawerOpen = nextOpen;
        if (nextOpen) Service.state.journalOpen = false;
        Service.notify();
      } else if (k === 't') {
        const isOpen = Boolean(this.els.chatDrawer?.classList.contains('is-open'));
        if (!isOpen) Service.chatTarget = { channel: 'table' };
        this.setChatDrawerOpen?.(!isOpen);
      } else if (k === 'm') {
        if (Service.getVoiceSnapshot?.()?.joined) {
          Service.toggleVoiceMute();
          this.renderAudioControlUI?.();
        }
      }
    });
  }
};
