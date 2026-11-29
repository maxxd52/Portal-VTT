/* ==========================================================================
   WALL AUTHORING GEOMETRY: DOOR PLACEMENT, SPLITTING, RESIZE, SLIDE & SELECTION (PURE)
   ========================================================================== */

const WALL_KINDS = Object.freeze(['wall', 'terrain', 'invisible']);
const WALL_DOOR_MODES = Object.freeze(['none', 'normal', 'secret']);

const normalizeWallKind = (kind) => (WALL_KINDS.includes(kind) ? kind : 'wall');
const normalizeDoorMode = (door) => (WALL_DOOR_MODES.includes(door) ? door : 'none');

/**
 * Clones a group of walls centered at (targetX, targetY) with fresh unique IDs,
 * preserving relative geometry, kinds, and door states.
 */
export function cloneWallsAtPoint(walls = [], targetX = 0, targetY = 0) {
  const list = Array.isArray(walls) ? walls.filter(Boolean) : [];
  if (list.length === 0) return [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const w of list) {
    const x1 = Number(w.x1) || 0;
    const y1 = Number(w.y1) || 0;
    const x2 = Number(w.x2) || 0;
    const y2 = Number(w.y2) || 0;
    if (x1 < minX) minX = x1;
    if (x2 < minX) minX = x2;
    if (x1 > maxX) maxX = x1;
    if (x2 > maxX) maxX = x2;
    if (y1 < minY) minY = y1;
    if (y2 < minY) minY = y2;
    if (y1 > maxY) maxY = y1;
    if (y2 > maxY) maxY = y2;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const dx = Math.round((Number(targetX) || 0) - cx);
  const dy = Math.round((Number(targetY) || 0) - cy);
  const stamp = Date.now().toString(36);
  return list.map((w, idx) => ({
    ...w,
    id: `w-${stamp}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    x1: Math.round((Number(w.x1) || 0) + dx),
    y1: Math.round((Number(w.y1) || 0) + dy),
    x2: Math.round((Number(w.x2) || 0) + dx),
    y2: Math.round((Number(w.y2) || 0) + dy)
  }));
}

/**
 * Finds the closest wall endpoint ('start' = x1,y1 or 'end' = x2,y2) within maxDist.
 */
export function findWallEndpointNearPoint(walls = [], wx = 0, wy = 0, maxDist = 14) {
  const list = Array.isArray(walls) ? walls : [];
  const px = Number(wx) || 0;
  const py = Number(wy) || 0;
  let best = null;
  let bestDist = Math.max(1, Number(maxDist) || 14);
  for (const w of list) {
    if (!w) continue;
    const d1 = Math.hypot(px - (Number(w.x1) || 0), py - (Number(w.y1) || 0));
    if (d1 <= bestDist) {
      bestDist = d1;
      best = { wall: w, endKey: 'start', x: Number(w.x1) || 0, y: Number(w.y1) || 0, dist: d1 };
    }
    const d2 = Math.hypot(px - (Number(w.x2) || 0), py - (Number(w.y2) || 0));
    if (d2 <= bestDist) {
      bestDist = d2;
      best = { wall: w, endKey: 'end', x: Number(w.x2) || 0, y: Number(w.y2) || 0, dist: d2 };
    }
  }
  return best;
}

/**
 * Projects a world point (wx, wy) onto a wall segment, clamped to [0, 1].
 */
export function projectPointOnWall(wall, wx, wy) {
  const x1 = Number(wall?.x1) || 0;
  const y1 = Number(wall?.y1) || 0;
  const x2 = Number(wall?.x2) || 0;
  const y2 = Number(wall?.y2) || 0;
  const px = Number(wx) || 0;
  const py = Number(wy) || 0;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  const len = Math.sqrt(lenSq);
  if (len < 1e-6) {
    return { t: 0, s: 0, len: 0, x: x1, y: y1, dist: Math.hypot(px - x1, py - y1) };
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const x = x1 + t * dx;
  const y = y1 + t * dy;
  return {
    t,
    s: t * len,
    len,
    x,
    y,
    dist: Math.hypot(px - x, py - y)
  };
}

/**
 * Computes the placement span of a door along a wall segment:
 * - Single click / hover: 1-cell door centered near anchorPt (or converts short walls).
 * - Drag >= minDoorPx: custom-width door from anchorPt to currentPt (snapped to half-cell unless freehand).
 */
export function computeDoorPlacementOnWall(
  wall,
  anchorPt,
  currentPt = null,
  { cellSize = 80, snap = true, freehand = false, minDoorPx = 18 } = {}
) {
  if (!wall || !anchorPt) return null;
  const x1 = Number(wall.x1) || 0;
  const y1 = Number(wall.y1) || 0;
  const x2 = Number(wall.x2) || 0;
  const y2 = Number(wall.y2) || 0;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return null;

  const ux = dx / len;
  const uy = dy / len;
  const cs = Math.max(20, Number(cellSize) || 80);
  const step = Math.max(8, cs / 2);
  const minW = Math.max(10, Number(minDoorPx) || 18);
  const useSnap = Boolean(snap && !freehand);

  const projA = projectPointOnWall(wall, anchorPt.x, anchorPt.y);
  const projB = currentPt ? projectPointOnWall(wall, currentPt.x, currentPt.y) : null;

  let s0 = 0;
  let s1 = len;

  if (projB && Math.abs(projB.s - projA.s) >= minW) {
    let sA = projA.s;
    let sB = projB.s;
    if (useSnap) {
      sA = Math.max(0, Math.min(len, Math.round(sA / step) * step));
      sB = Math.max(0, Math.min(len, Math.round(sB / step) * step));
      if (Math.abs(sB - sA) < minW) {
        const dir = projB.s >= projA.s ? 1 : -1;
        sB = Math.max(0, Math.min(len, sA + dir * Math.max(step, minW)));
      }
    }
    s0 = Math.min(sA, sB);
    s1 = Math.max(sA, sB);
  } else if (len <= cs * 1.25) {
    s0 = 0;
    s1 = len;
  } else {
    const w = Math.min(len, Math.max(minW, cs));
    if (useSnap) {
      s0 = Math.round((projA.s - w / 2) / step) * step;
    } else {
      s0 = projA.s - w / 2;
    }
    s0 = Math.max(0, Math.min(len - w, s0));
    s1 = s0 + w;
  }

  if (s0 < 12) s0 = 0;
  if (len - s1 < 12) s1 = len;

  const rx1 = Math.round(x1 + ux * s0);
  const ry1 = Math.round(y1 + uy * s0);
  const rx2 = Math.round(x1 + ux * s1);
  const ry2 = Math.round(y1 + uy * s1);
  const mode = s0 === 0 && s1 === len ? 'convert' : 'split';

  return {
    mode,
    t0: s0 / len,
    t1: s1 / len,
    x1: rx1,
    y1: ry1,
    x2: rx2,
    y2: ry2,
    widthPx: Math.hypot(rx2 - rx1, ry2 - ry1)
  };
}

/**
 * Splits (or converts) a wall segment into up to 3 segments sharing exact integer vertices.
 */
export function splitWallForDoor(wall, placement, { doorMode = 'normal', idFactory = null } = {}) {
  if (!wall || !placement) return { segments: [], doorId: null };
  const kind = normalizeWallKind(wall.kind);
  const door = normalizeDoorMode(doorMode === 'none' ? 'normal' : doorMode);
  const stamp = Date.now().toString(36);
  const makeId = typeof idFactory === 'function'
    ? idFactory
    : (tag) => `wall-${stamp}-${tag}-${Math.random().toString(36).slice(2, 6)}`;

  if (placement.mode === 'convert') {
    const converted = {
      ...wall,
      kind,
      door,
      open: false,
      locked: false
    };
    return { segments: [converted], doorId: converted.id };
  }

  const segments = [];
  const leftLen = Math.hypot(placement.x1 - (Number(wall.x1) || 0), placement.y1 - (Number(wall.y1) || 0));
  if (placement.t0 > 0 && leftLen >= 6) {
    segments.push({
      id: makeId('l'),
      x1: Number(wall.x1) || 0,
      y1: Number(wall.y1) || 0,
      x2: placement.x1,
      y2: placement.y1,
      kind,
      door: 'none',
      open: false,
      locked: false
    });
  }

  const doorId = makeId('d');
  segments.push({
    id: doorId,
    x1: placement.x1,
    y1: placement.y1,
    x2: placement.x2,
    y2: placement.y2,
    kind,
    door,
    open: false,
    locked: false
  });

  const rightLen = Math.hypot((Number(wall.x2) || 0) - placement.x2, (Number(wall.y2) || 0) - placement.y2);
  if (placement.t1 < 1 && rightLen >= 6) {
    segments.push({
      id: makeId('r'),
      x1: placement.x2,
      y1: placement.y2,
      x2: Number(wall.x2) || 0,
      y2: Number(wall.y2) || 0,
      kind,
      door: 'none',
      open: false,
      locked: false
    });
  }

  return { segments, doorId };
}

/**
 * Finds all wall endpoints within tol px of (x, y), excluding excludeWallId.
 */
export function findConnectedWallEndpoints(walls = [], x = 0, y = 0, { excludeWallId = null, tol = 2 } = {}) {
  const list = Array.isArray(walls) ? walls : [];
  const px = Number(x) || 0;
  const py = Number(y) || 0;
  const maxD = Math.max(0, Number(tol) || 2);
  const out = [];
  for (const w of list) {
    if (!w || w.id === excludeWallId) continue;
    if (Math.hypot((Number(w.x1) || 0) - px, (Number(w.y1) || 0) - py) <= maxD) {
      out.push({ wallId: w.id, endKey: 'start' });
    }
    if (Math.hypot((Number(w.x2) || 0) - px, (Number(w.y2) || 0) - py) <= maxD) {
      out.push({ wallId: w.id, endKey: 'end' });
    }
  }
  return out;
}

/**
 * Computes a constrained endpoint position when resizing an existing door along its wall axis,
 * respecting minDoorPx and preserving >= minStubPx on any collinear linked wall.
 */
export function computeDoorResizePoint(
  door,
  endKey,
  linkedEndpoints,
  walls,
  wx,
  wy,
  { cellSize = 80, snap = true, freehand = false, minDoorPx = 18, minStubPx = 12 } = {}
) {
  if (!door) return null;
  const isStart = endKey === 'start';
  const fx = Number(isStart ? door.x2 : door.x1) || 0;
  const fy = Number(isStart ? door.y2 : door.y1) || 0;
  const mx = Number(isStart ? door.x1 : door.x2) || 0;
  const my = Number(isStart ? door.y1 : door.y2) || 0;
  const dx = mx - fx;
  const dy = my - fy;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return null;

  const ux = dx / len;
  const uy = dy / len;
  let proj = (Number(wx) - fx) * ux + (Number(wy) - fy) * uy;

  let maxProj = Infinity;
  const wallList = Array.isArray(walls) ? walls : [];
  for (const link of Array.isArray(linkedEndpoints) ? linkedEndpoints : []) {
    if (!link?.wallId) continue;
    const lw = wallList.find((w) => w && w.id === link.wallId);
    if (!lw) continue;
    const ox = Number(link.endKey === 'start' ? lw.x2 : lw.x1) || 0;
    const oy = Number(link.endKey === 'start' ? lw.y2 : lw.y1) || 0;
    const vx = ox - mx;
    const vy = oy - my;
    const stubLen = Math.hypot(vx, vy);
    if (stubLen > 1e-3 && (vx * ux + vy * uy) / stubLen >= 0.98) {
      maxProj = Math.min(maxProj, len + Math.max(0, stubLen - minStubPx));
    }
  }

  const cs = Math.max(20, Number(cellSize) || 80);
  const step = Math.max(8, cs / 2);
  if (snap && !freehand) {
    proj = len + Math.round((proj - len) / step) * step;
  }

  const minP = Math.max(10, Number(minDoorPx) || 18);
  proj = Math.max(minP, Math.min(maxProj, proj));

  const nx = Math.max(0, Math.min(2400, Math.round(fx + ux * proj)));
  const ny = Math.max(0, Math.min(1600, Math.round(fy + uy * proj)));
  return {
    x: nx,
    y: ny,
    widthPx: Math.hypot(nx - fx, ny - fy)
  };
}

/**
 * Computes a constrained slide offset (dx, dy) along a door's wall axis,
 * keeping collinear adjacent stubs >= minStubPx and all coords within board bounds.
 */
export function computeDoorSlideOffset(
  door,
  linkedStart,
  linkedEnd,
  walls,
  anchorPt,
  currentPt,
  { cellSize = 80, snap = true, freehand = false, minStubPx = 12 } = {}
) {
  if (!door || !anchorPt || !currentPt) return { dx: 0, dy: 0, shift: 0 };
  const x1 = Number(door.x1) || 0;
  const y1 = Number(door.y1) || 0;
  const x2 = Number(door.x2) || 0;
  const y2 = Number(door.y2) || 0;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return { dx: 0, dy: 0, shift: 0 };

  const ux = dx / len;
  const uy = dy / len;
  const rawShift = (Number(currentPt.x) - Number(anchorPt.x)) * ux + (Number(currentPt.y) - Number(anchorPt.y)) * uy;

  let minShift = -Infinity;
  let maxShift = Infinity;
  const wallList = Array.isArray(walls) ? walls : [];

  for (const link of Array.isArray(linkedStart) ? linkedStart : []) {
    if (!link?.wallId) continue;
    const lw = wallList.find((w) => w && w.id === link.wallId);
    if (!lw) continue;
    const ox = Number(link.endKey === 'start' ? lw.x2 : lw.x1) || 0;
    const oy = Number(link.endKey === 'start' ? lw.y2 : lw.y1) || 0;
    const vx = ox - x1;
    const vy = oy - y1;
    const stubLen = Math.hypot(vx, vy);
    if (stubLen > 1e-3 && (vx * -ux + vy * -uy) / stubLen >= 0.98) {
      minShift = Math.max(minShift, -Math.max(0, stubLen - minStubPx));
    }
  }

  for (const link of Array.isArray(linkedEnd) ? linkedEnd : []) {
    if (!link?.wallId) continue;
    const lw = wallList.find((w) => w && w.id === link.wallId);
    if (!lw) continue;
    const ox = Number(link.endKey === 'start' ? lw.x2 : lw.x1) || 0;
    const oy = Number(link.endKey === 'start' ? lw.y2 : lw.y1) || 0;
    const vx = ox - x2;
    const vy = oy - y2;
    const stubLen = Math.hypot(vx, vy);
    if (stubLen > 1e-3 && (vx * ux + vy * uy) / stubLen >= 0.98) {
      maxShift = Math.min(maxShift, Math.max(0, stubLen - minStubPx));
    }
  }

  const clampAxisBounds = (p, u, maxVal) => {
    if (Math.abs(u) < 1e-6) return;
    const tA = (0 - p) / u;
    const tB = (maxVal - p) / u;
    minShift = Math.max(minShift, Math.min(tA, tB));
    maxShift = Math.min(maxShift, Math.max(tA, tB));
  };
  clampAxisBounds(x1, ux, 2400);
  clampAxisBounds(x2, ux, 2400);
  clampAxisBounds(y1, uy, 1600);
  clampAxisBounds(y2, uy, 1600);

  if (minShift > maxShift) {
    minShift = 0;
    maxShift = 0;
  }

  const cs = Math.max(20, Number(cellSize) || 80);
  const step = Math.max(8, cs / 2);
  let shift = rawShift;
  if (snap && !freehand) {
    shift = Math.round(rawShift / step) * step;
  }
  shift = Math.max(minShift, Math.min(maxShift, shift));

  return {
    dx: Math.round(ux * shift) || 0,
    dy: Math.round(uy * shift) || 0,
    shift: shift || 0
  };
}

/**
 * Finds all map light pins whose (x, y) lies inside or within pad px of a selection rectangle.
 */
export function findMapLightsInRect(lights = [], rect, { pad = 14 } = {}) {
  if (!Array.isArray(lights) || lights.length === 0 || !rect) return [];
  const p = Math.max(0, Number(pad) || 0);
  const minX = Math.min(Number(rect.x1) || 0, Number(rect.x2) || 0) - p;
  const maxX = Math.max(Number(rect.x1) || 0, Number(rect.x2) || 0) + p;
  const minY = Math.min(Number(rect.y1) || 0, Number(rect.y2) || 0) - p;
  const maxY = Math.max(Number(rect.y1) || 0, Number(rect.y2) || 0) + p;
  return lights.filter((l) => {
    if (!l) return false;
    const lx = Number(l.x) || 0;
    const ly = Number(l.y) || 0;
    return lx >= minX && lx <= maxX && ly >= minY && ly <= maxY;
  });
}
