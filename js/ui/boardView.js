

import { TabletopAudio } from '../services/tabletopAudio.js?v=20261223b7';

import {
  findMapZoneAtPoint,
  isZoneFxAnimated
} from '../utils/mapZoneModel.js?v=20261223b7';
import { findTokensInRect } from '../utils/contextMenuModel.js?v=20261223b7';

import {
  clampMeasureBadgePosition,
  createDragMeasureSession,
  updateDragMeasureSession
} from '../utils/dragMeasureModel.js?v=20261223b7';
import { Selector } from '../core/selector.js?v=20261223b7';
import { Service } from '../core/service.js?v=20261223b7';
import { computePinchCameraStep, isLongPressEligible } from '../utils/mobileShellModel.js?v=20261223b7';
import { BoardInputViewMethods } from './boardInputView.js?v=20261223b7';
import { BoardStagePointerViewMethods } from './boardStagePointerView.js?v=20261223b7';
import { TokenLayerViewMethods } from './tokenLayerView.js?v=20261223b7';

/**
 * Board pointer interactions, global drag-and-drop, keyboard shortcuts, context menu & tokens layer.
 */
export const BoardViewMethods = {
  ...BoardInputViewMethods,
  ...BoardStagePointerViewMethods,
  ...TokenLayerViewMethods,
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
    const activeTouches = new Map();
    let pinchActive = false;
    let longPressTimer = null;
    let longPressOrigin = null;
    const clearLongPress = () => {
      if (longPressTimer) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
      longPressOrigin = null;
    };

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
    const stagePointer = this.createStagePointerController();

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
      if (this._suppressStagePointerDownOnce) {
        this._suppressStagePointerDownOnce = false;
        if (e.button === 0) return;
      }
      this.hideContextMenu();
      this.stopCameraMotion?.();
      if (e.target.closest('.portal-panel')) return;

      if (e.pointerType === 'touch') {
        activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activeTouches.size >= 2) {
          clearLongPress();
          pinchActive = true;
          activePointerMode = 'pinch';
          draggingTokenId = null;
          this.draggingTokenId = null;
          Service.activeDragTokenId = null;
          groupDragOrigins = null;
          return;
        }
        if (
          activeTouches.size === 1 &&
          !Selector.isSpectator(Service.state) &&
          !(Array.isArray(Service.state.dice.hand) && Service.state.dice.hand.length > 0)
        ) {
          const lpX = e.clientX;
          const lpY = e.clientY;
          const lpTokEl = e.target.closest('[data-token-id]');
          clearLongPress();
          longPressOrigin = { x: lpX, y: lpY };
          longPressTimer = setTimeout(() => {
            longPressTimer = null;
            if (!isLongPressEligible({ pointerType: 'touch', movedDistance, activeTouchCount: activeTouches.size })) {
              return;
            }
            if (Selector.isNarrativeScene(Service.state) && Service.state.role !== 'gm') return;
            const lpTokId = lpTokEl ? lpTokEl.dataset.tokenId : null;
            if (Service.state.role === 'player' && lpTokId) {
              const tok = Service.state.tokens.find((t) => t.id === lpTokId);
              if (!tok || !Service.canControlToken(tok)) return;
            }
            activePointerMode = null;
            draggingTokenId = null;
            this.draggingTokenId = null;
            Service.activeDragTokenId = null;
            groupDragOrigins = null;
            this.ctxTargetTokenId = lpTokId;
            this.ctxWorldPos = Selector.screenToWorld(Service.state, lpX, lpY);
            this.openContextMenu(lpX, lpY);
          }, 480);
        }
      }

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
        stagePointer.handlePointerDown(e, worldPt, {
          setMode: (mode) => { activePointerMode = mode; },
          resetMovedDistance: () => { movedDistance = 0; }
        });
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
      if (e.pointerType === 'touch' && activeTouches.has(e.pointerId)) {
        if (longPressOrigin && Math.hypot(e.clientX - longPressOrigin.x, e.clientY - longPressOrigin.y) > 10) {
          clearLongPress();
        }
        if (pinchActive && activeTouches.size === 2) {
          const [id1, id2] = Array.from(activeTouches.keys());
          const prevA = activeTouches.get(id1);
          const prevB = activeTouches.get(id2);
          activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const nextA = activeTouches.get(id1);
          const nextB = activeTouches.get(id2);
          if (!Selector.isNarrativeScene(Service.state)) {
            const nextCam = computePinchCameraStep({
              prevA,
              prevB,
              nextA,
              nextB,
              camera: Service.state.camera
            });
            if (nextCam) {
              Service.state.camera.x = nextCam.x;
              Service.state.camera.y = nextCam.y;
              Service.state.camera.zoom = nextCam.zoom;
              Service.notify({ cameraOnly: true, skipVaultSave: true });
            }
          }
          return;
        }
        activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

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
      } else if (stagePointer.handlePointerMove(activePointerMode, e, worldPt, movedDistance)) {
        // handled by stagePointer
      } else if (activePointerMode === 'draw' && currentStroke) {
        currentStroke.points.push(worldPt);
        Service.notify({ redrawDraw: true, skipVaultSave: true });
      }
    });

    window.addEventListener('pointerup', (e) => {
      clearLongPress();
      if (e.pointerType === 'touch') {
        activeTouches.delete(e.pointerId);
        if (pinchActive) {
          if (activeTouches.size < 2) {
            pinchActive = false;
            activePointerMode = null;
          }
          return;
        }
      }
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
      } else if (stagePointer.handlePointerUp(activePointerMode, e, movedDistance)) {
        // handled by stagePointer
      } else if (activePointerMode === 'areaSelect' && Service.state.ruler && Service.state.areaSelectConfig) {
        const cfg = Service.state.areaSelectConfig;
        Service.confirmAreaSelection({
          shape: cfg.shape || 'circle',
          ...Service.state.ruler,
          radiusPx: cfg.radiusPx || 160
        });
      } else if (activePointerMode === 'ruler') {
        const wasArmed = Boolean(Service.state.rulerPinMode);
        if ((wasArmed || e?.shiftKey) && Service.state.ruler) {
          const pinned = Service.pinTacticalTemplate({
            shape: Service.state.rulerShape || 'line',
            ...Service.state.ruler
          });
          if (pinned) this.showActionToast?.('Plantilla fijada en el mapa.');
          if (wasArmed) Service.setRulerPinMode(false);
        }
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
      clearLongPress();
      activeTouches.clear();
      pinchActive = false;
      if (Service.state.tokenSelectBox || Service.state.wallSelectBox) {
        Service.state.tokenSelectBox = null;
        Service.state.wallSelectBox = null;
        this.renderVectorOverlay(Service.state);
      }
      const { hadMovedZone, hadZoneDraft } = stagePointer.cancel();
      const hadHoveredZone = Boolean(this.hoveredMapZoneId);
      activePointerMode = null;
      draggingTokenId = null;
      groupDragOrigins = null;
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

    this.bindBoardAuxEvents({ getMovedDistance: () => movedDistance });
  }
};
