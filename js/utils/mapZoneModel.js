/* ==========================================================================
   MAP ZONE MODEL: PURE ZONES GEOMETRY, TONES, FX BEHAVIORS & HIT-TESTING
   ========================================================================== */

export const MAP_ZONE_SHAPES = ['rect', 'poly'];

export const MAP_ZONE_TONES = ['slate', 'amber', 'emerald', 'cyan', 'violet', 'rose'];

export const MAP_ZONE_TONE_META = {
  slate: {
    id: 'slate',
    label: 'Cristal',
    color: '#cbd5e1',
    isNeutral: true,
    rgb: '226, 232, 240',
    deepRgb: '148, 163, 184',
    brightRgb: '248, 250, 252',
    fillRgba: 'rgba(148, 163, 184, 0.12)',
    strokeRgba: 'rgba(203, 213, 225, 0.58)'
  },
  amber: {
    id: 'amber',
    label: 'Ámbar',
    color: '#f59e0b',
    isNeutral: false,
    rgb: '251, 146, 60',
    deepRgb: '154, 52, 18',
    brightRgb: '254, 240, 138',
    fillRgba: 'rgba(245, 158, 11, 0.13)',
    strokeRgba: 'rgba(251, 191, 36, 0.65)'
  },
  emerald: {
    id: 'emerald',
    label: 'Esmeralda',
    color: '#10b981',
    isNeutral: false,
    rgb: '52, 211, 153',
    deepRgb: '20, 83, 45',
    brightRgb: '190, 242, 100',
    fillRgba: 'rgba(16, 185, 129, 0.13)',
    strokeRgba: 'rgba(52, 211, 153, 0.65)'
  },
  cyan: {
    id: 'cyan',
    label: 'Cian',
    color: '#06b6d4',
    isNeutral: false,
    rgb: '56, 189, 248',
    deepRgb: '14, 116, 144',
    brightRgb: '224, 242, 254',
    fillRgba: 'rgba(6, 182, 212, 0.13)',
    strokeRgba: 'rgba(34, 211, 238, 0.65)'
  },
  violet: {
    id: 'violet',
    label: 'Violeta',
    color: '#8b5cf6',
    isNeutral: false,
    rgb: '167, 139, 250',
    deepRgb: '76, 29, 149',
    brightRgb: '245, 243, 255',
    fillRgba: 'rgba(139, 92, 246, 0.14)',
    strokeRgba: 'rgba(167, 139, 250, 0.68)'
  },
  rose: {
    id: 'rose',
    label: 'Carmesí',
    color: '#f43f5e',
    isNeutral: false,
    rgb: '251, 113, 133',
    deepRgb: '136, 19, 55',
    brightRgb: '254, 205, 211',
    fillRgba: 'rgba(244, 63, 94, 0.13)',
    strokeRgba: 'rgba(251, 113, 133, 0.65)'
  }
};

export const MAP_ZONE_FX = ['perimeter', 'flow', 'bubbles', 'mist', 'runes', 'sparks'];

export const MAP_ZONE_FX_META = {
  perimeter: { id: 'perimeter', label: 'Perímetro', animated: false },
  flow: { id: 'flow', label: 'Fluido', animated: true },
  bubbles: { id: 'bubbles', label: 'Burbujeo', animated: true },
  mist: { id: 'mist', label: 'Bruma', animated: true },
  runes: { id: 'runes', label: 'Runas', animated: true },
  sparks: { id: 'sparks', label: 'Brasas', animated: true }
};

const LEGACY_FX_MAP = {
  none: 'perimeter',
  water: 'flow',
  toxic: 'bubbles',
  arcane: 'runes',
  lava: 'sparks'
};

export function normalizeZoneFx(rawFx) {
  const key = String(rawFx || '').trim().toLowerCase();
  if (MAP_ZONE_FX.includes(key)) return key;
  if (LEGACY_FX_MAP[key]) return LEGACY_FX_MAP[key];
  return 'perimeter';
}

export function isZoneFxAnimated(fx) {
  const clean = normalizeZoneFx(fx);
  return Boolean(MAP_ZONE_FX_META[clean]?.animated);
}

const WORLD_MAX_W = 2400;
const WORLD_MAX_H = 1600;
const MIN_ZONE_DIM = 24;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function getMapZoneBounds(zone) {
  if (!zone) return { x: 0, y: 0, w: 0, h: 0 };
  if (zone.shape === 'poly' && Array.isArray(zone.points) && zone.points.length >= 3) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of zone.points) {
      const px = Number(p?.x) || 0;
      const py = Number(p?.y) || 0;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
    return {
      x: Math.round(minX),
      y: Math.round(minY),
      w: Math.max(MIN_ZONE_DIM, Math.round(maxX - minX)),
      h: Math.max(MIN_ZONE_DIM, Math.round(maxY - minY))
    };
  }
  return {
    x: Math.round(Number(zone.x) || 0),
    y: Math.round(Number(zone.y) || 0),
    w: Math.max(MIN_ZONE_DIM, Math.round(Number(zone.w) || MIN_ZONE_DIM)),
    h: Math.max(MIN_ZONE_DIM, Math.round(Number(zone.h) || MIN_ZONE_DIM))
  };
}

export function getMapZonePolygon(zone) {
  if (!zone) return [];
  if (zone.shape === 'poly' && Array.isArray(zone.points) && zone.points.length >= 3) {
    return zone.points.map((p) => ({ x: Number(p?.x) || 0, y: Number(p?.y) || 0 }));
  }
  const { x, y, w, h } = getMapZoneBounds(zone);
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h }
  ];
}

