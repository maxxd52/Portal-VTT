import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

globalThis.window = globalThis.window || {
  location: { search: '' },
  innerWidth: 390,
  innerHeight: 844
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

const { resolveMobileActiveTab, computePinchCameraStep, isLongPressEligible, shouldAutoSwitchToMobileDice } = await import(
  '../js/utils/mobileShellModel.js?v=20261203a1'
);
const { createInitialState } = await import('../js/core/model.js?v=20261203a1');
const { Service } = await import('../js/core/service.js?v=20261203a1');
const { HudOverlayViewMethods } = await import('../js/ui/hudOverlayView.js?v=20261203a1');
const { PresenceViewMethods } = await import('../js/ui/presenceView.js?v=20261203a1');

function createMockEl({ id = '', dataset = {} } = {}) {
  const classSet = new Set();
  const attrs = new Map();
  return {
    id,
    dataset,
    textContent: '',
    classList: {
      add: (...t) => t.forEach((x) => classSet.add(x)),
      remove: (...t) => t.forEach((x) => classSet.delete(x)),
      contains: (t) => classSet.has(t),
      toggle: (t, force) => {
        const next = force === undefined ? !classSet.has(t) : Boolean(force);
        if (next) classSet.add(t);
        else classSet.delete(t);
        return next;
      }
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    }
  };
}

test('resolveMobileActiveTab resolves active tab priority cleanly', () => {
  assert.equal(resolveMobileActiveTab({ sheetOpen: true, gmScreenOpen: false, journalOpen: false, drawerOpen: false, dice: { hand: [] } }), 'sheet');
  assert.equal(resolveMobileActiveTab({ sheetOpen: false, gmScreenOpen: true, journalOpen: false, drawerOpen: false, dice: { hand: [] } }), 'gmScreen');
  assert.equal(resolveMobileActiveTab({ sheetOpen: false, gmScreenOpen: false, journalOpen: true, drawerOpen: false, dice: { hand: [] } }), 'journal');
  assert.equal(resolveMobileActiveTab({ sheetOpen: false, gmScreenOpen: false, journalOpen: false, drawerOpen: true, dice: { hand: [] } }), 'vault');
  assert.equal(resolveMobileActiveTab({ sheetOpen: false, gmScreenOpen: false, journalOpen: false, drawerOpen: false, dice: { hand: [] } }, { diceOpen: true }), 'dice');
  assert.equal(resolveMobileActiveTab({ sheetOpen: false, gmScreenOpen: false, journalOpen: false, drawerOpen: false, dice: { hand: ['d20'] } }), 'dice');
  assert.equal(resolveMobileActiveTab({ sheetOpen: false, gmScreenOpen: false, journalOpen: false, drawerOpen: false, dice: { hand: [] } }), null);
});

test('syncMobileBottomNav highlights active tab, switches grid by role, mirrors unread badges, and hides for spectators', () => {
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.tokens = [{ id: 'tok-p1', name: 'Hero', isAlly: true, x: 100, y: 100, size: 1 }];
  Service.state.selectedTokenId = 'tok-p1';
  Service.state.sheetOpen = false;
  Service.state.gmScreenOpen = false;
  Service.state.journalOpen = false;
  Service.state.drawerOpen = false;
  Service.journalUnreadCount = 12;

  const tabs = ['gmScreen', 'sheet', 'dice', 'journal', 'vault'].map((t) =>
    createMockEl({ dataset: { mobileTab: t } })
  );
  const mobileBottomNav = createMockEl({ id: 'mobileBottomNav' });
  mobileBottomNav.classList.add('grid-cols-5');
  mobileBottomNav.querySelectorAll = () => tabs;

  const view = Object.create(HudOverlayViewMethods);
  view.els = {
    mobileBottomNav,
    diceDockContainer: createMockEl({ id: 'diceDockContainer' }),
    lblMobileJournalUnread: createMockEl({ id: 'lblMobileJournalUnread' })
  };

  // GM with nothing open: 5 tabs visible, grid-cols-5, none active
  view.syncMobileBottomNav(Service.state);
  assert.equal(mobileBottomNav.classList.contains('grid-cols-5'), true);
  assert.equal(mobileBottomNav.classList.contains('grid-cols-3'), false);
  assert.equal(mobileBottomNav.classList.contains('hidden'), false);
  for (const btn of tabs) {
    assert.equal(btn.classList.contains('hidden'), false, `GM tab ${btn.dataset.mobileTab} should be visible`);
    assert.equal(btn.classList.contains('is-active'), false, `No tab should be active when map is clear`);
    assert.equal(btn.getAttribute('aria-current'), null);
  }
  assert.equal(view.els.lblMobileJournalUnread.textContent, '9+');
  assert.equal(view.els.lblMobileJournalUnread.classList.contains('hidden'), false);

  // GM with gmScreenOpen: gmScreen active
  Service.state.gmScreenOpen = true;
  view.syncMobileBottomNav(Service.state);
  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'gmScreen').classList.contains('is-active'), true);
  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'gmScreen').getAttribute('aria-current'), 'page');

  // Player with assigned token: grid-cols-3, gmScreen & vault hidden, sheet active
  Service.state.role = 'player';
  Service.state.gmScreenOpen = false;
  Service.state.playerInvites = [{ id: 'inv-1', label: 'P1', tokenIds: ['tok-p1'] }];
  Service.state.activeInviteId = 'inv-1';
  Service.state.sheetOpen = true;
  view.syncMobileBottomNav(Service.state);
  assert.equal(mobileBottomNav.classList.contains('grid-cols-3'), true);
  assert.equal(mobileBottomNav.classList.contains('grid-cols-5'), false);
  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'gmScreen').classList.contains('hidden'), true);
  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'vault').classList.contains('hidden'), true);
  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'sheet').classList.contains('hidden'), false);
  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'dice').classList.contains('hidden'), false);
  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'journal').classList.contains('hidden'), false);
  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'sheet').classList.contains('is-active'), true);

  // Spectator: bottom nav hidden
  Service.state.playerInvites = [];
  Service.state.activeInviteId = '';
  view.syncMobileBottomNav(Service.state);
  assert.equal(mobileBottomNav.classList.contains('hidden'), true);
});

