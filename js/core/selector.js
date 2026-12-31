/* ==========================================================================
   SELECTOR: CONSULTAS PURAS DE COORDENADAS, RAYCASTING 2D Y SERIALIZACIÓN
   ========================================================================== */

import { createDefaultGmScreen } from '../data/gmScreenPresets.js?v=20261227a1';
import { sanitizeJournalBlockForSeat } from '../utils/journalBlockModel.js?v=20261227a1';
import { normalizeGridConfig, snapToGrid } from '../utils/gridGeometry.js?v=20261227a1';
import { normalizeWeatherType } from '../utils/weatherEngine.js?v=20261227a1';
import {
  castVisibilityRay,
  clipSegmentToRect,
  collectUniqueRayAngles,
  findWallNearPoint,
  isWallBlockingSight,
  isWallOpenDoor,
  normalizeWallKind,
  redactWallsForPlayer
} from '../utils/wallGeometry.js?v=20261227a1';
import {
  FULL_MAP_LOS_PX,
  NIGHT_DETECTION_METERS,
  normalizeAmbientLight,
  normalizeMapLight,
  normalizeSceneLighting,
  normalizeVisionConfig,
  resolveEffectiveTokenVisionMeters,
  resolveTokenVisionMeters,
  resolveTokenLightMeters,
  metersToPixels
} from '../utils/lightingModel.js?v=20261227a1';
import {
  canSeatSeeJournalBlock,
  collectPlayerAuthorizedMedia,
  collectReferencedMediaIds,
  filterVisibleMapLights,
  filterVisibleMapNotes,
  filterVisibleMapTiles,
  filterVisibleMapZones,
  getSeatAllowedTokenIds,
  hashMediaSource,
  normalizeMediaAssets,
  redactCombatForSeat,
  redactTokenForNonOwner
} from '../utils/worldRedaction.js?v=20261227a1';
import {
  getMapZoneBounds,
  getMapZonePolygon,
  getZoneVirtualLight,
  getZoneVirtualWallSegments,
  normalizeMapZone
} from '../utils/mapZoneModel.js?v=20261227a1';
import { normalizeMapTile } from '../utils/mapTileModel.js?v=20261227a1';
import { FormulaSelectorMethods } from '../utils/formulaSelector.js?v=20261227a1';
import { SheetSchemaSelectorMethods } from '../utils/sheetSchemaSelector.js?v=20261227a1';
import { TokenPathGeometryMethods } from '../utils/tokenPathGeometry.js?v=20261227a1';

