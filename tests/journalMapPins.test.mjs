import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {
  location: { search: '' },
  innerWidth: 1280,
  innerHeight: 720
};
globalThis.document = globalThis.document || { activeElement: null };
globalThis.localStorage = {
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

const { createInitialState } = await import('../js/core/model.js?v=20261227a1');
const { Selector } = await import('../js/core/selector.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { parseDragSpec, resolveDropAction } = await import('../js/utils/compendiumDragModel.js?v=20261227a1');
const { JournalViewMethods } = await import('../js/ui/journalView.js?v=20261227a1');
const { CanvasPinsAndDoorsViewMethods } = await import('../js/ui/canvasPinsAndDoorsView.js?v=20261227a1');

function resetGmState() {
  Service.cancelAllTokenGlides();
  Service.listeners = [];
  Service.undoStack = [];
  Service.redoStack = [];
  Service.peers = new Map();
  Service.journalUnreadCount = 0;
  Service.activeJournalNoteId = '';
  Service.activeJournalNoteKind = '';
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.isHostGm = true;
  Service.state.playerInvites = [
    { id: 'inv-1', label: 'Jugador 1', tokenIds: ['tok-1'] }
  ];
  return Service.state;
}

function makeJournalViewCtx() {
  return {
    ...JournalViewMethods,
    escapeHtml: (s) => String(s ?? ''),
    journalFilterFolder: '',
    journalSearchQuery: '',
    journalImagePickerOpen: false,
    journalDraftNote: null,
    _draftBlockSeq: 1,
    els: {}
  };
}

test('A1: Drag model parses and resolves journal:<noteId> drops', () => {
  assert.deepEqual(parseDragSpec('journal:jn-1'), {
    kind: 'journal',
    tab: 'journal',
    key: 'jn-1'
  });

  assert.deepEqual(resolveDropAction({ dragSpec: 'journal:jn-1', inStage: true }), {
    action: 'pin_journal_note',
    key: 'jn-1'
  });

  assert.deepEqual(
    resolveDropAction({ dragSpec: 'journal:jn-1', inStage: false, inTokenDrawer: true }),
    { action: 'cancel' }
  );

  assert.deepEqual(
    resolveDropAction({ dragSpec: 'journal:jn-1', inStage: true, inMobileGmScreenTab: true }),
    { action: 'cancel' }
  );
});

test('A1: Service.addJournalMapPin lifecycle, undo, title sync, and cascade delete', () => {
  resetGmState();
  const note = Service.createJournalNote({
    title: 'Sala 1: Entrada',
    folder: 'Aventura',
    blocks: [{ heading: 'Secreto', body: 'Trampa oculta DC 15', visibility: 'private' }]
  });

  const pin = Service.addJournalMapPin(note.id, 320.6, 480.2);
  assert.ok(pin);
  assert.equal(pin.journalNoteId, note.id);
  assert.equal(pin.title, 'Sala 1: Entrada');
  assert.equal(pin.body, '');
  assert.equal(pin.gmOnly, true);
  assert.equal(pin.x, 321);
  assert.equal(pin.y, 480);

  // Undo removes the pin
  Service.undo();
  assert.equal(Service.state.notes.filter((n) => n.journalNoteId === note.id).length, 0);
  Service.redo();
  assert.equal(Service.state.notes.filter((n) => n.journalNoteId === note.id).length, 1);

  // Updating note title syncs linked pins
  Service.updateJournalNote(note.id, { title: 'Sala 1: Vestíbulo' });
  assert.equal(Service.state.notes[0].title, 'Sala 1: Vestíbulo');

  // Legacy unlinked pin stays untouched when deleting journal note
  const legacy = Service.addMapNote(100, 100, 'Pin suelto', 'Texto suelto', false);
  Service.deleteJournalNote(note.id);
  assert.equal(Service.state.notes.filter((n) => n.journalNoteId === note.id).length, 0);
  assert.equal(Service.state.notes.filter((n) => n.id === legacy.id).length, 1);

  // Deleting a linked pin preserves the journal note
  const note2 = Service.createJournalNote({ title: 'Sala 2' });
  const pin2 = Service.addJournalMapPin(note2.id, 200, 200);
  Service.deleteMapNote(pin2.id);
  assert.equal(Service.state.notes.filter((n) => n.id === pin2.id).length, 0);
  assert.ok(Service.state.journal.gmNotes.some((n) => n.id === note2.id));

  // Players cannot create GM journal map pins
  Service.state.role = 'player';
  assert.equal(Service.addJournalMapPin(note2.id, 100, 100), null);
});

test('A1: Zero-leak P2P redaction for gmOnly and public linked journal pins', () => {
  resetGmState();
  const note = Service.createJournalNote({
    title: 'Cámara del Tesoro',
    blocks: [{ heading: 'Secreto DJ', body: 'Mimic disfrazado', visibility: 'private' }]
  });
  const pin = Service.addJournalMapPin(note.id, 500, 500);
  // Simulate accidental body on linked pin to verify redaction strips it
  pin.body = 'Texto privado';

  let world = Selector.extractWorldForSeat(Service.state, 'inv-1');
  assert.equal(world.notes.length, 0);

  // Make pin visible on map without revealing journal blocks
  Service.updateMapNote(pin.id, { gmOnly: false });
  world = Selector.extractWorldForSeat(Service.state, 'inv-1');
  assert.equal(world.notes.length, 1);
  assert.equal(world.notes[0].title, 'Cámara del Tesoro');
  assert.equal(world.notes[0].journalNoteId, note.id);
  assert.equal(world.notes[0].body, '');
  assert.equal(world.journal.receivedReveals.length, 0);
});

test('A1: Journal note cards are draggable in GM mode and not in Player mode', () => {
  resetGmState();
  const note = Service.createJournalNote({ title: 'Nota Arrastrable' });
  const ctx = makeJournalViewCtx();

  const gmHtml = ctx.buildJournalInnerHtml(Service.state);
  assert.match(gmHtml, /draggable="true"/);
  assert.ok(gmHtml.includes(`data-drag-spec="journal:${note.id}"`));

  Service.state.role = 'player';
  Service.state.isHostGm = false;
  const playerNote = Service.createJournalNote({ title: 'Apunte Jugador' });
  const playerHtml = ctx.buildJournalInnerHtml(Service.state);
  assert.ok(playerNote);
  assert.ok(!playerHtml.includes('data-drag-spec="journal:'));
});

function makeCanvasPinsCtx() {
  const toasts = [];
  const openedModals = [];
  const renderedJournals = [];
  return {
    ...CanvasPinsAndDoorsViewMethods,
    escapeHtml: (s) => String(s ?? ''),
    journalDraftNote: null,
    showActionToast: (msg) => toasts.push(msg),
    openNoteModal: (pin) => openedModals.push(pin),
    renderJournal: (st) => renderedJournals.push(st),
    _toasts: toasts,
    _openedModals: openedModals,
    _renderedJournals: renderedJournals
  };
}

test('A2: handleMapNoteClick opens linked GM note, revealed player note, safe toast on unrevealed, and modal on legacy pin', () => {
  resetGmState();
  const note = Service.createJournalNote({
    title: 'Altar Antiguo',
    blocks: [{ heading: 'Inscripción', body: 'Runas antiguas', visibility: 'private' }]
  });
  const linkedPin = Service.addJournalMapPin(note.id, 300, 300);
  const legacyPin = Service.addMapNote(120, 120, 'Pin clásico', 'Contenido', false);

  // 1. GM clicks linked pin -> opens Journal on GM note
  const gmCtx = makeCanvasPinsCtx();
  gmCtx.handleMapNoteClick(linkedPin);
  assert.equal(Service.state.journalOpen, true);
  assert.equal(Service.activeJournalNoteId, note.id);
  assert.equal(Service.activeJournalNoteKind, 'gm');
  assert.equal(gmCtx._renderedJournals.length, 1);

  // 2. GM clicks legacy unlinked pin -> opens note modal
  gmCtx.handleMapNoteClick(legacyPin);
  assert.equal(gmCtx._openedModals.length, 1);
  assert.equal(gmCtx._openedModals[0].id, legacyPin.id);

  // 3. Player clicks public linked pin BEFORE note is revealed -> safe toast, no leak
  Service.updateMapNote(linkedPin.id, { gmOnly: false });
  Service.state.role = 'player';
  Service.state.isHostGm = false;
  Service.state.journalOpen = false;
  Service.activeJournalNoteId = '';
  Service.activeJournalNoteKind = '';

  const playerCtx = makeCanvasPinsCtx();
  playerCtx.handleMapNoteClick(linkedPin);
  assert.equal(Service.state.journalOpen, false);
  assert.equal(Service.activeJournalNoteId, '');
  assert.ok(playerCtx._toasts.some((t) => t.includes('no ha compartido')));

  // 4. Player clicks public linked pin AFTER note is revealed -> opens revealed note
  Service.state.journal.receivedReveals.push({
    id: note.id,
    title: note.title,
    gmFolder: '',
    mediaId: '',
    imageUrl: '',
    blocks: [{ id: 'jb-1', heading: 'Inscripción', body: 'Runas antiguas' }]
  });
  playerCtx.handleMapNoteClick(linkedPin);
  assert.equal(Service.state.journalOpen, true);
  assert.equal(Service.activeJournalNoteId, note.id);
  assert.equal(Service.activeJournalNoteKind, 'revealed');
});

test('REVISION: addJournalMapPin generates unique IDs back-to-back and toggle-pin-visibility toast matches new state', async () => {
  const { ContextMenuViewMethods } = await import('../js/ui/contextMenuView.js?v=20261227a1');
  resetGmState();
  const note = Service.createJournalNote({ title: 'Pin Test' });
  const p1 = Service.addJournalMapPin(note.id, 100, 100);
  const p2 = Service.addJournalMapPin(note.id, 150, 150);
  assert.notEqual(p1.id, p2.id);

  let capturedSections = null;
  let capturedOnAction = null;
  const toasts = [];
  const ctx = {
    ...ContextMenuViewMethods,
    escapeHtml: (s) => String(s ?? ''),
    showActionToast: (m) => toasts.push(m),
    positionContextMenu: () => {},
    closeFloatingOverlays: () => {},
    renderContextMenuSections: (_el, sections, onAction) => {
      capturedSections = sections;
      capturedOnAction = onAction;
    },
    els: {
      contextToolsRow: { classList: { add: () => {}, remove: () => {} } },
      contextSubOptionsRow: { className: '', innerHTML: '' },
      contextTokenHeader: { style: {}, className: '', innerHTML: '' },
      contextDynamicRow: { style: {} }
    }
  };

  ctx.openMapNoteContextMenu(10, 10, p1);
  assert.ok(Array.isArray(capturedSections));
  assert.equal(p1.gmOnly, true);
  capturedOnAction('toggle-pin-visibility');
  assert.equal(p1.gmOnly, false);
  assert.equal(toasts[0], 'Pin visible en la mesa');

  capturedOnAction('toggle-pin-visibility');
  assert.equal(p1.gmOnly, true);
  assert.equal(toasts[1], 'Pin oculto (solo DJ)');
});
