import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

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

const { createInitialState } = await import('../js/core/model.js?v=20261223a3');
const { Service } = await import('../js/core/service.js?v=20261223a3');
const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261223a3');
const { resolveTokenDoubleClickAction } = await import('../js/utils/worldRedaction.js?v=20261223a3');

test('S4: saveCustomActor and spawnActorFromTemplate preserve publicDescription and dual-layer token notes enforce permissions', async () => {
  const origSend = RealtimeBridge.send;
  RealtimeBridge.send = () => {};

  try {
    Service.listeners = [];
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.state.isHostGm = true;
    Service.state.tokens = [
      { id: 'tok-1', name: 'Kaelen', isAlly: true, x: 440, y: 440, hp: 24, maxHp: 24, ac: 16, size: 1 }
    ];
    Service.state.playerInvites = [{ id: 'inv-1', label: 'P1', tokenIds: ['tok-1'] }];

    const savedTpl = Service.saveCustomActor({
      name: 'Capitán de la Guardia',
      role: 'Guardia Real',
      isAlly: false,
      imageUrl: 'data:image/webp;base64,GUARD_CAPTAIN',
      publicDescription: 'Armadura bruñida con el emblema del león dorado.',
      hp: 32,
      ac: 18
    });
    assert.equal(savedTpl.publicDescription, 'Armadura bruñida con el emblema del león dorado.');
    assert.ok(savedTpl.mediaId);

    Service.state.sheetOpen = false;
    Service.state.gmScreenOpen = true;
    const spawned = await Service.spawnActorFromTemplate(savedTpl, 500, 500);
    assert.equal(Service.state.selectedTokenId, spawned.id);
    assert.deepEqual(Service.state.selectedTokenIds, [spawned.id]);
    assert.equal(Service.state.sheetOpen, false, 'Spawning a token must not auto-open character sheet');
    assert.equal(Service.state.gmScreenOpen, true, 'Spawning a token must not close an open GM screen');
    assert.equal(spawned.publicDescription, 'Armadura bruñida con el emblema del león dorado.');
    assert.equal(spawned.privateNotes, '');

    // GM can edit both publicDescription and privateNotes on any token
    Service.updateTokenPublicDescription(spawned.id, 'Capa roja manchada de barro.');
    Service.updateTokenPrivateNotes(spawned.id, 'Sobornado por la cofradía.');
    assert.equal(spawned.publicDescription, 'Capa roja manchada de barro.');
    assert.equal(spawned.privateNotes, 'Sobornado por la cofradía.');

    // Switch to player inv-1 (owns tok-1, does not own spawned)
    Service.state.role = 'player';
    Service.state.isHostGm = false;
    Service.state.activeInviteId = 'inv-1';

    assert.equal(Service.updateTokenPublicDescription(spawned.id, 'Hack'), null);
    assert.equal(Service.updateTokenPrivateNotes(spawned.id, 'Hack'), null);
    assert.equal(spawned.publicDescription, 'Capa roja manchada de barro.');

    assert.ok(Service.updateTokenPublicDescription('tok-1', 'Guerrero de ojos grises.'));
    assert.ok(Service.updateTokenPrivateNotes('tok-1', 'Busco a mi hermano.'));
    assert.equal(Service.state.tokens[0].publicDescription, 'Guerrero de ojos grises.');
    assert.equal(Service.state.tokens[0].privateNotes, 'Busco a mi hermano.');
  } finally {
    RealtimeBridge.send = origSend;
  }
});

