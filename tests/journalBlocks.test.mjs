import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {
  location: { search: '' },
  innerWidth: 1280,
  innerHeight: 720
};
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
const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261227a1');
const {
  JOURNAL_BLOCK_TYPES,
  JOURNAL_BLOCK_LABELS,
  GM_ONLY_JOURNAL_REF_KINDS,
  createEmptyJournalBlock,
  normalizeJournalActionItem,
  normalizeJournalBlock,
  sanitizeJournalBlockForSeat,
  extractJournalBlockSearchText,
  summarizeJournalBlock
} = await import('../js/utils/journalBlockModel.js?v=20261227a1');
const { renderJournalBlockHtml } = await import('../js/ui/journalRichTextView.js?v=20261227a1');
const { buildVisualEditBlockHtml } = await import('../js/ui/journalBlockEditorView.js?v=20261227a1');
const { JournalViewMethods } = await import('../js/ui/journalView.js?v=20261227a1');
const { JournalShareViewMethods } = await import('../js/ui/journalShareView.js?v=20261227a1');
const { JournalPresentationViewMethods } = await import('../js/ui/journalPresentationView.js?v=20261227a1');

function resetGmState() {
  Service.cancelAllTokenGlides();
  Service.listeners = [];
  Service.undoStack = [];
  Service.redoStack = [];
  Service.peers = new Map();
  Service.journalUnreadCount = 0;
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.isHostGm = true;
  Service.state.playerInvites = [
    { id: 'inv-1', label: 'Jugador 1', tokenIds: ['tok-1'] },
    { id: 'inv-2', label: 'Jugador 2', tokenIds: ['tok-2'] }
  ];
  return Service.state;
}

test('1. Backward compatibility: legacy block without type normalizes to text', () => {
  assert.deepEqual(JOURNAL_BLOCK_TYPES, ['text', 'callout', 'table', 'actions']);
  assert.equal(JOURNAL_BLOCK_LABELS.text, 'Texto');
  assert.equal(JOURNAL_BLOCK_LABELS.callout, 'Cita');
  assert.equal(JOURNAL_BLOCK_LABELS.table, 'Tabla');
  assert.equal(JOURNAL_BLOCK_LABELS.actions, 'Acciones');
  assert.ok(GM_ONLY_JOURNAL_REF_KINDS.has('actor'));
  assert.ok(GM_ONLY_JOURNAL_REF_KINDS.has('item'));
  assert.ok(GM_ONLY_JOURNAL_REF_KINDS.has('scene'));

  const norm = normalizeJournalBlock({ id: 'b1', heading: 'Intro', body: 'Hola' });
  assert.deepEqual(norm, {
    id: 'b1',
    type: 'text',
    heading: 'Intro',
    body: 'Hola',
    visibility: 'private',
    allowedSeatKeys: []
  });
});

test('2. All 4 primitives: createEmptyJournalBlock and normalizeJournalBlock', () => {
  const callout = createEmptyJournalBlock('callout', { id: 'c1' });
  assert.equal(callout.type, 'callout');
  assert.equal(callout.body, '');

  const table = createEmptyJournalBlock('table', { id: 't1' });
  assert.equal(table.type, 'table');
  assert.deepEqual(table.columns, ['Columna 1', 'Columna 2']);
  assert.deepEqual(table.rows, [['', '']]);

  const actions = createEmptyJournalBlock('actions', { id: 'a1' });
  assert.equal(actions.type, 'actions');
  assert.deepEqual(actions.items, []);

  // Ragged table rows are padded and clamped to columns.length
  const ragged = normalizeJournalBlock({
    id: 't2',
    type: 'table',
    heading: 'Botín',
    columns: ['Objeto', 'Valor', 'Peso'],
    rows: [
      ['Daga'],
      ['Escudo', '15 mo', '6 lb', 'EXTRA_IGNORED']
    ]
  });
  assert.deepEqual(ragged.columns, ['Objeto', 'Valor', 'Peso']);
  assert.deepEqual(ragged.rows, [
    ['Daga', '', ''],
    ['Escudo', '15 mo', '6 lb']
  ]);

  // Actions normalize both roll and ref items
  const rollItem = normalizeJournalActionItem({ id: 'r1', kind: 'roll', label: 'Percepción', formula: '1d20+4' });
  assert.deepEqual(rollItem, { id: 'r1', kind: 'roll', label: 'Percepción', formula: '1d20+4' });

  const refItem = normalizeJournalActionItem({ id: 'rf1', kind: 'ref', label: 'Ver mapa', refKind: 'scene', refName: 'Cripta' });
  assert.deepEqual(refItem, { id: 'rf1', kind: 'ref', label: 'Ver mapa', refKind: 'scene', refName: 'Cripta' });

  const normActions = normalizeJournalBlock({
    id: 'a2',
    type: 'actions',
    heading: 'Atajos',
    items: [
      { id: 'i1', kind: 'roll', label: 'Sigilo', formula: '1d20+5' },
      { id: 'i2', kind: 'ref', label: 'Guardia', refKind: 'actor', refName: 'Capitán' }
    ]
  });
  assert.equal(normActions.items.length, 2);
  assert.equal(normActions.items[0].kind, 'roll');
  assert.equal(normActions.items[1].kind, 'ref');
});

