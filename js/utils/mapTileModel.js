/* ==========================================================================
   MAP TILE MODEL: PURE GEOMETRY, NORMALIZATION, LAYER & ROOF AUTO-FADE
   Zero DOM access, zero side effects — safe for Node unit tests.
   ========================================================================== */

export const MAP_TILE_LAYERS = ['under', 'over', 'roof'];
export const MAP_TILE_MIN_SIZE = 24;
export const MAP_TILE_MAX_SIZE = 2400;
export const ROOF_FADE_OPACITY = 0.18;

const LAYER_PRIORITY = { under: 0, over: 1, roof: 2 };

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function normalizeRotationDeg(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 0;
  const mod = ((n % 360) + 360) % 360;
  return mod === 360 ? 0 : mod;
}

/**
 * Normalizes a placeable map tile record.
 * @param {object} raw
 * @param {string} [fallbackSceneKey]
 * @returns {object}
 */
export function normalizeMapTile(raw = {}, fallbackSceneKey = '') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const layer = MAP_TILE_LAYERS.includes(src.layer) ? src.layer : 'under';
  const width = clamp(Math.round(Number(src.width) || 160), MAP_TILE_MIN_SIZE, MAP_TILE_MAX_SIZE);
  const height = clamp(Math.round(Number(src.height) || 160), MAP_TILE_MIN_SIZE, MAP_TILE_MAX_SIZE);
  const opacityRaw = Number(src.opacity);
  const opacity = Number.isFinite(opacityRaw) ? clamp(opacityRaw, 0.05, 1) : 1;
  const zRaw = Number(src.zIndex);
  const zIndex = Number.isFinite(zRaw) ? Math.trunc(zRaw) : 0;

  return {
    id: String(src.id || '').trim(),
    sceneKey: String(src.sceneKey || fallbackSceneKey || '').trim(),
    label: String(src.label || 'Prop').trim() || 'Prop',
    imageUrl: String(src.imageUrl || '').trim(),
    mediaId: String(src.mediaId || '').trim(),
    x: Number.isFinite(Number(src.x)) ? Number(src.x) : 1200,
    y: Number.isFinite(Number(src.y)) ? Number(src.y) : 800,
    width,
    height,
    rotation: normalizeRotationDeg(src.rotation),
    layer,
    zIndex,
    opacity,
    flipX: Boolean(src.flipX),
    flipY: Boolean(src.flipY),
    hidden: Boolean(src.hidden),
    locked: Boolean(src.locked)
  };
}

/**
 * Transforms a world-space point into the tile's local unrotated coordinates (centered at 0,0).
 * @param {object} tile
 * @param {number} px
 * @param {number} py
 * @returns {{ lx: number, ly: number }}
 */
