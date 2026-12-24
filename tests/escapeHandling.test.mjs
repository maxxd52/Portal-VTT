import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};
globalThis.document = globalThis.document || { activeElement: null };

const { Service } = await import('../js/core/service.js?v=20261224c2');
const { View } = await import('../js/core/view.js?v=20261224c2');
const { createInitialState } = await import('../js/core/model.js?v=20261224c2');
const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261224c2');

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

function makeMockEl(classes = []) {
  return { classList: makeClassList(classes) };
}

function setupViewHarness() {
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.isHostGm = true;
  Service.notify = () => {};
  RealtimeBridge.send = () => {};

  const closedFlags = {
    noteModal: false,
    mapGrid: false,
    tokenEditor: false,
    compendiumEditor: false,
    journalEditor: false,
    contextMenu: false,
    dicePopover: false,
    diceHistory: false,
    combatPopover: false,
    chatDrawer: false
  };

  View.els = {
    journalPresentationModal: makeMockEl(),
    journalShareModal: makeMockEl(),
    handoutModal: makeMockEl(),
    tokenInspectModal: makeMockEl(),
    noteEditorModal: makeMockEl(),
    mapGridModal: makeMockEl(),
    tokenEditorModal: makeMockEl(),
    compendiumEditorModal: makeMockEl(),
    journalEditorModal: makeMockEl(),
    sheetNotesModal: makeMockEl(),
    systemModal: makeMockEl(),
    roomModal: makeMockEl(),
    driveModal: makeMockEl(),
    syncModal: makeMockEl(),
    contextIconMenu: makeMockEl(),
    optionsPopover: makeMockEl(),
    themePopover: makeMockEl(),
    profilePopover: makeMockEl(),
    playerTokenPickerPopover: makeMockEl(),
    combatTrackerPopover: makeMockEl(),
    chatDrawer: makeMockEl(),
    diceHistoryPopover: makeMockEl(),
    diceStylePopover: makeMockEl()
  };
  View.closeNoteModal = () => {
    closedFlags.noteModal = true;
    View.els.noteEditorModal.classList.remove('is-open');
  };
  View.closeMapGridEditor = () => {
    closedFlags.mapGrid = true;
    View.els.mapGridModal.classList.remove('is-open');
  };
  View.closeTokenEditor = () => {
    closedFlags.tokenEditor = true;
    View.els.tokenEditorModal.classList.remove('is-open');
  };
  View.closeAllCompendiumForms = () => {
    closedFlags.compendiumEditor = true;
    View.els.compendiumEditorModal.classList.remove('is-open');
  };
  View.cancelDraftJournalNote = () => {
    closedFlags.journalEditor = true;
    View.journalDraftNote = null;
    View.els.journalEditorModal.classList.remove('is-open');
  };
  View.closeSheetNotesEditor = () => {
    closedFlags.sheetNotes = true;
    View.els.sheetNotesModal.classList.remove('is-open');
  };
  View.hideContextMenu = () => {
    closedFlags.contextMenu = true;
    View.els.contextIconMenu.classList.remove('is-open');
  };
  View.setDicePopoverOpen = (open) => {
    if (!open) closedFlags.dicePopover = true;
    View.els.diceStylePopover.classList.toggle('is-open', open);
  };
  View.setDiceHistoryOpen = (open) => {
    if (!open) closedFlags.diceHistory = true;
    View.els.diceHistoryPopover.classList.toggle('is-open', open);
  };
  View.setCombatPopoverOpen = (open) => {
    if (!open) closedFlags.combatPopover = true;
    View.els.combatTrackerPopover.classList.toggle('is-open', open);
  };
  View.setChatDrawerOpen = (open) => {
    if (!open) closedFlags.chatDrawer = true;
    Service.chatOpen = Boolean(open);
    View.els.chatDrawer.classList.toggle('is-open', Boolean(open));
  };

  return closedFlags;
}