test('3. Search & summary helpers cover all 4 block types', () => {
  const bText = normalizeJournalBlock({ id: 'b1', type: 'text', heading: 'Historia', body: 'Antigua torre' });
  const bCallout = normalizeJournalBlock({ id: 'b2', type: 'callout', heading: 'Voz', body: 'El viento aúlla' });
  const bTable = normalizeJournalBlock({
    id: 'b3',
    type: 'table',
    heading: 'Precios',
    columns: ['Poción', 'Oro'],
    rows: [['Curación', '50']]
  });
  const bActions = normalizeJournalBlock({
    id: 'b4',
    type: 'actions',
    heading: 'Acciones',
    items: [
      { id: 'x1', kind: 'roll', label: 'Ataque', formula: '1d20+6' },
      { id: 'x2', kind: 'ref', label: 'Pista', refKind: 'note', refName: 'Diario viejo' }
    ]
  });

  assert.ok(extractJournalBlockSearchText(bText).includes('Antigua torre'));
  assert.ok(extractJournalBlockSearchText(bCallout).includes('El viento aúlla'));
  const tSearch = extractJournalBlockSearchText(bTable);
  assert.ok(tSearch.includes('Poción') && tSearch.includes('Curación') && tSearch.includes('50'));
  const aSearch = extractJournalBlockSearchText(bActions);
  assert.ok(aSearch.includes('Ataque') && aSearch.includes('1d20+6') && aSearch.includes('Diario viejo'));

  assert.ok(summarizeJournalBlock(bText).includes('Antigua torre'));
  assert.ok(summarizeJournalBlock(bCallout).includes('El viento aúlla'));
  assert.ok(summarizeJournalBlock(bTable).length > 0);
  assert.ok(summarizeJournalBlock(bActions).includes('Ataque'));
});

test('4. P2P Redaction: sanitizeJournalBlockForSeat and Selector.extractJournalForSeat redact GM-only refs', () => {
  const rawActions = {
    id: 'a1',
    type: 'actions',
    heading: 'Escena',
    visibility: 'all',
    allowedSeatKeys: ['inv-1'],
    items: [
      { id: 'r1', kind: 'roll', label: 'Iniciativa', formula: '1d20+2' },
      { id: 'n1', kind: 'ref', label: 'Nota pública', refKind: 'note', refName: 'Mapa del puerto' },
      { id: 'u1', kind: 'ref', label: 'Auto ref', refKind: 'auto', refName: 'Taberna' },
      { id: 'gm1', kind: 'ref', label: 'Jefe secreto', refKind: 'actor', refName: 'Lich Oculto' },
      { id: 'gm2', kind: 'ref', label: 'Tesoro oculto', refKind: 'item', refName: 'Espada Maldita' },
      { id: 'gm3', kind: 'ref', label: 'Siguiente mapa', refKind: 'scene', refName: 'Sótano Secreto' }
    ]
  };

  const sanitized = sanitizeJournalBlockForSeat(rawActions);
  assert.equal('visibility' in sanitized, false);
  assert.equal('allowedSeatKeys' in sanitized, false);
  assert.equal(sanitized.items.length, 3);
  assert.deepEqual(
    sanitized.items.map((i) => i.id),
    ['r1', 'n1', 'u1']
  );

  // Full Selector.extractJournalForSeat check
  const state = resetGmState();
  state.journal.gmNotes = [
    {
      id: 'jn-1',
      title: 'Puerto',
      folder: 'Misiones',
      mediaId: '',
      revealedTo: { all: true, seatKeys: [] },
      blocks: [
        { id: 't1', type: 'table', heading: 'Rumores', columns: ['d4', 'Rumor'], rows: [['1', 'Niebla']], visibility: 'all', allowedSeatKeys: [] },
        { id: 'c1', type: 'callout', heading: 'Entrada', body: 'Olor a sal.', visibility: 'all', allowedSeatKeys: [] },
        rawActions
      ],
      updatedAt: 100
    }
  ];

  const extracted = Selector.extractJournalForSeat(state, 'inv-1');
  assert.equal(extracted.receivedReveals.length, 1);
  const revBlocks = extracted.receivedReveals[0].blocks;
  assert.equal(revBlocks.length, 3);
  assert.equal(revBlocks[0].type, 'table');
  assert.deepEqual(revBlocks[0].rows, [['1', 'Niebla']]);
  assert.equal(revBlocks[1].type, 'callout');
  assert.equal(revBlocks[2].type, 'actions');
  assert.deepEqual(
    revBlocks[2].items.map((i) => i.id),
    ['r1', 'n1', 'u1']
  );
});

