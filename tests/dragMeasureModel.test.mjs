import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampMeasureBadgePosition,
  createDragMeasureSession,
  updateDragMeasureSession
} from '../js/utils/dragMeasureModel.js?v=20261128a1';

const SQUARE_GRID = {
  type: 'square',
  cellSize: 80,
  metersPerUnit: 1.5,
  offsetX: 0,
  offsetY: 0,
  snap: true
};

test('silence on select: starts hidden and stays hidden within starting cell or <12px in gridless mode', () => {
  const sq = createDragMeasureSession({ x: 40, y: 40, grid: SQUARE_GRID, distanceUnit: 'm', tokenSize: 1 });
  assert.equal(sq.visible, false);
  assert.equal(sq.cells, 0);
  assert.equal(sq.label, '');

  updateDragMeasureSession(sq, 55, 55);
  assert.equal(sq.visible, false);
  assert.equal(sq.cells, 0);
  assert.equal(sq.label, '');

  const free = createDragMeasureSession({
    x: 200,
    y: 200,
    grid: { type: 'none', cellSize: 80, metersPerUnit: 1.5 },
    distanceUnit: 'm'
  });
  updateDragMeasureSession(free, 207, 206); // ~9.2px < 12px
  assert.equal(free.visible, false);
  assert.equal(free.cells, 0);
  assert.equal(free.label, '');
});

test('square grid: counts orthogonal cells and retracts naturally when backtracking', () => {
  const s = createDragMeasureSession({ x: 40, y: 40, grid: SQUARE_GRID, distanceUnit: 'm', tokenSize: 1 });

  updateDragMeasureSession(s, 120, 40);
  updateDragMeasureSession(s, 200, 40);
  updateDragMeasureSession(s, 280, 40);
  assert.equal(s.visible, true);
  assert.equal(s.cells, 3);
  assert.equal(s.label, '3 cas · 4.5 m');

  // Backtrack 1 cell
  updateDragMeasureSession(s, 200, 40);
  assert.equal(s.visible, true);
  assert.equal(s.cells, 2);
  assert.equal(s.label, '2 cas · 3 m');

  // Return to origin
  updateDragMeasureSession(s, 40, 40);
  assert.equal(s.visible, false);
  assert.equal(s.cells, 0);
  assert.equal(s.label, '');
});

test('square grid detour path: accumulates path steps around obstacle rather than straight-line shortcut', () => {
  const s = createDragMeasureSession({ x: 40, y: 40, grid: SQUARE_GRID, distanceUnit: 'm', tokenSize: 1 });

  // U-detour around obstacle at (40,120) -> (120,40) -> (200,40) -> (200,120) -> (200,200)
  // Corner (1,0)->(2,0)->(2,1) collapses to 1 diagonal, total = 1 ortho + 1 diag + 1 ortho = 3 cas
  updateDragMeasureSession(s, 120, 40);
  updateDragMeasureSession(s, 200, 40);
  updateDragMeasureSession(s, 200, 120);
  updateDragMeasureSession(s, 200, 200);

  assert.equal(s.visible, true);
  assert.equal(s.cells, 3);
  assert.equal(s.label, '3 cas · 4.5 m');

  // Complete U-detour back to (40,200): 2 cells straight down from origin, but path is 5 cells
  updateDragMeasureSession(s, 120, 200);
  updateDragMeasureSession(s, 40, 200);
  assert.equal(s.cells, 5);
  assert.equal(s.label, '5 cas · 7.5 m');
});

test('hex grid (hex-v and hex-h): counts hexes and retracts naturally when backtracking', () => {
  const hexV = { type: 'hex-v', cellSize: 80, metersPerUnit: 1.5, offsetX: 0, offsetY: 0 };
  const sv = createDragMeasureSession({ x: 40, y: 46, grid: hexV, distanceUnit: 'm' });
  updateDragMeasureSession(sv, 120, 46);
  updateDragMeasureSession(sv, 200, 46);
  assert.equal(sv.visible, true);
  assert.equal(sv.cells, 2);
  assert.equal(sv.label, '2 cas · 3 m');

  updateDragMeasureSession(sv, 120, 46);
  assert.equal(sv.cells, 1);
  assert.equal(sv.label, '1 cas · 1.5 m');

  const hexH = { type: 'hex-h', cellSize: 80, metersPerUnit: 1.5, offsetX: 0, offsetY: 0 };
  const sh = createDragMeasureSession({ x: 46, y: 40, grid: hexH, distanceUnit: 'm' });
  updateDragMeasureSession(sh, 46, 120);
  updateDragMeasureSession(sh, 46, 200);
  assert.equal(sh.visible, true);
  assert.equal(sh.cells, 2);
  assert.equal(sh.label, '2 cas · 3 m');

  updateDragMeasureSession(sh, 46, 120);
  assert.equal(sh.cells, 1);
});

