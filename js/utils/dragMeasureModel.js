/* ==========================================================================
   DRAG MEASURE MODEL: EPHEMERAL TOKEN DRAG DISTANCE & BADGE CLAMPING (PURE)
   ========================================================================== */

import {
  axialRound,
  hexAxialDistance,
  normalizeGridConfig,
  pixelToAxial
} from './gridGeometry.js?v=20261129a4';
import { formatDistance } from './lightingModel.js?v=20261129a4';

export function resolveCellCoord(grid, x, y, tokenSize = 1) {
  const g = normalizeGridConfig(grid);
  if (g.type === 'none') return null;
  if (g.type === 'hex-v' || g.type === 'hex-h') {
    const frac = pixelToAxial(g, x, y);
    const { q, r } = axialRound(frac.q, frac.r);
    return { key: `${q},${r}`, q, r };
  }
  const cs = g.cellSize;
  const half = (cs * (Number(tokenSize) || 1)) / 2;
  const col = Math.round((x - g.offsetX - half) / cs);
  const row = Math.round((y - g.offsetY - half) / cs);
  return { key: `${col},${row}`, col, row };
}

export function formatDragMeasureLabel(session) {
  const distLabel = formatDistance(session.meters, session.distanceUnit);
  if (session.mode === 'free') return distLabel;
  return `${session.cells} cas · ${distLabel}`;
}

export function createDragMeasureSession({
  x = 0,
  y = 0,
  grid = {},
  distanceUnit = 'm',
  tokenSize = 1
} = {}) {
  const g = normalizeGridConfig(grid);
  const mode = g.type === 'none' ? 'free' : 'grid';
  const startCell = mode === 'grid' ? resolveCellCoord(g, x, y, tokenSize) : null;
  return {
    mode,
    grid: g,
    distanceUnit: distanceUnit === 'ft' ? 'ft' : 'm',
    tokenSize: Number(tokenSize) || 1,
    startX: Number(x) || 0,
    startY: Number(y) || 0,
    cellsStack: startCell ? [startCell] : [],
    cells: 0,
    meters: 0,
    visible: false,
    label: ''
  };
}

function sumGridStackCells(stack, gridType) {
  if (!Array.isArray(stack) || stack.length < 2) return 0;
  if (gridType === 'hex-v' || gridType === 'hex-h') {
    let total = 0;
    for (let i = 1; i < stack.length; i++) {
      const a = stack[i - 1];
      const b = stack[i];
      total += hexAxialDistance(a.q, a.r, b.q, b.r);
    }
    return Math.round(total * 10) / 10;
  }
  let totalDiag = 0;
  let totalOrtho = 0;
  for (let i = 1; i < stack.length; i++) {
    const a = stack[i - 1];
    const b = stack[i];
    const dx = Math.abs(b.col - a.col);
    const dy = Math.abs(b.row - a.row);
    const diag = Math.min(dx, dy);
    totalDiag += diag;
    totalOrtho += Math.max(dx, dy) - diag;
  }
  return totalOrtho + totalDiag + Math.floor(totalDiag / 2);
}

export function updateDragMeasureSession(session, x, y) {
  if (!session) return session;
  const nx = Number(x) || 0;
  const ny = Number(y) || 0;

  if (session.mode === 'grid') {
    const nextCell = resolveCellCoord(session.grid, nx, ny, session.tokenSize);
    if (nextCell) {
      const top = session.cellsStack[session.cellsStack.length - 1];
      if (!top || top.key !== nextCell.key) {
        const existingIdx = session.cellsStack.findIndex((c) => c.key === nextCell.key);
        if (existingIdx >= 0) {
          session.cellsStack = session.cellsStack.slice(0, existingIdx + 1);
        } else if (session.grid.type === 'square' && session.cellsStack.length >= 2) {
          const prevPrev = session.cellsStack[session.cellsStack.length - 2];
          const prev = session.cellsStack[session.cellsStack.length - 1];
          const isPrevOrtho = Math.abs(prev.col - prevPrev.col) + Math.abs(prev.row - prevPrev.row) === 1;
          const isNextOrtho = Math.abs(nextCell.col - prev.col) + Math.abs(nextCell.row - prev.row) === 1;
          const isDiagFromPrevPrev =
            Math.abs(nextCell.col - prevPrev.col) === 1 && Math.abs(nextCell.row - prevPrev.row) === 1;
          if (isPrevOrtho && isNextOrtho && isDiagFromPrevPrev) {
            session.cellsStack[session.cellsStack.length - 1] = nextCell;
          } else {
            session.cellsStack.push(nextCell);
          }
        } else {
          session.cellsStack.push(nextCell);
        }
      }
    }
    session.cells = sumGridStackCells(session.cellsStack, session.grid.type);
  } else {
    const pxDist = Math.hypot(nx - session.startX, ny - session.startY);
    const deadzonePx = Math.max(12, session.grid.cellSize * 0.15);
    session.cells = pxDist < deadzonePx
      ? 0
      : Math.round((pxDist / session.grid.cellSize) * 10) / 10;
  }

  session.meters = session.cells * session.grid.metersPerUnit;
  session.visible = session.cells > 0;
  session.label = session.visible ? formatDragMeasureLabel(session) : '';
  return session;
}

export function clampMeasureBadgePosition({
  anchorX = 0,
  anchorY = 0,
  tokenRadiusPx = 28,
  badgeWidth = 96,
  badgeHeight = 26,
  viewportWidth = 1280,
  viewportHeight = 720,
  margin = 8,
  gap = 10
} = {}) {
  let left = anchorX + tokenRadiusPx + gap;
  if (left + badgeWidth > viewportWidth - margin) {
    left = anchorX - tokenRadiusPx - gap - badgeWidth;
  }

  let top = anchorY - tokenRadiusPx - badgeHeight * 0.5;
  if (top < margin) {
    top = anchorY + tokenRadiusPx + gap;
  }

  const maxLeft = Math.max(margin, viewportWidth - badgeWidth - margin);
  const maxTop = Math.max(margin, viewportHeight - badgeHeight - margin);

  return {
    left: Math.round(Math.max(margin, Math.min(maxLeft, left))),
    top: Math.round(Math.max(margin, Math.min(maxTop, top)))
  };
}
