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
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { JournalViewMethods } = await import('../js/ui/journalView.js?v=20261227a1');
const { JournalShareViewMethods } = await import('../js/ui/journalShareView.js?v=20261227a1');
const { JournalPresentationViewMethods } = await import('../js/ui/journalPresentationView.js?v=20261227a1');
const {
  escapeMarkdownHtml,
  renderJournalMarkdown,
  resolveJournalReference
} = await import('../js/utils/journalMarkdownModel.js?v=20261227a1');

test('B1: escapeMarkdownHtml neutralizes XSS payloads', () => {
  const raw = '<script>alert(1)</script><img src=x onerror="alert(2)">';
  const html = renderJournalMarkdown(raw);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.equal(escapeMarkdownHtml(`a&b<c>"'`), 'a&amp;b&lt;c&gt;&quot;&#39;');
});

test('B1: renderJournalMarkdown formats headings, read-aloud quotes, lists, tables, and inline styles', () => {
  const md = [
    '## La Taberna',
    '### Ambiente',
    '> El humo llena la sala.',
    '> Una voz susurra desde el rincón.',
    '- **Posadero**: Nervioso',
    '- *Guardia*: Armado con `daga`',
    '| Nivel | Rasgo |',
    '| --- | --- |',
    '| 1 | Furia |',
    '| 2 | Ataque Temerario |'
  ].join('\n');

  const html = renderJournalMarkdown(md);
  assert.match(html, /<h4[^>]*>La Taberna<\/h4>/);
  assert.match(html, /<h5[^>]*>Ambiente<\/h5>/);
  assert.match(html, /<blockquote[^>]*data-journal-callout="read-aloud"[^>]*>/);
  assert.ok(html.includes('El humo llena la sala.'));
  assert.ok(html.includes('Una voz susurra desde el rincón.'));
  assert.match(html, /<ul[^>]*>.*<li[^>]*><strong>Posadero<\/strong>: Nervioso<\/li>/s);
  assert.match(html, /<em>Guardia<\/em>: Armado con <code[^>]*>daga<\/code>/);
  assert.match(html, /<div class="overflow-x-auto[^"]*"[^>]*><table[^>]*><thead><tr><th[^>]*>Nivel<\/th><th[^>]*>Rasgo<\/th><\/tr><\/thead><tbody>/);
  assert.ok(html.includes('Ataque Temerario'));
});

test('B1: renderJournalMarkdown parses [[...]] inline rolls in interactive and preview modes', () => {
  const interactiveHtml = renderJournalMarkdown('Tira [[2d6+3]] o [[1d20+5 | Percepción]].', {
    interactive: true
  });
  assert.match(interactiveHtml, /<button[^>]*data-journal-roll="2d6\+3"[^>]*data-journal-roll-label="2d6\+3"/);
  assert.match(interactiveHtml, /<button[^>]*data-journal-roll="1d20\+5"[^>]*data-journal-roll-label="Percepción"/);
  assert.ok(interactiveHtml.includes('Percepción'));

  const previewHtml = renderJournalMarkdown('Tira [[1d20+5 | Percepción]].', {
    interactive: false
  });
  assert.ok(!previewHtml.includes('<button'));
  assert.ok(previewHtml.includes('Percepción'));
});

test('B1: renderJournalMarkdown renders @[...] entity mentions and drags for GM only', () => {
  const resolveRef = ({ kind, name }) => {
    if (kind === 'actor' || (kind === 'auto' && name === 'Trasgo')) {
      return { kind: 'actor', key: 'goblin', name: 'Trasgo', dragSpec: 'actor:goblin' };
    }
    if (kind === 'note') {
      return { kind: 'note', id: 'jn-1', title: name };
    }
    return null;
  };

  const gmHtml = renderJournalMarkdown('Aparece @[Actor:Trasgo] desde @[Nota:Sala 1].', {
    interactive: true,
    allowGmEntities: true,
    resolveRef
  });
  assert.match(gmHtml, /data-journal-ref-kind="actor"[^>]*data-journal-ref-name="Trasgo"/);
  assert.match(gmHtml, /draggable="true"[^>]*data-drag-spec="actor:goblin"/);
  assert.match(gmHtml, /data-journal-ref-kind="note"[^>]*data-journal-ref-name="Sala 1"/);

  const playerHtml = renderJournalMarkdown('Aparece @[Actor:Trasgo] desde @[Nota:Sala 1].', {
    interactive: true,
    allowGmEntities: false,
    resolveRef
  });
  assert.ok(!playerHtml.includes('data-drag-spec='));

  const previewHtml = renderJournalMarkdown('Aparece @[Actor:Trasgo].', {
    interactive: false,
    allowGmEntities: true,
    resolveRef
  });
  assert.ok(!previewHtml.includes('<button'));
  assert.ok(!previewHtml.includes('data-drag-spec='));
});

