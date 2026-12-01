import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

globalThis.window = globalThis.window || {
  location: { search: '' },
  innerWidth: 1280,
  innerHeight: 720
};
globalThis.localStorage = globalThis.localStorage || {
  _store: new Map(),
  getItem(k) {
    return this._store.has(k) ? this._store.get(k) : null;
  },
  setItem(k, v) {
    this._store.set(k, String(v));
  },
  removeItem(k) {
    this._store.delete(k);
  }
};

const { parseTooltipSpec, computeTooltipPosition, resolveContextualHint } = await import(
  '../js/utils/tooltipModel.js?v=20261130a2'
);
const { createInitialState } = await import('../js/core/model.js?v=20261130a2');
const { Service } = await import('../js/core/service.js?v=20261130a2');
const { HudOverlayViewMethods } = await import('../js/ui/hudOverlayView.js?v=20261130a2');

test('parseTooltipSpec extracts label and trailing shortcut cleanly', () => {
  assert.deepEqual(parseTooltipSpec('Personajes y Fichas [C]'), {
    label: 'Personajes y Fichas',
    shortcut: 'C'
  });
  assert.deepEqual(parseTooltipSpec('Diario [J]', 'J'), {
    label: 'Diario',
    shortcut: 'J'
  });
  assert.deepEqual(parseTooltipSpec('Opciones de interfaz'), {
    label: 'Opciones de interfaz',
    shortcut: ''
  });
  assert.deepEqual(parseTooltipSpec(''), {
    label: '',
    shortcut: ''
  });
  assert.deepEqual(parseTooltipSpec(null), {
    label: '',
    shortcut: ''
  });
});

test('computeTooltipPosition places top-bar bottom, bottom-dock top, edge rails inward, and clamps inside viewport', () => {
  const topBar = computeTooltipPosition({
    anchorRect: { left: 600, right: 640, top: 12, bottom: 44, width: 40, height: 32 },
    tooltipWidth: 160,
    tooltipHeight: 28,
    viewportWidth: 1280,
    viewportHeight: 720
  });
  assert.equal(topBar.placement, 'bottom');
  assert.ok(topBar.top > 44);

  const bottomDock = computeTooltipPosition({
    anchorRect: { left: 600, right: 640, top: 660, bottom: 700, width: 40, height: 40 },
    tooltipWidth: 160,
    tooltipHeight: 28,
    viewportWidth: 1280,
    viewportHeight: 720
  });
  assert.equal(bottomDock.placement, 'top');
  assert.ok(bottomDock.top + 28 < 660);

  const leftRail = computeTooltipPosition({
    anchorRect: { left: 0, right: 36, top: 340, bottom: 380, width: 36, height: 40 },
    tooltipWidth: 150,
    tooltipHeight: 28,
    viewportWidth: 1280,
    viewportHeight: 720
  });
  assert.equal(leftRail.placement, 'right');
  assert.ok(leftRail.left >= 36);

  const rightRail = computeTooltipPosition({
    anchorRect: { left: 1244, right: 1280, top: 340, bottom: 380, width: 36, height: 40 },
    tooltipWidth: 150,
    tooltipHeight: 28,
    viewportWidth: 1280,
    viewportHeight: 720
  });
  assert.equal(rightRail.placement, 'left');
  assert.ok(rightRail.left + 150 <= 1244);

  const clamped = computeTooltipPosition({
    anchorRect: { left: 2, right: 22, top: 4, bottom: 24, width: 20, height: 20 },
    tooltipWidth: 200,
    tooltipHeight: 28,
    viewportWidth: 320,
    viewportHeight: 240,
    margin: 8
  });
  assert.ok(clamped.left >= 8);
  assert.ok(clamped.top >= 8);
  assert.ok(clamped.left + 200 <= 312);
});

