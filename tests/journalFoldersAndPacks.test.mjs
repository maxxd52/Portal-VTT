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
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261227a1');
const { JournalViewMethods } = await import('../js/ui/journalView.js?v=20261227a1');
const {
  buildFolderTree,
  isDescendantFolder,
  normalizeFolderPath,
  remapFolderPrefix
} = await import('../js/utils/compendiumFolderTree.js?v=20261227a1');
const { buildSystemPackage, parseSystemPackage } = await import('../js/utils/systemPackageModel.js?v=20261227a1');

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
  return Service.state;
}

test('1. Folder path normalization, descendant matching, and prefix remapping via compendiumFolderTree', () => {
  assert.equal(normalizeFolderPath(' Manual / Clases / Guerrero '), 'Manual/Clases/Guerrero');
  assert.equal(normalizeFolderPath(' / / '), '');
  assert.equal(normalizeFolderPath('Reglas//Combate/'), 'Reglas/Combate');

  assert.equal(isDescendantFolder('Manual/Clases/Guerrero', 'Manual'), true);
  assert.equal(isDescendantFolder('Manual/Clases/Guerrero', 'Manual/Clases'), true);
  assert.equal(isDescendantFolder('Manual/Clases/Guerrero', 'Man'), false);
  assert.equal(isDescendantFolder('Manuales', 'Manual'), false);

  assert.equal(remapFolderPrefix('Manual/Clases/Guerrero', 'Manual/Clases', 'Manual/Oficios'), 'Manual/Oficios/Guerrero');
  assert.equal(remapFolderPrefix('Manual/Clases', 'Manual/Clases', 'Manual/Oficios'), 'Manual/Oficios');
});

test('2. buildFolderTree builds recursive folder tree with subtree counts', () => {
  const folders = ['Manual/Clases', 'Manual/Hechizos', 'Aventura'];
  const notes = [
    { id: 'n1', folder: 'Manual/Clases/Guerrero' },
    { id: 'n2', folder: 'Manual/Clases/Mago' },
    { id: 'n3', folder: 'Manual/Hechizos' },
    { id: 'n4', folder: 'Aventura' }
  ];

  const tree = buildFolderTree(folders, notes, (n) => n.folder || '');
  assert.equal(tree.length, 2);
  const manual = tree.find((n) => n.path === 'Manual');
  assert.ok(manual);
  assert.equal(manual.totalCount, 3);
  assert.equal(manual.children.length, 2);
  const clases = manual.children.find((c) => c.path === 'Manual/Clases');
  assert.equal(clases.totalCount, 2);
  assert.equal(clases.children.length, 2);
});

test('3. Service.createJournalFolder, renameJournalFolder, and deleteJournalFolder manage hierarchy', () => {
  const origSend = RealtimeBridge.send;
  RealtimeBridge.send = () => {};
  try {
    const state = resetGmState();
    Service.createJournalFolder(' Reglas / Combate ');
    Service.createJournalFolder('Reglas/Combate/Flanqueo');
    assert.ok(state.journal.gmFolders.includes('Reglas/Combate'));
    assert.ok(state.journal.gmFolders.includes('Reglas/Combate/Flanqueo'));

    const n1 = Service.createJournalNote({ title: 'Flanqueo', folder: ' Reglas / Combate / Flanqueo ' });
    const n2 = Service.createJournalNote({ title: 'Iniciativa', folder: 'Reglas/Combate' });
    assert.equal(n1.folder, 'Reglas/Combate/Flanqueo');

    // Renaming Reglas/Combate -> Reglas/Pelea remaps subfolder and notes
    assert.equal(Service.renameJournalFolder('Reglas/Combate', 'Reglas/Pelea'), true);
    assert.ok(state.journal.gmFolders.includes('Reglas/Pelea'));
    assert.ok(state.journal.gmFolders.includes('Reglas/Pelea/Flanqueo'));
    assert.equal(state.journal.gmFolders.includes('Reglas/Combate'), false);
    assert.equal(n1.folder, 'Reglas/Pelea/Flanqueo');
    assert.equal(n2.folder, 'Reglas/Pelea');

    // Deleting Reglas/Pelea promotes notes to Reglas
    Service.deleteJournalFolder('Reglas/Pelea');
    assert.equal(state.journal.gmFolders.includes('Reglas/Pelea'), false);
    assert.equal(state.journal.gmFolders.includes('Reglas/Pelea/Flanqueo'), false);
    assert.equal(n1.folder, 'Reglas');
    assert.equal(n2.folder, 'Reglas');

    // Deleting root Reglas promotes notes to ''
    Service.deleteJournalFolder('Reglas');
    assert.equal(n1.folder, '');
    assert.equal(n2.folder, '');
  } finally {
    RealtimeBridge.send = origSend;
  }
});