test('B1: resolveJournalReference enforces strict GM vs Player visibility boundary', () => {
  const state = createInitialState();
  state.journal.gmNotes = [
    { id: 'jn-sec', title: 'Sala Secreta', blocks: [{ id: 'b1', heading: '', body: 'Oro', visibility: 'private' }] }
  ];
  state.journal.receivedReveals = [
    { id: 'jn-pub', title: 'Rumores', blocks: [{ id: 'b2', heading: '', body: 'Pista' }] }
  ];
  state.journal.playerJournals = {
    'inv-1': { folders: [], notes: [{ id: 'pn-1', title: 'Mi Diario', blocks: [] }], revealedAnnotations: {} }
  };
  state.customActors = [{ key: 'custom_orc', name: 'Orco Jefe' }];

  const actors = [{ key: 'goblin', name: 'Trasgo' }];
  const items = [{ key: 'sword', name: 'Espada Larga' }];
  const maps = [{ key: 'tavern', name: 'Taberna' }];

  // GM resolves all types + auto
  const gmNoteHit = resolveJournalReference({ kind: 'note', name: 'sala secreta', state, isGm: true });
  assert.equal(gmNoteHit?.id, 'jn-sec');

  const gmActorHit = resolveJournalReference({
    kind: 'auto',
    name: 'Trasgo',
    state,
    isGm: true,
    compendiumActors: actors,
    compendiumItems: items,
    compendiumMaps: maps
  });
  assert.equal(gmActorHit?.kind, 'actor');
  assert.equal(gmActorHit?.dragSpec, 'actor:goblin');

  const gmItemHit = resolveJournalReference({
    kind: 'item',
    name: 'Espada Larga',
    state,
    isGm: true,
    compendiumItems: items
  });
  assert.equal(gmItemHit?.dragSpec, 'item:sword');

  const gmSceneHit = resolveJournalReference({
    kind: 'scene',
    name: 'Taberna',
    state,
    isGm: true,
    compendiumMaps: maps
  });
  assert.equal(gmSceneHit?.kind, 'scene');
  assert.equal(gmSceneHit?.key, 'tavern');

  // Player CANNOT resolve unrevealed GM note, actor, item, or scene
  assert.equal(
    resolveJournalReference({ kind: 'note', name: 'Sala Secreta', state, isGm: false, selfSeatKey: 'inv-1' }),
    null
  );
  assert.equal(
    resolveJournalReference({
      kind: 'actor',
      name: 'Trasgo',
      state,
      isGm: false,
      selfSeatKey: 'inv-1',
      compendiumActors: actors
    }),
    null
  );
  assert.equal(
    resolveJournalReference({
      kind: 'scene',
      name: 'Taberna',
      state,
      isGm: false,
      selfSeatKey: 'inv-1',
      compendiumMaps: maps
    }),
    null
  );

  // Player CAN resolve revealed note and own note
  const revHit = resolveJournalReference({
    kind: 'auto',
    name: 'Rumores',
    state,
    isGm: false,
    selfSeatKey: 'inv-1'
  });
  assert.equal(revHit?.kind, 'note');
  assert.equal(revHit?.noteKind, 'revealed');

  const ownHit = resolveJournalReference({
    kind: 'note',
    name: 'Mi Diario',
    state,
    isGm: false,
    selfSeatKey: 'inv-1'
  });
  assert.equal(ownHit?.kind, 'note');
  assert.equal(ownHit?.noteKind, 'player');
});

