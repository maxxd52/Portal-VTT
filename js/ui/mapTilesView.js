/* ==========================================================================
   MAP TILES VIEW: 2-LAYER TILE RENDERER, ROOF AUTO-FADE & SELECTOR HANDLES
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261224c1';
import { Service } from '../core/service.js?v=20261224c1';
import {
  ROOF_FADE_OPACITY,
  computeRoofFadeState,
  findMapTileAtPoint,
  findMapTileHandleAtPoint,
  findMapTilesInRect,
  getMapTileHandlePositions,
  resizeMapTileFromHandle,
  rotateMapTileTowardPoint,
  sortMapTilesForRender,
  translateMapTile
} from '../utils/mapTileModel.js?v=20261224c1';

export const MapTilesViewMethods = {
  renderMapTiles(state) {
    const underEl = this.els?.mapTilesUnderLayer;
    const overEl = this.els?.mapTilesOverLayer;
    if (!underEl || !overEl) return;

    if (Selector.isNarrativeScene(state)) {
      if (this._lastMapTilesRenderSig !== 'narrative') {
        underEl.innerHTML = '';
        overEl.innerHTML = '';
        this._lastMapTilesRenderSig = 'narrative';
      }
      return;
    }

    const isGmVisual = state?.role === 'gm';
    const activeTiles = sortMapTilesForRender(
      Selector.getActiveMapTiles(state, { includeHidden: isGmVisual })
    );
    const visibleTokens = isGmVisual
      ? (state?.tokens || []).filter((t) => t && !t.hidden)
      : Selector.getVisibleTokensForSeat(state, state?.activeInviteId || '');

    const underHtml = [];
    const overHtml = [];
    const sigParts = [];

    for (const tile of activeTiles) {
      const url = tile.imageUrl || state.mediaAssets?.[tile.mediaId]?.url || '';
      if (!url) continue;
      const faded = computeRoofFadeState(tile, visibleTokens);
      let effectiveOpacity = Number(tile.opacity) || 1;
      if (faded) {
        effectiveOpacity = Math.min(effectiveOpacity, ROOF_FADE_OPACITY);
      }
      if (tile.hidden && isGmVisual) {
        effectiveOpacity = Math.min(effectiveOpacity, 0.45);
      }
      const left = Math.round((tile.x - tile.width / 2) * 10) / 10;
      const top = Math.round((tile.y - tile.height / 2) * 10) / 10;
      const sx = tile.flipX ? -1 : 1;
      const sy = tile.flipY ? -1 : 1;
      const hiddenCls = tile.hidden && isGmVisual ? ' is-gm-hidden' : '';
      const html = `<div class="map-tile-el${hiddenCls}" data-tile-id="${this.escapeHtml(tile.id)}" style="left:${left}px;top:${top}px;width:${tile.width}px;height:${tile.height}px;opacity:${effectiveOpacity};transform:rotate(${tile.rotation}deg) scale(${sx},${sy});"><img src="${this.escapeHtml(url)}" alt="${this.escapeHtml(tile.label || '')}" draggable="false" decoding="async" /></div>`;
      if (tile.layer === 'under') underHtml.push(html);
      else overHtml.push(html);
      sigParts.push(`${tile.id}:${tile.x}:${tile.y}:${tile.width}:${tile.height}:${tile.rotation}:${tile.layer}:${effectiveOpacity}:${sx}:${sy}:${tile.hidden ? 1 : 0}:${url.length}`);
    }

    const sig = sigParts.join('|');
    if (this._lastMapTilesRenderSig === sig) return;
    this._lastMapTilesRenderSig = sig;
    underEl.innerHTML = underHtml.join('');
    overEl.innerHTML = overHtml.join('');
  },

  buildTileSelectionOverlaySvg(state) {
    if (!state || state.role !== 'gm' || state.tool !== 'wall' || state.stageLayer !== 'select') {
      return '';
    }
    const selIds = Array.isArray(state.selectedMapTileIds) ? state.selectedMapTileIds : [];
    if (selIds.length === 0) return '';

    const selSet = new Set(selIds);
    const activeTiles = Selector.getActiveMapTiles(state, { includeHidden: true });
    const selectedTiles = activeTiles.filter((t) => selSet.has(t.id));
    if (selectedTiles.length === 0) return '';

    const zoom = Math.max(0.15, Number(state.camera?.zoom) || 1);
    const sw = Math.max(1.2, 2 / zoom);
    const hr = Math.max(3.5, 5.5 / zoom);
    const out = [];

    for (const tile of selectedTiles) {
      const h = getMapTileHandlePositions(tile, zoom);
      const pts = `${h.nw.x},${h.nw.y} ${h.ne.x},${h.ne.y} ${h.se.x},${h.se.y} ${h.sw.x},${h.sw.y}`;
      const isLocked = Boolean(tile.locked);
      const strokeColor = isLocked ? '#f59e0b' : '#a855f7';
      const fillColor = isLocked ? 'rgba(245,158,11,0.06)' : 'rgba(168,85,247,0.08)';
      out.push(
        `<polygon points="${pts}" fill="${fillColor}" stroke="${strokeColor}" stroke-width="${sw}" stroke-dasharray="${4 / zoom} ${3 / zoom}" />`
      );
      if (isLocked) {
        const badgeR = Math.max(7, 10 / zoom);
        const cx = h.nw.x;
        const cy = h.nw.y;
        const fs = Math.max(8, 11 / zoom);
        out.push(
          `<circle cx="${cx}" cy="${cy}" r="${badgeR}" fill="#1e1b2e" stroke="#f59e0b" stroke-width="${sw}" />`,
          `<text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-size="${fs}" fill="#fbbf24">🔒</text>`
        );
      } else if (selectedTiles.length === 1) {
        out.push(
          `<line x1="${h.topCenter.x}" y1="${h.topCenter.y}" x2="${h.rotate.x}" y2="${h.rotate.y}" stroke="#a855f7" stroke-width="${sw}" />`
        );
        for (const corner of [h.nw, h.ne, h.se, h.sw]) {
          out.push(
            `<rect x="${corner.x - hr}" y="${corner.y - hr}" width="${hr * 2}" height="${hr * 2}" rx="${1.5 / zoom}" fill="#ffffff" stroke="#7c3aed" stroke-width="${sw}" />`
          );
        }
        out.push(
          `<circle cx="${h.rotate.x}" cy="${h.rotate.y}" r="${hr * 1.05}" fill="#a855f7" stroke="#ffffff" stroke-width="${sw}" />`
        );
      }
    }
    return `<g>${out.join('')}</g>`;
  },

  tryTileStagePointerDown(e, worldPt, { filter, setMode, resetMovedDistance, preferTilesOnly = false }) {
    if (Service.state.role !== 'gm') return false;
    const activeTiles = Selector.getActiveMapTiles(Service.state, { includeHidden: true });
    const curTileIds = Array.isArray(Service.state.selectedMapTileIds) ? [...Service.state.selectedMapTileIds] : [];
    const zoom = Math.max(0.15, Number(Service.state.camera?.zoom) || 1);

    // 1. Always check handles of a single currently selected tile first (when filter allows tiles)
    if ((filter === 'all' || filter === 'tiles') && curTileIds.length === 1) {
      const selTile = activeTiles.find((t) => t.id === curTileIds[0]);
      if (selTile && !selTile.locked) {
        const handle = findMapTileHandleAtPoint(selTile, worldPt.x, worldPt.y, zoom);
        if (handle) {
          const nextMode = handle === 'rotate' ? 'tileRotate' : 'tileResize';
          setMode(nextMode);
          resetMovedDistance();
          this._tileDragCtx = {
            kind: handle === 'rotate' ? 'rotate' : 'resize',
            handle,
            tileId: selTile.id,
            origTile: { ...selTile },
            pushedUndo: false,
            moved: false
          };
          try {
            if (this.els.stage.isConnected) this.els.stage.setPointerCapture(e.pointerId);
          } catch (_) {}
          return true;
        }
      }
    }

    if (filter !== 'tiles' && !preferTilesOnly) {
      return false;
    }

    const hitTile = findMapTileAtPoint(activeTiles, worldPt.x, worldPt.y);
    if (!hitTile) return false;

    if (e.shiftKey) {
      const idx = curTileIds.indexOf(hitTile.id);
      if (idx >= 0) curTileIds.splice(idx, 1);
      else curTileIds.push(hitTile.id);
      Service.setSelectedMapTiles(curTileIds);
      return true;
    }

    const nextTileIds = curTileIds.includes(hitTile.id) ? curTileIds : [hitTile.id];
    if (!curTileIds.includes(hitTile.id)) {
      Service.setSelectedMapTiles(nextTileIds);
      if (Array.isArray(Service.state.selectedWallIds) && Service.state.selectedWallIds.length > 0) {
        Service.setSelectedWallIds([]);
      }
      if (Array.isArray(Service.state.selectedMapLightIds) && Service.state.selectedMapLightIds.length > 0) {
        Service.setSelectedMapLightIds([]);
      }
      if (Array.isArray(Service.state.selectedMapZoneIds) && Service.state.selectedMapZoneIds.length > 0) {
        Service.setSelectedMapZoneIds([]);
      }
    }
    const dragSet = new Set(nextTileIds);
    const origTiles = activeTiles.filter((t) => dragSet.has(t.id) && !t.locked).map((t) => ({ ...t }));
    if (origTiles.length === 0) {
      return true;
    }
    setMode('tileMove');
    resetMovedDistance();
    this._tileDragCtx = {
      kind: 'move',
      startWorld: { x: worldPt.x, y: worldPt.y },
      origTiles,
      pushedUndo: false,
      moved: false
    };
    try {
      if (this.els.stage.isConnected) this.els.stage.setPointerCapture(e.pointerId);
    } catch (_) {}
    return true;
  },

  handleTileStagePointerMove(mode, e, worldPt, movedDistance) {
    const ctx = this._tileDragCtx;
    if (!ctx) return false;
    if (mode !== 'tileMove' && mode !== 'tileResize' && mode !== 'tileRotate') return false;
    if (movedDistance < 3) return true;

    if (!ctx.pushedUndo) {
      Service.pushUndoSnapshot();
      ctx.pushedUndo = true;
    }
    ctx.moved = true;

    if (mode === 'tileMove') {
      const dx = worldPt.x - ctx.startWorld.x;
      const dy = worldPt.y - ctx.startWorld.y;
      for (const orig of ctx.origTiles) {
        const moved = translateMapTile(orig, dx, dy);
        Service.updateMapTile(orig.id, { x: Math.round(moved.x), y: Math.round(moved.y) }, { skipPeerSync: true });
      }
    } else if (mode === 'tileResize' && ctx.origTile) {
      const nextBox = resizeMapTileFromHandle(ctx.origTile, ctx.handle, worldPt, {
        preserveAspect: !e.shiftKey
      });
      Service.updateMapTile(ctx.tileId, nextBox, { skipPeerSync: true });
    } else if (mode === 'tileRotate' && ctx.origTile) {
      const nextRot = rotateMapTileTowardPoint(ctx.origTile, worldPt, { snap15: Boolean(e.shiftKey) });
      Service.updateMapTile(ctx.tileId, nextRot, { skipPeerSync: true });
    }
    this.renderMapTiles(Service.state);
    this.renderVectorOverlay(Service.state);
    return true;
  },

  handleTileStagePointerUp(mode) {
    if (mode !== 'tileMove' && mode !== 'tileResize' && mode !== 'tileRotate') return false;
    const ctx = this._tileDragCtx;
    this._tileDragCtx = null;
    if (ctx?.moved) {
      Service.syncWorldToPeers();
      Service.notify({ redrawMap: true });
    }
    return true;
  },

  collectMarqueeSelectedTiles(box, { filter, shift }) {
    if (filter !== 'all' && filter !== 'tiles') {
      if (!shift) Service.setSelectedMapTiles([]);
      return;
    }
    const activeTiles = Selector.getActiveMapTiles(Service.state, { includeHidden: true });
    const hits = findMapTilesInRect(activeTiles, box, { excludeLocked: true }).map((t) => t.id);
    if (shift) {
      const merged = new Set([...(Service.state.selectedMapTileIds || []), ...hits]);
      Service.setSelectedMapTiles(Array.from(merged));
    } else {
      Service.setSelectedMapTiles(hits);
    }
  }
};