test('4. JournalViewMethods renders collapsible folder tree accordion, menu, and auto-expands on search', () => {
  const origSend = RealtimeBridge.send;
  RealtimeBridge.send = () => {};
  try {
    const state = resetGmState();
    Service.createJournalFolder('Manual/Clases');
    Service.createJournalNote({ title: 'Guerrero', folder: 'Manual/Clases' });
    Service.createJournalNote({ title: 'Paladín', folder: 'Manual/Clases/Avanzadas' });
    Service.createJournalNote({ title: 'Taberna', folder: 'Aventura' });

    const ctx = {
      ...JournalViewMethods,
      escapeHtml: (s) => String(s ?? ''),
      journalFilterFolder: '',
      journalExpandedFolders: new Set(['Manual']),
      journalSearchQuery: '',
      journalImagePickerOpen: false,
      journalDraftNote: null,
      _draftBlockSeq: 1,
      els: {}
    };

    const html = ctx.buildJournalInnerHtml(state);
    assert.ok(html.includes('data-journal-toggle-folder="Manual"'));
    assert.ok(html.includes('data-journal-folder-menu="Manual"'));
    assert.ok(html.includes('data-journal-toggle-folder="Manual/Clases"'));
    // Manual/Clases is collapsed so Guerrero is hidden until expanded or searched
    assert.equal(html.includes('Guerrero'), false);
    assert.equal(html.includes('Taberna'), false);

    // Search auto-expands matching folder branches
    ctx.journalSearchQuery = 'paladín';
    const searchHtml = ctx.buildJournalInnerHtml(state);
    assert.ok(searchHtml.includes('Paladín'));
    assert.equal(searchHtml.includes('Taberna'), false);
  } finally {
    RealtimeBridge.send = origSend;
  }
});

test('5. buildSystemPackage and parseSystemPackage support portable journal with anti-spoiler reset and prefix filter', () => {
  const origSend = RealtimeBridge.send;
  RealtimeBridge.send = () => {};
  try {
    const state = resetGmState();
    Service.createJournalFolder('Manual/Clases');
    Service.createJournalFolder('Campaña');

    const n1 = Service.createJournalNote({
      title: 'Guerrero',
      folder: 'Manual/Clases',
      imageUrl: 'data:image/webp;base64,WARRIOR_IMG',
      blocks: [
        { type: 'callout', heading: 'Resumen', body: 'Combatiente marcial.', visibility: 'all' },
        { type: 'table', heading: 'Progresión', columns: ['Nivel', 'Ataque'], rows: [['1', '+1']], visibility: 'all' },
        { type: 'actions', heading: 'Tiradas', items: [{ id: 'r1', kind: 'roll', label: 'Tajo', formula: '1d20+4' }], visibility: 'all' }
      ]
    });
    n1.revealedTo = { all: true, seatKeys: ['inv-1'] };

    Service.createJournalNote({
      title: 'Sesión 1',
      folder: 'Campaña',
      imageUrl: 'data:image/webp;base64,SESSION_IMG',
      blocks: [{ type: 'text', heading: 'Intro', body: 'Inicio', visibility: 'private' }]
    });

    const pkg = buildSystemPackage(state, {
      name: 'Manual Básico',
      packageType: 'pack',
      includeCompendium: false,
      includeJournal: true,
      journalFolderPrefix: 'Manual'
    });

    assert.ok(pkg.journal, 'Package must include journal when includeJournal=true');
    assert.equal(pkg.journal.notes.length, 1);
    assert.equal(pkg.journal.notes[0].title, 'Guerrero');
    assert.deepEqual(pkg.journal.notes[0].revealedTo, { all: false, seatKeys: [] });
    assert.equal(pkg.journal.notes[0].blocks[0].visibility, 'private');
    assert.equal(pkg.journal.notes[0].blocks[1].type, 'table');
    assert.equal(pkg.journal.notes[0].blocks[2].type, 'actions');
    assert.ok(pkg.journal.folders.includes('Manual/Clases'));
    assert.equal(pkg.journal.folders.includes('Campaña'), false);
    assert.equal(Object.keys(pkg.journal.mediaAssets).length, 1);
    assert.ok(pkg.journal.mediaAssets[n1.mediaId]);

    const parsed = parseSystemPackage(JSON.stringify(pkg));
    assert.equal(parsed.ok, true, parsed.error || 'parseSystemPackage should accept journal-only packs');
    assert.equal(parsed.pkg.journal.notes.length, 1);
    assert.deepEqual(parsed.pkg.journal.notes[0].revealedTo, { all: false, seatKeys: [] });
  } finally {
    RealtimeBridge.send = origSend;
  }
});