test('B2: Read view, Share preview, Presentation modal, and Draft toolbar share rich-text rendering', async () => {
  const { executeJournalRichTextAction } = await import('../js/ui/journalRichTextView.js?v=20261227a1');
  assert.equal(typeof executeJournalRichTextAction, 'function');

  Service.listeners = [];
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.isHostGm = true;
  const note = Service.createJournalNote({
    title: 'Clase: Guerrero',
    blocks: [
      {
        heading: 'Progresión',
        body: '**Fuerza** principal.\n> Un guerrero nunca retrocede.\n| Nv | Rasgo |\n| --- | --- |\n| 1 | [[1d10+3 | Tajo]] |',
        visibility: 'all'
      }
    ]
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
  const readHtml = journalCtx.buildJournalInnerHtml(Service.state);
  assert.ok(readHtml.includes('<strong>Fuerza</strong>'));
  assert.ok(readHtml.includes('data-journal-callout="read-aloud"'));
  assert.ok(readHtml.includes('<table'));
  assert.ok(readHtml.includes('data-journal-roll="1d10+3"'));

  // Draft toolbar
  journalCtx.journalDraftNote = {
    _kind: 'draft',
    id: note.id,
    title: note.title,
    folder: '',
    mediaId: '',
    blocks: [{ id: 'b1', heading: '', body: '' }]
  };
  const draftHtml = journalCtx.buildJournalDraftHtml(Service.state);
  assert.ok(draftHtml.includes('data-jfmt-action="bold"'));
  assert.ok(draftHtml.includes('data-jfmt-action="list"'));
  assert.ok(draftHtml.includes('data-journal-add-block-type="callout"'));
  assert.ok(draftHtml.includes('data-journal-add-block-type="table"'));
  assert.ok(draftHtml.includes('data-journal-add-block-type="actions"'));

  // Presentation modal
  const presCtx = { ...JournalPresentationViewMethods, escapeHtml: (s) => String(s ?? '') };
  const presHtml = presCtx.buildPresentationBlocksHtml(note.blocks);
  assert.ok(presHtml.includes('<strong>Fuerza</strong>'));
  assert.ok(presHtml.includes('data-journal-roll="1d10+3"'));

  // Share preview (non-interactive)
  const shareBodyEl = { innerHTML: '', querySelectorAll: () => [], querySelector: () => null };
  const shareModalEl = { classList: { add: () => {}, remove: () => {} } };
  const shareCtx = {
    ...JournalShareViewMethods,
    escapeHtml: (s) => String(s ?? ''),
    journalShareNoteId: note.id,
    journalShareTargetMode: 'all',
    journalShareSeatKeys: new Set(),
    journalShareSelectedBlockIds: new Set([note.blocks[0].id]),
    journalShareIncludeImage: false,
    els: {
      journalShareModal: shareModalEl,
      journalShareBody: shareBodyEl,
      btnConfirmJournalShare: { disabled: false }
    }
  };
  shareCtx.renderJournalShareModal(Service.state);
  assert.ok(shareBodyEl.innerHTML.includes('<strong>Fuerza</strong>'));
  assert.ok(!shareBodyEl.innerHTML.includes('data-journal-roll="1d10+3"'));
});

test('B2: executeJournalRichTextAction arms dice rolls and resolves @[...] references safely', async () => {
  const { executeJournalRichTextAction } = await import('../js/ui/journalRichTextView.js?v=20261227a1');
  Service.listeners = [];
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.isHostGm = true;
  Service.state.tokens = [
    { id: 'tok-1', name: 'Kaelen', isAlly: true, x: 200, y: 200, size: 1, stats: { str: 3 }, inventory: [] }
  ];
  Service.state.selectedTokenId = 'tok-1';

  const note2 = Service.createJournalNote({ title: 'Sala 2' });
  const toasts = [];
  const rendered = [];
  const centered = [];
  const ctx = {
    journalDraftNote: null,
    showActionToast: (m) => toasts.push(m),
    renderJournal: (s) => rendered.push(s),
    centerCameraOnToken: (t) => centered.push(t)
  };

  // 1. Roll chip arms formula to dice hand
  await executeJournalRichTextAction(ctx, { type: 'roll', formula: '2d6+3', label: 'Daño' });
  assert.deepEqual(Service.state.dice.hand, [6, 6]);
  assert.equal(Service.state.dice.armedRoll?.label, 'Daño');

  // 2. @[Nota:Sala 2] opens note in Diario
  await executeJournalRichTextAction(ctx, { type: 'ref', refKind: 'note', refName: 'Sala 2' });
  assert.equal(Service.state.journalOpen, true);
  assert.equal(Service.activeJournalNoteId, note2.id);
  assert.equal(Service.activeJournalNoteKind, 'gm');

  // 3. Player cannot open unrevealed GM note or GM entity
  Service.state.role = 'player';
  Service.state.isHostGm = false;
  Service.activeJournalNoteId = '';
  await executeJournalRichTextAction(ctx, { type: 'ref', refKind: 'note', refName: 'Sala 2' });
  assert.equal(Service.activeJournalNoteId, '');
  assert.ok(toasts.some((t) => t.includes('no encontrada') || t.includes('compartida')));

  await executeJournalRichTextAction(ctx, { type: 'ref', refKind: 'scene', refName: 'Taberna' });
  assert.ok(toasts.some((t) => t.includes('Solo disponible para el DJ')));
});

test('REVISION: Draggable GM @[Actor:...] renders span[role=button], and Host GM Player-preview resolves revealed @[Nota:...]', async () => {
  const { executeJournalRichTextAction } = await import('../js/ui/journalRichTextView.js?v=20261227a1');
  const html = renderJournalMarkdown('Ver @[Actor:Trasgo].', {
    interactive: true,
    allowGmEntities: true,
    resolveRef: () => ({ kind: 'actor', key: 'goblin', name: 'Trasgo', dragSpec: 'actor:goblin' })
  });
  assert.match(html, /<span role="button" tabindex="0"[^>]*draggable="true" data-drag-spec="actor:goblin"/);

  // Host GM previewing Player sees revealed GM note via @[Nota:...]
  Service.listeners = [];
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.isHostGm = true;
  Service.state.playerInvites = [{ id: 'inv-1', label: 'P1', tokenIds: [] }];
  Service.state.activeInviteId = 'inv-1';
  const note = Service.createJournalNote({
    title: 'Nota Revelada',
    blocks: [{ heading: 'Pista', body: 'Texto', visibility: 'all' }]
  });
  note.revealedTo = { all: true, seatKeys: [] };

  Service.state.role = 'player';
  Service.activeJournalNoteId = '';
  const ctx = {
    journalDraftNote: null,
    showActionToast: () => {},
    renderJournal: () => {}
  };
  const ok = await executeJournalRichTextAction(ctx, { type: 'ref', refKind: 'note', refName: 'Nota Revelada' });
  assert.equal(ok, true);
  assert.equal(Service.activeJournalNoteId, note.id);
  assert.equal(Service.activeJournalNoteKind, 'revealed');
});

test('Slice 2: Rich text ([[rolls]] & XSS-safe Markdown) reused in item read view and GM Screen notes/reference', async () => {
  const { executeJournalRichTextAction } = await import('../js/ui/journalRichTextView.js?v=20261227a1');
  const { SheetInventoryViewMethods } = await import('../js/ui/sheetInventoryView.js?v=20261227a1');
  const { GmScreenWidgetsViewMethods } = await import('../js/ui/gmScreenWidgetsView.js?v=20261227a1');

  Service.listeners = [];
  Service.state = createInitialState();
  Service.state.role = 'gm';
  const tokA = { id: 'tok-a', name: 'Kael', stats: { vig: 4 } };
  const tokB = { id: 'tok-b', name: 'Lyra', stats: { vig: -1 } };
  Service.state.tokens = [tokA, tokB];
  Service.state.selectedTokenId = tokB.id;

  // 1. executeJournalRichTextAction uses explicit tok instead of selectedTokenId
  let armedWithTok = null;
  const origArm = Service.armFormulaToHand;
  Service.armFormulaToHand = (formula, tok, opts) => {
    armedWithTok = { formula, tokId: tok?.id || null, label: opts?.label };
    return { armed: true };
  };
  try {
    await executeJournalRichTextAction({ showActionToast: () => {} }, {
      type: 'roll',
      formula: '1d20+@vig',
      label: 'Golpe',
      tok: tokA
    });
    assert.deepEqual(armedWithTok, { formula: '1d20+@vig', tokId: 'tok-a', label: 'Golpe' });
  } finally {
    Service.armFormulaToHand = origArm;
  }

  // 2. SheetInventoryViewMethods.renderSheetInventoryReadView renders Markdown, XSS-escapes, and binds [[roll]]
  let rollBound = false;
  const fakeBox = {
    innerHTML: '',
    querySelectorAll(sel) {
      if (sel === '[data-journal-roll]') {
        rollBound = true;
        return [{ dataset: { journalRoll: '1d8+@vig', journalRollLabel: 'Tajo' }, addEventListener: () => {} }];
      }
      return [];
    }
  };
  const invCtx = {
    ...SheetInventoryViewMethods,
    escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  };
  invCtx.renderSheetInventoryReadView(
    tokA,
    {
      uid: 'item-1',
      name: 'Espada rúnica',
      kind: 'weapon',
      message: '**Daño**: [[1d8+@vig | Tajo]] <script>alert(1)</script>'
    },
    'equipment',
    true,
    { box: fakeBox, onReRender: () => {} }
  );
  assert.ok(fakeBox.innerHTML.includes('<strong>Daño</strong>'));
  assert.ok(fakeBox.innerHTML.includes('data-journal-roll="1d8+@vig"'));
  assert.ok(!fakeBox.innerHTML.includes('<script>'));
  assert.equal(rollBound, true);

  // 3. GmScreenWidgetsViewMethods renders Markdown & [[roll]] in notes and reference cards
  const gmCtx = {
    ...GmScreenWidgetsViewMethods,
    escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  };
  const gm = {
    notes: [{ id: 'n1', kind: 'note', title: 'Emboscada', body: 'Tirar [[1d20+2 | Percepción]] <img src=x onerror=1>' }],
    references: [{ id: 'r1', title: 'Coberturas', items: [{ label: 'Media', detail: '**+2** CA o [[1d4 | Suerte]]' }] }]
  };
  const notesHtml = gmCtx.renderGmNotesBody(Service.state, gm);
  assert.ok(notesHtml.includes('data-journal-roll="1d20+2"'));
  assert.ok(!notesHtml.includes('<img src=x'));

  const refHtml = gmCtx.renderGmReferenceBody(Service.state, gm);
  assert.ok(refHtml.includes('<strong>+2</strong>'));
  assert.ok(refHtml.includes('data-journal-roll="1d4"'));
});
