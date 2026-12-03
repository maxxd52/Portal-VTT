import test from 'node:test';
import assert from 'node:assert/strict';

const { resolveLocalDiceLandingZone } = await import('../js/utils/diceLayoutModel.js?v=20261203a1');

test('places local dice tightly above card on desktop', () => {
  const res = resolveLocalDiceLandingZone({
    vw: 1280,
    vh: 800,
    headerBottom: 60,
    cardRect: { left: 506, right: 774, top: 610, bottom: 716, width: 268, height: 106 },
    trayRect: { top: 732, height: 52 },
    totalDice: 1,
    cols: 1,
    rows: 1
  });
  assert.equal(res.placement, 'above');
  assert.equal(res.zoneCx, 640);
  assert.ok(Math.abs((res.zoneCy + res.zoneH * 0.5) - (610 - 14)) < 1, 'Dice zone bottom should sit 14px above cardRect.top');
});

test('ignores hidden mobile trayRect (top: 0, height: 0) and keeps dice above card', () => {
  const res = resolveLocalDiceLandingZone({
    vw: 390,
    vh: 844,
    headerBottom: 96,
    cardRect: { left: 61, right: 329, top: 660, bottom: 766, width: 268, height: 106 },
    trayRect: { top: 0, height: 0 },
    totalDice: 3,
    cols: 3,
    rows: 1
  });
  assert.equal(res.placement, 'above');
  assert.ok(res.zoneCy + res.zoneH * 0.5 <= 660 - 14 + 0.5);
  assert.ok(res.zoneCy > 500, `Expected dice near card (zoneCy > 500), got ${res.zoneCy}`);
});

test('shifts local dice to the right side when top headroom is tight in landscape', () => {
  const res = resolveLocalDiceLandingZone({
    vw: 844,
    vh: 390,
    headerBottom: 56,
    cardRect: { left: 288, right: 556, top: 100, bottom: 260, width: 268, height: 160 },
    trayRect: { top: 320, height: 52 },
    totalDice: 2,
    cols: 2,
    rows: 1
  });
  assert.equal(res.placement, 'right');
  assert.ok(res.zoneCx - res.zoneW * 0.5 >= 556 + 14 - 0.5, 'Right-side dice must not overlap card');
  assert.ok(res.zoneCy - res.zoneH * 0.5 >= 56 + 12 - 0.5);
  assert.ok(res.zoneCy + res.zoneH * 0.5 <= 390 - 16 + 0.5);
});

test('prefers left side when card is shifted right and top headroom is tight', () => {
  const res = resolveLocalDiceLandingZone({
    vw: 844,
    vh: 390,
    headerBottom: 56,
    cardRect: { left: 480, right: 748, top: 96, bottom: 256, width: 268, height: 160 },
    totalDice: 2,
    cols: 2,
    rows: 1
  });
  assert.equal(res.placement, 'left');
  assert.ok(res.zoneCx + res.zoneW * 0.5 <= 480 - 14 + 0.5, 'Left-side dice must not overlap card');
});

test('scales down cleanly into compact above band on ultra-tight narrow portrait', () => {
  const res = resolveLocalDiceLandingZone({
    vw: 390,
    vh: 640,
    headerBottom: 96,
    cardRect: { left: 45, right: 345, top: 170, bottom: 290, width: 300, height: 120 },
    totalDice: 2,
    cols: 2,
    rows: 1
  });
  assert.equal(res.placement, 'above');
  assert.ok(res.zoneCy - res.zoneH * 0.5 >= 96 + 12 - 0.5, 'Must stay below header');
  assert.ok(res.zoneCy + res.zoneH * 0.5 <= 170 - 8 + 0.5, 'Must stay above card');
});
