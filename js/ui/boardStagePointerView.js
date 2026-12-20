/* ==========================================================================
   BOARD STAGE POINTER VIEW: WALLS, DOORS, LIGHTS & ZONES AUTHORING POINTERS
   ========================================================================== */

import { normalizeGridConfig } from '../utils/gridGeometry.js?v=20261218a1';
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
} from '../utils/wallGeometry.js?v=20261218a1';
import {
  findMapZoneAtPoint,
  findMapZonesInRect
} from '../utils/mapZoneModel.js?v=20261218a1';
import { Selector } from '../core/selector.js?v=20261218a1';
import { Service } from '../core/service.js?v=20261218a1';

export const BoardStagePointerViewMethods = {
  createStagePointerController() {
    let wallSelectShift = false;
    let wallDragCtx = null;
    let zoneDragCtx = null;
    let doorStampCtx = null;
    let doorEditCtx = null;

    return {
      handlePointerDown: (e, worldPt, { setMode, resetMovedDistance }) => {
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
          setMode('zoneRectDraw');
          resetMovedDistance();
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
            setMode('doorResize');
            resetMovedDistance();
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
            setMode('doorSlide');
            resetMovedDistance();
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
          setMode('wallDoorStamp');
          resetMovedDistance();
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
          if (
            this.tryTileStagePointerDown?.(e, worldPt, {
              filter,
              setMode,
              resetMovedDistance,
              preferTilesOnly: filter === 'tiles'
            })
          ) {
            return;
          }
          const curSelIds = Array.isArray(Service.state.selectedWallIds) ? [...Service.state.selectedWallIds] : [];
          const selWalls = (Service.state.walls || []).filter((w) => w && curSelIds.includes(w.id));
          if (filter !== 'lights' && filter !== 'tiles' && !e.shiftKey && selWalls.length > 0) {
            const epHit = findWallEndpointNearPoint(selWalls, worldPt.x, worldPt.y, 14);
            if (epHit) {
              const linkedEndpoints = findConnectedWallEndpoints(Service.state.walls, epHit.x, epHit.y, {
                excludeWallId: epHit.wall.id,
                tol: 2
              });
              setMode('wallVertex');
              resetMovedDistance();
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
          const hitWall = filter !== 'lights' && filter !== 'tiles' ? findWallNearPoint(Service.state.walls, worldPt.x, worldPt.y, 18) : null;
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
            setMode('wallMove');
            resetMovedDistance();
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
            setMode('zoneMove');
            resetMovedDistance();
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
          if (
            filter === 'all' &&
            this.tryTileStagePointerDown?.(e, worldPt, {
              filter,
              setMode,
              resetMovedDistance,
              preferTilesOnly: true
            })
          ) {
            return;
          }
          setMode('wallSelect');
          wallSelectShift = Boolean(e.shiftKey);
          resetMovedDistance();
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
      },

      handlePointerMove: (mode, e, worldPt, movedDistance) => {
        if (this.handleTileStagePointerMove?.(mode, e, worldPt, movedDistance)) {
          return true;
        }
        if (mode === 'wallVertex' && wallDragCtx) {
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
          return true;
        }
        if (mode === 'doorResize' && doorEditCtx) {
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
          return true;
        }
        if (mode === 'doorSlide' && doorEditCtx) {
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
          return true;
        }
        if (mode === 'wallDoorStamp' && doorStampCtx) {
          doorStampCtx.currentWorld = { x: worldPt.x, y: worldPt.y };
          doorStampCtx.dragged = movedDistance >= 8;
          this.doorStampPreview = doorStampCtx;
          this.renderVectorOverlay(Service.state);
          return true;
        }
        if (mode === 'wallMove' && wallDragCtx) {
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
          return true;
        }
        if (mode === 'zoneRectDraw' && this.zoneRectDraft) {
          this.zoneRectDraft.x2 = worldPt.x;
          this.zoneRectDraft.y2 = worldPt.y;
          this.renderVectorOverlay(Service.state);
          return true;
        }
        if (mode === 'zoneMove' && zoneDragCtx) {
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
          return true;
        }
        if (mode === 'wallSelect' && Service.state.wallSelectBox) {
          Service.state.wallSelectBox.x2 = worldPt.x;
          Service.state.wallSelectBox.y2 = worldPt.y;
          this.renderVectorOverlay(Service.state);
          return true;
        }
        return false;
      },

      handlePointerUp: (mode, e, movedDistance) => {
        if (this.handleTileStagePointerUp?.(mode)) {
          return true;
        }
        if (mode === 'doorResize' || mode === 'doorSlide') {
          if (doorEditCtx?.moved) {
            Service.recordEvent('PUERTA', mode === 'doorResize' ? 'Puerta redimensionada' : 'Puerta desplazada');
            Service.notify({ redrawFog: true });
          }
          doorEditCtx = null;
          this.doorEditPreview = null;
          this.renderVectorOverlay(Service.state);
          return true;
        }
        if (mode === 'wallDoorStamp' && doorStampCtx) {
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
          return true;
        }
        if (mode === 'wallVertex' || mode === 'wallMove') {
          if (wallDragCtx?.moved) {
            const label =
              mode === 'wallVertex'
                ? 'Vértice ajustado'
                : wallDragCtx.origWalls?.length > 1
                  ? `${wallDragCtx.origWalls.length} muros movidos`
                  : 'Muro movido';
            Service.recordEvent('MURO', label);
            Service.notify({ redrawFog: true });
          }
          wallDragCtx = null;
          return true;
        }
        if (mode === 'zoneRectDraw' && this.zoneRectDraft) {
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
          return true;
        }
        if (mode === 'zoneMove') {
          if (zoneDragCtx?.moved) {
            const affectsFog =
              Array.isArray(zoneDragCtx.origZones) &&
              zoneDragCtx.origZones.some((z) => z && (z.borderWall !== 'none' || z.emitLight));
            Service.syncWorldToPeers();
            Service.notify({ redrawZones: true, redrawFog: affectsFog });
          }
          zoneDragCtx = null;
          return true;
        }
        if (mode === 'wallSelect' && Service.state.wallSelectBox) {
          const box = Service.state.wallSelectBox;
          Service.state.wallSelectBox = null;
          this.renderVectorOverlay(Service.state);
          if (movedDistance < 6) {
            if (!wallSelectShift) {
              Service.setSelectedWallIds([]);
              Service.setSelectedMapLightIds([]);
              Service.setSelectedMapZoneIds([]);
              Service.setSelectedMapTiles?.([]);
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
            this.collectMarqueeSelectedTiles?.(box, { filter, shift: wallSelectShift });
          }
          return true;
        }
        return false;
      },

      cancel: () => {
        const hadMovedZone = Boolean(zoneDragCtx?.moved);
        const hadZoneDraft = Boolean(this.zoneRectDraft);
        wallDragCtx = null;
        zoneDragCtx = null;
        this._tileDragCtx = null;
        this.zoneRectDraft = null;
        doorStampCtx = null;
        doorEditCtx = null;
        this.doorStampPreview = null;
        this.doorEditPreview = null;
        return { hadMovedZone, hadZoneDraft };
      }
    };
  }
};