export function normalizeMapZone(raw = {}, fallbackSceneKey = 'bastion') {
  const shape = raw?.shape === 'poly' && Array.isArray(raw?.points) && raw.points.length >= 3 ? 'poly' : 'rect';
  const tone = MAP_ZONE_TONES.includes(raw?.tone) ? raw.tone : 'slate';
  const fx = normalizeZoneFx(raw?.fx);
  const sceneKey = String(raw?.sceneKey || fallbackSceneKey || 'bastion').trim() || 'bastion';

  let x = 0;
  let y = 0;
  let w = 160;
  let h = 120;
  let points = [];

  if (shape === 'poly') {
    points = raw.points.map((p) => ({
      x: Math.round(clamp(Number(p?.x) || 0, 0, WORLD_MAX_W)),
      y: Math.round(clamp(Number(p?.y) || 0, 0, WORLD_MAX_H))
    }));
    const b = getMapZoneBounds({ shape: 'poly', points });
    x = b.x;
    y = b.y;
    w = b.w;
    h = b.h;
  } else {
    const rawX = Number(raw?.x) || 0;
    const rawY = Number(raw?.y) || 0;
    const rawW = Number.isFinite(Number(raw?.w)) ? Number(raw.w) : 160;
    const rawH = Number.isFinite(Number(raw?.h)) ? Number(raw.h) : 120;
    const x1 = clamp(rawW < 0 ? rawX + rawW : rawX, 0, WORLD_MAX_W - MIN_ZONE_DIM);
    const y1 = clamp(rawH < 0 ? rawY + rawH : rawY, 0, WORLD_MAX_H - MIN_ZONE_DIM);
    w = Math.round(clamp(Math.abs(rawW), MIN_ZONE_DIM, WORLD_MAX_W - x1));
    h = Math.round(clamp(Math.abs(rawH), MIN_ZONE_DIM, WORLD_MAX_H - y1));
    x = Math.round(x1);
    y = Math.round(y1);
  }

  return {
    id: String(raw?.id || '').trim(),
    sceneKey,
    shape,
    x,
    y,
    w,
    h,
    points,
    tone,
    fx,
    hidden: Boolean(raw?.hidden)
  };
}

export function isPointInMapZone(zone, px, py) {
  if (!zone) return false;
  const x = Number(px);
  const y = Number(py);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;

  const b = getMapZoneBounds(zone);
  if (x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h) return false;
  if (zone.shape !== 'poly' || !Array.isArray(zone.points) || zone.points.length < 3) {
    return true;
  }

  let inside = false;
  const pts = zone.points;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = Number(pts[i].x) || 0;
    const yi = Number(pts[i].y) || 0;
    const xj = Number(pts[j].x) || 0;
    const yj = Number(pts[j].y) || 0;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findMapZoneAtPoint(zones, px, py) {
  if (!Array.isArray(zones)) return null;
  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i];
    if (z && isPointInMapZone(z, px, py)) return z;
  }
  return null;
}

export function findMapZonesInRect(zones, box) {
  if (!Array.isArray(zones) || !box) return [];
  const x1 = Math.min(Number(box.x1) || 0, Number(box.x2) || 0);
  const y1 = Math.min(Number(box.y1) || 0, Number(box.y2) || 0);
  const x2 = Math.max(Number(box.x1) || 0, Number(box.x2) || 0);
  const y2 = Math.max(Number(box.y1) || 0, Number(box.y2) || 0);
  return zones.filter((z) => {
    if (!z) return false;
    const b = getMapZoneBounds(z);
    return b.x + b.w >= x1 && b.x <= x2 && b.y + b.h >= y1 && b.y <= y2;
  });
}

export function translateMapZone(zone, dx, dy) {
  if (!zone) return null;
  const b = getMapZoneBounds(zone);
  const clampedDx = clamp(Math.round(Number(dx) || 0), -b.x, WORLD_MAX_W - (b.x + b.w));
  const clampedDy = clamp(Math.round(Number(dy) || 0), -b.y, WORLD_MAX_H - (b.y + b.h));
  if (zone.shape === 'poly' && Array.isArray(zone.points) && zone.points.length >= 3) {
    return normalizeMapZone(
      {
        ...zone,
        points: zone.points.map((p) => ({
          x: (Number(p?.x) || 0) + clampedDx,
          y: (Number(p?.y) || 0) + clampedDy
        }))
      },
      zone.sceneKey
    );
  }
  return normalizeMapZone(
    {
      ...zone,
      x: b.x + clampedDx,
      y: b.y + clampedDy
    },
    zone.sceneKey
  );
}

/**
 * Collapses consecutive near-duplicate polygon draft vertices (e.g. from dblclick)
 * and removes a trailing vertex if it closes back onto the first point.
 * @param {Array<{ x: number, y: number }>} points
 * @param {number} [minDistPx]
 * @returns {Array<{ x: number, y: number }>}
 */
export function dedupePolygonDraftPoints(points = [], minDistPx = 2) {
  if (!Array.isArray(points) || points.length === 0) return [];
  const tol = Math.max(0, Number(minDistPx) || 0);
  const out = [];
  for (const pt of points) {
    if (!pt || !Number.isFinite(Number(pt.x)) || !Number.isFinite(Number(pt.y))) continue;
    const x = Math.round(Number(pt.x));
    const y = Math.round(Number(pt.y));
    const prev = out[out.length - 1];
    if (prev && Math.hypot(x - prev.x, y - prev.y) <= tol) continue;
    out.push({ x, y });
  }
  if (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(last.x - first.x, last.y - first.y) <= tol) {
      out.pop();
    }
  }
  return out;
}