test('app.html HUD buttons declare clear titles with shortcuts and boardInputView.js handles and guards them', () => {
  const html = fs.readFileSync(path.resolve('app.html'), 'utf8');
  const expectedShortcuts = [
    ['btnToggleSheet', '[C]'],
    ['btnToggleGmScreen', '[N]'],
    ['btnToggleJournal', '[J]'],
    ['btnToggleTokenDrawer', '[B]'],
    ['btnToggleChatDrawer', '[T]'],
    ['btnVoiceQuickMic', '[M]']
  ];
  for (const [id, tag] of expectedShortcuts) {
    const match = html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`));
    assert.ok(match, `#${id} must exist`);
    assert.ok(match[0].includes(tag), `#${id} title must include ${tag}`);
  }

  for (const roleId of ['btnRoleGM', 'btnRolePlayer']) {
    const match = html.match(new RegExp(`<button[^>]*id="${roleId}"[^>]*>`));
    assert.ok(match, `#${roleId} must exist`);
    assert.match(match[0], /title="[^"]+"/, `#${roleId} must declare a title`);
  }

  const inputJs = fs.readFileSync(path.resolve('js/ui/boardInputView.js'), 'utf8');
  assert.match(inputJs, /e\.ctrlKey\s*\|\|\s*e\.metaKey\s*\|\|\s*e\.altKey/);
  for (const key of ["'b'", "'n'", "'t'", "'m'"]) {
    assert.ok(inputJs.includes(key), `boardInputView.js must handle ${key} shortcut`);
  }
});

test('resolveContextualHint returns null for idle/spectator, prioritizes dice hand, and covers active tools', () => {
  assert.equal(resolveContextualHint(null), null);
  assert.equal(resolveContextualHint({ tool: 'select', dice: { hand: [] }, role: 'gm' }), null);
  assert.equal(resolveContextualHint({ tool: 'ruler', dice: { hand: ['d20'] }, role: 'spectator' }), null);

  const diceHint = resolveContextualHint({ tool: 'ruler', dice: { hand: ['d20'] }, role: 'player' });
  assert.equal(diceHint?.shortcut, 'Esc');
  assert.match(diceHint?.text || '', /lanzar/i);

  const rulerHint = resolveContextualHint({ tool: 'ruler', dice: { hand: [] }, role: 'player' });
  assert.equal(rulerHint?.shortcut, 'Esc');
  assert.match(rulerHint?.text || '', /medir/i);

  assert.equal(resolveContextualHint({ tool: 'draw', dice: { hand: [] }, role: 'player' }), null);
  const drawHint = resolveContextualHint({ tool: 'draw', dice: { hand: [] }, role: 'gm' });
  assert.equal(drawHint?.shortcut, 'Esc');

  const pingHint = resolveContextualHint({ tool: 'ping', dice: { hand: [] }, role: 'player' });
  assert.equal(pingHint?.shortcut, 'Esc');

  const areaHint = resolveContextualHint({ tool: 'areaSelect', dice: { hand: [] }, role: 'gm' });
  assert.equal(areaHint?.shortcut, 'Esc');

  for (const sub of [
    { stageLayer: 'walls', wallMode: 'draw' },
    { stageLayer: 'walls', wallMode: 'door' },
    { stageLayer: 'lights' },
    { stageLayer: 'zones' },
    { stageLayer: 'select' }
  ]) {
    const h = resolveContextualHint({ tool: 'wall', dice: { hand: [] }, role: 'gm', ...sub });
    assert.ok(h && h.text && h.shortcut === 'Esc', `expected hint for ${JSON.stringify(sub)}`);
  }
});

test('handleEscapeKey resets active temporary tools back to select before closing drawers', () => {
  Service.state = createInitialState();
  Service.state.tool = 'ruler';
  Service.state.sheetOpen = true;
  const view = Object.create(HudOverlayViewMethods);
  view.els = {};

  const first = view.handleEscapeKey();
  assert.equal(first, 'overlay');
  assert.equal(Service.state.tool, 'select');
  assert.equal(Service.state.sheetOpen, true);

  const second = view.handleEscapeKey();
  assert.equal(second, 'drawers');
  assert.equal(Service.state.sheetOpen, false);
});
