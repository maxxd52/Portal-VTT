import { COMPENDIUM_ACTORS, COMPENDIUM_ITEMS, COMPENDIUM_MAPS } from '../data/compendium.js?v=20261126a3';
import { CartridgePacker } from '../services/cartridgePacker.js?v=20261126a3';
import { TabletopAudio } from '../services/tabletopAudio.js?v=20261126a3';
import { WebPConverter } from '../utils/webpConverter.js?v=20261126a3';
import { normalizeGridConfig } from '../utils/gridGeometry.js?v=20261126a3';
import { metersToPixels, resolveAmbientShadowVector, resolveTokenLightMeters } from '../utils/lightingModel.js?v=20261126a3';
import { computeTokenRimSpec, shouldApplyRuntimeCoinRim } from '../utils/tokenComposer.js?v=20261126a3';
import { collectVisibleLightSources } from '../utils/tokenShadowModel.js?v=20261126a3';
import { resolveTokenDoubleClickAction } from '../utils/worldRedaction.js?v=20261126a3';
import {
  computeDoorResizePoint,
  computeDoorSlideOffset,
  findConnectedWallEndpoints,
  findMapLightsInRect,
  findWallEndpointNearPoint,
  findWallNearPoint,
  findWallsInRect,
  isWallDoor,
  resolveWallDrawPoint
} from '../utils/wallGeometry.js?v=20261126a3';
import {
  dedupePolygonDraftPoints,
  findMapZoneAtPoint,
  findMapZonesInRect,
  isZoneFxAnimated
} from '../utils/mapZoneModel.js?v=20261126a3';
import { findTokensInRect } from '../utils/contextMenuModel.js?v=20261126a3';
import { resolveDropAction } from '../utils/compendiumDragModel.js?v=20261126a3';
import {
  clampMeasureBadgePosition,
  createDragMeasureSession,
  updateDragMeasureSession
} from '../utils/dragMeasureModel.js?v=20261126a3';
import { Selector } from '../core/selector.js?v=20261126a3';
import { Service } from '../core/service.js?v=20261126a3';

/**
 * Board pointer interactions, global drag-and-drop, keyboard shortcuts, context menu & tokens layer.
 */