test('Escape closes UI strictly layer-by-layer: modals -> overlays/temp tools -> side drawers', () => {
  const closed = setupViewHarness();

  // Open all three layers simultaneously
  View.els.systemModal.classList.add('is-open');
  View.els.optionsPopover.classList.add('is-open');
  View.els.contextIconMenu.classList.add('is-open');
  Service.chatOpen = true;
  View.els.chatDrawer.classList.add('is-open');
  Service.state.wallAnchor = { x: 10, y: 20 };
  Service.state.dice.hand = [{ sides: 20 }];
  Service.state.gmScreenOpen = true;
  Service.state.journalOpen = true;

  // 1st Escape: closes only the active top modal, leaving overlays and drawers intact
  assert.equal(View.handleEscapeKey(), 'modal');
  assert.equal(View.els.systemModal.classList.contains('is-open'), false);
  assert.equal(View.els.optionsPopover.classList.contains('is-open'), true);
  assert.equal(Service.state.gmScreenOpen, true);
  assert.equal(Service.state.journalOpen, true);

  // 2nd Escape: closes active overlays/popovers/chat/temp tools, leaving side drawers open
  assert.equal(View.handleEscapeKey(), 'overlay');
  assert.equal(View.els.optionsPopover.classList.contains('is-open'), false);
  assert.equal(closed.contextMenu, true);
  assert.equal(closed.chatDrawer, true);
  assert.equal(Service.chatOpen, false);
  assert.equal(Service.state.wallAnchor, null);
  assert.equal(Service.state.dice.hand.length, 0);
  assert.equal(Service.state.gmScreenOpen, true);
  assert.equal(Service.state.journalOpen, true);

  // 3rd Escape: closes all open side drawers (sheet, gmScreen, baúl, journal)
  assert.equal(View.handleEscapeKey(), 'drawers');
  assert.equal(Service.state.gmScreenOpen, false);
  assert.equal(Service.state.journalOpen, false);
  assert.equal(Service.state.sheetOpen, false);
  assert.equal(Service.state.drawerOpen, false);

  // 4th Escape: nothing open -> null
  assert.equal(View.handleEscapeKey(), null);
});

test('Escape closes noteEditorModal, handout, inspection, and presentation modals cleanly before drawers', () => {
  const closed = setupViewHarness();
  Service.state.sheetOpen = true;

  // noteEditorModal uses portal-modal-backdrop is-open
  View.els.noteEditorModal.classList.add('is-open');
  assert.equal(View.handleEscapeKey(), 'modal');
  assert.equal(closed.noteModal, true);
  assert.equal(Service.state.sheetOpen, true);

  // journalShareModal
  View.els.journalShareModal.classList.add('is-open');
  View.journalShareNoteId = 'n-share-1';
  assert.equal(View.handleEscapeKey(), 'modal');
  assert.equal(View.els.journalShareModal.classList.contains('is-open'), false);
  assert.equal(View.journalShareNoteId, '');
  assert.equal(Service.state.sheetOpen, true);

  // journalPresentationModal
  Service.state.activeJournalPresentation = { note: { id: 'n1', title: 'Pista' } };
  View.els.journalPresentationModal.classList.add('is-open');
  assert.equal(View.handleEscapeKey(), 'modal');
  assert.equal(Service.state.activeJournalPresentation, null);
  assert.equal(Service.state.sheetOpen, true);

  // tokenInspectModal
  Service.state.inspectTokenId = 'tok-1';
  View.els.tokenInspectModal.classList.add('is-open');
  assert.equal(View.handleEscapeKey(), 'modal');
  assert.equal(Service.state.inspectTokenId, null);
  assert.equal(Service.state.sheetOpen, true);

  // handoutModal
  Service.state.activeHandout = { url: 'data:image/webp;base64,AA', title: 'Carta' };
  View.els.handoutModal.classList.add('is-open');
  assert.equal(View.handleEscapeKey(), 'modal');
  assert.equal(Service.state.activeHandout, null);
  assert.equal(Service.state.sheetOpen, true);

  // Finally Escape closes sheetOpen
  assert.equal(View.handleEscapeKey(), 'drawers');
  assert.equal(Service.state.sheetOpen, false);
});