export function worldToTileLocal(tile, px, py) {
  const dx = (Number(px) || 0) - (Number(tile?.x) || 0);
  const dy = (Number(py) || 0) - (Number(tile?.y) || 0);
  const rad = -((Number(tile?.rotation) || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    lx: dx * cos - dy * sin,
    ly: dx * sin + dy * cos
  };
}

/**
 * Returns true if world-space point (px, py) lies inside the rotated tile rectangle.
 * @param {object} tile
 * @param {number} px
 * @param {number} py
 * @param {number} [pad]
 * @returns {boolean}
 */
export function isPointInMapTile(tile, px, py, pad = 0) {
  if (!tile) return false;
  const hw = Math.max(1, (Number(tile.width) || 0) / 2) + pad;
  const hh = Math.max(1, (Number(tile.height) || 0) / 2) + pad;
  const { lx, ly } = worldToTileLocal(tile, px, py);
  return Math.abs(lx) <= hw && Math.abs(ly) <= hh;
}

/**
 * Sorts tiles in render order (under -> over -> roof, then zIndex ascending).
 * @param {Array<object>} tiles
 * @returns {Array<object>}
 */
export function sortMapTilesForRender(tiles = []) {
  return (Array.isArray(tiles) ? tiles : [])
    .map((tile, idx) => ({ tile, idx }))
    .filter((entry) => Boolean(entry.tile))
    .sort((a, b) => {
      const la = LAYER_PRIORITY[a.tile.layer] ?? 0;
      const lb = LAYER_PRIORITY[b.tile.layer] ?? 0;
      if (la !== lb) return la - lb;
      const za = Number(a.tile.zIndex) || 0;
      const zb = Number(b.tile.zIndex) || 0;
      if (za !== zb) return za - zb;
      return a.idx - b.idx;
    })
    .map((entry) => entry.tile);
}

/**
 * Returns the topmost tile under (px, py) respecting layer & zIndex priority.
 * @param {Array<object>} tiles
 * @param {number} px
 * @param {number} py
 * @returns {object|null}
 */
export function findMapTileAtPoint(tiles = [], px, py) {
  const ordered = sortMapTilesForRender(tiles);
  for (let i = ordered.length - 1; i >= 0; i--) {
    const tile = ordered[i];
    if (isPointInMapTile(tile, px, py)) return tile;
  }
  return null;
}

/**
 * Returns tiles intersecting an axis-aligned world-space marquee rectangle.
 * @param {Array<object>} tiles
 * @param {{ x1: number, y1: number, x2: number, y2: number }} rect
 * @returns {Array<object>}
 */
export function findMapTilesInRect(tiles = [], rect, { excludeLocked = false } = {}) {
  if (!rect) return [];
  const minX = Math.min(Number(rect.x1) || 0, Number(rect.x2) || 0);
  const maxX = Math.max(Number(rect.x1) || 0, Number(rect.x2) || 0);
  const minY = Math.min(Number(rect.y1) || 0, Number(rect.y2) || 0);
  const maxY = Math.max(Number(rect.y1) || 0, Number(rect.y2) || 0);

  return (Array.isArray(tiles) ? tiles : []).filter((tile) => {
    if (!tile) return false;
    if (excludeLocked && tile.locked) return false;
    const rad = ((Number(tile.rotation) || 0) * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const halfW = ((Number(tile.width) || 0) * cos + (Number(tile.height) || 0) * sin) / 2;
    const halfH = ((Number(tile.width) || 0) * sin + (Number(tile.height) || 0) * cos) / 2;
    const tx = Number(tile.x) || 0;
    const ty = Number(tile.y) || 0;
    return tx + halfW >= minX && tx - halfW <= maxX && ty + halfH >= minY && ty - halfH <= maxY;
  });
}

/**
 * Returns true if a roof tile should auto-fade because at least one visible token center is inside it.
 * @param {object} tile
 * @param {Array<object>} tokens
 * @returns {boolean}
 */
export function computeRoofFadeState(tile, tokens = []) {
  if (!tile || tile.layer !== 'roof') return false;
  for (const tok of Array.isArray(tokens) ? tokens : []) {
    if (!tok || tok.hidden) continue;
    if (isPointInMapTile(tile, tok.x, tok.y)) return true;
  }
  return false;
}

/**
 * Translates a tile by (dx, dy).
 * @param {object} tile
 * @param {number} dx
 * @param {number} dy
 * @returns {object}
 */
export function translateMapTile(tile, dx, dy) {
  return {
    ...tile,
    x: (Number(tile?.x) || 0) + (Number(dx) || 0),
    y: (Number(tile?.y) || 0) + (Number(dy) || 0)
  };
}

/**
 * Resizes a rotated tile from a corner handle ('nw'|'ne'|'se'|'sw') keeping the opposite corner anchored.
 * @param {object} tile
 * @param {'nw'|'ne'|'se'|'sw'} handle
 * @param {{ x: number, y: number }} worldPt
 * @param {{ preserveAspect?: boolean }} [opts]
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function resizeMapTileFromHandle(tile, handle, worldPt, { preserveAspect = true } = {}) {
  const w0 = Math.max(MAP_TILE_MIN_SIZE, Number(tile?.width) || 160);
  const h0 = Math.max(MAP_TILE_MIN_SIZE, Number(tile?.height) || 160);
  const cx0 = Number(tile?.x) || 0;
  const cy0 = Number(tile?.y) || 0;
  const rad = ((Number(tile?.rotation) || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const signX = handle === 'ne' || handle === 'se' ? 1 : -1;
  const signY = handle === 'se' || handle === 'sw' ? 1 : -1;

  // Opposite corner in local coords
  const oppLocalX = -signX * (w0 / 2);
  const oppLocalY = -signY * (h0 / 2);
  const oppWorldX = cx0 + oppLocalX * cos - oppLocalY * sin;
  const oppWorldY = cy0 + oppLocalX * sin + oppLocalY * cos;

  // Vector from opposite corner to pointer in local unrotated space
  const vx = (Number(worldPt?.x) || 0) - oppWorldX;
  const vy = (Number(worldPt?.y) || 0) - oppWorldY;
  const localSpanX = (vx * cos + vy * sin) * signX;
  const localSpanY = (-vx * sin + vy * cos) * signY;

  let nextW = clamp(localSpanX, MAP_TILE_MIN_SIZE, MAP_TILE_MAX_SIZE);
  let nextH = clamp(localSpanY, MAP_TILE_MIN_SIZE, MAP_TILE_MAX_SIZE);

  if (preserveAspect) {
    const aspect = w0 / h0;
    const scale = Math.max(nextW / w0, nextH / h0);
    nextW = clamp(w0 * scale, MAP_TILE_MIN_SIZE, MAP_TILE_MAX_SIZE);
    nextH = clamp(nextW / aspect, MAP_TILE_MIN_SIZE, MAP_TILE_MAX_SIZE);
    if (nextH >= MAP_TILE_MAX_SIZE || nextH <= MAP_TILE_MIN_SIZE) {
      nextW = clamp(nextH * aspect, MAP_TILE_MIN_SIZE, MAP_TILE_MAX_SIZE);
    }
  }

  const centerLocalX = signX * (nextW / 2);
  const centerLocalY = signY * (nextH / 2);
  const nextX = oppWorldX + centerLocalX * cos - centerLocalY * sin;
  const nextY = oppWorldY + centerLocalX * sin + centerLocalY * cos;

  return {
    x: Math.round(nextX * 10) / 10,
    y: Math.round(nextY * 10) / 10,
    width: Math.round(nextW * 10) / 10,
    height: Math.round(nextH * 10) / 10
  };
}

/**
 * Rotates a tile so its top (12 o'clock) handle points toward worldPt.
 * @param {object} tile
 * @param {{ x: number, y: number }} worldPt
 * @param {{ snap15?: boolean }} [opts]
 * @returns {{ rotation: number }}
 */
export function rotateMapTileTowardPoint(tile, worldPt, { snap15 = false } = {}) {
  const dx = (Number(worldPt?.x) || 0) - (Number(tile?.x) || 0);
  const dy = (Number(worldPt?.y) || 0) - (Number(tile?.y) || 0);
  // 0 deg points straight up (0, -1), 90 deg points right (+1, 0)
  let deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  if (snap15) {
    deg = Math.round(deg / 15) * 15;
  }
  return { rotation: normalizeRotationDeg(Math.round(deg * 10) / 10) };
}

/**
 * Returns world-space coordinates for a tile's 4 corner resize handles and top rotate handle.
 * @param {object} tile
 * @param {number} [zoom]
 * @returns {{ nw: {x:number,y:number}, ne: {x:number,y:number}, se: {x:number,y:number}, sw: {x:number,y:number}, rotate: {x:number,y:number}, topCenter: {x:number,y:number} }}
 */
export function getMapTileHandlePositions(tile, zoom = 1) {
  const cx = Number(tile?.x) || 0;
  const cy = Number(tile?.y) || 0;
  const hw = Math.max(12, (Number(tile?.width) || 160) / 2);
  const hh = Math.max(12, (Number(tile?.height) || 160) / 2);
  const rad = ((Number(tile?.rotation) || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const toWorld = (lx, ly) => ({
    x: cx + lx * cos - ly * sin,
    y: cy + lx * sin + ly * cos
  });
  const z = Math.max(0.15, Number(zoom) || 1);
  const rotStem = 28 / z;
  return {
    nw: toWorld(-hw, -hh),
    ne: toWorld(hw, -hh),
    se: toWorld(hw, hh),
    sw: toWorld(-hw, hh),
    topCenter: toWorld(0, -hh),
    rotate: toWorld(0, -hh - rotStem)
  };
}

/**
 * Hit-tests a tile's resize/rotate handles in world space.
 * @param {object} tile
 * @param {number} px
 * @param {number} py
 * @param {number} [zoom]
 * @param {number} [hitRadiusPx]
 * @returns {'rotate'|'nw'|'ne'|'se'|'sw'|null}
 */
export function findMapTileHandleAtPoint(tile, px, py, zoom = 1, hitRadiusPx = 11) {
  if (!tile) return null;
  const z = Math.max(0.15, Number(zoom) || 1);
  const r = (Number(hitRadiusPx) || 11) / z;
  const handles = getMapTileHandlePositions(tile, z);
  const order = ['rotate', 'nw', 'ne', 'se', 'sw'];
  for (const key of order) {
    const pt = handles[key];
    if (pt && Math.hypot((Number(px) || 0) - pt.x, (Number(py) || 0) - pt.y) <= r) {
      return key;
    }
  }
  return null;
}

/**
 * Normalizes a custom Prop Pack record for Baúl > Escenarios.
 * @param {object} [raw]
 * @returns {object}
 */
export function normalizePropPack(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const id = String(src.id || src.key || '').trim();
  const key = String(src.key || id).trim();
  return {
    id,
    key,
    name: String(src.name || 'Props').trim() || 'Props',
    desc: String(src.desc || '').trim(),
    folder: String(src.folder || '').trim(),
    isCustom: true
  };
}

/**
 * Groups custom props by their packKey, returning orphaned/empty packKeys in unassignedProps.
 * @param {Array<object>} [props]
 * @param {Array<object>|Iterable<string>|null} [packsOrKeys]
 * @returns {{ byPackKey: Map<string, Array<object>>, unassignedProps: Array<object> }}
 */
export function groupPropsByPackKey(props = [], packsOrKeys = null) {
  let validSet = null;
  if (packsOrKeys) {
    const keys = [];
    for (const item of packsOrKeys) {
      if (typeof item === 'string') keys.push(item);
      else if (item && typeof item === 'object' && item.key) keys.push(item.key);
    }
    validSet = new Set(keys);
  }
  const byPackKey = new Map();
  const unassignedProps = [];
  for (const prop of Array.isArray(props) ? props : []) {
    if (!prop) continue;
    const pk = String(prop.packKey || '').trim();
    if (pk && (!validSet || validSet.has(pk))) {
      let arr = byPackKey.get(pk);
      if (!arr) {
        arr = [];
        byPackKey.set(pk, arr);
      }
      arr.push(prop);
    } else {
      unassignedProps.push(prop);
    }
  }
  return { byPackKey, unassignedProps };
}