test('5. Service roundtrip: create, update, buildRevealedNoteForSeat, and applyPlayerJournalSync', () => {
  const origSend = RealtimeBridge.send;
  const origSendToSeat = RealtimeBridge.sendToSeat;
  RealtimeBridge.send = () => {};
  RealtimeBridge.sendToSeat = () => {};

  try {
    const state = resetGmState();
    const note = Service.createJournalNote({
      title: 'Posada',
      blocks: [
        { type: 'text', heading: 'Resumen', body: 'Lugar tranquilo', visibility: 'all' },
        { type: 'callout', heading: 'Ambiente', body: 'Fuego crepitando', visibility: 'all' },
        { type: 'table', heading: 'Menú', columns: ['Plato', 'Precio'], rows: [['Estofado', '2 mp']], visibility: 'all' },
        {
          type: 'actions',
          heading: 'Interacciones',
          visibility: 'all',
          items: [
            { kind: 'roll', label: 'Carisma', formula: '1d20+3' },
            { kind: 'ref', label: 'Posadero', refKind: 'actor', refName: 'Bram' }
          ]
        }
      ]
    });

    assert.equal(note.blocks.length, 4);
    assert.equal(note.blocks[0].visibility, 'all');
    assert.equal(note.blocks[2].type, 'table');
    assert.deepEqual(note.blocks[2].rows, [['Estofado', '2 mp']]);
    assert.equal(note.blocks[3].type, 'actions');
    assert.equal(note.blocks[3].items.length, 2);

    const updated = Service.updateJournalNote(note.id, {
      blocks: [
        ...note.blocks.slice(0, 2),
        { id: note.blocks[2].id, type: 'table', heading: 'Menú', columns: ['Plato', 'Precio'], rows: [['Vino', '5 mp']] },
        note.blocks[3]
      ]
    });
    assert.deepEqual(updated.blocks[2].rows, [['Vino', '5 mp']]);
    assert.equal(updated.blocks[2].visibility, 'all');

    updated.revealedTo = { all: true, seatKeys: [] };
    const revealed = Service.buildRevealedNoteForSeat(updated, 'inv-1');
    assert.ok(revealed);
    assert.equal(revealed.blocks[2].type, 'table');
    assert.deepEqual(revealed.blocks[2].rows, [['Vino', '5 mp']]);
    assert.equal(revealed.blocks[3].items.length, 1);
    assert.equal(revealed.blocks[3].items[0].kind, 'roll');

    // Player journal create + sync to host
    state.role = 'player';
    state.isHostGm = false;
    Service.localInviteId = 'inv-1';
    const pNote = Service.createJournalNote({
      title: 'Apuntes de Kaelen',
      blocks: [
        { type: 'table', heading: 'Equipo', columns: ['Item', 'Cant'], rows: [['Antorcha', '3']] },
        { type: 'callout', heading: 'Nota', body: 'Revisar puerta norte' }
      ]
    });
    assert.equal('visibility' in pNote.blocks[0], false);
    assert.equal(pNote.blocks[0].type, 'table');

    // Simulate host receiving player journal sync
    state.role = 'gm';
    state.isHostGm = true;
    const ok = Service.applyPlayerJournalSync({
      seatKey: 'inv-1',
      playerJournal: {
        folders: [],
        notes: [pNote],
        revealedAnnotations: {
          [note.id]: {
            folder: '',
            blocks: [{ id: 'pa-1', type: 'callout', heading: 'Sospecha', body: 'El posadero miente' }]
          }
        }
      }
    });
    assert.equal(ok, true);
    const syncedPj = Service.state.journal.playerJournals['inv-1'];
    assert.equal(syncedPj.notes[0].blocks[0].type, 'table');
    assert.deepEqual(syncedPj.notes[0].blocks[0].rows, [['Antorcha', '3']]);
    assert.equal(syncedPj.revealedAnnotations[note.id].blocks[0].type, 'callout');
  } finally {
    RealtimeBridge.send = origSend;
    RealtimeBridge.sendToSeat = origSendToSeat;
  }
});