test('S4: double-click routing opens full sheet for GM/owner, Inspection Card for non-owners, and blocks hidden tokens', () => {
  const origSend = RealtimeBridge.send;
  RealtimeBridge.send = () => {};

  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.state.isHostGm = true;
    Service.state.tokens = [
      { id: 'tok-1', name: 'Kaelen', isAlly: true, x: 440, y: 440, hp: 24, maxHp: 24, ac: 16, size: 1 },
      { id: 'tok-2', name: 'Lyra', isAlly: true, x: 360, y: 600, hp: 14, maxHp: 14, ac: 12, size: 1 },
      { id: 'tok-4', name: 'Acechador Trasgo', isAlly: false, x: 1080, y: 480, hp: 10, maxHp: 10, ac: 13, size: 1 }
    ];
    Service.state.playerInvites = [{ id: 'inv-1', label: 'P1', tokenIds: ['tok-1'] }];

    const hero = Service.state.tokens.find((t) => t.id === 'tok-1');
    const ally2 = Service.state.tokens.find((t) => t.id === 'tok-2');
    const enemy = Service.state.tokens.find((t) => t.id === 'tok-4');

    // GM opens full sheet on all tokens
    assert.equal(resolveTokenDoubleClickAction(Service.state, hero, Service.canControlToken(hero)), 'sheet');
    assert.equal(resolveTokenDoubleClickAction(Service.state, enemy, Service.canControlToken(enemy)), 'sheet');

    // Player inv-1
    Service.state.role = 'player';
    Service.state.isHostGm = false;
    Service.state.activeInviteId = 'inv-1';

    assert.equal(resolveTokenDoubleClickAction(Service.state, hero, Service.canControlToken(hero)), 'sheet');
    assert.equal(resolveTokenDoubleClickAction(Service.state, ally2, Service.canControlToken(ally2)), 'inspect');
    assert.equal(resolveTokenDoubleClickAction(Service.state, enemy, Service.canControlToken(enemy)), 'inspect');

    assert.equal(Service.openTokenInspection(enemy.id), true);
    assert.equal(Service.state.inspectTokenId, enemy.id);

    enemy.hidden = true;
    assert.equal(resolveTokenDoubleClickAction(Service.state, enemy, Service.canControlToken(enemy)), 'none');
    assert.equal(Service.openTokenInspection(enemy.id), false);

    Service.closeTokenInspection();
    assert.equal(Service.state.inspectTokenId, null);
  } finally {
    RealtimeBridge.send = origSend;
  }
});

test('S4: app.html includes public/private description fields and clean Inspection Card modal with Guardar en Diario', () => {
  const htmlPath = path.resolve(import.meta.dirname, '..', 'app.html');
  const html = fs.readFileSync(htmlPath, 'utf8');

  assert.ok(html.includes('id="inpSheetPublicDesc"'), 'Character sheet must include #inpSheetPublicDesc');
  assert.ok(html.includes('id="inpSheetPrivateNotes"'), 'Character sheet must include #inpSheetPrivateNotes');
  assert.ok(html.includes('id="inpCustomTokenPublicDesc"'), 'Compendium actor creator must include #inpCustomTokenPublicDesc');

  const inspectMatch = html.match(/id="tokenInspectModal"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/);
  assert.ok(inspectMatch, 'app.html must include #tokenInspectModal');
  assert.ok(html.includes('id="inspectTokenMedia"'));
  assert.ok(html.includes('id="inspectTokenName"'));
  assert.ok(html.includes('id="inspectTokenDesc"'));
  assert.ok(html.includes('id="btnInspectSaveToJournal"'));
  assert.ok(html.includes('Guardar en Diario'));
});

test('S5: compendium and GM screen actor thumbnails disable native image drag and board drop prioritizes dragSpec over files', () => {
  const compSrc = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'js/ui/compendiumView.js'), 'utf8');
  const gmSrc = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'js/ui/gmScreenView.js'), 'utf8');
  const boardSrc = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'js/ui/boardInputView.js'), 'utf8');

  assert.ok(
    compSrc.includes('draggable="false"') && compSrc.includes('pointer-events-none'),
    'compendiumView actor thumbnail img must disable native image dragging'
  );
  assert.ok(
    gmSrc.includes('draggable="false"') && gmSrc.includes('pointer-events-none'),
    'gmScreenView actor thumbnail img must disable native image dragging'
  );

  const dropHandlerIdx = boardSrc.indexOf("window.addEventListener('drop'");
  const dragSpecIdx = boardSrc.indexOf("dragSpec.startsWith('actor:')", dropHandlerIdx);
  const imageFileIdx = boardSrc.indexOf("file.type.startsWith('image/')", dropHandlerIdx);
  assert.ok(
    dragSpecIdx > dropHandlerIdx && imageFileIdx > dragSpecIdx,
    'boardView drop handler must evaluate compendium dragSpec before falling back to external image file drop'
  );
  assert.ok(
    boardSrc.includes('this._isInternalDrag = true') && boardSrc.includes('if (this._isInternalDrag)'),
    'boardView must track internal dragstart and suppress dropModuleOverlay during internal compendium drags'
  );
});

