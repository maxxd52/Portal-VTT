import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};
globalThis.document = globalThis.document || { activeElement: null };

const { Service } = await import('../js/core/service.js?v=20261130a2');
const { View } = await import('../js/core/view.js?v=20261130a2');
const { createInitialState } = await import('../js/core/model.js?v=20261130a2');
const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261130a2');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    toggle: (c, force) => {
      const next = typeof force === 'boolean' ? force : !set.has(c);
      if (next) set.add(c);
      else set.delete(c);
      return next;
    },
    contains: (c) => set.has(c)
  };
}

function makeMockEl(classes = [], matchedSelectors = []) {
  const matched = new Set(matchedSelectors);
  return {
    classList: makeClassList(classes),
    children: new Set(),
    closest(selector) {
      const parts = String(selector)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return parts.some((p) => matched.has(p)) ? this : null;
    },
    contains(other) {
      return other === this || this.children.has(other);
    }
  };
}

function setupOverlayHarness() {
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.isHostGm = true;
  Service.notify = () => {};
  RealtimeBridge.send = () => {};

  let portalSelectOpen = false;
  const closed = {
    contextMenu: 0,
    combatPopover: 0,
    chatDrawer: 0,
    diceHistory: 0,
    dicePopover: 0,
    portalSelect: 0
  };

  View.els = {
    contextIconMenu: makeMockEl([], ['#contextIconMenu']),
    themePopover: makeMockEl([], ['#themePopover']),
    optionsPopover: makeMockEl([], ['#optionsPopover']),
    profilePopover: makeMockEl([], ['#profilePopover']),
    playerTokenPickerPopover: makeMockEl([], ['#playerTokenPickerPopover']),
    combatTrackerPopover: makeMockEl([], ['#combatTrackerPopover']),
    chatDrawer: makeMockEl([], ['#chatDrawer']),
    diceHistoryPopover: makeMockEl([], ['#diceHistoryPopover']),
    diceStylePopover: makeMockEl([], ['#diceStylePopover'])
  };

  View._portalSelectPop = makeMockEl([], ['.portal-select-popover']);
  View._portalSelectTarget = null;
  View.isPortalSelectOpen = () => portalSelectOpen;
  View.closePortalSelect = () => {
    portalSelectOpen = false;
    closed.portalSelect += 1;
  };
  View.hideContextMenu = () => {
    closed.contextMenu += 1;
    View.els.contextIconMenu.classList.remove('is-open');
  };
  View.setCombatPopoverOpen = (open) => {
    if (!open) closed.combatPopover += 1;
    View.els.combatTrackerPopover.classList.toggle('is-open', Boolean(open));
  };
  View.setChatDrawerOpen = (open) => {
    if (!open) closed.chatDrawer += 1;
    Service.chatOpen = Boolean(open);
    View.els.chatDrawer.classList.toggle('is-open', Boolean(open));
  };
  View.setDiceHistoryOpen = (open) => {
    if (!open) closed.diceHistory += 1;
    View.els.diceHistoryPopover.classList.toggle('is-open', Boolean(open));
  };
  View.setDicePopoverOpen = (open) => {
    if (!open) closed.dicePopover += 1;
    View.els.diceStylePopover.classList.toggle('is-open', Boolean(open));
  };

  const openAll = () => {
    View.els.contextIconMenu.classList.add('is-open');
    View.els.themePopover.classList.add('is-open');
    View.els.optionsPopover.classList.add('is-open');
    View.els.profilePopover.classList.add('is-open');
    View.els.playerTokenPickerPopover.classList.add('is-open');
    View.els.combatTrackerPopover.classList.add('is-open');
    View.els.chatDrawer.classList.add('is-open');
    Service.chatOpen = true;
    View.els.diceHistoryPopover.classList.add('is-open');
    View.els.diceStylePopover.classList.add('is-open');
    portalSelectOpen = true;
  };

  return {
    closed,
    openAll,
    setPortalSelectOpen: (val) => {
      portalSelectOpen = Boolean(val);
    }
  };
}

test('closeFloatingOverlays closes every open overlay except the requested one and returns closed boolean', () => {
  const { openAll, closed } = setupOverlayHarness();

  assert.equal(View.closeFloatingOverlays(), false);

  openAll();
  const didClose = View.closeFloatingOverlays({ except: 'themePopover' });
  assert.equal(didClose, true);

  assert.equal(View.els.themePopover.classList.contains('is-open'), true);
  assert.equal(View.els.contextIconMenu.classList.contains('is-open'), false);
  assert.equal(View.els.optionsPopover.classList.contains('is-open'), false);
  assert.equal(View.els.profilePopover.classList.contains('is-open'), false);
  assert.equal(View.els.playerTokenPickerPopover.classList.contains('is-open'), false);
  assert.equal(View.els.combatTrackerPopover.classList.contains('is-open'), false);
  assert.equal(View.els.chatDrawer.classList.contains('is-open'), false);
  assert.equal(Service.chatOpen, false);
  assert.equal(View.els.diceHistoryPopover.classList.contains('is-open'), false);
  assert.equal(View.els.diceStylePopover.classList.contains('is-open'), false);
  assert.equal(View.isPortalSelectOpen(), false);
  assert.equal(closed.contextMenu, 1);
  assert.equal(closed.combatPopover, 1);
  assert.equal(closed.chatDrawer, 1);
  assert.equal(closed.diceHistory, 1);
  assert.equal(closed.dicePopover, 1);
  assert.equal(closed.portalSelect, 1);

  assert.equal(View.closeFloatingOverlays({ except: 'themePopover' }), false);
});