test('6. Shared renderer: renderJournalBlockHtml renders all 4 primitives, escapes XSS, and redacts forPlayerPreview', () => {
  const state = resetGmState();
  state.journal.gmNotes = [{ id: 'n1', title: 'Mapa del puerto', blocks: [] }];

  const textHtml = renderJournalBlockHtml({ type: 'text', body: '**Aviso**' }, { state, interactive: true });
  assert.ok(textHtml.includes('<strong>Aviso</strong>'));

  const calloutHtml = renderJournalBlockHtml({ type: 'callout', body: 'La puerta cruje.' }, { state, interactive: true });
  assert.ok(calloutHtml.includes('data-journal-callout="read-aloud"'));
  assert.ok(calloutHtml.includes('La puerta cruje.'));

  const tableHtml = renderJournalBlockHtml(
    {
      type: 'table',
      columns: ['Objeto', '<script>xss</script>'],
      rows: [['Llave', '<img onerror=alert(1)>']]
    },
    { state, interactive: true }
  );
  assert.ok(tableHtml.includes('<table'));
  assert.ok(!tableHtml.includes('<script>'));
  assert.ok(tableHtml.includes('&lt;script&gt;xss&lt;/script&gt;'));
  assert.ok(tableHtml.includes('&lt;img onerror=alert(1)&gt;'));

  const actionsBlk = {
    type: 'actions',
    items: [
      { id: 'r1', kind: 'roll', label: 'Percepción', formula: '1d20+4' },
      { id: 'n1', kind: 'ref', label: 'Puerto', refKind: 'note', refName: 'Mapa del puerto' },
      { id: 'a1', kind: 'ref', label: 'Jefe', refKind: 'actor', refName: 'Lich Oculto' }
    ]
  };
  const gmActionsHtml = renderJournalBlockHtml(actionsBlk, { state, interactive: true, forPlayerPreview: false });
  assert.ok(gmActionsHtml.includes('data-journal-roll="1d20+4"'));
  assert.ok(gmActionsHtml.includes('Mapa del puerto'));
  assert.ok(gmActionsHtml.includes('Lich Oculto'));

  const previewHtml = renderJournalBlockHtml(actionsBlk, { state, interactive: false, forPlayerPreview: true });
  assert.ok(previewHtml.includes('Percepción'));
  assert.ok(previewHtml.includes('Puerto'));
  assert.equal(previewHtml.includes('Lich Oculto'), false);
  assert.equal(previewHtml.includes('Jefe'), false);
});

test('7. Visual block editor: buildVisualEditBlockHtml renders table & actions controls and hides GM ref options for players', () => {
  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const state = resetGmState();

  const tableEdit = buildVisualEditBlockHtml(
    esc,
    { id: 'tb1', type: 'table', heading: 'Botín', columns: ['Item', 'Oro'], rows: [['Daga', '5']] },
    0,
    { isGm: true, state }
  );
  assert.ok(tableEdit.includes('data-jtbl-col="tb1"'));
  assert.ok(tableEdit.includes('data-jtbl-cell="tb1"'));
  assert.ok(tableEdit.includes('data-jtbl-add-row="tb1"'));
  assert.ok(tableEdit.includes('data-jtbl-add-col="tb1"'));

  const gmActionsEdit = buildVisualEditBlockHtml(
    esc,
    { id: 'ac1', type: 'actions', heading: 'Atajos', items: [] },
    1,
    { isGm: true, state }
  );
  assert.ok(gmActionsEdit.includes('data-jact-add-roll="ac1"'));
  assert.ok(gmActionsEdit.includes('data-jact-add-ref="ac1"'));
  assert.ok(gmActionsEdit.includes('value="actor"'));
  assert.ok(gmActionsEdit.includes('value="item"'));
  assert.ok(gmActionsEdit.includes('value="scene"'));

  const playerActionsEdit = buildVisualEditBlockHtml(
    esc,
    { id: 'ac2', type: 'actions', heading: 'Mis Atajos', items: [] },
    0,
    { isGm: false, state }
  );
  assert.ok(playerActionsEdit.includes('value="note"'));
  assert.equal(playerActionsEdit.includes('value="actor"'), false);
  assert.equal(playerActionsEdit.includes('value="item"'), false);
  assert.equal(playerActionsEdit.includes('value="scene"'), false);
});