test('gridless (none) with ft unit: filters micro-jitter, formats ft without cas prefix, and hides on return', () => {
  const s = createDragMeasureSession({
    x: 100,
    y: 100,
    grid: { type: 'none', cellSize: 80, metersPerUnit: 1.5 },
    distanceUnit: 'ft'
  });

  updateDragMeasureSession(s, 108, 104); // < 12px
  assert.equal(s.visible, false);
  assert.equal(s.label, '');

  updateDragMeasureSession(s, 260, 100); // 160px = 2 cells * 1.5m = 3m = 10ft
  assert.equal(s.visible, true);
  assert.equal(s.label, '10 ft');

  updateDragMeasureSession(s, 104, 103); // back near origin
  assert.equal(s.visible, false);
  assert.equal(s.label, '');
});

test('clampMeasureBadgePosition: flips left near right edge and clamps below/inside top margin', () => {
  const rightEdge = clampMeasureBadgePosition({
    anchorX: 1240,
    anchorY: 300,
    tokenRadiusPx: 28,
    badgeWidth: 96,
    badgeHeight: 26,
    viewportWidth: 1280,
    viewportHeight: 720,
    margin: 8,
    gap: 10
  });
  assert.ok(rightEdge.left < 1240 - 28, 'expected badge to flip to the left of token');
  assert.ok(rightEdge.left >= 8);

  const topEdge = clampMeasureBadgePosition({
    anchorX: 300,
    anchorY: 12,
    tokenRadiusPx: 28,
    badgeWidth: 96,
    badgeHeight: 26,
    viewportWidth: 1280,
    viewportHeight: 720,
    margin: 8,
    gap: 10
  });
  assert.ok(topEdge.top >= 8, 'expected badge top to clamp within margin');
  assert.ok(topEdge.top > 12, 'expected badge to shift below when overflowing top edge');
});

test('square grid alternating diagonals (1-2-1-2 / 5-10-5) with natural retraction', () => {
  const s = createDragMeasureSession({ x: 40, y: 40, grid: SQUARE_GRID, distanceUnit: 'm', tokenSize: 1 });

  // 1st diagonal -> 1 cell
  updateDragMeasureSession(s, 120, 120);
  assert.equal(s.cells, 1);
  assert.equal(s.label, '1 cas · 1.5 m');

  // 2nd diagonal -> 1 + 2 = 3 cells
  updateDragMeasureSession(s, 200, 200);
  assert.equal(s.cells, 3);
  assert.equal(s.label, '3 cas · 4.5 m');

  // 3rd diagonal -> 3 + 1 = 4 cells
  updateDragMeasureSession(s, 280, 280);
  assert.equal(s.cells, 4);
  assert.equal(s.label, '4 cas · 6 m');

  // Backtrack 1 diagonal -> 3 cells; backtrack another -> 1 cell
  updateDragMeasureSession(s, 200, 200);
  assert.equal(s.cells, 3);
  updateDragMeasureSession(s, 120, 120);
  assert.equal(s.cells, 1);
  assert.equal(s.label, '1 cas · 1.5 m');

  // Mixed orthogonal + 2 diagonals: 1 ortho + 2 diags = 4 cells
  const m = createDragMeasureSession({ x: 40, y: 40, grid: SQUARE_GRID, distanceUnit: 'm', tokenSize: 1 });
  updateDragMeasureSession(m, 120, 40);
  updateDragMeasureSession(m, 200, 120);
  updateDragMeasureSession(m, 280, 200);
  assert.equal(m.cells, 4);
  assert.equal(m.label, '4 cas · 6 m');

  // Backtrack 2nd diagonal -> 1 ortho + 1 diag = 2 cells
  updateDragMeasureSession(m, 200, 120);
  assert.equal(m.cells, 2);
  assert.equal(m.label, '2 cas · 3 m');
});

test('square grid: grazing orthogonal neighbor during diagonal drag collapses to 1-2-1-2 diagonal steps', () => {
  const s = createDragMeasureSession({ x: 40, y: 40, grid: SQUARE_GRID, distanceUnit: 'm', tokenSize: 1 });

  // 1st diagonal grazing (1,0) on the way to (1,1) -> collapses to 1 diag = 1 cas
  updateDragMeasureSession(s, 120, 40);
  updateDragMeasureSession(s, 120, 120);
  assert.equal(s.cells, 1);
  assert.equal(s.label, '1 cas · 1.5 m');

  // 2nd diagonal grazing (2,1) on the way to (2,2) -> collapses to 2 diags = 3 cas
  updateDragMeasureSession(s, 200, 120);
  updateDragMeasureSession(s, 200, 200);
  assert.equal(s.cells, 3);
  assert.equal(s.label, '3 cas · 4.5 m');

  // Backtrack 1 diagonal via grazing (2,1) -> back to (1,1) = 1 cas
  updateDragMeasureSession(s, 200, 120);
  updateDragMeasureSession(s, 120, 120);
  assert.equal(s.cells, 1);
  assert.equal(s.label, '1 cas · 1.5 m');
});
