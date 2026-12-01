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

const { resolveMobileActiveTab, computePinchCameraStep, isLongPressEligible } = await import(
  '../js/utils/mobileShellModel.js?v=20261130a3'
);
const { createInitialState } = await import('../js/core/model.js?v=20261130a3');
const { Service } = await import('../js/core/service.js?v=20261130a3');
const { HudOverlayViewMethods } = await import('../js/ui/hudOverlayView.js?v=20261130a3');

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
  assert.equal(resolveMobileActiveTab({ sheetOpen: true, journalOpen: false, dice: { hand: [] } }), 'sheet');
  assert.equal(resolveMobileActiveTab({ sheetOpen: false, journalOpen: true, dice: { hand: [] } }), 'journal');
  assert.equal(resolveMobileActiveTab({ sheetOpen: false, journalOpen: false, dice: { hand: [] } }, { chatOpen: true }), 'chat');
  assert.equal(resolveMobileActiveTab({ sheetOpen: false, journalOpen: false, dice: { hand: [] } }, { diceOpen: true }), 'dice');
  assert.equal(resolveMobileActiveTab({ sheetOpen: false, journalOpen: false, dice: { hand: ['d20'] } }), 'dice');
  assert.equal(resolveMobileActiveTab({ sheetOpen: false, journalOpen: false, dice: { hand: [] } }), 'map');
});

test('syncMobileBottomNav highlights active tab, mirrors unread badges, and hides for spectators', () => {
  Service.state = createInitialState();
  Service.state.role = 'player';
  Service.state.tokens = [{ id: 'tok-p1', name: 'Hero', isAlly: true, x: 100, y: 100, size: 1 }];
  Service.state.playerInvites = [{ id: 'inv-1', label: 'P1', tokenIds: ['tok-p1'] }];
  Service.state.activeInviteId = 'inv-1';
  Service.state.selectedTokenId = 'tok-p1';
  Service.state.sheetOpen = true;
  Service.journalUnreadCount = 2;
  Service.chatUnreadTable = 4;

  const tabs = ['map', 'sheet', 'dice', 'journal', 'chat'].map((t) =>
    createMockEl({ dataset: { mobileTab: t } })
  );
  const mobileBottomNav = createMockEl({ id: 'mobileBottomNav' });
  mobileBottomNav.querySelectorAll = () => tabs;

  const view = Object.create(HudOverlayViewMethods);
  view.els = {
    mobileBottomNav,
    diceDockContainer: createMockEl({ id: 'diceDockContainer' }),
    lblMobileJournalUnread: createMockEl({ id: 'lblMobileJournalUnread' }),
    lblMobileChatUnread: createMockEl({ id: 'lblMobileChatUnread' }),
    chatDrawer: createMockEl({ id: 'chatDrawer' })
  };

  view.syncMobileBottomNav(Service.state);

  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'sheet').classList.contains('is-active'), true);
  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'sheet').getAttribute('aria-current'), 'page');
  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'map').classList.contains('is-active'), false);
  assert.equal(view.els.lblMobileJournalUnread.textContent, '2');
  assert.equal(view.els.lblMobileJournalUnread.classList.contains('hidden'), false);
  assert.equal(view.els.lblMobileChatUnread.textContent, '4');
  assert.equal(view.els.lblMobileChatUnread.classList.contains('hidden'), false);
  assert.equal(mobileBottomNav.classList.contains('hidden'), false);

  Service.state.playerInvites = [];
  Service.state.activeInviteId = '';
  view.syncMobileBottomNav(Service.state);
  assert.equal(mobileBottomNav.classList.contains('hidden'), true);
});