test('8. Service.unshareJournalNote revokes persistent share, resets visibility, clears presentation, and syncs null', () => {
  const sent = [];
  const sentToSeat = [];
  const origSend = RealtimeBridge.send;
  const origSendToSeat = RealtimeBridge.sendToSeat;
  RealtimeBridge.send = (p) => sent.push(p);
  RealtimeBridge.sendToSeat = (seat, p) => sentToSeat.push({ seat, payload: p });

  try {
    const state = resetGmState();
    const note = Service.createJournalNote({
      title: 'Secreto de la Torre',
      blocks: [
        { type: 'text', heading: 'Parte 1', body: 'Texto visible', visibility: 'all' },
        { type: 'callout', heading: 'Parte 2', body: 'Cita visible', visibility: 'players', allowedSeatKeys: ['inv-1'] }
      ]
    });
    Service.presentJournalNote(note.id, { targetMode: 'all', blockIds: [note.blocks[0].id, note.blocks[1].id] });
    assert.ok(Service.state.activeJournalPresentation);
    assert.equal(Selector.extractJournalForSeat(state, 'inv-1').receivedReveals.length, 1);

    // Non-GM cannot unshare
    state.role = 'player';
    assert.deepEqual(Service.unshareJournalNote(note.id), { ok: false, reason: 'forbidden' });

    // GM unshares
    state.role = 'gm';
    sent.length = 0;
    sentToSeat.length = 0;
    const res = Service.unshareJournalNote(note.id);
    assert.equal(res.ok, true);
    assert.deepEqual(note.revealedTo, { all: false, seatKeys: [] });
    assert.equal(note.blocks[0].visibility, 'private');
    assert.deepEqual(note.blocks[0].allowedSeatKeys, []);
    assert.equal(note.blocks[1].visibility, 'private');
    assert.deepEqual(note.blocks[1].allowedSeatKeys, []);
    assert.equal(Service.state.activeJournalPresentation, null);
    assert.equal(Selector.extractJournalForSeat(state, 'inv-1').receivedReveals.length, 0);
    assert.ok(sent.some((m) => m.kind === 'JOURNAL_PRESENT_CLOSE'));
    assert.ok(
      sentToSeat.some((m) => m.seat === 'inv-1' && m.payload.kind === 'JOURNAL_REVEALS_SYNC' && m.payload.noteId === note.id && m.payload.note === null)
    );
  } finally {
    RealtimeBridge.send = origSend;
    RealtimeBridge.sendToSeat = origSendToSeat;
  }
});

test('9. Service.flashJournalBlock projects single sanitized block ephemerally without saving to player journal', () => {
  const sentToSeat = [];
  const origSendToSeat = RealtimeBridge.sendToSeat;
  RealtimeBridge.sendToSeat = (seat, p) => sentToSeat.push({ seat, payload: p });

  try {
    const state = resetGmState();
    const note = Service.createJournalNote({
      title: 'Emboscada',
      folder: 'Encuentros',
      blocks: [
        { type: 'text', heading: 'Intro', body: 'Privado', visibility: 'private' },
        {
          type: 'actions',
          heading: 'Rápido',
          visibility: 'private',
          items: [
            { id: 'r1', kind: 'roll', label: 'Reflejos', formula: '1d20+5' },
            { id: 'a1', kind: 'ref', label: 'Jefe', refKind: 'actor', refName: 'Asesino' }
          ]
        }
      ]
    });

    const blk = note.blocks[1];
    const res = Service.flashJournalBlock(note.id, blk.id);
    assert.equal(res.ok, true);
    assert.equal(res.ephemeral, true);
    assert.deepEqual(note.revealedTo, { all: false, seatKeys: [] });
    assert.equal(blk.visibility, 'private');
    assert.equal(Service.state.activeJournalPresentation?.ephemeral, true);
    assert.equal(Service.state.activeJournalPresentation?.note?.blocks?.length, 1);
    assert.equal(Service.state.activeJournalPresentation?.note?.blocks?.[0]?.items?.length, 1);

    const msgInv1 = sentToSeat.find((m) => m.seat === 'inv-1')?.payload;
    assert.ok(msgInv1);
    assert.equal(msgInv1.kind, 'JOURNAL_PRESENT');
    assert.equal(msgInv1.ephemeral, true);
    assert.equal(msgInv1.note.blocks.length, 1);
    assert.equal(msgInv1.note.blocks[0].items.length, 1);
    assert.equal(msgInv1.note.blocks[0].items[0].kind, 'roll');

    // Player receives ephemeral presentation without adding to receivedReveals or unread count
    state.role = 'player';
    state.isHostGm = false;
    state.journalOpen = false;
    Service.journalUnreadCount = 0;
    Service.state.journal.receivedReveals = [];
    Service.state.activeJournalPresentation = null;

    Service.receiveJournalPresentation(msgInv1);
    assert.equal(Service.state.journal.receivedReveals.length, 0);
    assert.equal(Service.journalUnreadCount, 0);
    assert.equal(Service.state.activeJournalPresentation?.ephemeral, true);
    assert.equal(Service.state.activeJournalPresentation?.note?.blocks?.length, 1);
  } finally {
    RealtimeBridge.sendToSeat = origSendToSeat;
  }
});