test('S6: Sheet hides inline Tipo de ficha picker, moves notes to read-first lateral panel + centered edit modal', () => {
  const html = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'app.html'), 'utf8');
  const sheetSrc = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'js/ui/sheetView.js'), 'utf8');

  assert.equal(html.includes('id="sheetIdentityNotesCard"'), false, 'Bottom sheetIdentityNotesCard must be removed');
  assert.ok(html.includes('id="btnToggleSheetNotes"'), 'Header must include #btnToggleSheetNotes');
  assert.ok(html.includes('id="btnCloseSheet"'), 'Header must include #btnCloseSheet');
  assert.ok(html.includes('id="sheetNotesReadPanel"'), 'Sheet must include #sheetNotesReadPanel');
  assert.ok(html.includes('id="btnBackToSheet"'), 'Read panel must include #btnBackToSheet');
  assert.ok(html.includes('id="btnEditSheetNotes"'), 'Read panel must include #btnEditSheetNotes');
  assert.match(
    html,
    /id="sheetNotesReadPanel"[^>]*flex-1 min-h-0 overflow-y-auto[\s\S]*?id="btnBackToSheet"/,
    '#sheetNotesReadPanel must fill drawer height (flex-1 min-h-0 overflow-y-auto) and contain #btnBackToSheet'
  );
  assert.match(
    html,
    /id="sheetMainBody"[\s\S]*?id="sheetHpDefRow"[\s\S]*?id="sheetContentBox"/,
    '#sheetMainBody must wrap #sheetHpDefRow through #sheetContentBox'
  );
  assert.match(
    html,
    /id="sheetNotesModal"[^>]*\bp-4\b[^>]*>[\s\S]*?--modal-max-w:\s*520px;[\s\S]*?id="inpSheetPublicDesc"[\s\S]*?id="inpSheetPrivateNotes"/,
    '#sheetNotesModal must use p-4 backdrop, --modal-max-w: 520px, and host #inpSheetPublicDesc + #inpSheetPrivateNotes'
  );
  assert.equal(sheetSrc.includes('data-sheet-type-select'), false, 'sheetView.js must not render inline data-sheet-type-select');
  assert.match(sheetSrc, /sheetMainBody\?\.classList\.toggle\('hidden',\s*notesOpen\)/, 'sheetView.js must hide sheetMainBody when notesOpen');
});