test('journalPresentationView does not register a duplicate global Escape keydown listener', () => {
  const src = fs.readFileSync(
    path.resolve(import.meta.dirname, '..', 'js/ui/journalPresentationView.js'),
    'utf8'
  );
  assert.equal(/window\.addEventListener\(\s*['"]keydown['"]/.test(src), false);
});

test('Space (toggleDrawersMinimize) minimizes active side drawers and restores the exact previous set', () => {
  setupViewHarness();
  Service._minimizedDrawersSnapshot = null;
  Service.state.tokens = [{ id: 'tok-hero', name: 'Hero', isAlly: true, ownerId: Service.clientId }];
  Service.state.selectedTokenId = 'tok-hero';
  Service.state.sheetOpen = true;
  Service.state.journalOpen = true;

  // Nothing open initially when both cleared -> null
  Service.state.sheetOpen = false;
  Service.state.journalOpen = false;
  assert.equal(Service.toggleDrawersMinimize(), null);

  // Open sheet + journal, then minimize with Space
  Service.state.sheetOpen = true;
  Service.state.journalOpen = true;
  assert.equal(View.handleSpaceKey(), 'minimized');
  assert.equal(Service.state.sheetOpen, false);
  assert.equal(Service.state.journalOpen, false);
  assert.equal(Service.state.gmScreenOpen, false);
  assert.equal(Service.state.drawerOpen, false);

  // Second Space restores the exact minimized panels
  assert.equal(View.handleSpaceKey(), 'restored');
  assert.equal(Service.state.sheetOpen, true);
  assert.equal(Service.state.journalOpen, true);
  assert.equal(Service.state.gmScreenOpen, false);
  assert.equal(Service.state.drawerOpen, false);
});

test('Space respects role permissions on restore, ignores when modal/chat open, and blurs focused button', () => {
  setupViewHarness();
  Service._minimizedDrawersSnapshot = null;
  Service.state.gmScreenOpen = true;
  Service.state.journalOpen = true;

  // Blurs focused button so Space does not re-trigger dice buttons
  let blurred = false;
  globalThis.document.activeElement = { tagName: 'BUTTON', blur: () => { blurred = true; } };
  assert.equal(View.handleSpaceKey(), 'minimized');
  assert.equal(blurred, true);
  globalThis.document.activeElement = null;

  // Role switches to player before restore: GM-only drawers must stay closed
  Service.state.role = 'player';
  assert.equal(View.handleSpaceKey(), 'restored');
  assert.equal(Service.state.gmScreenOpen, false);
  assert.equal(Service.state.journalOpen, true);

  // Blocked when modal or chat is open
  View.els.systemModal.classList.add('is-open');
  assert.equal(View.handleSpaceKey(), null);
  assert.equal(Service.state.journalOpen, true);
  View.els.systemModal.classList.remove('is-open');

  Service.chatOpen = true;
  View.els.chatDrawer.classList.add('is-open');
  assert.equal(View.handleSpaceKey(), null);
  assert.equal(Service.state.journalOpen, true);
  Service.chatOpen = false;
  View.els.chatDrawer.classList.remove('is-open');

  // Escape closing drawers clears minimized snapshot
  assert.equal(View.handleSpaceKey(), 'minimized');
  Service.state.journalOpen = true;
  assert.equal(View.handleEscapeKey(), 'drawers');
  assert.equal(View.handleSpaceKey(), null);
});

test('Escape closes child sub-modals (tokenEditorModal/mapGridModal) before compendiumEditorModal, then drawers', () => {
  const closed = setupViewHarness();
  Service.state.drawerOpen = true;
  View.els.compendiumEditorModal.classList.add('is-open');
  View.els.tokenEditorModal.classList.add('is-open');

  // 1st Escape: closes tokenEditorModal (z-50) only
  assert.equal(View.handleEscapeKey(), 'modal');
  assert.equal(closed.tokenEditor, true);
  assert.equal(closed.compendiumEditor, false);
  assert.equal(View.els.compendiumEditorModal.classList.contains('is-open'), true);
  assert.equal(Service.state.drawerOpen, true);

  // Also test mapGridModal over compendiumEditorModal
  View.els.mapGridModal.classList.add('is-open');
  assert.equal(View.handleEscapeKey(), 'modal');
  assert.equal(closed.mapGrid, true);
  assert.equal(closed.compendiumEditor, false);
  assert.equal(View.els.compendiumEditorModal.classList.contains('is-open'), true);

  // 2nd Escape: closes compendiumEditorModal (z-40)
  assert.equal(View.handleEscapeKey(), 'modal');
  assert.equal(closed.compendiumEditor, true);
  assert.equal(View.els.compendiumEditorModal.classList.contains('is-open'), false);
  assert.equal(Service.state.drawerOpen, true);

  // 3rd Escape: closes side drawer
  assert.equal(View.handleEscapeKey(), 'drawers');
  assert.equal(Service.state.drawerOpen, false);
});

test('Escape closes journalEditorModal via cancelDraftJournalNote before closing journalDrawer', () => {
  const closed = setupViewHarness();
  Service.state.journalOpen = true;
  View.journalDraftNote = { id: '__draft__', title: 'Borrador', blocks: [] };
  View.els.journalEditorModal.classList.add('is-open');

  assert.equal(View.handleEscapeKey(), 'modal');
  assert.equal(closed.journalEditor, true);
  assert.equal(View.els.journalEditorModal.classList.contains('is-open'), false);
  assert.equal(Service.state.journalOpen, true);

  assert.equal(View.handleEscapeKey(), 'drawers');
  assert.equal(Service.state.journalOpen, false);
});

test('Review fix: switching to player role closes compendiumEditorModal', () => {
  setupViewHarness();
  Service.state.role = 'player';
  View.els.lblActiveTokensCount = { textContent: '' };
  View.els.btnRoleGM = makeMockEl();
  View.els.btnRolePlayer = makeMockEl();
  View.els.drawToolPill = makeMockEl();
  View.els.wallModePill = makeMockEl();
  View.els.characterSheetDrawer = makeMockEl();
  View.els.tokenDrawer = makeMockEl();
  View.els.compendiumEditorModal.classList.add('is-open');
  View.syncGraphicsQualityUi = () => {};

  let closedForms = false;
  View.closeAllCompendiumForms = () => {
    closedForms = true;
    View.els.compendiumEditorModal.classList.remove('is-open');
  };

  View.renderHudControls(Service.state);
  assert.equal(closedForms, true);
  assert.equal(View.els.compendiumEditorModal.classList.contains('is-open'), false);
});

test('Responsive modal width cap: --modal-max-w applies at default scale with 16px Apple HIG mobile margins', () => {
  const css = fs.readFileSync(path.resolve('css/styles.css'), 'utf8');
  const html = fs.readFileSync(path.resolve('app.html'), 'utf8');

  assert.match(
    css,
    /\.portal-ui-scaled-modal\[style\*="--modal-max-w"\]\s*\{[^}]*max-width:\s*min\(var\(--modal-max-w\),\s*calc\(\(100vw\s*-\s*32px\)\s*\/\s*var\(--ui-scale,\s*1\)\)\);/s,
    'styles.css must cap .portal-ui-scaled-modal[style*="--modal-max-w"] at default scale with 16px side margins'
  );

  assert.match(
    css,
    /html\[data-ui-scale="comfortable"\]\s+\.portal-ui-scaled-modal,\s*html\[data-ui-scale="large"\]\s+\.portal-ui-scaled-modal\s*\{[^}]*max-width:\s*min\(var\(--modal-max-w,\s*calc\(\(100vw\s*-\s*32px\)\s*\/\s*var\(--ui-scale,\s*1\)\)\),\s*calc\(\(100vw\s*-\s*32px\)\s*\/\s*var\(--ui-scale,\s*1\)\)\);/s,
    'styles.css must use calc((100vw - 32px) / var(--ui-scale, 1)) in comfortable/large modal scale rule'
  );

  assert.match(
    html,
    /id="journalEditorModal"[^>]*\bp-4\b[^>]*>[\s\S]*?--modal-max-w:\s*620px;/,
    'journalEditorModal must keep p-4 backdrop and --modal-max-w: 620px'
  );
  assert.match(
    html,
    /id="compendiumEditorModal"[^>]*\bp-4\b[^>]*>[\s\S]*?--modal-max-w:\s*640px;/,
    'compendiumEditorModal must keep p-4 backdrop and --modal-max-w: 640px'
  );
  assert.match(
    html,
    /id="mapGridModal"[^>]*\bp-4\b[^>]*>[\s\S]*?--modal-max-w:\s*720px;/,
    'mapGridModal must keep p-4 backdrop and --modal-max-w: 720px'
  );
});

test('Escape closes sheetNotesModal via closeSheetNotesEditor before closing characterSheetDrawer without mutating notes', () => {
  const closed = setupViewHarness();
  Service.state.tokens = [{ id: 'tok-1', name: 'Hero', publicDescription: 'Original public', privateNotes: 'Original private' }];
  Service.state.selectedTokenId = 'tok-1';
  Service.state.sheetOpen = true;
  View.els.sheetNotesModal.classList.add('is-open');

  assert.equal(View.handleEscapeKey(), 'modal');
  assert.equal(closed.sheetNotes, true);
  assert.equal(View.els.sheetNotesModal.classList.contains('is-open'), false);
  assert.equal(Service.state.sheetOpen, true);
  assert.equal(Service.state.tokens[0].publicDescription, 'Original public');
  assert.equal(Service.state.tokens[0].privateNotes, 'Original private');

  assert.equal(View.handleEscapeKey(), 'drawers');
  assert.equal(Service.state.sheetOpen, false);
});

test('Review fix: renderHudControls closes sheetNotesModal when sheetOpen becomes false', () => {
  const closed = setupViewHarness();
  Service.state.role = 'gm';
  Service.state.sheetOpen = false;
  View.els.lblActiveTokensCount = { textContent: '' };
  View.els.btnRoleGM = makeMockEl();
  View.els.btnRolePlayer = makeMockEl();
  View.els.drawToolPill = makeMockEl();
  View.els.wallModePill = makeMockEl();
  View.els.characterSheetDrawer = makeMockEl();
  View.els.tokenDrawer = makeMockEl();
  View.els.sheetNotesModal.classList.add('is-open');
  View.syncGraphicsQualityUi = () => {};

  View.renderHudControls(Service.state);
  assert.equal(closed.sheetNotes, true);
  assert.equal(View.els.sheetNotesModal.classList.contains('is-open'), false);
});

test('Visual polish: app.html uses monochrome SVG close buttons (no raw ✕) and portal-modal-backdrop on noteEditorModal', () => {
  const html = fs.readFileSync(path.resolve('app.html'), 'utf8');
  assert.equal(html.includes('>✕</button>'), false, 'app.html must not contain raw text >✕</button> close buttons');
  assert.match(
    html,
    /id="noteEditorModal"[^>]*portal-modal-backdrop[^>]*role="dialog"[^>]*aria-modal="true"/,
    '#noteEditorModal must use portal-modal-backdrop, role="dialog", and aria-modal="true"'
  );
  assert.match(
    html,
    /id="noteEditorForm"[^>]*--modal-max-w:\s*380px;/,
    '#noteEditorForm must set --modal-max-w: 380px;'
  );
});