test('10. UI renders Compartir + per-block flash button, Dejar de compartir in Share modal, and Efímero in Presentation', () => {
  const state = resetGmState();
  const note = Service.createJournalNote({
    title: 'Taberna',
    blocks: [{ type: 'callout', heading: 'Ambiente', body: 'Música de laúd.', visibility: 'private' }]
  });
  Service.activeJournalNoteId = note.id;
  Service.activeJournalNoteKind = 'gm';

  const journalCtx = {
    ...JournalViewMethods,
    escapeHtml: (s) => String(s ?? ''),
    journalFilterFolder: '',
    journalSearchQuery: '',
    journalImagePickerOpen: false,
    journalDraftNote: null,
    _draftBlockSeq: 1,
    els: {}
  };
  const readHtml = journalCtx.buildJournalInnerHtml(state);
  assert.ok(readHtml.includes('Compartir'));
  assert.ok(readHtml.includes(`data-journal-flash-blk="${note.blocks[0].id}"`));

  journalCtx.startEditJournalNote(note);
  const editHtml = journalCtx.buildJournalInnerHtml(state);
  assert.equal(editHtml.includes('data-journal-flash-blk'), false);

  // Share modal: unshared omits data-jshare-unshare, shared shows it
  const shareBodyEl = { innerHTML: '', querySelectorAll: () => [], querySelector: () => null };
  const shareModalEl = { classList: { add: () => {}, remove: () => {} } };
  const shareCtx = {
    ...JournalShareViewMethods,
    escapeHtml: (s) => String(s ?? ''),
    journalShareNoteId: note.id,
    journalShareTargetMode: 'all',
    journalShareSeatKeys: new Set(),
    journalShareSelectedBlockIds: new Set([note.blocks[0].id]),
    journalShareIncludeImage: true,
    els: { journalShareModal: shareModalEl, journalShareBody: shareBodyEl, btnConfirmJournalShare: { disabled: false } }
  };
  shareCtx.renderJournalShareModal(state);
  assert.equal(shareBodyEl.innerHTML.includes('data-jshare-unshare="1"'), false);

  note.revealedTo = { all: true, seatKeys: [] };
  shareCtx.renderJournalShareModal(state);
  assert.ok(shareBodyEl.innerHTML.includes('data-jshare-unshare="1"'));
  assert.ok(shareBodyEl.innerHTML.includes('Dejar de compartir'));

  // Presentation modal: ephemeral hides btnOpenJournalFromPres for player and labels Efímero
  state.role = 'player';
  state.activeJournalPresentation = {
    note: { id: note.id, title: 'Taberna', gmFolder: 'Ciudad', blocks: [note.blocks[0]] },
    highlightBlockId: note.blocks[0].id,
    ephemeral: true
  };
  const pillEl = { textContent: '' };
  const openBtnClasses = new Set();
  const presCtx = {
    ...JournalPresentationViewMethods,
    escapeHtml: (s) => String(s ?? ''),
    els: {
      journalPresentationModal: { classList: { toggle: () => {} } },
      journalPresTitle: { textContent: '' },
      journalPresFolderPill: pillEl,
      btnClearJournalPresForAll: { classList: { toggle: () => {} } },
      btnOpenJournalFromPres: { classList: { toggle: (cls, force) => (force ? openBtnClasses.add(cls) : openBtnClasses.delete(cls)) } },
      journalPresMediaWrap: { classList: { toggle: () => {} } },
      journalPresImg: { src: '', alt: '' },
      journalPresBlocks: { innerHTML: '', querySelectorAll: () => [] }
    }
  };
  presCtx.renderJournalPresentationModal(state);
  assert.ok(pillEl.textContent.includes('Efímero'));
  assert.ok(openBtnClasses.has('hidden'));
});