export const Selector = {
  ...FormulaSelectorMethods,
  ...SheetSchemaSelectorMethods,
  ...TokenPathGeometryMethods,
  screenToWorld(state, clientX, clientY) {
    return {
      x: (clientX - state.camera.x) / state.camera.zoom,
      y: (clientY - state.camera.y) / state.camera.zoom
    };
  },

  snapPosition(state, wx, wy, sizeCells = 1) {
    return snapToGrid(state?.grid, wx, wy, sizeCells);
  },

  getSelectedToken(state) {
    return state.tokens.find((t) => t.id === state.selectedTokenId) || null;
  },

  distToSegment(px, py, x1, y1, x2, y2) {
    const l2 = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1);
    if (l2 === 0) return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
  },

  getTokensInArea(state, area) {
    if (!area || !state) return [];
    const cs = Number(state.grid?.cellSize) || 80;
    const shape = area.shape || 'circle';
    const numOr = (v, fb) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : fb);
    const x1 = numOr(area.x1, 0);
    const y1 = numOr(area.y1, 0);
    const x2 = numOr(area.x2, x1);
    const y2 = numOr(area.y2, y1);
    const radiusPx = Math.max(1, Number(area.radiusPx) || Math.hypot(x2 - x1, y2 - y1) || cs);
    const coneAng = Math.atan2(y2 - y1, x2 - x1);

    return (state.tokens || []).filter((t) => {
      if (t.hidden && state.role !== 'gm') return false;
      const tokHalf = ((Number(t.size) || 1) * cs) / 2;

      if (shape === 'cube') {
        const halfSide = radiusPx / 2;
        return (
          Math.abs(t.x - x1) <= halfSide + tokHalf * 0.5 &&
          Math.abs(t.y - y1) <= halfSide + tokHalf * 0.5
        );
      }
      if (shape === 'line') {
        const halfW = cs * 0.5 + tokHalf * 0.45;
        return this.distToSegment(t.x, t.y, x1, y1, x2, y2) <= halfW;
      }
      if (shape === 'cone') {
        const d = Math.hypot(t.x - x1, t.y - y1);
        if (d > radiusPx + tokHalf * 0.5) return false;
        if (d <= tokHalf * 0.65) return true;
        let diff = Math.atan2(t.y - y1, t.x - x1) - coneAng;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const tol = 0.46 + Math.atan2(tokHalf * 0.5, d);
        return Math.abs(diff) <= tol;
      }
      return Math.hypot(t.x - x1, t.y - y1) <= radiusPx + tokHalf * 0.6;
    });
  },

  findDoorNearPoint(state, wx, wy, maxDist = 22) {
    const doorModes = state?.role === 'gm' ? ['normal', 'secret'] : ['normal'];
    return findWallNearPoint(state?.walls || [], wx, wy, maxDist, { doorModes });
  },

  /**
   * Checks whether a player (or seat) has at least one controlled token within
   * melee/adjacency reach of a door segment with an unobstructed path.
   * GM is always unrestricted.
   */
  canPlayerReachDoor(state, door, seatKey = '') {
    if (!state || !door) return false;
    if (!seatKey && state.role === 'gm') return true;

    const assignedIds = seatKey ? getSeatAllowedTokenIds(state, seatKey) : this.getPlayerAssignedTokenIds(state);
    const allies = (state.tokens || []).filter((t) => t && !t.hidden && t.isAlly !== false);
    const controlled = assignedIds.length > 0 ? allies.filter((t) => assignedIds.includes(t.id)) : allies;
    if (controlled.length === 0) return false;

    const cellSize = normalizeGridConfig(state.grid).cellSize;
    const margin = cellSize * 0.25;
    const blockingWalls = (state.walls || []).filter(
      (w) => w && w.id !== door.id && normalizeWallKind(w.kind) !== 'terrain' && !isWallOpenDoor(w)
    );

    const ccw = (ax, ay, bx, by, cx, cy) => (cy - ay) * (bx - ax) > (by - ay) * (cx - ax);
    const intersects = (ax, ay, bx, by, cx, cy, dx, dy) =>
      ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
      ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy);

    const dx = door.x2 - door.x1;
    const dy = door.y2 - door.y1;
    const l2 = dx * dx + dy * dy;

    const segmentHitsBox = (minX, minY, maxX, maxY) => {
      let t0 = 0;
      let t1 = 1;
      const p = [-dx, dx, -dy, dy];
      const q = [door.x1 - minX, maxX - door.x1, door.y1 - minY, maxY - door.y1];
      for (let i = 0; i < 4; i++) {
        if (p[i] === 0) {
          if (q[i] < 0) return false;
        } else {
          const r = q[i] / p[i];
          if (p[i] < 0) {
            if (r > t1) return false;
            if (r > t0) t0 = r;
          } else {
            if (r < t0) return false;
            if (r < t1) t1 = r;
          }
        }
      }
      return t0 <= t1;
    };

    for (const tok of controlled) {
      const half = Math.max(1, Number(tok.size) || 1) * cellSize * 0.5 + margin;
      if (!segmentHitsBox(tok.x - half, tok.y - half, tok.x + half, tok.y + half)) continue;

      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((tok.x - door.x1) * dx + (tok.y - door.y1) * dy) / l2));
      const cx = door.x1 + t * dx;
      const cy = door.y1 + t * dy;
      const tx = tok.x + (cx - tok.x) * 0.96;
      const ty = tok.y + (cy - tok.y) * 0.96;
      const blocked = blockingWalls.some((w) => intersects(tok.x, tok.y, tx, ty, w.x1, w.y1, w.x2, w.y2));
      if (!blocked) return true;
    }
    return false;
  },

  // Raycasting 2D: calcula el polígono de visibilidad alrededor de (ox, oy) hasta radius
  computeVisibilityPolygon(origin, radius, walls) {
    const ox = origin.x;
    const oy = origin.y;
    const R = Math.max(16, Number(radius) || 520);
    const minX = ox - R;
    const maxX = ox + R;
    const minY = oy - R;
    const maxY = oy + R;

    // Segmentos activos (muros sólidos, terrenos/pilares, puertas cerradas + caja delimitadora)
    const segments = [
      { x1: minX, y1: minY, x2: maxX, y2: minY, kind: 'wall' },
      { x1: maxX, y1: minY, x2: maxX, y2: maxY, kind: 'wall' },
      { x1: maxX, y1: maxY, x2: minX, y2: maxY, kind: 'wall' },
      { x1: minX, y1: maxY, x2: minX, y2: minY, kind: 'wall' }
    ];

    for (const w of walls || []) {
      if (!isWallBlockingSight(w)) continue;
      if (Math.max(w.x1, w.x2) < minX || Math.min(w.x1, w.x2) > maxX) continue;
      if (Math.max(w.y1, w.y2) < minY || Math.min(w.y1, w.y2) > maxY) continue;
      const clipped = clipSegmentToRect(w.x1, w.y1, w.x2, w.y2, minX, minY, maxX, maxY);
      if (clipped) {
        segments.push({ ...w, x1: clipped.x1, y1: clipped.y1, x2: clipped.x2, y2: clipped.y2 });
      }
    }

    // Recolectar ángulos únicos deduplicados hacia vértices compartidos (±eps)
    const angles = collectUniqueRayAngles(ox, oy, segments, 0.00015);
    const maxT = R * 1.45;
    const hits = [];
    for (let i = 0; i < angles.length; i++) {
      const angle = angles[i];
      const hit = castVisibilityRay(ox, oy, Math.cos(angle), Math.sin(angle), maxT, segments);
      hits.push({ angle, x: hit.x, y: hit.y });
    }

    hits.sort((a, b) => a.angle - b.angle);
    return hits;
  },

  isPointInPolygon(pt, poly) {
    if (!poly || poly.length < 3) return false;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x;
      const yi = poly[i].y;
      const xj = poly[j].x;
      const yj = poly[j].y;
      const intersect =
        yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  },

  getSystemVisionConfig(state) {
    return normalizeVisionConfig(state?.systemConfig?.vision || {});
  },

  getSceneLightingConfig(state, sceneKey) {
    const key = sceneKey || state?.activeMapKey || state?.mapId || 'bastion';
    const visCfg = this.getSystemVisionConfig(state);
    return normalizeSceneLighting(state?.sceneLighting?.[key], {
      dynamicLighting: state?.dynamicLighting ?? true,
      rememberExplored: visCfg.rememberExplored
    });
  },

  getActiveAmbientLight(state) {
    const key = state?.activeMapKey || state?.mapId || 'bastion';
    return normalizeAmbientLight(state?.sceneAmbientLight || state?.sceneLighting?.[key]?.ambient, 'day');
  },

  getActiveMapLights(state, { includeDisabled = false, includeZoneLights = false } = {}) {
    const key = state?.activeMapKey || state?.mapId || 'bastion';
    const raw = Array.isArray(state?.mapLights) ? state.mapLights : [];
    const out = [];
    for (const item of raw) {
      if (!item) continue;
      const norm = normalizeMapLight(item, key);
      if (!norm.id) continue;
      if (norm.sceneKey !== key) continue;
      if (!includeDisabled && norm.enabled === false) continue;
      out.push(norm);
    }
    if (includeZoneLights) {
      const zones = this.getActiveMapZones(state, { includeHidden: false });
      for (const z of zones) {
        const vl = getZoneVirtualLight(z);
        if (vl) out.push(vl);
      }
    }
    return out;
  },

  getEffectiveVisionWalls(state) {
    const base = Array.isArray(state?.walls) ? state.walls : [];
    const zones = this.getActiveMapZones(state, { includeHidden: false });
    let extra = null;
    for (const z of zones) {
      if (z.borderWall === 'none') continue;
      const segs = getZoneVirtualWallSegments(z);
      if (segs.length > 0) {
        if (!extra) extra = [...base];
        extra.push(...segs);
      }
    }
    return extra || base;
  },

  getEffectiveWalls(state) {
    return this.getEffectiveVisionWalls(state);
  },

  getActiveMapZones(state, { includeHidden = false } = {}) {
    const key = state?.activeMapKey || state?.mapId || 'bastion';
    const raw = Array.isArray(state?.mapZones) ? state.mapZones : [];
    const out = [];
    for (const item of raw) {
      if (!item) continue;
      const norm = normalizeMapZone(item, key);
      if (!norm.id) continue;
      if (norm.sceneKey !== key) continue;
      if (!includeHidden && norm.hidden === true) continue;
      out.push(norm);
    }
    return out;
  },

  getActiveMapTiles(state, { includeHidden = false } = {}) {
    const key = state?.activeMapKey || state?.mapId || 'bastion';
    const raw = Array.isArray(state?.mapTiles) ? state.mapTiles : [];
    const out = [];
    for (const item of raw) {
      if (!item) continue;
      const norm = normalizeMapTile(item, key);
      if (!norm.id) continue;
      if (norm.sceneKey !== key) continue;
      if (!includeHidden && norm.hidden === true) continue;
      out.push(norm);
    }
    return out;
  },

  _ensureVisPolyCache(walls) {
    const list = Array.isArray(walls) ? walls : [];
    let wallsSig = `${list.length}`;
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (!isWallBlockingSight(w)) continue;
      wallsSig += `|${w.x1},${w.y1},${w.x2},${w.y2},${w.kind === 'terrain' ? 't' : 's'}`;
    }
    if (!this._visPolyCache) this._visPolyCache = new Map();
    if (this._visPolyCacheWallsSig !== wallsSig) {
      this._visPolyCache.clear();
      this._visPolyCacheWallsSig = wallsSig;
    }
    return list;
  },

  _getCachedVisPoly(cacheKey, origin, radius, walls) {
    let poly = this._visPolyCache.get(cacheKey);
    if (!poly) {
      poly = this.computeVisibilityPolygon(origin, radius, walls);
      if (this._visPolyCache.size > 96) {
        const oldest = this._visPolyCache.keys().next().value;
        if (oldest !== undefined) this._visPolyCache.delete(oldest);
      }
      this._visPolyCache.set(cacheKey, poly);
    }
    return poly;
  },

  getActiveLightPolygons(state) {
    const grid = normalizeGridConfig(state?.grid);
    const walls = this._ensureVisPolyCache(this.getEffectiveVisionWalls(state));
    const mapLights = this.getActiveMapLights(state, { includeDisabled: false, includeZoneLights: false });
    const litZones = this.getActiveMapZones(state, { includeHidden: false }).filter((z) => z.emitLight);
    const tokens = Array.isArray(state?.tokens) ? state.tokens : [];
    const sceneKey = state?.activeMapKey || state?.mapId || 'bastion';

    let sig = `${sceneKey}|${grid.cellSize}|${grid.metersPerUnit}|${this._visPolyCacheWallsSig || ''}`;
    for (let i = 0; i < mapLights.length; i++) {
      const ml = mapLights[i];
      sig += `;ml:${ml.id},${Math.round(ml.x * 2)},${Math.round(ml.y * 2)},${ml.radiusMeters},${ml.tone},${ml.animation}`;
    }
    for (let i = 0; i < litZones.length; i++) {
      const z = litZones[i];
      sig += `;zl:${z.id},${z.x},${z.y},${z.w},${z.h},${(z.points || []).length},${z.lightRadiusMeters},${z.tone},${z.fx}`;
    }
    const litTokens = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok || tok.hidden) continue;
      const lightMeters = resolveTokenLightMeters(tok);
      if (lightMeters <= 0) continue;
      litTokens.push({ tok, lightMeters });
      sig += `;tl:${tok.id},${Math.round(tok.x * 2)},${Math.round(tok.y * 2)},${tok.size || 1},${lightMeters}`;
    }

    if (this._activeLightPolysSig === sig && Array.isArray(this._activeLightPolysCache)) {
      return this._activeLightPolysCache;
    }

    const out = [];

    for (const ml of mapLights) {
      const radiusPx = metersToPixels(ml.radiusMeters, grid);
      if (radiusPx <= 0) continue;
      const lightWalls = ml.sourceZoneId ? walls.filter((w) => w?.sourceZoneId !== ml.sourceZoneId) : walls;
      const cacheKey = `ml|${ml.id}|${Math.round(ml.x * 2)}|${Math.round(ml.y * 2)}|${Math.round(radiusPx * 2)}`;
      const poly = this._getCachedVisPoly(cacheKey, { x: ml.x, y: ml.y }, radiusPx, lightWalls);
      out.push({
        id: ml.id,
        kind: 'map',
        sourceZoneId: ml.sourceZoneId || '',
        x: ml.x,
        y: ml.y,
        radiusPx,
        radiusMeters: ml.radiusMeters,
        tone: ml.tone,
        animation: ml.animation || 'steady',
        flicker: ml.flicker,
        poly
      });
    }

    for (const z of litZones) {
      const zonePoly = getMapZonePolygon(z);
      if (zonePoly.length < 3) continue;
      const b = getMapZoneBounds(z);
      const cx = Math.round(b.x + b.w / 2);
      const cy = Math.round(b.y + b.h / 2);
      const radiusMeters = Number(z.lightRadiusMeters) > 0 ? Number(z.lightRadiusMeters) : 9;
      const edgeRadiusPx = metersToPixels(radiusMeters, grid);
      const clipRadiusPx = Math.hypot(b.w, b.h) * 0.5 + edgeRadiusPx;
      const zoneWalls = walls.filter((w) => w?.sourceZoneId !== z.id);
      const cacheKey = `za|${z.id}|${cx}|${cy}|${Math.round(clipRadiusPx * 2)}`;
      const poly = this._getCachedVisPoly(cacheKey, { x: cx, y: cy }, clipRadiusPx, zoneWalls);
      const toneMap = { slate: 'neutral', amber: 'warm', emerald: 'cool', cyan: 'cool', violet: 'magic', rose: 'danger' };
      out.push({
        id: `za-${z.id}`,
        kind: 'zone-area',
        sourceZoneId: z.id,
        x: cx,
        y: cy,
        radiusPx: clipRadiusPx,
        edgeRadiusPx,
        radiusMeters,
        tone: toneMap[z.tone] || 'warm',
        animation: z.fx === 'sparks' ? 'flame' : 'steady',
        flicker: z.fx === 'sparks',
        poly,
        zonePoly,
        zoneRect: z.shape === 'rect' ? { x: z.x, y: z.y, w: z.w, h: z.h, r: 12 } : null
      });
    }

    for (const { tok, lightMeters } of litTokens) {
      const occupiedHalfPx = Math.max(1, Number(tok.size) || 1) * grid.cellSize * 0.5;
      const radiusPx = occupiedHalfPx + metersToPixels(lightMeters, grid);
      if (radiusPx <= 0) continue;
      const cacheKey = `tl|${tok.id}|${Math.round(tok.x * 2)}|${Math.round(tok.y * 2)}|${Math.round(radiusPx * 2)}`;
      const poly = this._getCachedVisPoly(cacheKey, { x: tok.x, y: tok.y }, radiusPx, walls);
      out.push({
        id: tok.id,
        kind: 'token',
        x: tok.x,
        y: tok.y,
        occupiedHalfPx,
        radiusPx,
        radiusMeters: lightMeters,
        tone: 'warm',
        flicker: true,
        poly
      });
    }

    this._activeLightPolysSig = sig;
    this._activeLightPolysCache = out;
    return out;
  },

  getAlliedVisibilityPolygons(state, seatKey = '') {
    const visionCfg = this.getSystemVisionConfig(state);
    const grid = normalizeGridConfig(state?.grid);
    const ambient = this.getActiveAmbientLight(state);
    let viewers = (state?.tokens || []).filter((t) => !t.hidden && t.isAlly !== false);

    if (visionCfg.visionMode === 'individual' && (seatKey || state?.role === 'player')) {
      const assignedIds = seatKey ? getSeatAllowedTokenIds(state, seatKey) : this.getPlayerAssignedTokenIds(state);
      if (assignedIds.length > 0) {
        const assignedSet = new Set(assignedIds);
        viewers = viewers.filter((t) => assignedSet.has(t.id));
      }
    }

    const walls = this._ensureVisPolyCache(this.getEffectiveVisionWalls(state));
    const out = [];
    for (const tok of viewers) {
      const visionMeters = resolveTokenVisionMeters(tok, visionCfg);
      const lightMeters = resolveTokenLightMeters(tok);
      const eff = resolveEffectiveTokenVisionMeters(tok, visionCfg, ambient);
      const radius = eff.fullMapSight ? FULL_MAP_LOS_PX : metersToPixels(eff.sightMeters, grid);
      if (radius <= 0) continue;
      const occupiedHalfPx = Math.max(1, Number(tok.size) || 1) * grid.cellSize * 0.5;
      const lightRadiusPx = lightMeters > 0 ? occupiedHalfPx + metersToPixels(lightMeters, grid) : 0;
      const darkvisionRadiusPx = eff.darkvisionMeters > 0 ? occupiedHalfPx + metersToPixels(eff.darkvisionMeters, grid) : 0;
      const minSelfClearPx = eff.fullMapSight ? occupiedHalfPx + grid.cellSize * 0.5 : 0;
      const nightDetectRadiusPx =
        ambient === 'night' && eff.fullMapSight
          ? visionCfg.nightDetectionMeters > 0
            ? occupiedHalfPx + metersToPixels(visionCfg.nightDetectionMeters, grid)
            : occupiedHalfPx + grid.cellSize * 0.5
          : 0;
      const cacheKey = `${tok.id}|${Math.round(tok.x * 2)}|${Math.round(tok.y * 2)}|${Math.round(radius * 2)}`;
      const poly = this._getCachedVisPoly(cacheKey, { x: tok.x, y: tok.y }, radius, walls);
      out.push({
        token: tok,
        radius,
        occupiedHalfPx,
        nightDetectRadiusPx,
        fullMapSight: eff.fullMapSight,
        visionRadiusPx: metersToPixels(visionMeters, grid),
        lightRadiusPx,
        clearRadiusPx:
          eff.fullMapSight && ambient !== 'darkness'
            ? FULL_MAP_LOS_PX
            : Math.max(lightRadiusPx, minSelfClearPx),
        darkvisionRadiusPx,
        darkvision: eff.darkvisionMeters > 0,
        poly
      });
    }
    return out;
  },

  /**
   * Resolves tokens visible on the board for the current role or a specific player seat,
   * enforcing hidden flag, dynamic lighting LoS polygons, and pitch-darkness light rules.
   */
  getVisibleTokensForSeat(state, seatKey = '') {
    const tokens = Array.isArray(state?.tokens) ? state.tokens : [];
    if (!seatKey && state?.role === 'gm') return tokens;
    const visSources = state?.dynamicLighting ? this.getAlliedVisibilityPolygons(state, seatKey) : null;
    const ambient = this.getActiveAmbientLight(state);
    const isPitchDark = Boolean(state?.dynamicLighting && ambient === 'darkness');
    const isNight = Boolean(state?.dynamicLighting && ambient === 'night');
    const lightPolys = isPitchDark || isNight ? this.getActiveLightPolygons(state) : null;
    const visionCfg = isNight ? this.getSystemVisionConfig(state) : null;
    const nightDetectPx = isNight
      ? metersToPixels(visionCfg.nightDetectionMeters, normalizeGridConfig(state?.grid))
      : 0;

    return tokens.filter((t) => {
      if (!t || t.hidden) return false;
      if (visSources && t.isAlly === false) {
        return visSources.some((src) => {
          const dist = Math.hypot(t.x - src.token.x, t.y - src.token.y);
          if (dist > src.radius || !this.isPointInPolygon({ x: t.x, y: t.y }, src.poly)) {
            return false;
          }
          if (!isPitchDark && !isNight) return true;
          const nightRangePx = nightDetectPx > 0 ? (src.occupiedHalfPx || 0) + nightDetectPx : 0;
          const selfSightPx = isPitchDark
            ? Math.max(src.clearRadiusPx || 0, src.darkvisionRadiusPx || 0)
            : Math.max(nightRangePx, src.lightRadiusPx || 0, src.darkvisionRadiusPx || 0);
          if (dist <= selfSightPx) return true;
          return lightPolys.some(
            (lp) =>
              Math.hypot(t.x - lp.x, t.y - lp.y) <= lp.radiusPx &&
              this.isPointInPolygon({ x: t.x, y: t.y }, lp.poly)
          );
        });
      }
      return true;
    });
  },

  /**
   * Computes snapshot dimensions equal to ~1/4 of viewport area (0.5x per axis),
   * clamped within [minDim, maxDim] on the longest side while preserving aspect ratio.
   */
  computeQuarterViewportDimensions(viewportW, viewportH, maxDim = 720, minDim = 320) {
    const vw = Math.max(1, Number(viewportW) || 1280);
    const vh = Math.max(1, Number(viewportH) || 720);
    let w = vw * 0.5;
    let h = vh * 0.5;
    const longest = Math.max(w, h);
    if (longest > maxDim) {
      const k = maxDim / longest;
      w *= k;
      h *= k;
    } else if (longest < minDim) {
      const k = minDim / longest;
      w *= k;
      h *= k;
    }
    return {
      width: Math.max(1, Math.round(w)),
      height: Math.max(1, Math.round(h))
    };
  },

  getPlayerInvites(state) {
    const list = state?.playerInvites;
    return Array.isArray(list) ? list : [];
  },

  getActiveInvite(state) {
    const list = this.getPlayerInvites(state);
    if (!state?.activeInviteId) return null;
    return list.find((i) => i.id === state.activeInviteId) || null;
  },

  getPlayerAssignedTokenIds(state) {
    if (state?.role !== 'player') return (state?.tokens || []).map((t) => t.id);
    const inv = this.getActiveInvite(state);
    if (!inv) return [];
    const tokens = Array.isArray(state?.tokens) ? state.tokens : [];
    const allowed = new Set(tokens.filter((t) => t && t.isAlly !== false).map((t) => t.id));
    const assigned = (Array.isArray(inv.tokenIds) ? inv.tokenIds : []).filter((id) => allowed.has(id));
    const shared = tokens
      .filter((t) => t && t.isAlly !== false && !t.hidden && t.sharedControl === true)
      .map((t) => t.id);
    return [...new Set([...assigned, ...shared])];
  },

  isSpectator(state) {
    return state?.role === 'player' && this.getPlayerAssignedTokenIds(state).length === 0;
  },

  isNarrativeScene(state) {
    return state?.sceneMode === 'narrative';
  },

  getGmScreenState(state) {
    const raw = state?.gmScreen;
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tabs) || raw.tabs.length === 0) {
      return createDefaultGmScreen('free');
    }
    const tabs = raw.tabs
      .filter((t) => t && t.id)
      .map((t) => ({
        id: String(t.id),
        label: String(t.label || 'Pestaña').trim() || 'Pestaña',
        allowCompendium: Boolean(t.allowCompendium)
      }));
    const validTabIds = new Set(tabs.map((t) => t.id));
    const activeTabId = validTabIds.has(raw.activeTabId) ? raw.activeTabId : (tabs[0]?.id || 'table');
    return {
      activeTabId,
      tabs,
      widgets: Array.isArray(raw.widgets) ? raw.widgets : [],
      pins: Array.isArray(raw.pins) ? raw.pins : [],
      clocks: Array.isArray(raw.clocks) ? raw.clocks : [],
      notes: Array.isArray(raw.notes) ? raw.notes : [],
      tables: Array.isArray(raw.tables) ? raw.tables : [],
      references: Array.isArray(raw.references) ? raw.references : []
    };
  },

  getGmStagingTabs(state) {
    const gm = this.getGmScreenState(state);
    const stagingTabIds = new Set(
      gm.widgets.filter((w) => w && w.type === 'staging' && w.enabled !== false).map((w) => w.tabId)
    );
    const eligible = gm.tabs.filter((t) => t.allowCompendium || stagingTabIds.has(t.id));
    return eligible.length > 0 ? eligible : (gm.tabs[0] ? [gm.tabs[0]] : []);
  },

  getPublicClocks(state) {
    const mapClock = (c) => {
      const k = this.normalizeStatKey(c.key || '');
      return {
        id: String(c.id),
        label: String(c.label || 'Reloj'),
        kind: c.kind === 'counter' ? 'counter' : 'clock',
        segments: Math.max(2, Math.min(12, Number(c.segments) || 6)),
        value: Math.max(0, Number(c.value) || 0),
        color: String(c.color || '#8b5cf6'),
        ...(k ? { key: k } : {})
      };
    };
    if (state?.role === 'gm' && state?.gmScreen && Array.isArray(state.gmScreen.clocks)) {
      return state.gmScreen.clocks.filter((c) => c && c.isPublic === true).map(mapClock);
    }
    return Array.isArray(state?.publicClocks) ? state.publicClocks.map(mapClock) : [];
  },

  getTableCounterVars(state) {
    const out = {};
    const list =
      state?.role === 'gm' && state?.gmScreen && Array.isArray(state.gmScreen.clocks)
        ? state.gmScreen.clocks
        : this.getPublicClocks(state);
    for (const c of list) {
      if (!c) continue;
      const k = this.normalizeStatKey(c.key || '');
      if (!k) continue;
      out[k] = Math.max(0, Number(c.value) || 0);
    }
    return out;
  },

  extractJournalForSeat(state, seatKey) {
    const journal = state?.journal || {};
    const assets = state?.mediaAssets || {};
    const gmNotes = Array.isArray(journal.gmNotes) ? journal.gmNotes : [];
    const receivedReveals = [];

    if (seatKey) {
      for (const note of gmNotes) {
        if (!note || typeof note !== 'object') continue;
        const revealed = Boolean(
          note.revealedTo?.all ||
          (Array.isArray(note.revealedTo?.seatKeys) && note.revealedTo.seatKeys.includes(seatKey))
        );
        if (!revealed) continue;
        const visibleBlocks = (Array.isArray(note.blocks) ? note.blocks : [])
          .filter((b) => canSeatSeeJournalBlock(b, seatKey))
          .map((b) => sanitizeJournalBlockForSeat(b));
        const allowMedia = note.revealMedia !== false;
        const mediaId = allowMedia ? String(note.mediaId || '') : '';
        const imageUrl = allowMedia ? ((mediaId && assets[mediaId]?.url) || String(note.imageUrl || '')) : '';
        if (!visibleBlocks.length && !mediaId && !imageUrl) continue;
        receivedReveals.push({
          id: String(note.id || ''),
          title: String(note.title || 'Nota'),
          gmFolder: String(note.folder || ''),
          mediaId,
          imageUrl,
          blocks: visibleBlocks,
          updatedAt: Number(note.updatedAt) || 0
        });
      }
    }

    const rawPj = seatKey && journal.playerJournals && journal.playerJournals[seatKey];
    const playerJournal = rawPj && typeof rawPj === 'object'
      ? JSON.parse(JSON.stringify({
          folders: Array.isArray(rawPj.folders) ? rawPj.folders : [],
          notes: Array.isArray(rawPj.notes) ? rawPj.notes : [],
          revealedAnnotations: rawPj.revealedAnnotations && typeof rawPj.revealedAnnotations === 'object'
            ? rawPj.revealedAnnotations
            : {}
        }))
      : { folders: [], notes: [], revealedAnnotations: {} };

    return { receivedReveals, playerJournal };
  },

  extractWorldForSeat(state, seatKey) {
    return this.extractSerializableWorld(state, { includePrivateGm: false, forSeatKey: seatKey || '' });
  },

  extractSerializableWorld(state, { includePrivateGm = false, forSeatKey = null } = {}) {
    const rawAssets = normalizeMediaAssets(state.mediaAssets);
    if (includePrivateGm) {
      const refs = collectReferencedMediaIds(state);
      const retainedAssets = {};
      for (const [id, asset] of Object.entries(rawAssets)) {
        const urlHash = asset?.url ? hashMediaSource(asset.url) : '';
        if (refs.has(id) || (urlHash && refs.has(urlHash))) {
          retainedAssets[id] = asset;
        }
      }
      const rawJournal = state.journal || {};
      const world = {
        moduleTitle: state.room.moduleTitle,
        hostTableAudioUnlocked: Boolean(state.room?.hostTableAudioUnlocked),
        playerInvites: JSON.parse(JSON.stringify(this.getPlayerInvites(state))),
        ruleset: state.ruleset || 'free',
        systemConfig: JSON.parse(JSON.stringify(state.systemConfig || {})),
        sheetSchema: JSON.parse(JSON.stringify(state.sheetSchema || [])),
        deck: state.deck ? JSON.parse(JSON.stringify(state.deck)) : null,
        mapId: state.mapId,
        activeMapKey: state.activeMapKey || state.mapId || 'empty',
        sceneMode: state.sceneMode === 'narrative' ? 'narrative' : 'tactical',
        sceneWeather: normalizeWeatherType(state.sceneWeather),
        sceneWeathers: JSON.parse(JSON.stringify(state.sceneWeathers || {})),
        sceneBgColor: String(state.sceneBgColor || ''),
        customMapUrl: state.customMapUrl,
        customMapSourceUrl: state.customMapSourceUrl || '',
        mapGrids: JSON.parse(JSON.stringify(state.mapGrids || {})),
        notes: JSON.parse(JSON.stringify(state.notes || [])),
        combat: JSON.parse(JSON.stringify(state.combat || { active: false, round: 1, turnIndex: 0, order: [] })),
        dynamicLighting: Boolean(state.dynamicLighting),
        sceneAmbientLight: this.getActiveAmbientLight(state),
        rememberExplored: state.rememberExplored !== false,
        exploredMask: String(state.exploredMask || ''),
        exploredRev: Math.max(0, Math.trunc(Number(state.exploredRev) || 0)),
        walls: JSON.parse(JSON.stringify(state.walls || [])),
        mapLights: JSON.parse(JSON.stringify(state.mapLights || [])),
        mapZones: JSON.parse(JSON.stringify(state.mapZones || [])),
        mapTiles: JSON.parse(JSON.stringify(state.mapTiles || [])),
        grid: { ...state.grid },
        customActors: JSON.parse(JSON.stringify(state.customActors || [])),
        customItems: JSON.parse(JSON.stringify(state.customItems || [])),
        customMaps: JSON.parse(JSON.stringify(state.customMaps || [])),
        customPropPacks: JSON.parse(JSON.stringify(state.customPropPacks || [])),
        customProps: JSON.parse(JSON.stringify(state.customProps || [])),
        compendiumFolders: JSON.parse(JSON.stringify(state.compendiumFolders || { actors: [], items: [], maps: [] })),
        compendiumFolderOverrides: JSON.parse(
          JSON.stringify(state.compendiumFolderOverrides || { actors: {}, items: {}, maps: {} })
        ),
        tokens: JSON.parse(JSON.stringify(state.tokens || [])),
        strokes: JSON.parse(JSON.stringify(state.strokes || [])),
        publicClocks: this.getPublicClocks(state),
        mediaAssets: retainedAssets,
        journal: JSON.parse(JSON.stringify({
          gmFolders: Array.isArray(rawJournal.gmFolders) ? rawJournal.gmFolders : [],
          gmNotes: Array.isArray(rawJournal.gmNotes) ? rawJournal.gmNotes : [],
          playerJournals: rawJournal.playerJournals && typeof rawJournal.playerJournals === 'object'
            ? rawJournal.playerJournals
            : {}
        })),
        sceneLayers: JSON.parse(JSON.stringify(state.sceneLayers || {})),
        sceneLighting: JSON.parse(JSON.stringify(state.sceneLighting || {}))
      };
      if (state.gmScreen) {
        world.gmScreen = JSON.parse(JSON.stringify(state.gmScreen));
      }
      return world;
    }

    const effectiveSeat = forSeatKey || (state?.role === 'player' ? (state.activeInviteId || '') : '');
    const allowedIds = new Set(effectiveSeat ? getSeatAllowedTokenIds(state, effectiveSeat) : []);
    const redactedTokens = (state.tokens || [])
      .filter((tok) => tok && (!tok.hidden || allowedIds.has(tok.id)))
      .map((tok) => (allowedIds.has(tok.id) ? JSON.parse(JSON.stringify(tok)) : redactTokenForNonOwner(tok)));
    const visibleTokenIds = new Set(this.getVisibleTokensForSeat(state, effectiveSeat).map((t) => t.id));
    const authMedia = collectPlayerAuthorizedMedia(state, effectiveSeat, { visibleTokenIds });
    const seatAssets = {};
    for (const item of authMedia) {
      if (item.mediaId && rawAssets[item.mediaId]) {
        seatAssets[item.mediaId] = rawAssets[item.mediaId];
      } else if (item.mediaId && item.url) {
        seatAssets[item.mediaId] = {
          id: item.mediaId,
          url: item.url,
          label: item.label || 'Imagen',
          kind: item.kind || 'token',
          createdAt: 0
        };
      }
    }

    const wireWorld = {
      _redactedWorld: true,
      moduleTitle: state.room.moduleTitle,
      hostTableAudioUnlocked: Boolean(state.room?.hostTableAudioUnlocked),
      playerInvites: JSON.parse(JSON.stringify(this.getPlayerInvites(state))),
      ruleset: state.ruleset || 'free',
      systemConfig: JSON.parse(JSON.stringify(state.systemConfig || {})),
      sheetSchema: JSON.parse(JSON.stringify(state.sheetSchema || [])),
      deck: state.deck ? JSON.parse(JSON.stringify(state.deck)) : null,
      mapId: state.mapId,
      activeMapKey: state.activeMapKey || state.mapId || 'empty',
      sceneMode: state.sceneMode === 'narrative' ? 'narrative' : 'tactical',
      sceneWeather: normalizeWeatherType(state.sceneWeather),
      sceneBgColor: String(state.sceneBgColor || ''),
      customMapUrl: state.customMapUrl,
      mapGrids: JSON.parse(JSON.stringify(state.mapGrids || {})),
      notes: filterVisibleMapNotes(state.notes, false),
      combat: redactCombatForSeat(state.combat, state.tokens, state.systemConfig?.combatTrackerPublic !== false),
      dynamicLighting: Boolean(state.dynamicLighting),
      sceneAmbientLight: this.getActiveAmbientLight(state),
      rememberExplored: state.rememberExplored !== false,
      exploredMask: String(state.exploredMask || ''),
      exploredRev: Math.max(0, Math.trunc(Number(state.exploredRev) || 0)),
      walls: redactWallsForPlayer(state.walls || []),
      mapLights: filterVisibleMapLights(state.mapLights, state.activeMapKey || state.mapId || 'bastion', {
        includeDisabled: false
      }),
      mapZones: filterVisibleMapZones(state.mapZones, state.activeMapKey || state.mapId || 'bastion', {
        includeHidden: false
      }),
      mapTiles: filterVisibleMapTiles(state.mapTiles, state.activeMapKey || state.mapId || 'bastion', {
        includeHidden: false
      }),
      grid: { ...state.grid },
      customActors: [],
      customItems: [],
      customMaps: [],
      customPropPacks: [],
      customProps: [],
      compendiumFolders: { actors: [], items: [], maps: [] },
      compendiumFolderOverrides: { actors: {}, items: {}, maps: {} },
      tokens: redactedTokens,
      strokes: JSON.parse(JSON.stringify(state.strokes || [])),
      publicClocks: this.getPublicClocks(state),
      mediaAssets: seatAssets
    };
    if (forSeatKey) {
      wireWorld.journal = this.extractJournalForSeat(state, forSeatKey);
    }
    return wireWorld;
  }
};