test('app.html and css/styles.css define 5-tab mobile bottom nav (Dados centered) and keep top-bar chat visible on <768px', () => {
  const html = fs.readFileSync(path.resolve('app.html'), 'utf8');
  const navMatch = html.match(/<nav[^>]*id="mobileBottomNav"[^>]*class="[^"]*\bmd:hidden\b[^"]*"[^>]*>([\s\S]*?)<\/nav>/);
  assert.ok(navMatch, 'app.html must define #mobileBottomNav with md:hidden');
  const navHtml = navMatch[1];
  const order = [...navHtml.matchAll(/data-mobile-tab="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ['gmScreen', 'sheet', 'dice', 'journal', 'vault']);
  assert.equal(html.includes('data-mobile-tab="map"'), false);
  assert.equal(html.includes('data-mobile-tab="chat"'), false);
  assert.equal(html.includes('id="lblMobileChatUnread"'), false);

  const css = fs.readFileSync(path.resolve('css/styles.css'), 'utf8');
  assert.match(css, /@media\s*\(\s*max-width:\s*767px\s*\)/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /#leftEdgeRail,\s*#rightEdgeRail/);
  const mobileMediaMatch = css.match(/@media\s*\(\s*max-width:\s*767px\s*\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(mobileMediaMatch, 'mobile media query must exist');
  assert.equal(/#btnToggleChatDrawer\s*\{[^}]*display:\s*none/i.test(mobileMediaMatch[1]), false, '#btnToggleChatDrawer must not be hidden on mobile');
  assert.match(mobileMediaMatch[1], /#diceDockContainer\s*\{[^}]*bottom:\s*calc\(64px \+ env\(safe-area-inset-bottom\)\)/);
  assert.equal(mobileMediaMatch[1].includes('--mobile-dice-dock-bottom'), false, 'obsolete --mobile-dice-dock-bottom must be removed');
  assert.equal(/#diceDockContainer\s*\{[^}]*transition:\s*bottom/i.test(mobileMediaMatch[1]), false, '#diceDockContainer must not animate bottom on mobile');
  assert.equal(/#dice3dOverlay\s*\{[^}]*top:\s*max\(8px/.test(mobileMediaMatch[1]), false, '#dice3dOverlay must stay in dock flow above active bottom UI');
});

test('HudOverlayViewMethods removes syncMobileDiceDockOffset and switchToMobileDiceForRoll resets all drawers + activates dice tab', () => {
  assert.equal(HudOverlayViewMethods.syncMobileDiceDockOffset, undefined, 'legacy syncMobileDiceDockOffset must be removed');

  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.sheetOpen = true;
  Service.state.gmScreenOpen = true;
  Service.state.journalOpen = true;
  Service.state.drawerOpen = true;

  const tabs = ['gmScreen', 'sheet', 'dice', 'journal', 'vault'].map((t) =>
    createMockEl({ dataset: { mobileTab: t } })
  );
  const mobileBottomNav = createMockEl({ id: 'mobileBottomNav' });
  mobileBottomNav.querySelectorAll = () => tabs;

  const characterSheetDrawer = createMockEl({ id: 'characterSheetDrawer' });
  const tokenDrawer = createMockEl({ id: 'tokenDrawer' });
  const gmScreenDrawer = createMockEl({ id: 'gmScreenDrawer' });
  const journalDrawer = createMockEl({ id: 'journalDrawer' });
  [characterSheetDrawer, tokenDrawer, gmScreenDrawer, journalDrawer].forEach((d) => d.classList.add('is-open'));

  const view = Object.create(HudOverlayViewMethods);
  view.els = {
    mobileBottomNav,
    diceDockContainer: createMockEl({ id: 'diceDockContainer' }),
    characterSheetDrawer,
    tokenDrawer,
    gmScreenDrawer,
    journalDrawer
  };

  view.switchToMobileDiceForRoll();

  assert.equal(Service.state.sheetOpen, false);
  assert.equal(Service.state.gmScreenOpen, false);
  assert.equal(Service.state.journalOpen, false);
  assert.equal(Service.state.drawerOpen, false);
  assert.equal(view._mobileDiceOpen, true);
  [characterSheetDrawer, tokenDrawer, gmScreenDrawer, journalDrawer].forEach((d) => {
    assert.equal(d.classList.contains('is-open'), false);
  });
  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'dice').classList.contains('is-active'), true);
});

test('computePinchCameraStep zooms around midpoint, pans cleanly, and guards tiny finger distances', () => {
  const zoomed = computePinchCameraStep({
    prevA: { x: 100, y: 200 },
    prevB: { x: 200, y: 200 },
    nextA: { x: 50, y: 200 },
    nextB: { x: 250, y: 200 },
    camera: { x: 0, y: 0, zoom: 1 }
  });
  assert.equal(zoomed.zoom, 2);
  assert.equal(zoomed.x, -150);
  assert.equal(zoomed.y, -200);

  const panned = computePinchCameraStep({
    prevA: { x: 100, y: 200 },
    prevB: { x: 200, y: 200 },
    nextA: { x: 130, y: 240 },
    nextB: { x: 230, y: 240 },
    camera: { x: 10, y: 20, zoom: 1.5 }
  });
  assert.equal(panned.zoom, 1.5);
  assert.equal(panned.x, 40);
  assert.equal(panned.y, 60);

  assert.equal(
    computePinchCameraStep({
      prevA: { x: 100, y: 100 },
      prevB: { x: 101, y: 101 },
      nextA: { x: 100, y: 100 },
      nextB: { x: 200, y: 100 },
      camera: { x: 0, y: 0, zoom: 1 }
    }),
    null
  );
});

test('isLongPressEligible allows single stationary touch and rejects mouse, multi-touch, or drag', () => {
  assert.equal(isLongPressEligible({ pointerType: 'touch', activeTouchCount: 1, movedDistance: 4 }), true);
  assert.equal(isLongPressEligible({ pointerType: 'mouse', activeTouchCount: 1, movedDistance: 0 }), false);
  assert.equal(isLongPressEligible({ pointerType: 'touch', activeTouchCount: 2, movedDistance: 0 }), false);
  assert.equal(isLongPressEligible({ pointerType: 'touch', activeTouchCount: 1, movedDistance: 15 }), false);
});

test('syncMobileBottomNav marks no tab active and activateMobileTab("sheet") toasts when 0 controllable tokens exist', () => {
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.tokens = [];
  Service.state.selectedTokenId = null;
  Service.state.sheetOpen = true;

  const tabs = ['gmScreen', 'sheet', 'dice', 'journal', 'vault'].map((t) =>
    createMockEl({ dataset: { mobileTab: t } })
  );
  const mobileBottomNav = createMockEl({ id: 'mobileBottomNav' });
  mobileBottomNav.querySelectorAll = () => tabs;

  const toasts = [];
  const view = Object.create(HudOverlayViewMethods);
  view.els = {
    mobileBottomNav,
    diceDockContainer: createMockEl({ id: 'diceDockContainer' }),
    chatDrawer: createMockEl({ id: 'chatDrawer' })
  };
  view.showActionToast = (msg) => toasts.push(msg);

  view.syncMobileBottomNav(Service.state);
  for (const btn of tabs) {
    assert.equal(btn.classList.contains('is-active'), false);
  }

  view.activateMobileTab('sheet');
  assert.equal(Service.state.sheetOpen, false);
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /fichas/i);
});

test('activateMobileTab handles gmScreen and vault for GM and ignores them for players', () => {
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.sheetOpen = true;
  Service.state.journalOpen = true;
  Service.state.drawerOpen = false;
  Service.state.gmScreenOpen = false;

  const closedCalls = [];
  let freeRollDismissCalls = 0;
  const view = Object.create(HudOverlayViewMethods);
  view._mobileDiceOpen = true;
  view.closeFloatingOverlays = (opts) => closedCalls.push(opts || {});
  view.dismissFreeRollCard = () => {
    freeRollDismissCalls += 1;
    return true;
  };

  // GM opens gmScreen
  view.activateMobileTab('gmScreen');
  assert.equal(Service.state.gmScreenOpen, true);
  assert.equal(Service.state.sheetOpen, false);
  assert.equal(Service.state.journalOpen, false);
  assert.equal(Service.state.drawerOpen, false);
  assert.equal(view._mobileDiceOpen, false);
  assert.equal(closedCalls.length, 1);
  assert.equal(freeRollDismissCalls, 1, 'Opening gmScreen must dismiss any open free roll card');

  // GM opens vault (closes gmScreen)
  view.activateMobileTab('vault');
  assert.equal(Service.state.drawerOpen, true);
  assert.equal(Service.state.gmScreenOpen, false);
  assert.equal(closedCalls.length, 2);
  assert.equal(freeRollDismissCalls, 2, 'Opening vault must dismiss any open free roll card');

  // GM closes vault
  view.activateMobileTab('vault');
  assert.equal(Service.state.drawerOpen, false);

  // Player cannot open gmScreen or vault
  Service.state.role = 'player';
  view.activateMobileTab('gmScreen');
  assert.equal(Service.state.gmScreenOpen, false);
  view.activateMobileTab('vault');
  assert.equal(Service.state.drawerOpen, false);
});

test('app.html places #chatDrawer outside <header> to avoid backdrop-filter fixed containing block', () => {
  const html = fs.readFileSync(path.resolve('app.html'), 'utf8');
  const headerEnd = html.indexOf('</header>');
  const chatIdx = html.indexOf('id="chatDrawer"');
  assert.ok(headerEnd > 0 && chatIdx > headerEnd, '#chatDrawer must appear after </header>');
});

test('css/styles.css anchors #chatDrawer at top below #tablePresenceBar on <768px', () => {
  const css = fs.readFileSync(path.resolve('css/styles.css'), 'utf8');
  const mediaIdx = css.indexOf('@media (max-width: 767px)');
  assert.ok(mediaIdx >= 0, 'Missing mobile media query');
  const mobileCss = css.slice(mediaIdx);
  const chatMatch = mobileCss.match(/#chatDrawer\s*\{([^}]*)\}/);
  assert.ok(chatMatch, 'Missing #chatDrawer rule under @media (max-width: 767px)');
  assert.match(chatMatch[1], /top:\s*var\(--mobile-chat-top,\s*64px\)\s*!important/);
  assert.match(chatMatch[1], /bottom:\s*auto\s*!important/);
  assert.match(chatMatch[1], /overflow-y:\s*auto/);
});

test('PresenceViewMethods.setChatDrawerOpen anchors --mobile-chat-top below wrapped header and guards zero rects', () => {
  const props = new Map();
  const chatDrawer = createMockEl({ id: 'chatDrawer' });
  chatDrawer.style = {
    setProperty: (k, v) => props.set(k, v)
  };
  let headerBottom = 104.2;
  let barBottom = 52;
  const tablePresenceBar = {
    getBoundingClientRect: () => ({ bottom: barBottom }),
    closest: (sel) => (sel === 'header' ? { getBoundingClientRect: () => ({ bottom: headerBottom }) } : null)
  };

  const view = {
    els: { chatDrawer, tablePresenceBar },
    closeFloatingOverlays: () => {},
    renderChatUI: () => {},
    syncPopoverTriggerStates: () => {}
  };

  PresenceViewMethods.setChatDrawerOpen.call(view, true);
  assert.equal(props.get('--mobile-chat-top'), '113px');

  props.clear();
  headerBottom = 0;
  barBottom = Number.NaN;
  PresenceViewMethods.setChatDrawerOpen.call(view, true);
  assert.equal(props.has('--mobile-chat-top'), false);
  Service.chatOpen = false;
});

test('S2: shouldAutoSwitchToMobileDice triggers only for new local non-silent rolls on mobile with an open drawer', () => {
  const localRoll = { rollId: 'r-1', rollerSeatKey: 'gm', rollerClientId: 'c1' };

  assert.equal(
    shouldAutoSwitchToMobileDice({
      isMobile: true,
      roll: localRoll,
      lastHandledRollId: '',
      localSeatId: 'gm',
      hasOpenDrawer: true
    }),
    true
  );

  // Desktop -> false
  assert.equal(
    shouldAutoSwitchToMobileDice({
      isMobile: false,
      roll: localRoll,
      lastHandledRollId: '',
      localSeatId: 'gm',
      hasOpenDrawer: true
    }),
    false
  );

  // Duplicate rollId -> false
  assert.equal(
    shouldAutoSwitchToMobileDice({
      isMobile: true,
      roll: localRoll,
      lastHandledRollId: 'r-1',
      localSeatId: 'gm',
      hasOpenDrawer: true
    }),
    false
  );

  // Remote roll (isRemote / remote / mismatched seat) -> false
  assert.equal(
    shouldAutoSwitchToMobileDice({
      isMobile: true,
      roll: { ...localRoll, isRemote: true },
      lastHandledRollId: '',
      localSeatId: 'gm',
      hasOpenDrawer: true
    }),
    false
  );
  assert.equal(
    shouldAutoSwitchToMobileDice({
      isMobile: true,
      roll: { ...localRoll, remote: true },
      lastHandledRollId: '',
      localSeatId: 'gm',
      hasOpenDrawer: true
    }),
    false
  );
  assert.equal(
    shouldAutoSwitchToMobileDice({
      isMobile: true,
      roll: { rollId: 'r-2', rollerSeatKey: 'seat-2' },
      lastHandledRollId: '',
      localSeatId: 'gm',
      hasOpenDrawer: true
    }),
    false
  );

  // Silent roll -> false
  assert.equal(
    shouldAutoSwitchToMobileDice({
      isMobile: true,
      roll: { ...localRoll, silent: true },
      lastHandledRollId: '',
      localSeatId: 'gm',
      hasOpenDrawer: true
    }),
    false
  );

  // No open drawer -> false
  assert.equal(
    shouldAutoSwitchToMobileDice({
      isMobile: true,
      roll: localRoll,
      lastHandledRollId: '',
      localSeatId: 'gm',
      hasOpenDrawer: false
    }),
    false
  );
});

test('REVISION: DiceViewMethods.renderDiceReadout resets _lastMobileRollReqKey when activeRollRequest clears', async () => {
  const { DiceViewMethods } = await import('../js/ui/diceView.js?v=20261203a1');
  const prevW = globalThis.window.innerWidth;
  globalThis.window.innerWidth = 390;
  try {
    let switchCount = 0;
    const view = {
      ...DiceViewMethods,
      els: {
        lblDiceMod: { textContent: '', style: {} },
        diceResultSeg: null,
        diceThresholdWrap: null,
        inpDiceThreshold: null,
        lblDiceFormula: { textContent: '' },
        lblDiceBadge: null,
        lblDiceTotal: createMockEl(),
        lblDiceDetail: createMockEl(),
        diceRollChips: null,
        diceRollActions: null,
        lblDiceMessage: null,
        dice3dOverlay: { classList: createMockEl().classList, style: { setProperty: () => {} } }
      },
      syncDiceStyleUI: () => {},
      renderDiceHistory: () => {},
      clearRollCardAutoHide: () => {},
      switchToMobileDiceForRoll: () => { switchCount += 1; }
    };

    const baseState = {
      sheetOpen: true,
      gmScreenOpen: false,
      journalOpen: false,
      drawerOpen: false,
      dice: { modifier: 0, resultMode: 'sum', successThreshold: 6, hand: [], style: {}, history: [], lastRoll: null },
      activeSequence: null,
      activeRollRequest: { label: 'Percepción' }
    };

    view.renderDiceReadout(baseState);
    assert.equal(switchCount, 1);

    // Clear activeRollRequest -> should reset _lastMobileRollReqKey
    view.renderDiceReadout({ ...baseState, activeRollRequest: null });

    // Second request with identical label -> must trigger switchToMobileDiceForRoll again
    view.renderDiceReadout({ ...baseState, activeRollRequest: { label: 'Percepción' } });
    assert.equal(switchCount, 2);
  } finally {
    globalThis.window.innerWidth = prevW;
  }
});