test('11. Image-only persistent share: presentJournalNote, buildRevealedNoteForSeat, Selector.extractJournalForSeat, and Share modal', () => {
  const origSend = RealtimeBridge.send;
  const origSendToSeat = RealtimeBridge.sendToSeat;
  RealtimeBridge.send = () => {};
  RealtimeBridge.sendToSeat = () => {};

  try {
    const state = resetGmState();
    const note = Service.createJournalNote({
      title: 'Retrato del Conde',
      imageUrl: 'data:image/webp;base64,PORTRAIT_IMG',
      blocks: [{ type: 'text', heading: 'Secreto', body: 'Es un vampiro.', visibility: 'private' }]
    });

    // If includeImage is false and blockIds is empty, still fails with no_visible_blocks
    const failRes = Service.presentJournalNote(note.id, { targetMode: 'all', blockIds: [], includeImage: false });
    assert.deepEqual(failRes, { ok: false, reason: 'no_visible_blocks' });

    // With includeImage: true and blockIds: [], image-only share succeeds
    const okRes = Service.presentJournalNote(note.id, { targetMode: 'all', blockIds: [], includeImage: true });
    assert.equal(okRes.ok, true);

    const projected = Service.buildRevealedNoteForSeat(note, 'inv-1');
    assert.ok(projected);
    assert.deepEqual(projected.blocks, []);
    assert.equal(projected.imageUrl, 'data:image/webp;base64,PORTRAIT_IMG');

    const extracted = Selector.extractJournalForSeat(state, 'inv-1');
    assert.equal(extracted.receivedReveals.length, 1);
    assert.deepEqual(extracted.receivedReveals[0].blocks, []);
    assert.equal(extracted.receivedReveals[0].imageUrl, 'data:image/webp;base64,PORTRAIT_IMG');

    // Share modal enables confirm button when 0 blocks selected but image is included
    const confirmBtn = { disabled: true };
    const shareBodyEl = { innerHTML: '', querySelectorAll: () => [], querySelector: () => null };
    const shareModalEl = { classList: { add: () => {}, remove: () => {} } };
    const shareCtx = {
      ...JournalShareViewMethods,
      escapeHtml: (s) => String(s ?? ''),
      journalShareNoteId: note.id,
      journalShareTargetMode: 'all',
      journalShareSeatKeys: new Set(),
      journalShareSelectedBlockIds: new Set(),
      journalShareIncludeImage: true,
      els: { journalShareModal: shareModalEl, journalShareBody: shareBodyEl, btnConfirmJournalShare: confirmBtn }
    };
    shareCtx.renderJournalShareModal(state);
    assert.equal(confirmBtn.disabled, false);
    assert.equal(shareBodyEl.innerHTML.includes('Selecciona al menos un bloque'), false);
  } finally {
    RealtimeBridge.send = origSend;
    RealtimeBridge.sendToSeat = origSendToSeat;
  }
});