test('6. Service.importSystemPackage merges portable journal cleanly, resets visibility, and upserts by id', () => {
  const origSend = RealtimeBridge.send;
  RealtimeBridge.send = () => {};
  try {
    const srcState = resetGmState();
    const note = Service.createJournalNote({
      title: 'Hechizos',
      folder: 'Manual/Magia',
      imageUrl: 'data:image/webp;base64,SPELL_IMG',
      blocks: [
        { type: 'table', heading: 'Lista', columns: ['Nivel', 'Nombre'], rows: [['1', 'Luz']], visibility: 'all' }
      ]
    });
    note.revealedTo = { all: true, seatKeys: [] };

    const pkg = Service.exportSystemPackage({
      name: 'Grimorio',
      packageType: 'pack',
      includeCompendium: false,
      includeJournal: true
    });

    // Reset to clean campaign state and import
    const targetState = resetGmState();
    const res1 = Service.importSystemPackage(pkg);
    assert.equal(res1.ok, true);
    assert.equal(res1.importedJournalNotes, 1);
    assert.ok(targetState.journal.gmFolders.includes('Manual/Magia'));
    assert.equal(targetState.journal.gmNotes.length, 1);
    assert.equal(targetState.journal.gmNotes[0].blocks[0].type, 'table');
    assert.equal(targetState.journal.gmNotes[0].blocks[0].visibility, 'private');
    assert.deepEqual(targetState.journal.gmNotes[0].revealedTo, { all: false, seatKeys: [] });
    assert.ok(targetState.mediaAssets[note.mediaId]);

    // Re-importing same package upserts without duplicating
    const res2 = Service.importSystemPackage(pkg);
    assert.equal(res2.ok, true);
    assert.equal(targetState.journal.gmNotes.length, 1);
  } finally {
    RealtimeBridge.send = origSend;
  }
});

test('7. JournalViewMethods renders GM-only Exportar/Importar Diario controls', () => {
  const state = resetGmState();
  const ctx = {
    ...JournalViewMethods,
    escapeHtml: (s) => String(s ?? ''),
    journalFilterFolder: '',
    journalSearchQuery: '',
    journalImagePickerOpen: false,
    journalDraftNote: null,
    _draftBlockSeq: 1,
    els: {}
  };

  const gmHtml = ctx.buildJournalInnerHtml(state);
  assert.ok(gmHtml.includes('data-journal-export-pack="1"'));
  assert.ok(gmHtml.includes('data-journal-import-pack="1"'));

  state.role = 'player';
  state.isHostGm = false;
  const playerHtml = ctx.buildJournalInnerHtml(state);
  assert.equal(playerHtml.includes('data-journal-export-pack="1"'), false);
  assert.equal(playerHtml.includes('data-journal-import-pack="1"'), false);
});

test('8. Revision fixes: safe media URLs/keys in parseSystemPackage, parent folder retention on delete, and empty-parent hint', () => {
  const origSend = RealtimeBridge.send;
  RealtimeBridge.send = () => {};
  try {
    // 1. parseSystemPackage strips unsafe media URLs and prototype-polluting keys
    const rawPkg = JSON.stringify({
      format: 'rattle-system',
      schemaVersion: 1,
      packageType: 'pack',
      id: 'pack-sec',
      name: 'Seguridad',
      journal: {
        folders: ['Manual'],
        notes: [
          { id: 'n-bad', title: 'Xss', folder: 'Manual', imageUrl: 'javascript:alert(1)', blocks: [] },
          { id: 'n-ok', title: 'Ok', folder: 'Manual', imageUrl: 'https://example.com/img.png', blocks: [] }
        ],
        mediaAssets: {
          '__proto__': { url: 'https://example.com/evil.png' },
          'constructor': { url: 'https://example.com/evil2.png' },
          'bad-svg': { url: 'data:image/svg+xml;base64,PHN2Zz4=' },
          'bad-js': { url: 'javascript:alert(2)' },
          'good-webp': { url: 'data:image/webp;base64,OK123' }
        }
      }
    });
    const parsed = parseSystemPackage(rawPkg);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.pkg.journal.notes[0].imageUrl, '');
    assert.equal(parsed.pkg.journal.notes[1].imageUrl, 'https://example.com/img.png');
    assert.equal(Object.hasOwn(parsed.pkg.journal.mediaAssets, '__proto__'), false);
    assert.equal(Object.hasOwn(parsed.pkg.journal.mediaAssets, 'constructor'), false);
    assert.equal('bad-svg' in parsed.pkg.journal.mediaAssets, false);
    assert.equal('bad-js' in parsed.pkg.journal.mediaAssets, false);
    assert.equal(parsed.pkg.journal.mediaAssets['good-webp']?.url, 'data:image/webp;base64,OK123');

    // 2. Deleting empty nested subfolder retains parent in gmFolders
    const state = resetGmState();
    Service.createJournalFolder('Manual/Clases');
    assert.equal(state.journal.gmFolders.includes('Manual'), false);
    Service.deleteJournalFolder('Manual/Clases');
    assert.ok(state.journal.gmFolders.includes('Manual'));

    // 3. Parent folder with child subfolders and 0 direct notes renders child folder inside expanded parent
    Service.createJournalFolder('Manual/Hechizos');
    Service.createJournalNote({ title: 'Luz', folder: 'Manual/Hechizos' });
    const ctx = {
      ...JournalViewMethods,
      escapeHtml: (s) => String(s ?? ''),
      journalFilterFolder: '',
      journalExpandedFolders: new Set(['Manual']),
      journalSearchQuery: '',
      journalImagePickerOpen: false,
      journalDraftNote: null,
      _draftBlockSeq: 1,
      els: {}
    };
    const html = ctx.buildJournalInnerHtml(state);
    assert.ok(html.includes('data-journal-toggle-folder="Manual/Hechizos"'));
  } finally {
    RealtimeBridge.send = origSend;
  }
});

