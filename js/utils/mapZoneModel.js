/* ==========================================================================
   MAP ZONE MODEL: PURE ZONES GEOMETRY, TONES, FX BEHAVIORS & HIT-TESTING
   ========================================================================== */

export const MAP_ZONE_SHAPES = ['rect', 'poly'];

export const MAP_ZONE_CATEGORIES = ['scenery', 'template'];

export const MAP_ZONE_BORDER_WALLS = ['none', 'wall', 'terrain', 'invisible'];

export const TACTICAL_TEMPLATE_SHAPES = ['circle', 'cone', 'cube', 'line'];

export const MAX_PLAYER_TEMPLATES_PER_SCENE = 8;

const ZONE_TONE_TO_LIGHT_TONE = {
  slate: 'neutral',
  amber: 'warm',
  emerald: 'cool',
  cyan: 'cool',
  violet: 'magic',
  rose: 'danger'
};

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

  const category = raw?.category === 'template' ? 'template' : 'scenery';
  const ownerSeatId = String(raw?.ownerSeatId || '').trim();
  const ownerLabel = String(raw?.ownerLabel || '').trim();
  const templateShape = TACTICAL_TEMPLATE_SHAPES.includes(raw?.templateShape) ? raw.templateShape : '';
  const borderWall = MAP_ZONE_BORDER_WALLS.includes(raw?.borderWall)
    ? raw.borderWall
    : raw?.vision === 'block_sight'
      ? 'wall'
      : raw?.vision === 'obscure'
        ? 'terrain'
        : 'none';
  const emitLight = Boolean(raw?.emitLight);
  const rawLightR = Number(raw?.lightRadiusMeters);
  const lightRadiusMeters = Number.isFinite(rawLightR) && rawLightR > 0 ? Math.round(clamp(rawLightR, 1, 40) * 10) / 10 : 9;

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
    hidden: Boolean(raw?.hidden),
    category,
    ownerSeatId,
    ownerLabel,
    templateShape,
    borderWall,
    emitLight,
    lightRadiusMeters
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

export function buildTacticalTemplateZoneSpec({
  shape = 'circle',
  x1 = 0,
  y1 = 0,
  x2 = 0,
  y2 = 0,
  cellSize = 80,
  tone = 'amber',
  fx = 'perimeter',
  ownerSeatId = '',
  ownerLabel = ''
} = {}) {
  const ax = Number(x1) || 0;
  const ay = Number(y1) || 0;
  const bx = Number(x2) || 0;
  const by = Number(y2) || 0;
  const dist = Math.hypot(bx - ax, by - ay);
  if (dist < 12) return null;

  const tShape = TACTICAL_TEMPLATE_SHAPES.includes(shape) ? shape : 'circle';
  const cs = Math.max(24, Number(cellSize) || 80);
  const cleanTone = MAP_ZONE_TONES.includes(tone) ? tone : 'amber';
  const cleanFx = normalizeZoneFx(fx);
  const base = {
    category: 'template',
    templateShape: tShape,
    tone: cleanTone,
    fx: cleanFx,
    ownerSeatId: String(ownerSeatId || '').trim(),
    ownerLabel: String(ownerLabel || '').trim(),
    hidden: false,
    borderWall: 'none',
    emitLight: false
  };

  if (tShape === 'cube') {
    const side = Math.max(Math.abs(bx - ax), Math.abs(by - ay), cs * 0.5);
    const rx = bx >= ax ? ax : ax - side;
    const ry = by >= ay ? ay : ay - side;
    return { ...base, shape: 'rect', x: Math.round(rx), y: Math.round(ry), w: Math.round(side), h: Math.round(side) };
  }

  if (tShape === 'cone') {
    const ang = Math.atan2(by - ay, bx - ax);
    const half = 0.46;
    const arcSteps = 8;
    const points = [{ x: Math.round(ax), y: Math.round(ay) }];
    for (let i = 0; i <= arcSteps; i++) {
      const a = ang - half + (2 * half * i) / arcSteps;
      points.push({
        x: Math.round(ax + Math.cos(a) * dist),
        y: Math.round(ay + Math.sin(a) * dist)
      });
    }
    return { ...base, shape: 'poly', points };
  }

  if (tShape === 'line') {
    const halfW = Math.max(12, cs * 0.25);
    const nx = -(by - ay) / dist;
    const ny = (bx - ax) / dist;
    const points = [
      { x: Math.round(ax + nx * halfW), y: Math.round(ay + ny * halfW) },
      { x: Math.round(bx + nx * halfW), y: Math.round(by + ny * halfW) },
      { x: Math.round(bx - nx * halfW), y: Math.round(by - ny * halfW) },
      { x: Math.round(ax - nx * halfW), y: Math.round(ay - ny * halfW) }
    ];
    return { ...base, shape: 'poly', points };
  }

  // 'circle'
  const segs = 24;
  const points = [];
  for (let i = 0; i < segs; i++) {
    const a = (Math.PI * 2 * i) / segs;
    points.push({
      x: Math.round(ax + Math.cos(a) * dist),
      y: Math.round(ay + Math.sin(a) * dist)
    });
  }
  return { ...base, shape: 'poly', points };
}

