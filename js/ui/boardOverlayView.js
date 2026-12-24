/* ==========================================================================
   BOARD OVERLAY VIEW: ZONES CANVAS, FX LOOP & VECTOR OVERLAY SVG
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261224c1';
import { Service } from '../core/service.js?v=20261224c1';
import { measureGridDistance, normalizeGridConfig } from '../utils/gridGeometry.js?v=20261224c1';
import { formatDistance } from '../utils/lightingModel.js?v=20261224c1';
import {
  MAP_ZONE_TONE_META,
  getMapZoneBounds,
  getMapZonePolygon,
  isZoneFxAnimated
} from '../utils/mapZoneModel.js?v=20261224c1';
import {
  drawZoneFxInBounds,
  resolveZoneFxFrameBudget
} from '../utils/zoneFxEngine.js?v=20261224c1';
import {
  computeDoorPlacementOnWall,
  findWallEndpointNearPoint,
  findWallNearPoint,
  getWallDoorMode,
  isDoorVisibleToSeat,
  isWallDoor,
  isWallSecretDoor,
  normalizeWallKind,
  resolveWallDrawPoint,
  shouldShowWallBlueprint
} from '../utils/wallGeometry.js?v=20261224c1';

export const BoardOverlayViewMethods = {
  drawZoneCanvas(state, { nowMs = null, force = false, fromLoop = false, precomputedZones = null } = {}) {
    const canvas = this.els?.zoneCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (Selector.isNarrativeScene(state)) {
      ctx.clearRect(0, 0, canvas.width || 2400, canvas.height || 1600);
      this._setCanvasActive?.(canvas, false);
      this._lastZoneRenderSig = '__narrative__';
      this._lastZoneFullDrawn = false;
      if (!fromLoop) this.syncZoneFxLoop?.(state);
      return;
    }

    const isGm = state.role === 'gm';
    const isEditing = isGm && state.tool === 'wall';
    const zones = Array.isArray(precomputedZones)
      ? precomputedZones
      : Selector.getActiveMapZones(state, { includeHidden: isGm });
    const selZoneSet = new Set(Array.isArray(state.selectedMapZoneIds) ? state.selectedMapZoneIds : []);
    const hoveredId = this.hoveredMapZoneId || '';
    const hasAnimatedFx = zones.some((z) => isZoneFxAnimated(z.fx)) && typeof this.drawZoneFxClipped === 'function';

    let cullBounds = null;
    const vp = this.els?.viewport;
    if (vp && vp.clientWidth > 0 && vp.clientHeight > 0 && state?.camera) {
      const zoom = Math.max(0.1, Number(state.camera.zoom) || 1);
      const camX = Number(state.camera.x) || 0;
      const camY = Number(state.camera.y) || 0;
      cullBounds = {
        minX: -camX / zoom - 64,
        minY: -camY / zoom - 64,
        maxX: (vp.clientWidth - camX) / zoom + 64,
        maxY: (vp.clientHeight - camY) / zoom + 64
      };
    }

    const visibleZones = cullBounds
      ? zones.filter((z) => {
          const zb = getMapZoneBounds(z);
          return (
            zb.x + zb.w >= cullBounds.minX &&
            zb.x <= cullBounds.maxX &&
            zb.y + zb.h >= cullBounds.minY &&
            zb.y <= cullBounds.maxY
          );
        })
      : zones;

    if (!fromLoop) {
      const sig = `${visibleZones.map((z) => `${z.id}:${z.shape}:${z.x},${z.y},${z.w},${z.h}:${(z.points || []).map((p) => `${p.x},${p.y}`).join(';')}:${z.tone}:${z.fx}:${z.hidden}`).join('||')}#edit=${isEditing}#sel=${[...selZoneSet].join(',')}#hov=${hoveredId}`;
      if (!force && this._lastZoneRenderSig === sig && (!hasAnimatedFx || this._zoneFxRafId)) return;
      this._lastZoneRenderSig = sig;
    }

    const perfNow = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0;
    const effectiveNowMs =
      typeof nowMs === 'number' && Number.isFinite(nowMs)
        ? nowMs
        : Math.max(this._lastZoneFxNowMs || 0, perfNow);
    this._lastZoneFxNowMs = effectiveNowMs;

    if (visibleZones.length === 0) {
      this._setCanvasActive?.(canvas, false);
      this._lastZoneFullDrawn = false;
      if (!fromLoop) this.syncZoneFxLoop?.(state);
      return;
    }

    this._setCanvasActive?.(canvas, true, 2400, 1600);
    const useDirtyRects = Boolean(fromLoop && this._lastZoneFullDrawn && hasAnimatedFx);
    let zonesToDraw = visibleZones;
    let clipDirtyActive = false;
    if (useDirtyRects) {
      const pad = 8;
      const dirtyRects = [];
      for (const z of visibleZones) {
        if (!isZoneFxAnimated(z.fx)) continue;
        const zb = getMapZoneBounds(z);
        const rx = Math.max(0, Math.floor(zb.x - pad));
        const ry = Math.max(0, Math.floor(zb.y - pad));
        const rw = Math.min(2400 - rx, Math.ceil(zb.w + pad * 2));
        const rh = Math.min(1600 - ry, Math.ceil(zb.h + pad * 2));
        if (rw > 0 && rh > 0) {
          ctx.clearRect(rx, ry, rw, rh);
          dirtyRects.push({ x: rx, y: ry, w: rw, h: rh });
        }
      }
      zonesToDraw = visibleZones.filter((z) => {
        if (isZoneFxAnimated(z.fx)) return true;
        const zb = getMapZoneBounds(z);
        return dirtyRects.some(
          (r) => zb.x + zb.w >= r.x && zb.x <= r.x + r.w && zb.y + zb.h >= r.y && zb.y <= r.y + r.h
        );
      });
      if (dirtyRects.length > 0) {
        ctx.save();
        ctx.beginPath();
        for (const r of dirtyRects) ctx.rect(r.x, r.y, r.w, r.h);
        ctx.clip();
        clipDirtyActive = true;
      }
    } else {
      ctx.clearRect(0, 0, canvas.width || 2400, canvas.height || 1600);
      this._lastZoneFullDrawn = true;
    }

    for (const z of zonesToDraw) {
      const meta = MAP_ZONE_TONE_META[z.tone] || MAP_ZONE_TONE_META.slate;
      const isSelected = isEditing && selZoneSet.has(z.id);
      const isHovered = hoveredId === z.id;
      const animated = isZoneFxAnimated(z.fx);
      const isPerimeter = !animated;

      ctx.save();
      ctx.beginPath();
      if (z.shape === 'poly' && Array.isArray(z.points) && z.points.length >= 3) {
        const pts = getMapZonePolygon(z);
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
      } else if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(z.x, z.y, z.w, z.h, 12);
      } else {
        ctx.rect(z.x, z.y, z.w, z.h);
      }

      if (!isPerimeter && animated && typeof this.drawZoneFxClipped === 'function') {
        ctx.save();
        ctx.clip();
        this.drawZoneFxClipped(ctx, z, effectiveNowMs, state);
        ctx.restore();
      }

      if (isPerimeter || isEditing) {
        if (!isPerimeter || z.hidden) {
          ctx.setLineDash([6, 5]);
        }
        if (isPerimeter && isHovered) {
          ctx.save();
          ctx.globalAlpha = 0.25;
          ctx.lineWidth = 5;
          ctx.strokeStyle = meta.strokeRgba;
          ctx.stroke();
          ctx.restore();
        }
        ctx.lineWidth = isSelected ? 2.6 : isHovered ? 2.4 : 1.75;
        ctx.strokeStyle = isSelected ? '#ffffff' : meta.strokeRgba;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
    if (clipDirtyActive) ctx.restore();
    if (!fromLoop) this.syncZoneFxLoop?.(state);
  },

  drawZoneFxClipped(ctx, zone, nowMs, state) {
    const tier = this.getGraphicsProfile?.().tier || 'high';
    const budget = resolveZoneFxFrameBudget(tier);
    drawZoneFxInBounds(ctx, zone, nowMs, budget);
  },

  syncZoneFxLoop(state) {
    const isNarrative = Selector.isNarrativeScene(state);
    const isGm = state?.role === 'gm';
    const zones = !isNarrative ? Selector.getActiveMapZones(state, { includeHidden: isGm }) : [];
    const hasFx = zones.some((z) => isZoneFxAnimated(z.fx));

    if (!hasFx) {
      if (this._zoneFxRafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._zoneFxRafId);
      }
      this._zoneFxRafId = 0;
      return;
    }

    if (this._zoneFxRafId || typeof requestAnimationFrame !== 'function') return;
    let lastDrawMs = 0;
    const step = (ts) => {
      if (!this._zoneFxRafId) return;
      const curState = Service.state;
      if (!curState || Selector.isNarrativeScene(curState)) {
        this._zoneFxRafId = 0;
        return;
      }
      const activeZones = Selector.getActiveMapZones(curState, { includeHidden: curState.role === 'gm' });
      if (!activeZones.some((z) => isZoneFxAnimated(z.fx))) {
        this._zoneFxRafId = 0;
        return;
      }

      if (typeof document !== 'undefined' && document.hidden) {
        this._zoneFxRafId = requestAnimationFrame(step);
        return;
      }

      const tier = this.getGraphicsProfile?.().tier || 'high';
      const { minFrameMs } = resolveZoneFxFrameBudget(tier);
      if (!lastDrawMs || ts - lastDrawMs >= minFrameMs) {
        lastDrawMs = ts;
        this.drawZoneCanvas(curState, { nowMs: ts, force: true, fromLoop: true, precomputedZones: activeZones });
      }
      this._zoneFxRafId = requestAnimationFrame(step);
    };
    this._zoneFxRafId = requestAnimationFrame(step);
  },

  renderVectorOverlay(state) {
    if (!this.els?.overlayVectorSvg) return;
    const parts = [];
    const grid = normalizeGridConfig(state.grid);
    const visionCfg = Selector.getSystemVisionConfig(state);

    if (!Selector.isNarrativeScene(state)) {
      if (shouldShowWallBlueprint(state)) {
        const bpOpacity =
          state.stageLayer === 'lights' || (state.stageLayer === 'select' && state.stageSelectFilter === 'lights')
            ? ' opacity="0.42"'
            : '';
        const bpLines = [];
        for (const w of state.walls || []) {
          if (!w) continue;
          const kind = normalizeWallKind(w.kind);
          if (isWallDoor(w)) {
            const isSecret = isWallSecretDoor(w);
            const stroke = w.open ? '#10b981' : (isSecret ? '#a855f7' : '#f59e0b');
            const dash = w.open
              ? ' stroke-dasharray="8 8"'
              : isSecret
                ? ' stroke-dasharray="6 4"'
                : kind === 'invisible'
                  ? ' stroke-dasharray="4 4"'
                  : '';
            bpLines.push(
              `<line x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}" stroke="${stroke}" stroke-width="5" stroke-linecap="round"${dash} />`
            );
          } else if (kind === 'terrain') {
            bpLines.push(
              `<line x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}" stroke="#34d399" stroke-width="4" stroke-linecap="round" />`
            );
          } else if (kind === 'invisible') {
            bpLines.push(
              `<line x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}" stroke="#22d3ee" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="6 5" />`
            );
          } else {
            bpLines.push(
              `<line x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}" stroke="#38bdf8" stroke-width="4" stroke-linecap="round" />`
            );
          }
        }
        if (bpLines.length > 0) {
          parts.push(`<g${bpOpacity}>${bpLines.join('')}</g>`);
        }
      }

      const doors = (state.walls || []).filter((w) => w && isWallDoor(w));
      if (doors.length > 0 && typeof this.renderDoorIconSvg === 'function') {
        const useDynamic = Boolean(state.dynamicLighting);
        const rememberExplored = state.rememberExplored !== false;
        const isExploredFn = rememberExplored && typeof this.isPointExplored === 'function'
          ? (x, y) => this.isPointExplored(x, y)
          : null;
        const visSources = useDynamic && state.role !== 'gm' ? Selector.getAlliedVisibilityPolygons(state) : [];
        const ambient = Selector.getActiveAmbientLight(state);
        const lightPolys = useDynamic && state.role !== 'gm' ? Selector.getActiveLightPolygons(state) : [];
        for (const w of doors) {
          if (
            !isDoorVisibleToSeat(w, {
              role: state.role,
              dynamicLighting: useDynamic,
              visSources,
              isExploredFn,
              ambient,
              lightPolys
            })
          ) {
            continue;
          }
          parts.push(this.renderDoorIconSvg(w, { role: state.role }));
        }
      }
    }

    if (state.tokenSelectBox) {
      const rx = Math.min(state.tokenSelectBox.x1, state.tokenSelectBox.x2);
      const ry = Math.min(state.tokenSelectBox.y1, state.tokenSelectBox.y2);
      const rw = Math.abs(state.tokenSelectBox.x2 - state.tokenSelectBox.x1);
      const rh = Math.abs(state.tokenSelectBox.y2 - state.tokenSelectBox.y1);
      parts.push(`
        <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="5" fill="rgba(139, 92, 246, 0.14)" stroke="#a78bfa" stroke-width="2" stroke-dasharray="6 4" />
      `);
    }
    if (state.tool === 'wall') {
      const selIds = new Set(Array.isArray(state.selectedWallIds) ? state.selectedWallIds : []);
      if (selIds.size > 0 && Array.isArray(state.walls)) {
        for (const w of state.walls) {
          if (!w || !selIds.has(w.id)) continue;
          parts.push(`
            <line x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}" stroke="#a78bfa" stroke-width="10" stroke-linecap="round" opacity="0.45" />
            <line x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}" stroke="#ffffff" stroke-width="3" stroke-linecap="round" opacity="0.95" />
            <circle cx="${w.x1}" cy="${w.y1}" r="5" fill="#8b5cf6" stroke="#ffffff" stroke-width="1.8" />
            <circle cx="${w.x2}" cy="${w.y2}" r="5" fill="#8b5cf6" stroke="#ffffff" stroke-width="1.8" />
          `);
        }
      }
      if (state.wallMode === 'select') {
        if (state.wallSelectBox) {
          const rx = Math.min(state.wallSelectBox.x1, state.wallSelectBox.x2);
          const ry = Math.min(state.wallSelectBox.y1, state.wallSelectBox.y2);
          const rw = Math.abs(state.wallSelectBox.x2 - state.wallSelectBox.x1);
          const rh = Math.abs(state.wallSelectBox.y2 - state.wallSelectBox.y1);
          parts.push(`
            <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="4" fill="rgba(139, 92, 246, 0.14)" stroke="#a78bfa" stroke-width="2" stroke-dasharray="6 4" />
          `);
        } else {
          const hoverHit = findWallNearPoint(state.walls, this.hoverWorldPos.x, this.hoverWorldPos.y, 18);
          if (hoverHit && !selIds.has(hoverHit.id)) {
            parts.push(`
              <line x1="${hoverHit.x1}" y1="${hoverHit.y1}" x2="${hoverHit.x2}" y2="${hoverHit.y2}" stroke="#c4b5fd" stroke-width="7" stroke-linecap="round" opacity="0.55" />
            `);
          }
        }
      } else if (state.wallMode === 'door') {
        const allDoors = (state.walls || []).filter((w) => w && isWallDoor(w));
        for (const d of allDoors) {
          const dColor = isWallSecretDoor(d) ? '#a855f7' : '#f59e0b';
          parts.push(`
            <circle cx="${d.x1}" cy="${d.y1}" r="4.5" fill="#ffffff" stroke="${dColor}" stroke-width="2" />
            <circle cx="${d.x2}" cy="${d.y2}" r="4.5" fill="#ffffff" stroke="${dColor}" stroke-width="2" />
          `);
        }

        const renderDoorMetricPill = (x1, y1, x2, y2, color) => {
          const wPx = Math.hypot(x2 - x1, y2 - y1);
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          const cells = Math.round((wPx / Math.max(20, grid.cellSize)) * 10) / 10;
          const widthLabel =
            grid.type === 'none'
              ? formatDistance(cells * grid.metersPerUnit, visionCfg.distanceUnit)
              : cells === 1
                ? '1 casilla'
                : `${cells} casillas`;
          return `
            <rect x="${mx - 44}" y="${my - 32}" width="88" height="20" rx="10" fill="#0f172a" stroke="${color}" stroke-width="1.5" />
            <text x="${mx}" y="${my - 18}" fill="#ffffff" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="700" text-anchor="middle">${widthLabel}</text>
          `;
        };

        const editPrev = this.doorEditPreview;
        const editDoor = editPrev ? allDoors.find((w) => w.id === editPrev.wallId) : null;
        if (editDoor) {
          const dColor = isWallSecretDoor(editDoor) ? '#a855f7' : '#f59e0b';
          parts.push(`
            <line x1="${editDoor.x1}" y1="${editDoor.y1}" x2="${editDoor.x2}" y2="${editDoor.y2}" stroke="${dColor}" stroke-width="11" stroke-linecap="round" opacity="0.35" />
            <circle cx="${editDoor.x1}" cy="${editDoor.y1}" r="6" fill="#ffffff" stroke="${dColor}" stroke-width="2.5" />
            <circle cx="${editDoor.x2}" cy="${editDoor.y2}" r="6" fill="#ffffff" stroke="${dColor}" stroke-width="2.5" />
            ${renderDoorMetricPill(editDoor.x1, editDoor.y1, editDoor.x2, editDoor.y2, dColor)}
          `);
        } else {
          const preview = this.doorStampPreview;
          const epHover = !preview ? findWallEndpointNearPoint(allDoors, this.hoverWorldPos.x, this.hoverWorldPos.y, 14) : null;
          if (epHover) {
            const hd = epHover.wall;
            const dColor = isWallSecretDoor(hd) ? '#a855f7' : '#f59e0b';
            parts.push(`
              <line x1="${hd.x1}" y1="${hd.y1}" x2="${hd.x2}" y2="${hd.y2}" stroke="${dColor}" stroke-width="10" stroke-linecap="round" opacity="0.3" />
              <circle cx="${epHover.x}" cy="${epHover.y}" r="7" fill="#ffffff" stroke="${dColor}" stroke-width="2.5" />
              <circle cx="${epHover.x}" cy="${epHover.y}" r="11" fill="none" stroke="#ffffff" stroke-width="1.5" opacity="0.85" />
              ${renderDoorMetricPill(hd.x1, hd.y1, hd.x2, hd.y2, dColor)}
            `);
          } else {
            const hoverHit = preview
              ? (state.walls || []).find((w) => w && w.id === preview.wallId)
              : findWallNearPoint(state.walls, this.hoverWorldPos.x, this.hoverWorldPos.y, 20);
            if (hoverHit && !preview && isWallDoor(hoverHit)) {
              const dColor = isWallSecretDoor(hoverHit) ? '#a855f7' : '#f59e0b';
              parts.push(`
                <line x1="${hoverHit.x1}" y1="${hoverHit.y1}" x2="${hoverHit.x2}" y2="${hoverHit.y2}" stroke="${dColor}" stroke-width="10" stroke-linecap="round" opacity="0.32" />
                <circle cx="${hoverHit.x1}" cy="${hoverHit.y1}" r="5.5" fill="#ffffff" stroke="${dColor}" stroke-width="2.2" />
                <circle cx="${hoverHit.x2}" cy="${hoverHit.y2}" r="5.5" fill="#ffffff" stroke="${dColor}" stroke-width="2.2" />
                ${renderDoorMetricPill(hoverHit.x1, hoverHit.y1, hoverHit.x2, hoverHit.y2, dColor)}
              `);
            } else if (hoverHit && !isWallDoor(hoverHit)) {
              const anchor = preview ? preview.anchorWorld : this.hoverWorldPos;
              const current = preview && preview.dragged ? preview.currentWorld : null;
              const placement = computeDoorPlacementOnWall(hoverHit, anchor, current, {
                cellSize: grid.cellSize,
                snap: grid.snap && grid.type !== 'none',
                freehand: Boolean(this.wallFreehand)
              });
              if (placement) {
                const isSecret = state.wallDoorStampMode === 'secret';
                const doorColor = isSecret ? '#a855f7' : '#f59e0b';
                parts.push(`
                  <line x1="${placement.x1}" y1="${placement.y1}" x2="${placement.x2}" y2="${placement.y2}" stroke="${doorColor}" stroke-width="11" stroke-linecap="round" opacity="0.32" />
                  <line x1="${placement.x1}" y1="${placement.y1}" x2="${placement.x2}" y2="${placement.y2}" stroke="${doorColor}" stroke-width="5" stroke-linecap="round" />
                  <circle cx="${placement.x1}" cy="${placement.y1}" r="5" fill="#ffffff" stroke="${doorColor}" stroke-width="2" />
                  <circle cx="${placement.x2}" cy="${placement.y2}" r="5" fill="#ffffff" stroke="${doorColor}" stroke-width="2" />
                  ${renderDoorMetricPill(placement.x1, placement.y1, placement.x2, placement.y2, doorColor)}
                `);
              }
            }
          }
        }
      } else {
        const pt = resolveWallDrawPoint(this.hoverWorldPos.x, this.hoverWorldPos.y, {
          grid,
          walls: state.walls,
          freehand: Boolean(this.wallFreehand)
        });
        const drawKind = normalizeWallKind(state.wallDrawKind || 'wall');
        const drawDoor = getWallDoorMode({ door: state.wallDrawDoor });
        const kindColors = {
          wall: '#38bdf8',
          terrain: '#34d399',
          invisible: '#22d3ee'
        };
        const doorColors = {
          normal: '#f59e0b',
          secret: '#a855f7'
        };
        const color = doorColors[drawDoor] || kindColors[drawKind] || '#38bdf8';
        if (state.wallAnchor) {
          parts.push(`
            <line x1="${state.wallAnchor.x}" y1="${state.wallAnchor.y}" x2="${pt.x}" y2="${pt.y}" stroke="${color}" stroke-width="5" stroke-dasharray="6 4" />
            <circle cx="${state.wallAnchor.x}" cy="${state.wallAnchor.y}" r="6" fill="${color}" />
          `);
        }
        parts.push(`<circle cx="${pt.x}" cy="${pt.y}" r="${pt.snappedTo === 'vertex' ? 7 : 5}" fill="${color}" />`);
        if (pt.snappedTo === 'vertex') {
          parts.push(`<circle cx="${pt.x}" cy="${pt.y}" r="12" fill="none" stroke="#ffffff" stroke-width="2" opacity="0.9" />`);
        }
      }
    }
    if (state.ruler) {
      const { x1, y1, x2, y2 } = state.ruler;
      const dist = Math.hypot(x2 - x1, y2 - y1);
      const cells = measureGridDistance(grid, x1, y1, x2, y2);
      const distLabel = formatDistance(cells * grid.metersPerUnit, visionCfg.distanceUnit);
      const shape = state.rulerShape || 'line';
      const isPinPreview = Boolean(state.rulerPinMode);
      const dashAttr = isPinPreview ? '' : 'stroke-dasharray="6 4"';
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;

      if (shape === 'circle') {
        parts.push(`
          <circle cx="${x1}" cy="${y1}" r="${dist}" fill="rgba(245, 158, 11, 0.16)" stroke="#f59e0b" stroke-width="3" ${dashAttr} />
          <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#f59e0b" stroke-width="2.5" stroke-dasharray="4 4" />
        `);
      } else if (shape === 'cone') {
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const half = 0.46; // ~53 deg D&D cone
        const ax = x1 + Math.cos(ang - half) * dist;
        const ay = y1 + Math.sin(ang - half) * dist;
        const bx = x1 + Math.cos(ang + half) * dist;
        const by = y1 + Math.sin(ang + half) * dist;
        parts.push(`
          <path d="M ${x1},${y1} L ${ax},${ay} A ${dist},${dist} 0 0,1 ${bx},${by} Z" fill="rgba(245, 158, 11, 0.18)" stroke="#f59e0b" stroke-width="3" stroke-linejoin="round" ${dashAttr} />
        `);
      } else if (shape === 'cube') {
        const isAreaCentered = state.tool === 'areaSelect' && state.areaSelectConfig;
        const side = isAreaCentered
          ? Math.max(grid.cellSize * 0.5, state.areaSelectConfig.radiusPx || dist)
          : Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
        const rx = isAreaCentered ? x1 - side / 2 : x2 >= x1 ? x1 : x1 - side;
        const ry = isAreaCentered ? y1 - side / 2 : y2 >= y1 ? y1 : y1 - side;
        const labelX = isAreaCentered ? x1 : mx;
        const labelY = isAreaCentered ? ry - 6 : my;
        const sideCells = Math.round((side / grid.cellSize) * 10) / 10;
        const sideDist = formatDistance(sideCells * grid.metersPerUnit, visionCfg.distanceUnit);
        const cubeText = grid.type === 'none' ? sideDist : `${sideCells}×${sideCells} cas`;
        parts.push(`
          <rect x="${rx}" y="${ry}" width="${side}" height="${side}" rx="12" ry="12" fill="rgba(245, 158, 11, 0.16)" stroke="#f59e0b" stroke-width="3" ${dashAttr} />
          ${isAreaCentered ? `<circle cx="${x1}" cy="${y1}" r="5" fill="#f59e0b" />` : ''}
          <rect x="${labelX - 62}" y="${labelY - 26}" width="124" height="22" rx="11" fill="#0f172a" stroke="#f59e0b" stroke-width="2" />
          <text x="${labelX}" y="${labelY - 11}" fill="#ffffff" font-family="JetBrains Mono, monospace" font-size="11" font-weight="700" text-anchor="middle">${cubeText}</text>
        `);
      } else {
        const isAreaBeam = state.tool === 'areaSelect' && state.areaSelectConfig;
        if ((isAreaBeam || isPinPreview) && dist > 1) {
          const halfW = isAreaBeam ? (grid.cellSize || 80) * 0.5 : Math.max(12, (grid.cellSize || 80) * 0.25);
          const nx = -(y2 - y1) / dist;
          const ny = (x2 - x1) / dist;
          const p1x = x1 + nx * halfW, p1y = y1 + ny * halfW;
          const p2x = x2 + nx * halfW, p2y = y2 + ny * halfW;
          const p3x = x2 - nx * halfW, p3y = y2 - ny * halfW;
          const p4x = x1 - nx * halfW, p4y = y1 - ny * halfW;
          parts.push(`
            <polygon points="${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y} ${p4x},${p4y}" fill="rgba(245, 158, 11, 0.16)" stroke="#f59e0b" stroke-width="2.5" ${dashAttr} stroke-linejoin="round" />
          `);
        }
        parts.push(`
          <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#f59e0b" stroke-width="4" stroke-dasharray="8 6" />
        `);
      }

      if (shape !== 'cube') {
        const lineText = grid.type === 'none' ? distLabel : `${cells} cas · ${distLabel}`;
        parts.push(`
          <circle cx="${x1}" cy="${y1}" r="6" fill="#f59e0b" />
          <circle cx="${x2}" cy="${y2}" r="6" fill="#f59e0b" />
          <rect x="${mx - 58}" y="${my - 26}" width="116" height="22" rx="11" fill="#0f172a" stroke="#f59e0b" stroke-width="2" />
          <text x="${mx}" y="${my - 11}" fill="#ffffff" font-family="JetBrains Mono, monospace" font-size="12" font-weight="700" text-anchor="middle">${lineText}</text>
        `);
      }
    }
    for (const p of state.pings) {
      parts.push(`
        <circle cx="${p.x}" cy="${p.y}" r="38" fill="none" stroke="${p.color}" stroke-width="4">
          <animate attributeName="r" from="8" to="68" dur="1.2s" repeatCount="indefinite" />
          <animate attributeName="opacity" from="1" to="0" dur="1.2s" repeatCount="indefinite" />
        </circle>
      `);
    }
    if (this.zoneRectDraft) {
      const rx = Math.min(this.zoneRectDraft.x1, this.zoneRectDraft.x2);
      const ry = Math.min(this.zoneRectDraft.y1, this.zoneRectDraft.y2);
      const rw = Math.abs(this.zoneRectDraft.x2 - this.zoneRectDraft.x1);
      const rh = Math.abs(this.zoneRectDraft.y2 - this.zoneRectDraft.y1);
      parts.push(`
        <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="12" fill="rgba(168, 85, 247, 0.14)" stroke="#a855f7" stroke-width="2" stroke-dasharray="6 4" />
      `);
    }
    if (Array.isArray(this.zonePolyDraft) && this.zonePolyDraft.length > 0) {
      const pts = this.zonePolyDraft;
      const hov = this.hoverWorldPos;
      const linePts = hov ? [...pts, hov] : pts;
      const ptsStr = linePts.map((p) => `${p.x},${p.y}`).join(' ');
      parts.push(`<polyline points="${ptsStr}" fill="rgba(168, 85, 247, 0.10)" stroke="#a855f7" stroke-width="2" stroke-dasharray="6 4" stroke-linejoin="round" />`);
      pts.forEach((p, idx) => {
        parts.push(`<circle cx="${p.x}" cy="${p.y}" r="${idx === 0 ? 6 : 4}" fill="${idx === 0 ? '#a855f7' : '#f8fafc'}" stroke="#a855f7" stroke-width="2" />`);
      });
    }
    const tileSelSvg = this.buildTileSelectionOverlaySvg?.(state) || '';
    if (tileSelSvg) parts.push(tileSelSvg);
    const html = parts.join('');
    if (this._lastVectorOverlayHtml === html) return;
    this._lastVectorOverlayHtml = html;
    this.els.overlayVectorSvg.innerHTML = html;
  }
};