test('9. Drag-to-folder parity: moveJournalNoteToFolder (GM, Player, Revealed) and draggable/drop-target markup', () => {
  const origSend = RealtimeBridge.send;
  const origSendToSeat = RealtimeBridge.sendToSeat;
  RealtimeBridge.send = () => {};
  RealtimeBridge.sendToSeat = () => {};

  try {
    const state = resetGmState();
    const gmNote = Service.createJournalNote({ title: 'Nota Suelta', folder: '' });

    assert.equal(Service.moveJournalNoteToFolder(gmNote.id, ' Manual / Clases '), true);
    assert.equal(gmNote.folder, 'Manual/Clases');
    assert.ok(state.journal.gmFolders.includes('Manual/Clases'));
    // Moving to same folder returns false
    assert.equal(Service.moveJournalNoteToFolder(gmNote.id, 'Manual/Clases'), false);
    // Moving back to root
    assert.equal(Service.moveJournalNoteToFolder(gmNote.id, ''), true);
    assert.equal(gmNote.folder, '');

    // Player own note and revealed note
    state.role = 'player';
    state.isHostGm = false;
    state.activeInviteId = 'inv-1';
    const seatKey = Service.getSelfSeatKey();
    const pNote = Service.createJournalNote({ title: 'Mi Apunte', folder: '' });
    assert.equal(Service.moveJournalNoteToFolder(pNote.id, 'Mis Pistas', 'player'), true);
    assert.equal(pNote.folder, 'Mis Pistas');

    state.journal.receivedReveals = [
      { id: 'rev-1', title: 'Pista del DJ', gmFolder: 'General', blocks: [{ id: 'b1', type: 'text', body: 'Hola' }] }
    ];
    assert.equal(Service.moveJournalNoteToFolder('rev-1', 'General', 'revealed'), false);
    assert.equal(Service.moveJournalNoteToFolder('rev-1', 'Del DJ/Importante', 'revealed'), true);
    assert.equal(state.journal.playerJournals[seatKey].revealedAnnotations['rev-1'].folder, 'Del DJ/Importante');
    assert.ok(state.journal.playerJournals[seatKey].folders.includes('Del DJ/Importante'));

    // UI markup: player cards are draggable for folders but do NOT have data-drag-spec="journal:..."
    const playerCtx = {
      ...JournalViewMethods,
      escapeHtml: (s) => String(s ?? ''),
      journalFilterFolder: '',
      journalExpandedFolders: new Set(['Mis Pistas']),
      journalSearchQuery: '',
      journalImagePickerOpen: false,
      journalDraftNote: null,
      _draftBlockSeq: 1,
      els: {}
    };
    const pHtml = playerCtx.buildJournalInnerHtml(state);
    assert.ok(pHtml.includes('data-journal-tree-list="1"'));
    assert.ok(pHtml.includes('data-journal-folder-group="Mis Pistas"'));
    assert.ok(pHtml.includes(`data-journal-drag-id="${pNote.id}"`));
    assert.equal(pHtml.includes('data-drag-spec="journal:'), false);

    // GM cards have both folder drag attrs and canvas pin drag-spec
    state.role = 'gm';
    state.isHostGm = true;
    const gmCtx = { ...playerCtx, journalExpandedFolders: new Set() };
    const gmHtml = gmCtx.buildJournalInnerHtml(state);
    assert.ok(gmHtml.includes(`data-journal-drag-id="${gmNote.id}"`));
    assert.ok(gmHtml.includes(`data-drag-spec="journal:${gmNote.id}"`));
  } finally {
    RealtimeBridge.send = origSend;
    RealtimeBridge.sendToSeat = origSendToSeat;
  }
});