test('S6 behavioral: SheetViewMethods toggles read-first notes, resets on token switch, and cancels draft without mutating state', async () => {
  const prevDoc = globalThis.document;
  globalThis.document = prevDoc || { activeElement: null };
  try {
  const { SheetViewMethods } = await import('../js/ui/sheetView.js?v=20261223a3');
  const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
      add: (...c) => c.forEach((x) => set.add(x)),
      remove: (...c) => c.forEach((x) => set.delete(x)),
      toggle: (x, force) => {
        const next = typeof force === 'boolean' ? force : !set.has(x);
        if (next) set.add(x);
        else set.delete(x);
        return next;
      },
      contains: (x) => set.has(x)
    };
  };
  const makeEl = (initialClasses = []) => ({
    classList: makeClassList(initialClasses),
    style: {},
    value: '',
    textContent: '',
    innerHTML: '',
    focusCalled: false,
    focus() {
      this.focusCalled = true;
    },
    addEventListener() {},
    querySelectorAll() {
      return [];
    }
  });

  const tokA = { id: 'tok-a', name: 'Aragorn', hp: 16, maxHp: 16, ac: 13, publicDescription: 'Ranger', privateNotes: 'Heir', isAlly: true };
  const tokB = { id: 'tok-b', name: 'Legolas', hp: 14, maxHp: 14, ac: 14, publicDescription: '', privateNotes: '', isAlly: true };
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.tokens = [tokA, tokB];
  Service.state.selectedTokenId = tokA.id;

  const ctx = {
    ...SheetViewMethods,
    escapeHtml: (s) => String(s ?? ''),
    renderSheetResources() {},
    renderSheetStatusBadges() {},
    renderStatCardsInto() {},
    renderSheetBlocksInto() {},
    renderFixedRollButtons() {},
    renderSheetSkills() {},
    renderSheetTraits() {},
    renderSheetInventory() {},
    els: {
      characterSheetDrawer: makeEl(),
      sheetPortraitBox: makeEl(),
      inpSheetName: makeEl(),
      inpSheetRole: makeEl(),
      lblSheetHpCur: makeEl(),
      inpSheetMaxHp: makeEl(),
      barSheetHpFill: makeEl(),
      inpSheetAc: makeEl(),
      inpSheetLevel: makeEl(),
      lblSheetPb: makeEl(),
      inpSheetSpeed: makeEl(),
      sheetMainBody: makeEl(),
      sheetNotesReadPanel: makeEl(['hidden']),
      btnToggleSheetNotes: makeEl(),
      sheetNotesDot: makeEl(['hidden']),
      btnEditSheetNotes: makeEl(),
      lblSheetPublicDesc: makeEl(),
      lblSheetPrivateNotes: makeEl(),
      sheetNotesModal: makeEl(),
      lblSheetNotesModalTitle: makeEl(),
      inpSheetPublicDesc: makeEl(),
      inpSheetPrivateNotes: makeEl(),
      sheetStatsGrid: makeEl(),
      sheetHeaderFixedRow: makeEl()
    }
  };

  ctx.renderCharacterSheet(Service.state);
  assert.equal(ctx.els.sheetMainBody.classList.contains('hidden'), false);
  assert.equal(ctx.els.sheetNotesReadPanel.classList.contains('hidden'), true);
  assert.equal(ctx.els.sheetNotesDot.classList.contains('hidden'), false);

  ctx.sheetNotesOpen = true;
  ctx.renderCharacterSheet(Service.state);
  assert.equal(ctx.els.sheetMainBody.classList.contains('hidden'), true);
  assert.equal(ctx.els.sheetNotesReadPanel.classList.contains('hidden'), false);
  assert.equal(ctx.els.lblSheetPublicDesc.textContent, 'Ranger');
  assert.equal(ctx.els.lblSheetPrivateNotes.textContent, 'Heir');

  ctx.openSheetNotesEditor();
  assert.equal(ctx.els.sheetNotesModal.classList.contains('is-open'), true);
  assert.equal(ctx.els.inpSheetPublicDesc.value, 'Ranger');
  ctx.els.inpSheetPublicDesc.value = 'Unsaved edit';
  ctx.closeSheetNotesEditor();
  assert.equal(ctx.els.sheetNotesModal.classList.contains('is-open'), false);
  assert.equal(tokA.publicDescription, 'Ranger');

  Service.state.selectedTokenId = tokB.id;
  ctx.renderCharacterSheet(Service.state);
  assert.equal(ctx.sheetNotesOpen, false);
  assert.equal(ctx.els.sheetMainBody.classList.contains('hidden'), false);
  assert.equal(ctx.els.sheetNotesReadPanel.classList.contains('hidden'), true);
  assert.equal(ctx.els.lblSheetPublicDesc.textContent, 'Sin descripción pública.');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

