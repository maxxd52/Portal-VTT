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

const { createInitialState } = await import('../js/core/model.js?v=20261130a3');
const { Service } = await import('../js/core/service.js?v=20261130a3');
const { HudOverlayViewMethods } = await import('../js/ui/hudOverlayView.js?v=20261130a3');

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
    themePopover: createMockEl({ id: 'themePopover' }),
    btnToggleTheme: createMockEl({ id: 'btnToggleTheme' }),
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
    ['themePopover', 'btnToggleTheme'],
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

  const themeBtnMatch = html.match(/<button[^>]*id="btnToggleTheme"[\s\S]*?<\/button>/);
  assert.ok(themeBtnMatch, '#btnToggleTheme button must exist');
  assert.match(themeBtnMatch[0], /<svg\b/, '#btnToggleTheme must use an inline <svg>');
  assert.doesNotMatch(themeBtnMatch[0], /◐/, '#btnToggleTheme must not contain ◐');

  const clearBtnMatch = html.match(/<button[^>]*id="btnClearDrawStrokes"[\s\S]*?<\/button>/);
  assert.ok(clearBtnMatch, '#btnClearDrawStrokes button must exist');
  assert.match(clearBtnMatch[0], /<svg\b/, '#btnClearDrawStrokes must use an inline <svg>');
  assert.doesNotMatch(clearBtnMatch[0], /🗑/, '#btnClearDrawStrokes must not contain 🗑');

  for (const id of [
    'btnOpenOptions',
    'btnToggleTheme',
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