export const BoardViewMethods = {
  bindBoardEvents() {
    // 1. Interacciones de puntero en el escenario (Arrastre fichas, cámara, regla, dibujo, clic derecho)
    let activePointerMode = null; // 'token' | 'pan' | 'rightPan' | 'ruler' | 'areaSelect' | 'draw'
    let draggingTokenId = null;
    let dragPath = [];
    let dragLastCellKey = '';
    let dragPickupPlayed = false;
    let dragMeasureSession = null;
    let dragMeasureFadeTimer = null;
    let dragMeasureEl = null;

    const ensureDragMeasureEl = () => {
      if (!dragMeasureEl) {
        dragMeasureEl = document.createElement('div');
        dragMeasureEl.className = 'drag-measure-pill';
        dragMeasureEl.setAttribute('aria-hidden', 'true');
        document.body.appendChild(dragMeasureEl);
      }
      return dragMeasureEl;
    };

    const hideDragMeasureImmediately = () => {
      if (dragMeasureFadeTimer) {
        clearTimeout(dragMeasureFadeTimer);
        dragMeasureFadeTimer = null;
      }
      if (!dragMeasureEl) return;
      dragMeasureEl.classList.remove('is-visible', 'is-fading');
      dragMeasureEl.textContent = '';
    };

    const fadeOutDragMeasure = () => {
      if (!dragMeasureEl || !dragMeasureEl.classList.contains('is-visible')) return;
      if (dragMeasureFadeTimer) clearTimeout(dragMeasureFadeTimer);
      dragMeasureEl.classList.add('is-fading');
      dragMeasureFadeTimer = setTimeout(() => {
        dragMeasureFadeTimer = null;
        if (!dragMeasureEl) return;
        dragMeasureEl.classList.remove('is-visible', 'is-fading');
        dragMeasureEl.textContent = '';
      }, 450);
    };

    const syncDragMeasureBadge = (session, tokenId, fallbackClientX, fallbackClientY) => {
      if (!session || !session.visible || !session.label) {
        hideDragMeasureImmediately();
        return;
      }
      const el = ensureDragMeasureEl();
      if (dragMeasureFadeTimer) {
        clearTimeout(dragMeasureFadeTimer);
        dragMeasureFadeTimer = null;
      }
      el.classList.remove('is-fading');
      if (el.textContent !== session.label) el.textContent = session.label;
      el.classList.add('is-visible');

      const tokNode = this.els.tokensLayer?.querySelector(`[data-token-id="${tokenId}"]`);
      const tokRect = tokNode?.getBoundingClientRect?.();
      const anchorX = tokRect && tokRect.width > 0 ? tokRect.left + tokRect.width / 2 : fallbackClientX;
      const anchorY = tokRect && tokRect.height > 0 ? tokRect.top + tokRect.height / 2 : fallbackClientY;
      const tokenRadiusPx = tokRect && tokRect.width > 0 ? tokRect.width / 2 : 28;
      const badgeRect = el.getBoundingClientRect();
      const pos = clampMeasureBadgePosition({
        anchorX,
        anchorY,
        tokenRadiusPx,
        badgeWidth: badgeRect.width || 96,
        badgeHeight: badgeRect.height || 26,
        viewportWidth: window.innerWidth || 1280,
        viewportHeight: window.innerHeight || 720
      });
      el.style.transform = `translate3d(${pos.left}px, ${pos.top}px, 0)`;
    };
    let startClient = { x: 0, y: 0 };
    let startCam = { x: 0, y: 0 };
    let areaOrigin = { x: 0, y: 0 };
    let movedDistance = 0;
    let currentStroke = null;
    let wallSelectShift = false;
    let tokenSelectShift = false;
    let groupDragOrigins = null;
    let wallDragCtx = null;
    let zoneDragCtx = null;
    let doorStampCtx = null;
    let doorEditCtx = null;

    const refreshAreaPreview = (x1, y1, ang, cfg) => {
      const rPx = cfg.radiusPx || 160;
      Service.state.rulerShape = cfg.shape || 'circle';
      Service.state.ruler = {
        x1,
        y1,
        x2: x1 + Math.cos(ang) * rPx,
        y2: y1 + Math.sin(ang) * rPx
      };
      this.renderVectorOverlay(Service.state);
      const hitIds = new Set(
        Selector.getTokensInArea(Service.state, {
          shape: cfg.shape || 'circle',
          ...Service.state.ruler,
          radiusPx: rPx
        }).map((t) => t.id)
      );
      this.els.tokensLayer?.querySelectorAll('[data-token-id]').forEach((el) => {
        const hit = hitIds.has(el.dataset.tokenId);
        el.classList.toggle('is-area-hit', hit);
      });
    };

    this.els.stage.addEventListener('pointerdown', (e) => {
      this.hideContextMenu();
      this.stopCameraMotion?.();
      if (e.target.closest('.portal-panel')) return;

      if (Selector.isSpectator(Service.state)) {
        startClient = { x: e.clientX, y: e.clientY };
        startCam = { x: Service.state.camera.x, y: Service.state.camera.y };
        movedDistance = 0;
        activePointerMode = e.button === 2 ? 'rightPan' : 'pan';
        return;
      }

      // Si hay dados recogidos en mano, clic izquierdo sobre la mesa los lanza hacia ese punto
      if (e.button === 0 && Array.isArray(Service.state.dice.hand) && Service.state.dice.hand.length > 0) {
        Service.throwDiceHand(e.clientX, e.clientY);
        return;
      }

      if (Selector.isNarrativeScene(Service.state)) {
        if (e.button === 2) {
          movedDistance = 0;
          this.ctxTargetTokenId = null;
        }
        return;
      }

      startClient = { x: e.clientX, y: e.clientY };
      startCam = { x: Service.state.camera.x, y: Service.state.camera.y };
      movedDistance = 0;

      // Clic derecho -> soltar cadena de muros/zonas activa o preparar paneo / menú contextual
      if (e.button === 2) {
        if (Service.state.tool === 'wall' && Service.state.wallAnchor) {
          Service.state.wallAnchor = null;
          this._suppressNextContextMenu = true;
          Service.notify({ skipVaultSave: true, skipPeerSync: true });
          return;
        }
        if (Service.state.tool === 'wall' && Array.isArray(this.zonePolyDraft) && this.zonePolyDraft.length > 0) {
          this.zonePolyDraft = null;
          this._suppressNextContextMenu = true;
          this.renderVectorOverlay(Service.state);
          return;
        }
        activePointerMode = 'rightPan';
        if (e.target.closest('[data-map-note]')) return;
        const tokEl = e.target.closest('[data-token-id]');
        this.ctxTargetTokenId = tokEl ? tokEl.dataset.tokenId : null;
        this.ctxWorldPos = Selector.screenToWorld(Service.state, e.clientX, e.clientY);
        return;
      }

      // Botón central -> paneo
      if (e.button === 1) {
        activePointerMode = 'pan';
        return;
      }

      if (e.target.closest('[data-map-note]')) return;
      const tokEl = e.target.closest('[data-token-id]');
      const worldPt = Selector.screenToWorld(Service.state, e.clientX, e.clientY);
      const tool = Service.state.tool;

      // Clic sobre puerta interactiva abre/cierra el paso de luz
      if (tool !== 'wall' && tool !== 'ruler' && tool !== 'draw') {
        const nearDoor = Selector.findDoorNearPoint(Service.state, worldPt.x, worldPt.y, 20);
        if (nearDoor && !tokEl && this.isDoorVisibleOnBoard?.(nearDoor, Service.state)) {
          if (nearDoor.locked && Service.state.role !== 'gm') {
            this.showActionToast('🔒 Puerta bloqueada');
            return;
          }
          if (Service.state.role !== 'gm' && !Selector.canPlayerReachDoor(Service.state, nearDoor)) {
            this.showActionToast('🚪 Acércate para abrir esta puerta');
            return;
          }
          const updated = Service.toggleDoor(nearDoor.id);
          if (updated) this.showActionToast(updated.open ? '🚪 Puerta abierta' : '🚪 Puerta cerrada');
          return;
        }
      }

      if (tokEl && (tool === 'select' || tool === 'pan')) {
        const tokId = tokEl.dataset.tokenId;
        const tok = Service.state.tokens.find((t) => t.id === tokId);
        if (!tok) return;
        if (!Service.canControlToken(tok)) {
          this.showActionToast('Solo el DJ o su dueño puede mover esta ficha.');
          return;
        }
        const curSelIds = Array.isArray(Service.state.selectedTokenIds) ? Service.state.selectedTokenIds : [];
        if (e.shiftKey) {
          const nextIds = curSelIds.includes(tokId)
            ? curSelIds.filter((id) => id !== tokId)
            : [...(curSelIds.length > 0 ? curSelIds : (Service.state.selectedTokenId ? [Service.state.selectedTokenId] : [])), tokId];
          Service.setSelectedTokens(nextIds);
          return;
        }
        const isInGroup = curSelIds.length > 1 && curSelIds.includes(tokId);
        if (!isInGroup) {
          Service.selectToken(tokId, false);
        }
        Service.cancelTokenGlide?.(tok.id);
        Service.pushUndoSnapshot();
        activePointerMode = 'token';
        draggingTokenId = tokId;
        this.draggingTokenId = draggingTokenId;
        this._dragFrozenVisibleIds = new Set(Selector.getVisibleTokensForSeat(Service.state).map((t) => t.id));
        Service.activeDragTokenId = draggingTokenId;
        dragPath = [{ x: Math.round(tok.x), y: Math.round(tok.y) }];
        const initCs = Math.max(20, Number(Service.state.grid?.cellSize) || 80);
        dragLastCellKey = `${Math.floor(tok.x / initCs)},${Math.floor(tok.y / initCs)}`;
        dragPickupPlayed = false;
        hideDragMeasureImmediately();
        dragMeasureSession = createDragMeasureSession({
          x: tok.x,
          y: tok.y,
          grid: Service.state.grid,
          distanceUnit: Service.state.vision?.distanceUnit || 'm',
          tokenSize: tok.size || 1
        });
        if (isInGroup) {
          const grpTokens = Service.getSelectedControllableTokens(curSelIds);
          groupDragOrigins = grpTokens.length > 1
            ? grpTokens.map((t) => ({ id: t.id, dx: t.x - tok.x, dy: t.y - tok.y }))
            : null;
        } else {
          groupDragOrigins = null;
        }
        this.beginTokenDragPhysics?.(draggingTokenId, e.clientX, e.clientY);
        try {
          if (this.els.stage.isConnected) this.els.stage.setPointerCapture(e.pointerId);
        } catch (_) {}
        return;
      }

      if (tool === 'wall') {
        if (Service.state.stageLayer === 'lights') {
          const created = Service.addMapLight(worldPt.x, worldPt.y);
          if (created) {
            this.showActionToast('Luz colocada (apagada) — ajusta y enciéndela');
            requestAnimationFrame(() => this.openMapLightContextMenu(e.clientX, e.clientY, created));
          }
          return;
        }
        if (Service.state.stageLayer === 'zones') {
          const shape = Service.state.zoneDrawShape === 'poly' ? 'poly' : 'rect';
          if (shape === 'poly') {
            const draft = Array.isArray(this.zonePolyDraft) ? this.zonePolyDraft : [];
            if (draft.length >= 3 && Math.hypot(worldPt.x - draft[0].x, worldPt.y - draft[0].y) <= 16) {
              const pts = [...draft];
              this.zonePolyDraft = null;
              this.renderVectorOverlay(Service.state);
              const created = Service.addMapZone({ shape: 'poly', points: pts });
              if (created) {
                requestAnimationFrame(() => this.openMapZoneContextMenu?.(e.clientX, e.clientY, created));
              }
              return;
            }
            const last = draft[draft.length - 1];
            if (last && Math.hypot(worldPt.x - last.x, worldPt.y - last.y) <= 2) {
              return;
            }
            this.zonePolyDraft = [...draft, { x: Math.round(worldPt.x), y: Math.round(worldPt.y) }];
            this.renderVectorOverlay(Service.state);
            return;
          }
          activePointerMode = 'zoneRectDraw';
          movedDistance = 0;
          this.zoneRectDraft = { x1: worldPt.x, y1: worldPt.y, x2: worldPt.x, y2: worldPt.y };
          this.renderVectorOverlay(Service.state);
          try {
            if (this.els.stage.isConnected) this.els.stage.setPointerCapture(e.pointerId);
          } catch (_) {}
          return;
        }
        if (Service.state.wallMode === 'door') {
          const allDoors = (Service.state.walls || []).filter((w) => w && isWallDoor(w));
          const epHit = findWallEndpointNearPoint(allDoors, worldPt.x, worldPt.y, 14);
          if (epHit) {
            const linkedEndpoints = findConnectedWallEndpoints(Service.state.walls, epHit.x, epHit.y, {
              excludeWallId: epHit.wall.id,
              tol: 2
            });
            activePointerMode = 'doorResize';
            movedDistance = 0;
            doorEditCtx = {
              kind: 'resize',
              wallId: epHit.wall.id,
              endKey: epHit.endKey,
              origDoor: { ...epHit.wall },
              origWallsSnapshot: (Service.state.walls || []).filter(Boolean).map((w) => ({ ...w })),
              linkedEndpoints,
              pushedUndo: false,
              moved: false
            };
            this.doorEditPreview = { wallId: epHit.wall.id, mode: 'resize', endKey: epHit.endKey };
            this.renderVectorOverlay(Service.state);
            try {
              if (this.els.stage.isConnected) this.els.stage.setPointerCapture(e.pointerId);
            } catch (_) {}
            return;
          }
          const hitWall = findWallNearPoint(Service.state.walls, worldPt.x, worldPt.y, 20);
          if (!hitWall) return;
          if (isWallDoor(hitWall)) {
            const linkedStart = findConnectedWallEndpoints(Service.state.walls, hitWall.x1, hitWall.y1, {
              excludeWallId: hitWall.id,
              tol: 2
            });
            const linkedEnd = findConnectedWallEndpoints(Service.state.walls, hitWall.x2, hitWall.y2, {
              excludeWallId: hitWall.id,
              tol: 2
            });
            activePointerMode = 'doorSlide';
            movedDistance = 0;
            doorEditCtx = {
              kind: 'slide',
              wallId: hitWall.id,
              origDoor: { ...hitWall },
              origWallsSnapshot: (Service.state.walls || []).filter(Boolean).map((w) => ({ ...w })),
              anchorWorld: { x: worldPt.x, y: worldPt.y },
              linkedStart,
              linkedEnd,
              pushedUndo: false,
              moved: false
            };
            this.doorEditPreview = { wallId: hitWall.id, mode: 'slide' };
            this.renderVectorOverlay(Service.state);
            try {
              if (this.els.stage.isConnected) this.els.stage.setPointerCapture(e.pointerId);
            } catch (_) {}
            return;
          }
          activePointerMode = 'wallDoorStamp';
          movedDistance = 0;
          doorStampCtx = {
            wallId: hitWall.id,
            anchorWorld: { x: worldPt.x, y: worldPt.y },
            currentWorld: { x: worldPt.x, y: worldPt.y },
            dragged: false
          };
          this.doorStampPreview = doorStampCtx;
          this.renderVectorOverlay(Service.state);
          try {
            if (this.els.stage.isConnected) this.els.stage.setPointerCapture(e.pointerId);
          } catch (_) {}
          return;
        }
        if (Service.state.wallMode === 'select' || Service.state.stageLayer === 'select') {
          const filter = Service.state.stageSelectFilter || 'all';
          const curSelIds = Array.isArray(Service.state.selectedWallIds) ? [...Service.state.selectedWallIds] : [];
          const selWalls = (Service.state.walls || []).filter((w) => w && curSelIds.includes(w.id));
          if (filter !== 'lights' && !e.shiftKey && selWalls.length > 0) {
            const epHit = findWallEndpointNearPoint(selWalls, worldPt.x, worldPt.y, 14);
            if (epHit) {
              const linkedEndpoints = findConnectedWallEndpoints(Service.state.walls, epHit.x, epHit.y, {
                excludeWallId: epHit.wall.id,
                tol: 2
              });
              activePointerMode = 'wallVertex';
              movedDistance = 0;
              wallDragCtx = {
                wallId: epHit.wall.id,
                endKey: epHit.endKey,
                linkedEndpoints,
                pushedUndo: false,
                moved: false
              };
              try {
                if (this.els.stage.isConnected) this.els.stage.setPointerCapture(e.pointerId);
              } catch (_) {}
              return;
            }
          }
          const hitWall = filter !== 'lights' ? findWallNearPoint(Service.state.walls, worldPt.x, worldPt.y, 18) : null;
          if (hitWall) {
            if (e.shiftKey) {
              const idx = curSelIds.indexOf(hitWall.id);
              if (idx >= 0) curSelIds.splice(idx, 1);
              else curSelIds.push(hitWall.id);
              Service.setSelectedWallIds(curSelIds);
              return;
            }
            const nextSelIds = curSelIds.includes(hitWall.id) ? curSelIds : [hitWall.id];
            if (!curSelIds.includes(hitWall.id)) {
              Service.setSelectedWallIds(nextSelIds);
              if (Array.isArray(Service.state.selectedMapLightIds) && Service.state.selectedMapLightIds.length > 0) {
                Service.setSelectedMapLightIds([]);
              }
            }
            const dragSet = new Set(nextSelIds);
            const origWalls = (Service.state.walls || [])
              .filter((w) => w && dragSet.has(w.id))
              .map((w) => ({ id: w.id, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }));
            const selLightIds = filter === 'all' && Array.isArray(Service.state.selectedMapLightIds)
              ? Service.state.selectedMapLightIds
              : [];
            const lightDragSet = new Set(selLightIds);
            const origLights = (Service.state.mapLights || [])
              .filter((l) => l && lightDragSet.has(l.id))
              .map((l) => ({ id: l.id, x: Number(l.x) || 0, y: Number(l.y) || 0 }));
            activePointerMode = 'wallMove';
            movedDistance = 0;
            wallDragCtx = {
              startWorld: { x: worldPt.x, y: worldPt.y },
              origWalls,
              origLights,
              pushedUndo: false,
              moved: false
            };
            try {
              if (this.els.stage.isConnected) this.els.stage.setPointerCapture(e.pointerId);
            } catch (_) {}
            return;
          }
          const activeZones =
            filter === 'all' || filter === 'zones'
              ? Selector.getActiveMapZones(Service.state, { includeHidden: true })
              : [];
          const hitZone = findMapZoneAtPoint(activeZones, worldPt.x, worldPt.y);
          if (hitZone) {
            const curZoneIds = Array.isArray(Service.state.selectedMapZoneIds) ? [...Service.state.selectedMapZoneIds] : [];
            if (e.shiftKey) {
              const idx = curZoneIds.indexOf(hitZone.id);
              if (idx >= 0) curZoneIds.splice(idx, 1);
              else curZoneIds.push(hitZone.id);
              Service.setSelectedMapZoneIds(curZoneIds);
              return;
            }
            const nextZoneIds = curZoneIds.includes(hitZone.id) ? curZoneIds : [hitZone.id];
            if (!curZoneIds.includes(hitZone.id)) {
              Service.setSelectedMapZoneIds(nextZoneIds);
              if (curSelIds.length > 0) Service.setSelectedWallIds([]);
              if (Array.isArray(Service.state.selectedMapLightIds) && Service.state.selectedMapLightIds.length > 0) {
                Service.setSelectedMapLightIds([]);
              }
            }
            const zDragSet = new Set(nextZoneIds);
            const origZones = activeZones.filter((z) => zDragSet.has(z.id)).map((z) => JSON.parse(JSON.stringify(z)));
            activePointerMode = 'zoneMove';
            movedDistance = 0;
            zoneDragCtx = {
              startWorld: { x: worldPt.x, y: worldPt.y },
              origZones,
              pushedUndo: false,
              moved: false
            };
            try {
              if (this.els.stage.isConnected) this.els.stage.setPointerCapture(e.pointerId);
            } catch (_) {}
            return;
          }
          activePointerMode = 'wallSelect';
          wallSelectShift = Boolean(e.shiftKey);
          movedDistance = 0;
          Service.state.wallSelectBox = { x1: worldPt.x, y1: worldPt.y, x2: worldPt.x, y2: worldPt.y };
          this.renderVectorOverlay(Service.state);
          try {
            if (this.els.stage.isConnected) this.els.stage.setPointerCapture(e.pointerId);
          } catch (_) {}
          return;
        }
        this.wallFreehand = Boolean(e.altKey);
        const pt = resolveWallDrawPoint(worldPt.x, worldPt.y, {
          grid: Service.state.grid,
          walls: Service.state.walls,
          freehand: this.wallFreehand
        });
        if (!Service.state.wallAnchor) {
          Service.state.wallAnchor = { x: pt.x, y: pt.y };
          Service.notify({ skipVaultSave: true, skipPeerSync: true });
        } else {
          const anchor = Service.state.wallAnchor;
          Service.addWallSegment(anchor.x, anchor.y, pt.x, pt.y, null, 'none');
          // Continue polyline chain unless closing onto an existing vertex
          Service.state.wallAnchor = pt.snappedTo !== 'vertex' ? { x: pt.x, y: pt.y } : null;
          Service.notify({ skipVaultSave: true, skipPeerSync: true });
        }
        return;
      }

      if (tool === 'areaSelect' && Service.state.areaSelectConfig) {
        const cfg = Service.state.areaSelectConfig;
        if (cfg.shape === 'targets') {
          let hitId = e.target.closest('[data-token-id]')?.dataset?.tokenId || null;
          if (!hitId) {
            const cs = Number(Service.state.grid?.cellSize) || 80;
            const hit = [...(Service.state.tokens || [])].reverse().find((tok) => {
              if (tok.hidden && Service.state.role !== 'gm') return false;
              const radius = (cs * (tok.size || 1) * 0.84) / 2;
              return Math.hypot(worldPt.x - tok.x, worldPt.y - tok.y) <= radius;
            });
            if (hit) hitId = hit.id;
          }
          if (hitId) Service.toggleTargetPick(hitId);
          return;
        }
        activePointerMode = 'areaSelect';
        movedDistance = 0;
        areaOrigin = { x: worldPt.x, y: worldPt.y };
        refreshAreaPreview(worldPt.x, worldPt.y, cfg.angle || 0, cfg);
        return;
      }

      if (tool === 'ruler') {
        activePointerMode = 'ruler';
        Service.state.ruler = { x1: worldPt.x, y1: worldPt.y, x2: worldPt.x, y2: worldPt.y };
        Service.notify();
        return;
      }

      if (tool === 'draw') {
        Service.pushUndoSnapshot();
        activePointerMode = 'draw';
        currentStroke = { color: Service.state.drawColor, points: [worldPt] };
        Service.state.strokes.push(currentStroke);
        Service.notify({ redrawDraw: true, skipVaultSave: true });
        return;
      }

      if (tool === 'ping') {
        Service.triggerPing(worldPt.x, worldPt.y);
        return;
      }

      // Clic izquierdo en vacío: marquesina de selección de fichas (ratón/pluma); paneo táctil o espectador
      if (tool === 'select' && e.pointerType !== 'touch' && !Selector.isSpectator(Service.state)) {
        activePointerMode = 'tokenSelect';
        tokenSelectShift = Boolean(e.shiftKey);
        movedDistance = 0;
        Service.state.tokenSelectBox = { x1: worldPt.x, y1: worldPt.y, x2: worldPt.x, y2: worldPt.y };
        this.renderVectorOverlay(Service.state);
        try {
          if (this.els.stage.isConnected) this.els.stage.setPointerCapture(e.pointerId);
        } catch (_) {}
        return;
      }

      // Clic en vacío (táctil / espectador / pan) -> mover cámara
      activePointerMode = 'pan';
    });

    window.addEventListener('pointermove', (e) => {
      const worldPt = Selector.screenToWorld(Service.state, e.clientX, e.clientY);
      this.hoverWorldPos = worldPt;

      if (Service.state.tool === 'wall') {
        this.wallFreehand = Boolean(e.altKey);
        this.renderVectorOverlay(Service.state);
      }

      if (!activePointerMode && Service.state.tool === 'areaSelect' && Service.state.areaSelectConfig) {
        const cfg = Service.state.areaSelectConfig;
        if (cfg.shape !== 'targets') {
          refreshAreaPreview(worldPt.x, worldPt.y, cfg.angle || 0, cfg);
        }
        return;
      }

      if (!activePointerMode) return;
      const dx = e.clientX - startClient.x;
      const dy = e.clientY - startClient.y;
      movedDistance = Math.hypot(dx, dy);

      if (activePointerMode === 'pan' || (activePointerMode === 'rightPan' && movedDistance > 6)) {
        Service.state.camera.x = startCam.x + dx;
        Service.state.camera.y = startCam.y + dy;
        this.recordCameraPanSample?.(e.clientX, e.clientY);
        Service.notify({ cameraOnly: true, skipVaultSave: true });
        return;
      }

      if (activePointerMode === 'token' && draggingTokenId) {
        this.updateTokenDragPhysics?.(draggingTokenId, e.clientX, e.clientY);
        if (groupDragOrigins && groupDragOrigins.length > 1) {
          Service.moveTokensGroup(
            groupDragOrigins.map((o) => ({ id: o.id, x: worldPt.x + o.dx, y: worldPt.y + o.dy })),
            false
          );
        } else {
          Service.moveToken(draggingTokenId, worldPt.x, worldPt.y, false);
        }
        const movedTok = Service.state.tokens.find((t) => t.id === draggingTokenId);
        if (movedTok) {
          const hitZone = findMapZoneAtPoint(
            Selector.getActiveMapZones(Service.state, { includeHidden: Service.state.role === 'gm' }),
            movedTok.x,
            movedTok.y
          );
          const nextHoverZoneId = hitZone && !isZoneFxAnimated(hitZone.fx) ? hitZone.id : null;
          if ((this.hoveredMapZoneId || null) !== nextHoverZoneId) {
            this.hoveredMapZoneId = nextHoverZoneId;
            this.drawZoneCanvas?.(Service.state);
          }
          if (!dragPickupPlayed && movedDistance >= 4) {
            dragPickupPlayed = true;
            TabletopAudio.playTokenPickup(movedTok.size || 1);
          }
          const cellSize = Math.max(20, Number(Service.state.grid?.cellSize) || 80);
          const cellKey = `${Math.floor(movedTok.x / cellSize)},${Math.floor(movedTok.y / cellSize)}`;
          if (dragPickupPlayed && cellKey !== dragLastCellKey) {
            dragLastCellKey = cellKey;
            TabletopAudio.playTokenSlideTick(movedTok.size || 1);
          }
          const minStep = Math.max(28, cellSize * 0.45);
          const lastPt = dragPath[dragPath.length - 1];
          if (!lastPt || Math.hypot(movedTok.x - lastPt.x, movedTok.y - lastPt.y) >= minStep) {
            dragPath.push({ x: Math.round(movedTok.x), y: Math.round(movedTok.y) });
          }
          if (dragMeasureSession) {
            updateDragMeasureSession(dragMeasureSession, movedTok.x, movedTok.y);
            syncDragMeasureBadge(dragMeasureSession, draggingTokenId, e.clientX, e.clientY);
          }
        }
      } else if (activePointerMode === 'areaSelect' && Service.state.areaSelectConfig) {
        const cfg = Service.state.areaSelectConfig;
        const canAim = cfg.shape === 'cone' || cfg.shape === 'line';
        if (canAim && movedDistance > 10) {
          const ang = Math.atan2(worldPt.y - areaOrigin.y, worldPt.x - areaOrigin.x);
          cfg.angle = ang;
          refreshAreaPreview(areaOrigin.x, areaOrigin.y, ang, cfg);
        } else {
          refreshAreaPreview(worldPt.x, worldPt.y, cfg.angle || 0, cfg);
        }
      } else if (activePointerMode === 'ruler' && Service.state.ruler) {
        Service.state.ruler.x2 = worldPt.x;
        Service.state.ruler.y2 = worldPt.y;
        Service.notify({ skipVaultSave: true });
      } else if (activePointerMode === 'tokenSelect' && Service.state.tokenSelectBox) {
        Service.state.tokenSelectBox.x2 = worldPt.x;
        Service.state.tokenSelectBox.y2 = worldPt.y;
        this.renderVectorOverlay(Service.state);
      } else if (activePointerMode === 'wallVertex' && wallDragCtx) {
        if (movedDistance >= 3) {
          if (!wallDragCtx.pushedUndo) {
            Service.pushUndoSnapshot();
            wallDragCtx.pushedUndo = true;
          }
          wallDragCtx.moved = true;
          const grid = normalizeGridConfig(Service.state.grid);
          const otherWalls = (Service.state.walls || []).filter((w) => w && w.id !== wallDragCtx.wallId);
          const pt = resolveWallDrawPoint(worldPt.x, worldPt.y, {
            grid,
            walls: otherWalls,
            freehand: Boolean(e.altKey)
          });
          Service.moveWallEndpoint(wallDragCtx.wallId, wallDragCtx.endKey, pt.x, pt.y, {
            commit: false,
            linkedEndpoints: wallDragCtx.linkedEndpoints
          });
          this.scheduleFogRedraw(Service.state);
          this.renderVectorOverlay(Service.state);
        }
      } else if (activePointerMode === 'doorResize' && doorEditCtx) {
        if (movedDistance >= 3) {
          if (!doorEditCtx.pushedUndo) {
            Service.pushUndoSnapshot();
            doorEditCtx.pushedUndo = true;
          }
          doorEditCtx.moved = true;
          const grid = normalizeGridConfig(Service.state.grid);
          const pt = computeDoorResizePoint(
            doorEditCtx.origDoor,
            doorEditCtx.endKey,
            doorEditCtx.linkedEndpoints,
            doorEditCtx.origWallsSnapshot,
            worldPt.x,
            worldPt.y,
            {
              cellSize: grid.cellSize,
              snap: grid.snap && grid.type !== 'none',
              freehand: Boolean(e.altKey)
            }
          );
          if (pt) {
            Service.moveWallEndpoint(doorEditCtx.wallId, doorEditCtx.endKey, pt.x, pt.y, {
              commit: false,
              linkedEndpoints: doorEditCtx.linkedEndpoints
            });
            this.scheduleFogRedraw(Service.state);
            this.renderVectorOverlay(Service.state);
          }
        }
      } else if (activePointerMode === 'doorSlide' && doorEditCtx) {
        if (movedDistance >= 3) {
          if (!doorEditCtx.pushedUndo) {
            Service.pushUndoSnapshot();
            doorEditCtx.pushedUndo = true;
          }
          doorEditCtx.moved = true;
          const grid = normalizeGridConfig(Service.state.grid);
          const { dx: sdx, dy: sdy } = computeDoorSlideOffset(
            doorEditCtx.origDoor,
            doorEditCtx.linkedStart,
            doorEditCtx.linkedEnd,
            doorEditCtx.origWallsSnapshot,
            doorEditCtx.anchorWorld,
            worldPt,
            {
              cellSize: grid.cellSize,
              snap: grid.snap && grid.type !== 'none',
              freehand: Boolean(e.altKey)
            }
          );
          const nx1 = Math.max(0, Math.min(2400, Math.round(doorEditCtx.origDoor.x1 + sdx)));
          const ny1 = Math.max(0, Math.min(1600, Math.round(doorEditCtx.origDoor.y1 + sdy)));
          const nx2 = Math.max(0, Math.min(2400, Math.round(doorEditCtx.origDoor.x2 + sdx)));
          const ny2 = Math.max(0, Math.min(1600, Math.round(doorEditCtx.origDoor.y2 + sdy)));
          const byId = new Map((Service.state.walls || []).filter(Boolean).map((w) => [w.id, w]));
          const liveDoor = byId.get(doorEditCtx.wallId);
          if (liveDoor) {
            liveDoor.x1 = nx1;
            liveDoor.y1 = ny1;
            liveDoor.x2 = nx2;
            liveDoor.y2 = ny2;
          }
          for (const link of doorEditCtx.linkedStart || []) {
            const lw = byId.get(link.wallId);
            if (!lw) continue;
            if (link.endKey === 'start') { lw.x1 = nx1; lw.y1 = ny1; }
            else { lw.x2 = nx1; lw.y2 = ny1; }
          }
          for (const link of doorEditCtx.linkedEnd || []) {
            const lw = byId.get(link.wallId);
            if (!lw) continue;
            if (link.endKey === 'start') { lw.x1 = nx2; lw.y1 = ny2; }
            else { lw.x2 = nx2; lw.y2 = ny2; }
          }
          this.scheduleFogRedraw(Service.state);
          this.renderVectorOverlay(Service.state);
        }
      } else if (activePointerMode === 'wallDoorStamp' && doorStampCtx) {
        doorStampCtx.currentWorld = { x: worldPt.x, y: worldPt.y };
        doorStampCtx.dragged = movedDistance >= 8;
        this.doorStampPreview = doorStampCtx;
        this.renderVectorOverlay(Service.state);
      } else if (activePointerMode === 'wallMove' && wallDragCtx) {
        if (movedDistance >= 3) {
          if (!wallDragCtx.pushedUndo) {
            Service.pushUndoSnapshot();
            wallDragCtx.pushedUndo = true;
          }
          wallDragCtx.moved = true;
          const grid = normalizeGridConfig(Service.state.grid);
          let ddx = worldPt.x - wallDragCtx.startWorld.x;
          let ddy = worldPt.y - wallDragCtx.startWorld.y;
          if (!e.altKey && grid.snap && grid.type !== 'none') {
            const step = Math.max(8, grid.cellSize / 2);
            ddx = Math.round(ddx / step) * step;
            ddy = Math.round(ddy / step) * step;
          } else {
            ddx = Math.round(ddx);
            ddy = Math.round(ddy);
          }
          const byId = new Map((Service.state.walls || []).filter(Boolean).map((w) => [w.id, w]));
          for (const orig of wallDragCtx.origWalls) {
            const live = byId.get(orig.id);
            if (!live) continue;
            live.x1 = Math.max(0, Math.min(2400, Math.round(orig.x1 + ddx)));
            live.y1 = Math.max(0, Math.min(1600, Math.round(orig.y1 + ddy)));
            live.x2 = Math.max(0, Math.min(2400, Math.round(orig.x2 + ddx)));
            live.y2 = Math.max(0, Math.min(1600, Math.round(orig.y2 + ddy)));
          }
          if (Array.isArray(wallDragCtx.origLights) && wallDragCtx.origLights.length > 0) {
            const lightById = new Map((Service.state.mapLights || []).filter(Boolean).map((l) => [l.id, l]));
            for (const origL of wallDragCtx.origLights) {
              const liveL = lightById.get(origL.id);
              if (!liveL) continue;
              liveL.x = Math.max(0, Math.min(2400, Math.round(origL.x + ddx)));
              liveL.y = Math.max(0, Math.min(1600, Math.round(origL.y + ddy)));
            }
            this.renderMapLights(Service.state);
          }
          this.scheduleFogRedraw(Service.state);
          this.renderVectorOverlay(Service.state);
        }
      } else if (activePointerMode === 'zoneRectDraw' && this.zoneRectDraft) {
        this.zoneRectDraft.x2 = worldPt.x;
        this.zoneRectDraft.y2 = worldPt.y;
        this.renderVectorOverlay(Service.state);
      } else if (activePointerMode === 'zoneMove' && zoneDragCtx) {
        if (movedDistance >= 3) {
          if (!zoneDragCtx.pushedUndo) {
            Service.pushUndoSnapshot();
            zoneDragCtx.pushedUndo = true;
          }
          zoneDragCtx.moved = true;
          const ddx = Math.round(worldPt.x - zoneDragCtx.startWorld.x);
          const ddy = Math.round(worldPt.y - zoneDragCtx.startWorld.y);
          Service.translateMapZonesBatch(zoneDragCtx.origZones, ddx, ddy);
          this.drawZoneCanvas(Service.state, { force: true });
        }
      } else if (activePointerMode === 'wallSelect' && Service.state.wallSelectBox) {
        Service.state.wallSelectBox.x2 = worldPt.x;
        Service.state.wallSelectBox.y2 = worldPt.y;
        this.renderVectorOverlay(Service.state);
      } else if (activePointerMode === 'draw' && currentStroke) {
        currentStroke.points.push(worldPt);
        Service.notify({ redrawDraw: true, skipVaultSave: true });
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (!activePointerMode) return;
      try {
        if (this.els.stage.hasPointerCapture && this.els.stage.hasPointerCapture(e.pointerId)) {
          this.els.stage.releasePointerCapture(e.pointerId);
        }
      } catch (_) {}

      if (activePointerMode === 'token' && draggingTokenId) {
        const droppedId = draggingTokenId;
        const droppedTok = Service.state.tokens.find((t) => t.id === droppedId);
        const worldPt = Selector.screenToWorld(Service.state, e.clientX, e.clientY);
        const wasDragged = movedDistance >= 4;
        this.draggingTokenId = null;
        this._dragFrozenVisibleIds = null;
        if (this.hoveredMapZoneId) {
          this.hoveredMapZoneId = null;
          this.drawZoneCanvas?.(Service.state);
        }
        Service.activeDragTokenId = null;
        if (groupDragOrigins && groupDragOrigins.length > 1) {
          Service.moveTokensGroup(
            groupDragOrigins.map((o) => ({
              id: o.id,
              x: worldPt.x + o.dx,
              y: worldPt.y + o.dy,
              rawPath: o.id === droppedId ? dragPath : null
            })),
            true
          );
          groupDragOrigins = null;
        } else {
          Service.moveToken(droppedId, worldPt.x, worldPt.y, true, dragPath);
        }
        const finalTok = Service.state.tokens.find((t) => t.id === droppedId);
        if (wasDragged && dragMeasureSession && finalTok) {
          updateDragMeasureSession(dragMeasureSession, finalTok.x, finalTok.y);
          syncDragMeasureBadge(dragMeasureSession, droppedId, e.clientX, e.clientY);
        }
        if (wasDragged && dragMeasureSession?.visible) {
          fadeOutDragMeasure();
        } else {
          hideDragMeasureImmediately();
        }
        dragMeasureSession = null;
        this.finishTokenDragPhysics?.(droppedId, wasDragged ? (droppedTok?.size || 1) : 1, {
          wasDragged
        });
        if (wasDragged) {
          TabletopAudio.playTokenDrop(droppedTok?.size || 1);
        }
        this.drawFogCanvas(Service.state);
      } else if (activePointerMode === 'tokenSelect' && Service.state.tokenSelectBox) {
        const box = Service.state.tokenSelectBox;
        Service.state.tokenSelectBox = null;
        this.renderVectorOverlay(Service.state);
        if (movedDistance < 6) {
          if (!tokenSelectShift) Service.setSelectedTokens([]);
        } else {
          const cs = Math.max(20, Number(Service.state.grid?.cellSize) || 80);
          const hits = findTokensInRect(Service.state.tokens, box, {
            cellSize: cs,
            canSelect: (t) => Service.state.role === 'gm' || (!t.hidden && Service.canControlToken(t))
          });
          const hitIds = hits.map((t) => t.id);
          if (tokenSelectShift) {
            const cur = Array.isArray(Service.state.selectedTokenIds) ? Service.state.selectedTokenIds : [];
            Service.setSelectedTokens([...cur, ...hitIds]);
          } else {
            Service.setSelectedTokens(hitIds);
          }
          if (hitIds.length > 1) {
            this.showActionToast(`${hitIds.length} fichas seleccionadas`);
          }
        }
      } else if (activePointerMode === 'pan' || (activePointerMode === 'rightPan' && movedDistance > 6)) {
        this.releaseCameraPanInertia?.();
      } else if (activePointerMode === 'doorResize' || activePointerMode === 'doorSlide') {
        if (doorEditCtx?.moved) {
          Service.recordEvent('PUERTA', activePointerMode === 'doorResize' ? 'Puerta redimensionada' : 'Puerta desplazada');
          Service.notify({ redrawFog: true });
        }
        doorEditCtx = null;
        this.doorEditPreview = null;
        this.renderVectorOverlay(Service.state);
      } else if (activePointerMode === 'wallDoorStamp' && doorStampCtx) {
        const doorMode = Service.state.wallDoorStampMode === 'secret' ? 'secret' : 'normal';
        const res = Service.insertDoorOnWall(
          doorStampCtx.wallId,
          doorStampCtx.anchorWorld,
          doorStampCtx.dragged ? doorStampCtx.currentWorld : null,
          { doorMode, freehand: Boolean(e.altKey) }
        );
        if (res?.door) {
          this.showActionToast(doorMode === 'secret' ? '✨ Puerta secreta añadida' : '🚪 Puerta añadida');
          requestAnimationFrame(() => this.openWallContextMenu?.(e.clientX, e.clientY, [res.door]));
        }
        doorStampCtx = null;
        this.doorStampPreview = null;
        this.renderVectorOverlay(Service.state);
      } else if (activePointerMode === 'wallVertex' || activePointerMode === 'wallMove') {
        if (wallDragCtx?.moved) {
          const label =
            activePointerMode === 'wallVertex'
              ? 'Vértice ajustado'
              : wallDragCtx.origWalls?.length > 1
                ? `${wallDragCtx.origWalls.length} muros movidos`
                : 'Muro movido';
          Service.recordEvent('MURO', label);
          Service.notify({ redrawFog: true });
        }
        wallDragCtx = null;
      } else if (activePointerMode === 'zoneRectDraw' && this.zoneRectDraft) {
        const draft = this.zoneRectDraft;
        this.zoneRectDraft = null;
        this.renderVectorOverlay(Service.state);
        const rw = Math.abs(draft.x2 - draft.x1);
        const rh = Math.abs(draft.y2 - draft.y1);
        if (rw >= 24 && rh >= 24) {
          const created = Service.addMapZone({
            shape: 'rect',
            x: Math.min(draft.x1, draft.x2),
            y: Math.min(draft.y1, draft.y2),
            w: rw,
            h: rh
          });
          if (created) {
            requestAnimationFrame(() => this.openMapZoneContextMenu?.(e.clientX, e.clientY, created));
          }
        } else {
          const worldPt = Selector.screenToWorld(Service.state, e.clientX, e.clientY);
          const hit = findMapZoneAtPoint(Selector.getActiveMapZones(Service.state, { includeHidden: true }), worldPt.x, worldPt.y);
          if (hit) this.openMapZoneContextMenu?.(e.clientX, e.clientY, hit);
        }
      } else if (activePointerMode === 'zoneMove') {
        if (zoneDragCtx?.moved) {
          Service.syncWorldToPeers();
          Service.notify({ redrawZones: true });
        }
        zoneDragCtx = null;
      } else if (activePointerMode === 'wallSelect' && Service.state.wallSelectBox) {
        const box = Service.state.wallSelectBox;
        Service.state.wallSelectBox = null;
        this.renderVectorOverlay(Service.state);
        if (movedDistance < 6) {
          if (!wallSelectShift) {
            Service.setSelectedWallIds([]);
            Service.setSelectedMapLightIds([]);
            Service.setSelectedMapZoneIds([]);
          }
        } else {
          const filter = Service.state.stageSelectFilter || 'all';
          const hitWallIds = filter === 'all' || filter === 'walls' ? findWallsInRect(Service.state.walls, box).map((w) => w.id) : [];
          const activeLights = Selector.getActiveMapLights(Service.state, { includeDisabled: true });
          const hitLightIds = filter === 'all' || filter === 'lights' ? findMapLightsInRect(activeLights, box).map((l) => l.id) : [];
          const activeZones = Selector.getActiveMapZones(Service.state, { includeHidden: true });
          const hitZoneIds = filter === 'all' || filter === 'zones' ? findMapZonesInRect(activeZones, box).map((z) => z.id) : [];
          if (wallSelectShift) {
            const curW = Array.isArray(Service.state.selectedWallIds) ? Service.state.selectedWallIds : [];
            const curL = Array.isArray(Service.state.selectedMapLightIds) ? Service.state.selectedMapLightIds : [];
            const curZ = Array.isArray(Service.state.selectedMapZoneIds) ? Service.state.selectedMapZoneIds : [];
            Service.setSelectedWallIds([...curW, ...hitWallIds]);
            Service.setSelectedMapLightIds([...curL, ...hitLightIds]);
            Service.setSelectedMapZoneIds([...curZ, ...hitZoneIds]);
          } else {
            Service.setSelectedWallIds(hitWallIds);
            Service.setSelectedMapLightIds(hitLightIds);
            Service.setSelectedMapZoneIds(hitZoneIds);
          }
        }
      } else if (activePointerMode === 'areaSelect' && Service.state.ruler && Service.state.areaSelectConfig) {
        const cfg = Service.state.areaSelectConfig;
        Service.confirmAreaSelection({
          shape: cfg.shape || 'circle',
          ...Service.state.ruler,
          radiusPx: cfg.radiusPx || 160
        });
      } else if (activePointerMode === 'ruler') {
        Service.state.ruler = null;
        Service.notify({ skipVaultSave: true });
      } else if (activePointerMode === 'draw') {
        Service.recordEvent('TRAZO', 'Marcador táctico');
        Service.notify({ redrawDraw: true });
      }

      activePointerMode = null;
      draggingTokenId = null;
      groupDragOrigins = null;
      dragPath = [];
      currentStroke = null;
    });

    const cancelTransientDrag = () => {
      if (Service.state.tokenSelectBox || Service.state.wallSelectBox) {
        Service.state.tokenSelectBox = null;
        Service.state.wallSelectBox = null;
        this.renderVectorOverlay(Service.state);
      }
      const hadMovedZone = Boolean(zoneDragCtx?.moved);
      const hadZoneDraft = Boolean(this.zoneRectDraft);
      const hadHoveredZone = Boolean(this.hoveredMapZoneId);
      activePointerMode = null;
      draggingTokenId = null;
      groupDragOrigins = null;
      wallDragCtx = null;
      zoneDragCtx = null;
      this.zoneRectDraft = null;
      doorStampCtx = null;
      doorEditCtx = null;
      this.doorStampPreview = null;
      this.doorEditPreview = null;
      dragPath = [];
      dragMeasureSession = null;
      hideDragMeasureImmediately();
      currentStroke = null;
      this.draggingTokenId = null;
      this.hoveredMapZoneId = null;
      this._dragFrozenVisibleIds = null;
      Service.activeDragTokenId = null;
      if (hadZoneDraft) {
        this.renderVectorOverlay(Service.state);
      }
      if (hadMovedZone) {
        Service.syncWorldToPeers();
        Service.notify({ redrawZones: true });
      } else if (hadHoveredZone) {
        this.drawZoneCanvas?.(Service.state);
      }
    };
    window.addEventListener('pointercancel', cancelTransientDrag);
    window.addEventListener('blur', cancelTransientDrag);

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
      if (movedDistance > 6) return;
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
          if (hitZone) {
            this.openMapZoneContextMenu?.(e.clientX, e.clientY, hitZone);
            return;
          }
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
      if (dragSpec.startsWith('actor:') || dragSpec.startsWith('map:') || dragSpec.startsWith('item:')) {
        const target = e.target;
        const inTokenDrawer = Boolean(target?.closest?.('#tokenDrawer'));
        const inUiChrome = Boolean(
          target?.closest?.('#tokenDrawer, #characterSheetDrawer, #gmScreenDrawer, #journalDrawer, header, .portal-modal, .portal-context-menu')
        );
        const inStage = Boolean(target?.closest?.('#vttStage')) && !inUiChrome;
        const tokEl = target?.closest?.('[data-token-id]');
        const resolved = resolveDropAction({
          dragSpec,
          inStage,
          inTokenDrawer,
          tokenId: tokEl?.dataset?.tokenId || '',
          inCharacterSheet: Boolean(target?.closest?.('#characterSheetDrawer')),
          inMapNote: Boolean(target?.closest?.('[data-map-note]'))
        });

        if (resolved.action === 'activate_map') {
          const allMaps = [...(Service.state.customMaps || []), ...COMPENDIUM_MAPS];
          const mapTpl = allMaps.find((m) => m.key === resolved.key);
          await Service.activateMapTemplate(mapTpl || { key: resolved.key });
          this.showActionToast('Escenario cambiado.');
        } else if (resolved.action === 'spawn_actor') {
          const worldPt = Selector.screenToWorld(Service.state, e.clientX, e.clientY);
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
          const allItems = [...(Service.state.customItems || []), ...COMPENDIUM_ITEMS];
          const itemTpl = allItems.find((i) => i.key === resolved.key);
          if (itemTpl && targetId) {
            this.activeSheetTab = this.getItemCategory(itemTpl.kind);
            const res = Service.equipItemToToken(targetId, itemTpl);
            if (res) this.showActionToast(`${itemTpl.name} equipado en ${res.token.name}.`);
          }
        }
        return;
      }

      if (wasInternal) return;

      // 2. Archivos externos soltados desde el sistema operativo (.portal / .json / Imágenes de mapa)
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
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
          const webpUrl = await WebPConverter.fileToWebPDataUrl(file, WebPConverter.MAP_MAX_DIM, WebPConverter.MAP_QUALITY);
          Service.loadExternalMapImage(webpUrl);
          await Service.registerAndActivateDirectMap(webpUrl, file.name);
          this.showActionToast(`Mapa "${file.name}" optimizado a WebP.`);
        } catch (err) {
          this.showActionToast(err.message || 'Error al procesar imagen WebP.');
        }
        return;
      }
    });

    // Dropzone directa en la Ficha Izquierda
    this.els.sheetInventoryDropzone.addEventListener('dragover', (e) => {
      if (!String(this._activeDragSpec || '').startsWith('item:')) return;
      e.preventDefault();
      this.els.sheetInventoryDropzone.classList.add('sheet-drop-active');
    });
    this.els.sheetInventoryDropzone.addEventListener('dragleave', () => {
      this.els.sheetInventoryDropzone.classList.remove('sheet-drop-active');
    });
    this.els.sheetInventoryDropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.els.sheetInventoryDropzone.classList.remove('sheet-drop-active');
      const dragSpec = e.dataTransfer ? e.dataTransfer.getData('text/plain') : '';
      if (dragSpec.startsWith('item:') && Service.state.selectedTokenId) {
        const key = dragSpec.replace('item:', '');
        const allItems = [...(Service.state.customItems || []), ...COMPENDIUM_ITEMS];
        const itemTpl = allItems.find((i) => i.key === key);
        if (itemTpl) {
          this.activeSheetTab = this.getItemCategory(itemTpl.kind);
          const res = Service.equipItemToToken(Service.state.selectedTokenId, itemTpl);
          if (res) this.showActionToast(`${itemTpl.name} equipado en ${res.token.name}.`);
        }
      }
    });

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
      const isPlayer = Service.state.role === 'player';
      if (
        !isPlayer &&
        (e.key === 'Delete' || e.key === 'Backspace') &&
        Service.state.tool === 'wall' &&
        ((Array.isArray(Service.state.selectedWallIds) && Service.state.selectedWallIds.length > 0) ||
          (Array.isArray(Service.state.selectedMapLightIds) && Service.state.selectedMapLightIds.length > 0) ||
          (Array.isArray(Service.state.selectedMapZoneIds) && Service.state.selectedMapZoneIds.length > 0))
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
      if (k === 'v' || k === 'h') Service.setTool('select');
      else if (k === 'r') Service.setTool('ruler');
      else if (!isPlayer && k === 'p') Service.setTool('draw');
      else if (!isPlayer && k === 'w') Service.setTool('wall');
      else if (k === 'g') Service.setTool('ping');
      else if (k === 'c') {
        Service.state.sheetOpen = !Service.state.sheetOpen;
        if (Service.state.sheetOpen) Service.state.gmScreenOpen = false;
        Service.notify();
      } else if (k === 'j') {
        Service.toggleJournal();
      }
    });
  },

  renderTokensLayer(state) {
    const cs = state.grid.cellSize;
    const visibleTokens =
      this.draggingTokenId && this._dragFrozenVisibleIds instanceof Set
        ? (state.tokens || []).filter((t) => t && this._dragFrozenVisibleIds.has(t.id))
        : Selector.getVisibleTokensForSeat(state);
    const visibleLightSources = collectVisibleLightSources(visibleTokens, state.grid);

    const existingNodes = new Map();
    this.els.tokensLayer.querySelectorAll('[data-token-id]').forEach((node) => {
      existingNodes.set(node.dataset.tokenId, node);
    });

    const visibleIds = new Set(visibleTokens.map((t) => t.id));
    existingNodes.forEach((node, id) => {
      if (!visibleIds.has(id)) node.remove();
    });

    const selSet = new Set(
      Array.isArray(state.selectedTokenIds) && state.selectedTokenIds.length > 0
        ? state.selectedTokenIds
        : state.selectedTokenId
          ? [state.selectedTokenId]
          : []
    );

    for (const tok of visibleTokens) {
      const diameter = Math.round(cs * (tok.size || 1) * 0.84);
      const isSel = selSet.has(tok.id);
      const isDrag = tok.id === this.draggingTokenId;
      const glideVis = Service.getTokenGlideVisual?.(tok.id) || null;
      const isGlide = Boolean(glideVis);
      const left = isGlide ? Number((tok.x - diameter / 2).toFixed(2)) : Math.round(tok.x - diameter / 2);
      const top = isGlide ? Number((tok.y - diameter / 2).toFixed(2)) : Math.round(tok.y - diameter / 2);
      const initials = tok.name.slice(0, 2).toUpperCase();
      const hpPct = tok._redacted
        ? Math.max(0, Math.min(100, Number(tok.hpPct) || 0))
        : (tok.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((tok.hp / tok.maxHp) * 100))) : 0);

      let el = existingNodes.get(tok.id);
      if (!el) {
        el = document.createElement('div');
        el.dataset.tokenId = tok.id;
        el.innerHTML = `
          <div class="vtt-token-cast-shadow pointer-events-none"></div>
          <div class="vtt-token-shadow pointer-events-none"></div>
          <div class="vtt-token-piece w-full h-full flex items-center justify-center rounded-full pointer-events-none">
            <div class="vtt-token-avatar w-full h-full flex items-center justify-center rounded-full overflow-hidden pointer-events-none"></div>
          </div>
          <div class="vtt-token-name absolute -bottom-3.5 left-1/2 -translate-x-1/2 px-1.5 py-0.2 rounded-full bg-slate-950/90 text-white text-[10px] font-mono-tech whitespace-nowrap pointer-events-none"></div>
          <div class="absolute -top-2 left-1/2 -translate-x-1/2 w-4/5 h-1.5 rounded-full bg-black/70 overflow-hidden pointer-events-none">
            <div class="vtt-token-hp-fill h-full bg-emerald-400 transition-all duration-150"></div>
          </div>
        `;
        el.addEventListener('dragover', (e) => {
          if (!String(this._activeDragSpec || '').startsWith('item:')) return;
          e.preventDefault();
          el.classList.add('is-drop-hover');
        });
        el.addEventListener('dragleave', () => el.classList.remove('is-drop-hover'));
        this.els.tokensLayer.appendChild(el);
      }

      const activeEntry = state.combat?.active ? state.combat.order?.[state.combat.turnIndex] : null;
      const isTurn = Boolean(activeEntry && (activeEntry.tokenId === tok.id || (Array.isArray(activeEntry.tokenIds) && activeEntry.tokenIds.includes(tok.id))));
      const isAreaTarget = Boolean(
        state.activeSequence &&
        Array.isArray(state.activeSequence.targetTokenIds) &&
        state.activeSequence.targetTokenIds.includes(tok.id)
      );
      const hasImage = Boolean(tok.imageUrl);
      const useCoinRim = shouldApplyRuntimeCoinRim(tok);
      el.classList.add('vtt-token');
      el.classList.toggle('has-image', hasImage);
      el.classList.toggle('has-coin-rim', useCoinRim);
      el.classList.toggle('is-selected', isSel);
      el.classList.toggle('is-turn', isTurn);
      el.classList.toggle('is-area-target', isAreaTarget);
      if (state.tool !== 'areaSelect') el.classList.remove('is-area-hit');
      el.classList.toggle('is-dragging', isDrag);
      el.classList.toggle('is-gliding', isGlide);
      const conds = Array.isArray(tok.conditions) ? tok.conditions : [];
      el.classList.toggle('opacity-55', Boolean(tok.hidden || conds.includes('hidden') || conds.includes('invisible')));
      el.style.setProperty('--tx', `${left}px`);
      el.style.setProperty('--ty', `${top}px`);
      el.style.width = `${diameter}px`;
      el.style.height = `${diameter}px`;
      if (useCoinRim) {
        const rim = computeTokenRimSpec(tok.color || '#8b5cf6', diameter);
        el.style.setProperty('--rim-depth', `${rim.depthPx}px`);
        el.style.setProperty('--rim-color', rim.rimColor);
        el.style.setProperty('--rim-deep', rim.rimDeepColor);
      } else {
        el.style.removeProperty('--rim-depth');
        el.style.removeProperty('--rim-color');
        el.style.removeProperty('--rim-deep');
      }
      const pieceBox = el.querySelector('.vtt-token-piece');
      if (pieceBox) {
        if (hasImage) {
          pieceBox.style.backgroundColor = 'transparent';
          pieceBox.style.border = 'none';
          pieceBox.style.boxShadow = 'none';
        } else {
          pieceBox.style.backgroundColor = tok.color;
          pieceBox.style.border = isTurn || isAreaTarget ? '3px solid #f59e0b' : '2px solid rgba(255, 255, 255, 0.92)';
          pieceBox.style.boxShadow = '';
        }
      }
      el.style.isolation = 'isolate';
      el.title = tok._redacted ? tok.name : `${tok.name} (${tok.hp}/${tok.maxHp} HP)`;
      this.applyTokenPhysicsToElement?.(el, tok.id, glideVis);
      this.applyTokenDualShadows?.(el, tok, {
        diameterPx: diameter,
        lightSources: visibleLightSources,
        walls: state.walls,
        ambientDir: resolveAmbientShadowVector(Selector.getActiveAmbientLight(state))
      });

      let condRow = el.querySelector('.vtt-token-conds');
      if (!condRow) {
        condRow = document.createElement('div');
        condRow.className = 'vtt-token-conds absolute -right-1.5 -top-1.5 flex flex-wrap max-w-[54px] justify-end gap-0.5 pointer-events-none';
        el.appendChild(condRow);
      }

      const auraPx = Number(tok.auraRadius) || 0;
      let auraEl = el.querySelector('.vtt-token-aura');
      if (auraPx > 0) {
        if (!auraEl) {
          auraEl = document.createElement('div');
          auraEl.className = 'vtt-token-aura absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none';
          auraEl.style.zIndex = '-1';
          el.prepend(auraEl);
        }
        const auraDiam = auraPx * 2;
        auraEl.style.width = `${auraDiam}px`;
        auraEl.style.height = `${auraDiam}px`;
        auraEl.style.border = `1.5px dashed ${tok.color || '#8b5cf6'}`;
        auraEl.style.background = `${tok.color || '#8b5cf6'}14`;
      } else if (auraEl) {
        auraEl.remove();
      }

      const lightPx = metersToPixels(resolveTokenLightMeters(tok), state.grid);
      let lightEl = el.querySelector('.vtt-token-light');
      if (lightPx > 0 && !state.dynamicLighting) {
        if (!lightEl) {
          lightEl = document.createElement('div');
          lightEl.className = 'vtt-token-light absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none';
          lightEl.style.zIndex = '-1';
          el.prepend(lightEl);
        }
        const lightDiam = lightPx * 2;
        lightEl.style.width = `${lightDiam}px`;
        lightEl.style.height = `${lightDiam}px`;
        lightEl.style.background = 'radial-gradient(circle, rgba(255,228,164,0.22) 0%, rgba(251,176,59,0.08) 52%, rgba(234,118,32,0) 75%)';
      } else if (lightEl) {
        lightEl.remove();
      }
      const condKey = conds.join(',');
      if (condRow.dataset.condKey !== condKey) {
        condRow.dataset.condKey = condKey;
        condRow.innerHTML = conds
          .map((c) => {
            const def = Selector.getStatusDef(state, c);
            return `<span class="w-4 h-4 rounded-full border border-white/85 text-white flex items-center justify-center shadow-sm" style="background:${def.color};" title="${this.escapeHtml(def.label)}">${this.renderStatusSymbolSvg(def.icon, 'w-2.5 h-2.5', state)}</span>`;
          })
          .join('');
      }

      const avatarBox = el.querySelector('.vtt-token-avatar');
      avatarBox.classList.toggle('rounded-full', !hasImage);
      avatarBox.classList.toggle('overflow-hidden', !hasImage);
      const avatarKey = tok.imageUrl ? `img:${tok.imageUrl}` : `txt:${initials}`;
      if (avatarBox.dataset.avatarKey !== avatarKey) {
        avatarBox.dataset.avatarKey = avatarKey;
        avatarBox.innerHTML = tok.imageUrl
          ? `<img src="${this.escapeHtml(tok.imageUrl)}" alt="${this.escapeHtml(tok.name)}" class="w-full h-full object-contain pointer-events-none select-none" draggable="false" />`
          : `<span class="font-bold text-white text-sm pointer-events-none">${this.escapeHtml(initials)}</span>`;
      }

      const nameBox = el.querySelector('.vtt-token-name');
      if (nameBox.textContent !== tok.name) {
        nameBox.textContent = tok.name;
      }

      const hpFill = el.querySelector('.vtt-token-hp-fill');
      hpFill.style.width = `${hpPct}%`;
    }
  }
};
