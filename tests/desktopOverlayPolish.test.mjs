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

const { createInitialState } = await import('../js/core/model.js?v=20261201a1');
const { Service } = await import('../js/core/service.js?v=20261201a1');
const { HudOverlayViewMethods } = await import('../js/ui/hudOverlayView.js?v=20261201a1');
const { DiceViewMethods } = await import('../js/ui/diceView.js?v=20261201a1');

function createMockEl({ id = '', classes = [], selectors = [] } = {}) {
  const classSet = new Set(classes);
  const attrs = new Map();
  const selectorSet = new Set(selectors);
  if (id) selectorSet.add(`#${id}`);
  return {
    id,
    attrs,
    classList: {
      add: (...tokens) => tokens.forEach((t) => classSet.add(t)),
      remove: (...tokens) => tokens.forEach((t) => classSet.delete(t)),
      contains: (t) => classSet.has(t),
      toggle: (t, force) => {
        const next = force === undefined ? !classSet.has(t) : Boolean(force);
        if (next) classSet.add(t);
        else classSet.delete(t);
        return next;
      }
    },
    setAttribute(name, val) {
      attrs.set(name, String(val));
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    closest(selector) {
      const parts = String(selector)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return parts.some((p) => selectorSet.has(p)) ? this : null;
    }
  };
}

function createHarness() {
  Service.state = createInitialState();
  const view = Object.create(HudOverlayViewMethods);
  view.els = {
    optionsPopover: createMockEl({ id: 'optionsPopover' }),
    btnOpenOptions: createMockEl({ id: 'btnOpenOptions' }),
    audioControlPopover: createMockEl({ id: 'audioControlPopover' }),
    btnToggleAudioPopover: createMockEl({ id: 'btnToggleAudioPopover' }),
    chatDrawer: createMockEl({ id: 'chatDrawer' }),
    btnToggleChatDrawer: createMockEl({ id: 'btnToggleChatDrawer' }),
    diceHistoryPopover: createMockEl({ id: 'diceHistoryPopover' }),
    btnDiceHistory: createMockEl({ id: 'btnDiceHistory' }),
    diceStylePopover: createMockEl({ id: 'diceStylePopover' }),
    btnDiceCustomize: createMockEl({ id: 'btnDiceCustomize' }),
    combatTrackerPopover: createMockEl({ id: 'combatTrackerPopover' }),
    btnToggleCombat: createMockEl({ id: 'btnToggleCombat' })
  };
  return view;
}

test('syncPopoverTriggerStates syncs portal-btn-active and aria-expanded and closeFloatingOverlays clears them', () => {
  const view = createHarness();
  const pairs = [
    ['optionsPopover', 'btnOpenOptions'],
    ['audioControlPopover', 'btnToggleAudioPopover'],
    ['chatDrawer', 'btnToggleChatDrawer'],
    ['diceHistoryPopover', 'btnDiceHistory'],
    ['diceStylePopover', 'btnDiceCustomize']
  ];

  for (const [popKey] of pairs) {
    view.els[popKey].classList.add('is-open');
  }
  view.syncPopoverTriggerStates(Service.state);

  for (const [, btnKey] of pairs) {
    assert.equal(view.els[btnKey].classList.contains('portal-btn-active'), true, `${btnKey} should be active`);
    assert.equal(view.els[btnKey].getAttribute('aria-expanded'), 'true', `${btnKey} should have aria-expanded="true"`);
  }

  const closed = view.closeFloatingOverlays();
  assert.equal(closed, true);

  for (const [, btnKey] of pairs) {
    assert.equal(view.els[btnKey].classList.contains('portal-btn-active'), false, `${btnKey} should clear active`);
    assert.equal(view.els[btnKey].getAttribute('aria-expanded'), 'false', `${btnKey} should have aria-expanded="false"`);
  }
});

test('btnToggleCombat preserves portal-btn-active during active combat while aria-expanded tracks popover', () => {
  const view = createHarness();
  Service.state.combat = { active: true, round: 1, turnIndex: 0, order: [] };

  view.syncPopoverTriggerStates(Service.state);
  assert.equal(view.els.btnToggleCombat.classList.contains('portal-btn-active'), true);
  assert.equal(view.els.btnToggleCombat.getAttribute('aria-expanded'), 'false');

  view.els.combatTrackerPopover.classList.add('is-open');
  view.syncPopoverTriggerStates(Service.state);
  assert.equal(view.els.btnToggleCombat.classList.contains('portal-btn-active'), true);
  assert.equal(view.els.btnToggleCombat.getAttribute('aria-expanded'), 'true');

  view.closeFloatingOverlays();
  assert.equal(view.els.btnToggleCombat.classList.contains('portal-btn-active'), true);
  assert.equal(view.els.btnToggleCombat.getAttribute('aria-expanded'), 'false');
});

test('dismissFloatingOverlaysForTarget closes optionsPopover on stage click and keeps it open on popover/trigger click', () => {
  const view = createHarness();
  view.els.optionsPopover.classList.add('is-open');

  const insideOptions = createMockEl({ selectors: ['#optionsPopover'] });
  assert.equal(view.dismissFloatingOverlaysForTarget(insideOptions), false);
  assert.equal(view.els.optionsPopover.classList.contains('is-open'), true);

  const insideBtn = createMockEl({ selectors: ['#btnOpenOptions'] });
  assert.equal(view.dismissFloatingOverlaysForTarget(insideBtn), false);
  assert.equal(view.els.optionsPopover.classList.contains('is-open'), true);

  const insideStage = createMockEl({ selectors: ['#vttStage'] });
  assert.equal(view.dismissFloatingOverlaysForTarget(insideStage), true);
  assert.equal(view.els.optionsPopover.classList.contains('is-open'), false);
});

test('app.html header uses z-40, monochrome SVG icons for theme/clear-draw, and aria-expanded="false" on popover triggers', () => {
  const html = fs.readFileSync(path.resolve('app.html'), 'utf8');

  assert.match(
    html,
    /<header[^>]*class="[^"]*\bz-40\b[^"]*"/,
    '<header> must use z-40 above z-30 tool pills'
  );

  assert.equal(html.includes('id="btnToggleTheme"'), false, '#btnToggleTheme must be removed');
  assert.equal(html.includes('id="themePopover"'), false, '#themePopover must be removed');
  assert.equal(html.includes('id="btnOpenDriveModal"'), false, '#btnOpenDriveModal must be removed');
  assert.equal(html.includes('id="driveModal"'), false, '#driveModal must be removed');
  assert.equal(html.includes('id="btnOpenRoomModal"'), false, '#btnOpenRoomModal must be removed');

  const optionsMatch = html.match(/<div[^>]*id="optionsPopover"[\s\S]*?<button[^>]*id="btnOptReturnLobby"/);
  assert.ok(optionsMatch, '#optionsPopover must exist');
  for (const themeKey of ['slate', 'parchment', 'fantasy', 'scifi', 'horror']) {
    assert.ok(optionsMatch[0].includes(`data-theme-pick="${themeKey}"`), `#optionsPopover must include theme ${themeKey}`);
  }

  const clearBtnMatch = html.match(/<button[^>]*id="btnClearDrawStrokes"[\s\S]*?<\/button>/);
  assert.ok(clearBtnMatch, '#btnClearDrawStrokes button must exist');
  assert.match(clearBtnMatch[0], /<svg\b/, '#btnClearDrawStrokes must use an inline <svg>');
  assert.doesNotMatch(clearBtnMatch[0], /🗑/, '#btnClearDrawStrokes must not contain 🗑');

  for (const id of [
    'btnOpenOptions',
    'btnToggleAudioPopover',
    'btnToggleChatDrawer',
    'btnToggleCombat',
    'btnDiceHistory',
    'btnDiceCustomize'
  ]) {
    const btnMatch = html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`));
    assert.ok(btnMatch, `#${id} must exist`);
    assert.match(btnMatch[0], /aria-expanded="false"/, `#${id} must declare aria-expanded="false"`);
  }
});

test('DiceViewMethods.positionDiceHandCursor positions #diceHandCursor immediately at click coordinates', () => {
  const view = Object.create(DiceViewMethods);
  view.els = {
    diceHandCursor: { style: { transform: '' } }
  };
  assert.equal(typeof view.positionDiceHandCursor, 'function', 'positionDiceHandCursor must exist');
  view.positionDiceHandCursor(320, 680);
  assert.deepEqual(view._lastPointerClient, { x: 320, y: 680 });
  assert.match(view.els.diceHandCursor.style.transform, /^translate3d\(/);
  assert.notEqual(view.els.diceHandCursor.style.transform, '');
});

test('app.html uses RattleVTT hexagonal SVG emblem in #btnBrandLobby and #diceHandCursor', () => {
  const html = fs.readFileSync(path.resolve('app.html'), 'utf8');

  const brandMatch = html.match(/<button[^>]*id="btnBrandLobby"[\s\S]*?<\/button>/);
  assert.ok(brandMatch, '#btnBrandLobby must exist');
  assert.match(brandMatch[0], /<svg\b/, '#btnBrandLobby must use an inline <svg>');
  assert.match(brandMatch[0], /<polygon\b/, '#btnBrandLobby must include the hexagonal polygon mark');

  const handMatch = html.match(/<div[^>]*id="diceHandCursor"[\s\S]*?<\/div>/);
  assert.ok(handMatch, '#diceHandCursor must exist');
  assert.match(handMatch[0], /<svg\b/, '#diceHandCursor must use an inline <svg>');
  assert.match(handMatch[0], /<polygon\b/, '#diceHandCursor must include the hexagonal polygon mark');
  assert.match(handMatch[0], /id="lblDiceHandCount"/, '#diceHandCursor must contain #lblDiceHandCount');
  assert.doesNotMatch(handMatch[0], /🎲/, '#diceHandCursor must not contain generic 🎲 emoji');
});

test('die load bounce animation is defined in CSS (with hover: hover scope) and triggered by DiceViewMethods.triggerDieLoadAnimation', async () => {
  const css = fs.readFileSync(path.resolve('css/styles.css'), 'utf8');
  assert.match(css, /\.portal-die-btn\.is-die-loaded\s*\{[^}]*animation:\s*portal-die-load-pop/);
  assert.match(css, /@keyframes\s+portal-die-load-pop\b/);
  assert.match(css, /\.portal-die-btn\.is-die-loaded::after\s*\{[^}]*animation:\s*portal-badge-pop/);
  assert.match(css, /@media\s*\(\s*hover:\s*hover\s*\)\s*\{[\s\S]*?\.portal-die-btn:hover/);
  assert.match(css, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)\s*\{[\s\S]*?:not\(\.portal-die-btn\):not\(\.portal-dice-hand-svg\)/);

  const view = Object.create(DiceViewMethods);
  assert.equal(typeof view.triggerDieLoadAnimation, 'function', 'triggerDieLoadAnimation must exist');
  const btn = createMockEl({ id: 'die-20' });
  view.triggerDieLoadAnimation(btn);
  assert.equal(btn.classList.contains('is-die-loaded'), true);
  await new Promise((r) => setTimeout(r, 240));
  assert.equal(btn.classList.contains('is-die-loaded'), false);
});

test('d100 tens and units dice both use the player dieStyle without hardcoded #334155 override', () => {
  const engineSrc = fs.readFileSync(path.resolve('js/services/dice3dEngine.js'), 'utf8');
  const d100Block = engineSrc.match(/else if \(sides === 100\) \{[\s\S]*?totalDice \+= 2;/);
  assert.ok(d100Block, 'sides === 100 block must exist in dice3dEngine.js');
  assert.doesNotMatch(d100Block[0], /#334155/, 'd100 units die must not hardcode #334155');
  assert.match(d100Block[0], /buildNumberedDie\(10,\s*dieStyle,\s*tensIdx/);
  assert.match(d100Block[0], /buildNumberedDie\(10,\s*dieStyle,\s*unitsIdx/);
});

test('smart roll card auto-hide closes free rolls, pauses on hover, and keeps sequences/requests sticky', async () => {
  const view = Object.create(DiceViewMethods);
  const dice3dOverlay = createMockEl({ id: 'dice3dOverlay' });
  dice3dOverlay.classList.add('is-open');
  view.els = { dice3dOverlay };

  assert.equal(typeof view.shouldAutoHideRollCard, 'function', 'shouldAutoHideRollCard must exist');
  assert.equal(typeof view.scheduleRollCardAutoHide, 'function', 'scheduleRollCardAutoHide must exist');
  assert.equal(typeof view.dismissFreeRollCard, 'function', 'dismissFreeRollCard must exist');

  Service.state = createInitialState();
  Service.state.dice.lastRoll = { id: 'roll-1', total: 15 };
  Service.state.activeSequence = null;
  Service.state.activeRollRequest = null;

  assert.equal(view.shouldAutoHideRollCard(Service.state), true);
  assert.equal(view.shouldAutoHideRollCard({ ...Service.state, activeSequence: { mode: 'roll' } }), false);
  assert.equal(view.shouldAutoHideRollCard({ ...Service.state, activeRollRequest: { label: 'Save' } }), false);

  // Hover pauses auto-hide
  view._rollCardHovered = true;
  view.scheduleRollCardAutoHide(30);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(dice3dOverlay.classList.contains('is-open'), true, 'Hovered card must not auto-hide');

  // Unhovered free roll auto-hides
  view._rollCardHovered = false;
  view.scheduleRollCardAutoHide(30);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(dice3dOverlay.classList.contains('is-open'), false, 'Free roll card must auto-hide');
  assert.equal(view.dismissedRoll, Service.state.dice.lastRoll);

  // Active sequence stays sticky on both auto-hide and dismissFreeRollCard
  dice3dOverlay.classList.add('is-open');
  Service.state.activeSequence = { mode: 'roll', itemName: 'Slash' };
  assert.equal(view.dismissFreeRollCard(), false);
  assert.equal(dice3dOverlay.classList.contains('is-open'), true);
});

test('Dice3DEngine configures localHoldMs/localFadeMs and clears fadeTimer on disposeFlight', () => {
  const engineSrc = fs.readFileSync(path.resolve('js/services/dice3dEngine.js'), 'utf8');
  assert.match(engineSrc, /localHoldMs:\s*\d+/);
  assert.match(engineSrc, /localFadeMs:\s*\d+/);
  assert.match(engineSrc, /disposeFlight\(flight\)\s*\{[\s\S]*?flight\.fadeTimer/);
  assert.match(engineSrc, /flight\.fadeStartTime\s*!==\s*null/);
});