test('app.html and css/styles.css define mobile bottom nav and <768px bottom-sheet rules without altering desktop', () => {
  const html = fs.readFileSync(path.resolve('app.html'), 'utf8');
  assert.match(html, /<nav[^>]*id="mobileBottomNav"[^>]*class="[^"]*\bmd:hidden\b[^"]*"/);
  for (const tab of ['map', 'sheet', 'dice', 'journal', 'chat']) {
    assert.ok(html.includes(`data-mobile-tab="${tab}"`), `missing mobile tab ${tab}`);
  }

  const css = fs.readFileSync(path.resolve('css/styles.css'), 'utf8');
  assert.match(css, /@media\s*\(\s*max-width:\s*767px\s*\)/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /#leftEdgeRail,\s*#rightEdgeRail/);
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

test('syncMobileBottomNav falls back to map and activateMobileTab("sheet") toasts when 0 controllable tokens exist', () => {
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.tokens = [];
  Service.state.selectedTokenId = null;
  Service.state.sheetOpen = true;

  const tabs = ['map', 'sheet', 'dice', 'journal', 'chat'].map((t) =>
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
  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'sheet').classList.contains('is-active'), false);
  assert.equal(tabs.find((b) => b.dataset.mobileTab === 'map').classList.contains('is-active'), true);

  view.activateMobileTab('sheet');
  assert.equal(Service.state.sheetOpen, false);
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /fichas/i);
});

test('app.html places #chatDrawer outside <header> to avoid backdrop-filter fixed containing block', () => {
  const html = fs.readFileSync(path.resolve('app.html'), 'utf8');
  const headerEnd = html.indexOf('</header>');
  const chatIdx = html.indexOf('id="chatDrawer"');
  assert.ok(headerEnd > 0 && chatIdx > headerEnd, '#chatDrawer must appear after </header>');
});

test('dismissFloatingOverlaysForTarget preserves chatDrawer when tapping mobile Chat tab', () => {
  const view = Object.create(HudOverlayViewMethods);
  const chatDrawer = createMockEl({ id: 'chatDrawer' });
  chatDrawer.classList.add('is-open');
  view.els = { chatDrawer };

  const mobileChatTab = createMockEl({ dataset: { mobileTab: 'chat' } });
  mobileChatTab.closest = (sel) => (String(sel).includes('[data-mobile-tab="chat"]') ? mobileChatTab : null);

  assert.equal(view.dismissFloatingOverlaysForTarget(mobileChatTab), false);
  assert.equal(chatDrawer.classList.contains('is-open'), true);
});

test('R5-RED: syncMobileBottomNav counts whisper unreads, keeps chat accessible for mobile spectators, and chat tab closes floating overlays', () => {
  Service.state = createInitialState();
  Service.state.role = 'player';
  Service.state.playerInvites = [];
  Service.state.activeInviteId = '';
  Service.chatUnreadTable = 1;
  Service.chatUnreadBySeat = new Map([['gm', 2], ['inv-2', 3]]);

  const styleCalls = [];
  const btnToggleChatDrawer = {
    style: {
      setProperty(k, v, p) { styleCalls.push(['set', k, v, p]); },
      removeProperty(k) { styleCalls.push(['rm', k]); }
    }
  };
  const mobileBottomNav = createMockEl({ id: 'mobileBottomNav' });
  mobileBottomNav.querySelectorAll = () => [];
  const lblMobileChatUnread = createMockEl({ id: 'lblMobileChatUnread' });
  const chatDrawer = createMockEl({ id: 'chatDrawer' });

  const closedCalls = [];
  const view = Object.create(HudOverlayViewMethods);
  view.els = {
    mobileBottomNav,
    btnToggleChatDrawer,
    lblMobileChatUnread,
    chatDrawer,
    diceDockContainer: createMockEl({ id: 'diceDockContainer' })
  };
  view.closeFloatingOverlays = (opts) => closedCalls.push(opts);
  view.setChatDrawerOpen = (open) => chatDrawer.classList.toggle('is-open', open);

  view.syncMobileBottomNav(Service.state);
  assert.equal(lblMobileChatUnread.textContent, '6', 'Mobile chat badge must include table + whisper unreads');
  assert.ok(
    styleCalls.some((c) => c[0] === 'set' && c[1] === 'display' && c[2] === 'inline-flex'),
    'Spectator on mobile must keep #btnToggleChatDrawer visible'
  );

  view.activateMobileTab('chat');
  assert.deepEqual(closedCalls[0], { except: 'chatDrawer' }, 'Opening chat tab must close other floating overlays');
});