test('12. Ephemeral 1-click image flash: Service.flashJournalImage and GM Read view button', () => {
  const sentToSeat = [];
  const origSendToSeat = RealtimeBridge.sendToSeat;
  RealtimeBridge.sendToSeat = (seat, p) => sentToSeat.push({ seat, payload: p });

  try {
    const state = resetGmState();
    const noteWithImg = Service.createJournalNote({
      title: 'Mapa Antiguo',
      imageUrl: 'data:image/webp;base64,MAP_IMG',
      blocks: [{ type: 'text', heading: 'Nota', body: 'Solo DJ', visibility: 'private' }]
    });
    const noteNoImg = Service.createJournalNote({
      title: 'Sin Imagen',
      blocks: [{ type: 'text', heading: 'Nota', body: 'Texto', visibility: 'private' }]
    });

    assert.deepEqual(Service.flashJournalImage(noteNoImg.id), { ok: false, reason: 'no_image' });

    const res = Service.flashJournalImage(noteWithImg.id);
    assert.equal(res.ok, true);
    assert.equal(res.ephemeral, true);
    assert.deepEqual(noteWithImg.revealedTo, { all: false, seatKeys: [] });
    assert.equal(noteWithImg.blocks[0].visibility, 'private');
    assert.equal(Service.state.activeJournalPresentation?.ephemeral, true);
    assert.deepEqual(Service.state.activeJournalPresentation?.note?.blocks, []);
    assert.equal(Service.state.activeJournalPresentation?.note?.imageUrl, 'data:image/webp;base64,MAP_IMG');

    const msgInv1 = sentToSeat.find((m) => m.seat === 'inv-1')?.payload;
    assert.ok(msgInv1);
    assert.equal(msgInv1.kind, 'JOURNAL_PRESENT');
    assert.equal(msgInv1.ephemeral, true);
    assert.deepEqual(msgInv1.note.blocks, []);
    assert.equal(msgInv1.note.imageUrl, 'data:image/webp;base64,MAP_IMG');

    // GM Read view shows data-journal-flash-img="1" when note has image, omits when no image or player
    const journalCtx = {
      ...JournalViewMethods,
      escapeHtml: (s) => String(s ?? ''),
      journalFilterFolder: '',
      journalSearchQuery: '',
      journalImagePickerOpen: false,
      journalDraftNote: null,
      _draftBlockSeq: 1,
      els: {}
    };
    Service.activeJournalNoteId = noteWithImg.id;
    Service.activeJournalNoteKind = 'gm';
    assert.ok(journalCtx.buildJournalInnerHtml(state).includes('data-journal-flash-img="1"'));

    Service.activeJournalNoteId = noteNoImg.id;
    assert.equal(journalCtx.buildJournalInnerHtml(state).includes('data-journal-flash-img="1"'), false);

    // Player receives ephemeral image without adding to receivedReveals
    state.role = 'player';
    state.isHostGm = false;
    Service.state.journal.receivedReveals = [];
    Service.state.activeJournalPresentation = null;
    Service.receiveJournalPresentation(msgInv1);
    assert.equal(Service.state.journal.receivedReveals.length, 0);
    assert.equal(Service.state.activeJournalPresentation?.ephemeral, true);
    assert.equal(Service.state.activeJournalPresentation?.note?.imageUrl, 'data:image/webp;base64,MAP_IMG');
  } finally {
    RealtimeBridge.sendToSeat = origSendToSeat;
  }
});

test('13. Revision fixes: non-mutating guard in presentJournalNote, previewNote imageUrl fallback, and empty GM-only actions flash guard', () => {
  const sentToSeat = [];
  const origSend = RealtimeBridge.send;
  const origSendToSeat = RealtimeBridge.sendToSeat;
  RealtimeBridge.send = () => {};
  RealtimeBridge.sendToSeat = (seat, p) => sentToSeat.push({ seat, payload: p });

  try {
    const state = resetGmState();
    const note = Service.createJournalNote({
      title: 'Prueba Guardas',
      imageUrl: 'data:image/webp;base64,GUARD_IMG',
      blocks: [
        { type: 'text', heading: 'Privado', body: 'Texto', visibility: 'private' },
        {
          type: 'actions',
          heading: 'Solo DJ',
          visibility: 'private',
          items: [{ id: 'g1', kind: 'ref', label: 'Jefe', refKind: 'actor', refName: 'Dragón' }]
        }
      ]
    });
    note.revealMedia = true;

    // 1. Failed presentJournalNote does NOT mutate note.revealMedia
    const failRes = Service.presentJournalNote(note.id, { targetMode: 'all', blockIds: [], includeImage: false });
    assert.deepEqual(failRes, { ok: false, reason: 'no_visible_blocks' });
    assert.equal(note.revealMedia, true);

    // 2. previewNote fallback preserves note.imageUrl when no playerInvites exist
    state.playerInvites = [];
    note.mediaId = '';
    note.imageUrl = 'https://example.com/map.webp';
    const okNoTargets = Service.presentJournalNote(note.id, { targetMode: 'all', blockIds: [], includeImage: true });
    assert.equal(okNoTargets.ok, true);
    assert.equal(Service.state.activeJournalPresentation?.note?.imageUrl, 'https://example.com/map.webp');

    // 3. flashJournalBlock rejects GM-only actions block without emitting JOURNAL_PRESENT
    state.playerInvites = [{ id: 'inv-1', label: 'Jugador 1', tokenIds: ['tok-1'] }];
    Service.state.activeJournalPresentation = null;
    sentToSeat.length = 0;
    const flashRes = Service.flashJournalBlock(note.id, note.blocks[1].id);
    assert.deepEqual(flashRes, { ok: false, reason: 'no_player_visible_content' });
    assert.equal(sentToSeat.length, 0);
    assert.equal(Service.state.activeJournalPresentation, null);
  } finally {
    RealtimeBridge.send = origSend;
    RealtimeBridge.sendToSeat = origSendToSeat;
  }
});