export function canEditMapZone(zone, { isHost = false, seatId = '' } = {}) {
  if (!zone) return false;
  if (isHost) return true;
  const cleanSeat = String(seatId || '').trim();
  return Boolean(cleanSeat && zone.category === 'template' && zone.ownerSeatId === cleanSeat);
}

export function groupTacticalTemplatesByOwner(zones = []) {
  if (!Array.isArray(zones)) return [];
  const byOwner = new Map();
  for (const z of zones) {
    if (!z || z.category !== 'template') continue;
    const seat = String(z.ownerSeatId || '').trim();
    const cur = byOwner.get(seat) || {
      ownerSeatId: seat,
      ownerLabel: String(z.ownerLabel || '').trim() || (seat ? 'Jugador' : 'DJ'),
      count: 0
    };
    cur.count += 1;
    byOwner.set(seat, cur);
  }
  return Array.from(byOwner.values());
}

export function getZoneVirtualWallSegments(zone) {
  if (!zone || zone.hidden) return [];
  const kind = MAP_ZONE_BORDER_WALLS.includes(zone.borderWall)
    ? zone.borderWall
    : zone.vision === 'block_sight'
      ? 'wall'
      : zone.vision === 'obscure'
        ? 'terrain'
        : 'none';
  if (kind === 'none') return [];
  const poly = getMapZonePolygon(zone);
  if (poly.length < 3) return [];
  const segs = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1) continue;
    segs.push({
      id: `zw-${zone.id}-${i}`,
      sourceZoneId: zone.id,
      x1: a.x,
      y1: a.y,
      x2: b.x,
      y2: b.y,
      kind,
      door: 'none',
      open: false,
      locked: false
    });
  }
  return segs;
}

export function getZoneVirtualLights(zone, { maxEmitters = 10, spacingPx = 140 } = {}) {
  if (!zone || zone.hidden || !zone.emitLight) return [];
  const poly = getMapZonePolygon(zone);
  if (poly.length < 3) return [];

  const edges = [];
  let totalLen = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1) continue;
    edges.push({ a, b, len });
    totalLen += len;
  }
  if (totalLen < 1) return [];

  const cap = Math.max(1, Number(maxEmitters) || 10);
  const step = Math.max(96, Number(spacingPx) || 140);
  const desired = Math.max(2, Math.min(cap, Math.round(totalLen / step)));
  const interval = totalLen / desired;

  const points = [];
  let accum = 0;
  let nextSample = interval * 0.5;
  for (const edge of edges) {
    while (nextSample <= accum + edge.len + 1e-6 && points.length < desired) {
      const t = Math.max(0, Math.min(1, (nextSample - accum) / edge.len));
      points.push({
        x: Math.round(edge.a.x + (edge.b.x - edge.a.x) * t),
        y: Math.round(edge.a.y + (edge.b.y - edge.a.y) * t)
      });
      nextSample += interval;
    }
    accum += edge.len;
  }

  const radiusMeters = Number(zone.lightRadiusMeters) > 0 ? Number(zone.lightRadiusMeters) : 9;
  const tone = ZONE_TONE_TO_LIGHT_TONE[zone.tone] || 'warm';
  const animation = zone.fx === 'sparks' ? 'flame' : 'steady';
  const sceneKey = zone.sceneKey || 'bastion';

  return points.map((pt, idx) => ({
    id: `zl-${zone.id}-${idx}`,
    sourceZoneId: zone.id,
    sceneKey,
    x: pt.x,
    y: pt.y,
    radiusMeters,
    tone,
    enabled: true,
    animation,
    virtual: true
  }));
}

export function getZoneVirtualLight(zone) {
  return getZoneVirtualLights(zone, { maxEmitters: 1 })[0] || null;
}