test('dismissFloatingOverlaysForTarget closes context menu and popovers when pressing map light or stage', () => {
  const { openAll } = setupOverlayHarness();
  openAll();

  const mapLightBtn = makeMockEl([], ['[data-map-light-id]']);
  assert.equal(View.dismissFloatingOverlaysForTarget(mapLightBtn), true);

  assert.equal(View.els.contextIconMenu.classList.contains('is-open'), false);
  assert.equal(View.els.themePopover.classList.contains('is-open'), false);
  assert.equal(View.els.optionsPopover.classList.contains('is-open'), false);
  assert.equal(View.els.profilePopover.classList.contains('is-open'), false);
  assert.equal(View.els.playerTokenPickerPopover.classList.contains('is-open'), false);
  assert.equal(View.els.combatTrackerPopover.classList.contains('is-open'), false);
  assert.equal(View.els.chatDrawer.classList.contains('is-open'), false);
  assert.equal(View.els.diceHistoryPopover.classList.contains('is-open'), false);
  assert.equal(View.els.diceStylePopover.classList.contains('is-open'), false);
  assert.equal(View.isPortalSelectOpen(), false);
});

test('dismissFloatingOverlaysForTarget preserves target popover toggle and closes other overlays', () => {
  const { openAll } = setupOverlayHarness();

  const cases = [
    ['#btnToggleTheme', 'themePopover'],
    ['#btnOpenOptions', 'optionsPopover'],
    ['#btnToggleCombat', 'combatTrackerPopover'],
    ['#btnDiceHistory', 'diceHistoryPopover'],
    ['#btnDiceCustomize', 'diceStylePopover'],
    ['#contextIconMenu', 'contextIconMenu']
  ];

  for (const [selector, keptElKey] of cases) {
    openAll();
    const target = makeMockEl([], [selector]);
    View.dismissFloatingOverlaysForTarget(target);
    assert.equal(View.els[keptElKey].classList.contains('is-open'), true, `${selector} should keep ${keptElKey} open`);
    for (const [, otherElKey] of cases) {
      if (otherElKey === keptElKey) continue;
      assert.equal(
        View.els[otherElKey].classList.contains('is-open'),
        false,
        `${selector} should close ${otherElKey}`
      );
    }
  }

  // Seat avatar keeps presence popovers/chat available while closing context menu & unrelated popovers
  openAll();
  const seatAvatar = makeMockEl([], ['[data-seat-avatar]']);
  View.dismissFloatingOverlaysForTarget(seatAvatar);
  assert.equal(View.els.contextIconMenu.classList.contains('is-open'), false);
  assert.equal(View.els.themePopover.classList.contains('is-open'), false);
  assert.equal(View.els.optionsPopover.classList.contains('is-open'), false);
  assert.equal(View.els.profilePopover.classList.contains('is-open'), true);
  assert.equal(View.els.playerTokenPickerPopover.classList.contains('is-open'), true);
  assert.equal(View.els.chatDrawer.classList.contains('is-open'), true);
});

test('dismissFloatingOverlaysForTarget keeps optionsPopover open when interacting with a portal-select inside it', () => {
  const { openAll, setPortalSelectOpen } = setupOverlayHarness();
  openAll();
  setPortalSelectOpen(true);

  const selectInsideOptions = makeMockEl([], ['#optionsPopover']);
  const optionItem = makeMockEl([], ['.portal-select-popover']);
  View._portalSelectPop.children.add(optionItem);
  View._portalSelectTarget = selectInsideOptions;

  View.dismissFloatingOverlaysForTarget(optionItem);

  assert.equal(View.els.optionsPopover.classList.contains('is-open'), true);
  assert.equal(View.isPortalSelectOpen(), true);
  assert.equal(View.els.contextIconMenu.classList.contains('is-open'), false);
  assert.equal(View.els.themePopover.classList.contains('is-open'), false);
  assert.equal(View.els.combatTrackerPopover.classList.contains('is-open'), false);
});

test('global dismissal listeners use capture phase pointerdown and remove duplicate presence click listener', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const viewSrc = fs.readFileSync(path.join(root, 'js/ui/viewEvents.js'), 'utf8');
  const presenceSrc = fs.readFileSync(path.join(root, 'js/ui/presenceView.js'), 'utf8');
  const ctxSrc = fs.readFileSync(path.join(root, 'js/ui/contextMenuView.js'), 'utf8');
  const selectSrc = fs.readFileSync(path.join(root, 'js/ui/portalSelectView.js'), 'utf8');

  assert.match(viewSrc, /document\.addEventListener\(\s*'pointerdown'[\s\S]*?dismissFloatingOverlaysForTarget[\s\S]*?,\s*true\s*\)/);
  assert.equal(/document\.addEventListener\(\s*'click'/.test(presenceSrc), false);
  assert.match(ctxSrc, /positionContextMenu\([\s\S]*?closeFloatingOverlays\?\.\(\{\s*except:\s*'contextMenu'\s*\}\)/);
  assert.match(selectSrc, /document\.addEventListener\(\s*'pointerdown'[\s\S]*?closePortalSelect[\s\S]*?,\s*true\s*\)/);
});
