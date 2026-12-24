import test from 'node:test';
import assert from 'node:assert/strict';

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

const { Selector } = await import('../js/core/selector.js?v=20261224c1');
const { Service } = await import('../js/core/service.js?v=20261224c1');
const {
  buildZoneRows,
  materializeZoneRows,
  moveZoneRowOrder,
  setZoneRowLayout,
  updateZoneRowMeta
} = await import('../js/utils/sheetLayoutModel.js?v=20261224c1');

test('normalizeSheetBlock normalizes container blocks with collapsible=true, compact=false, placeholder="" and 1/1 size', () => {
  const norm = Selector.normalizeSheetBlock({
    id: 'blk_spells',
    kind: 'container',
    key: 'spells',
    label: 'Conjuros',
    tabId: 'magic'
  });

  assert.equal(norm.kind, 'container');
  assert.equal(norm.collapsible, true);
  assert.equal(norm.compact, false);
  assert.equal(norm.placeholder, '');
  assert.equal(Selector.resolveBlockSize(norm), '1/1');
  assert.equal(Selector.resolveBlockGridSpan(norm), 12);

  const custom = Selector.normalizeSheetBlock({
    id: 'blk_pack',
    kind: 'container',
    key: 'pack',
    label: 'Mochila',
    collapsible: false,
    compact: true,
    placeholder: 'Arrastra equipo aquí'
  });
  assert.equal(custom.collapsible, false);
  assert.equal(custom.compact, true);
  assert.equal(custom.placeholder, 'Arrastra equipo aquí');
});

test('getSystemItemTabs merges legacy mode=items tabs and container blocks without duplicates', () => {
  const state = {
    systemConfig: {
      sheetTabs: [
        { id: 'attrs', label: 'Atributos', mode: 'fixed' },
        { id: 'equipment', label: 'Equipo', mode: 'items' },
        { id: 'magic', label: 'Magia', mode: 'fixed' }
      ],
      sheetBlocks: [
        { id: 'blk_str', kind: 'number', key: 'str', label: 'Fuerza', tabId: 'attrs' },
        { id: 'blk_spells', kind: 'container', key: 'spells', label: 'Conjuros', tabId: 'magic' },
        { id: 'equipment', kind: 'container', key: 'equipment', label: 'Equipo Duplicado', tabId: 'attrs' }
      ]
    }
  };

  const tabs = Selector.getSystemItemTabs(state);
  assert.equal(tabs.length, 2);
  assert.deepEqual(tabs[0], { id: 'equipment', label: 'Equipo', mode: 'items' });
  assert.deepEqual(tabs[1], {
    id: 'blk_spells',
    label: 'Conjuros',
    mode: 'container',
    tabId: 'magic',
    blockId: 'blk_spells'
  });
});

test('resolveItemTabId resolves container block ids, legacy item tabs, and legacy aliases', () => {
  const state = {
    systemConfig: {
      sheetTabs: [
        { id: 'attrs', label: 'Atributos', mode: 'fixed' },
        { id: 'ability', label: 'Capacidades', mode: 'items' },
        { id: 'magic', label: 'Magia', mode: 'fixed' }
      ],
      sheetBlocks: [
        { id: 'blk_spells', kind: 'container', key: 'spells', label: 'Conjuros', tabId: 'magic' }
      ]
    }
  };

  assert.equal(Selector.resolveItemTabId(state, 'blk_spells'), 'blk_spells');
  assert.equal(Selector.resolveItemTabId(state, 'ability'), 'ability');
  assert.equal(Selector.resolveItemTabId(state, 'spell'), 'ability');
  assert.equal(Selector.resolveItemTabId(state, 'unknown_kind'), 'ability');

  const containerOnlyState = {
    systemConfig: {
      sheetTabs: [{ id: 'magic', label: 'Magia', mode: 'fixed' }],
      sheetBlocks: [
        { id: 'blk_spells', kind: 'container', key: 'spells', label: 'Conjuros', tabId: 'magic' }
      ]
    }
  };
  assert.equal(Selector.resolveItemTabId(containerOnlyState, 'spell'), 'blk_spells');
});

test('sheetLayoutModel preserves row title and collapsible across build, materialize, layout, reorder, and updateZoneRowMeta', () => {
  const blocks = [{ id: 'b1', tabId: 'attrs', bandId: 'r1', bandLayout: '50-50', bandCol: 0 }];
  const rows = [
    { id: 'r1', tabId: 'attrs', layout: '50-50', title: 'Habilidades', collapsible: true },
    { id: 'r2', tabId: 'attrs', layout: '100', title: 'Notas' }
  ];

  const built = buildZoneRows(blocks, rows);
  assert.equal(built[0].title, 'Habilidades');
  assert.equal(built[0].collapsible, true);
  assert.equal(built[1].title, 'Notas');
  assert.equal(built[1].collapsible, false);

  const mat = materializeZoneRows(blocks, rows, 'attrs');
  assert.equal(mat.sheetRows[0].title, 'Habilidades');
  assert.equal(mat.sheetRows[0].collapsible, true);

  const relayout = setZoneRowLayout(mat.sheetBlocks, mat.sheetRows, 'attrs', 'r1', '33-67');
  assert.equal(relayout.sheetRows[0].title, 'Habilidades');
  assert.equal(relayout.sheetRows[0].collapsible, true);

  const moved = moveZoneRowOrder(relayout.sheetBlocks, relayout.sheetRows, 'attrs', 'r1', 1);
  assert.equal(moved.sheetRows[1].id, 'r1');
  assert.equal(moved.sheetRows[1].title, 'Habilidades');
  assert.equal(moved.sheetRows[1].collapsible, true);

  const updated = updateZoneRowMeta(moved.sheetBlocks, moved.sheetRows, 'attrs', 'r1', {
    title: '  Combate  ',
    collapsible: false
  });
  const r1 = updated.sheetRows.find((r) => r.id === 'r1');
  assert.equal(r1.title, 'Combate');
  assert.equal('collapsible' in r1, false);

  const cleared = updateZoneRowMeta(updated.sheetBlocks, updated.sheetRows, 'attrs', 'r1', {
    title: '   ',
    collapsible: true
  });
  const r1Cleared = cleared.sheetRows.find((r) => r.id === 'r1');
  assert.equal('title' in r1Cleared, false);
  assert.equal(r1Cleared.collapsible, true);
});

test('SystemService creates/updates container blocks without mutating id/key on rename and persists row meta', () => {
  Service.applySystemPreset('free');
  Service.ensureGenericBlocksInitialized(true);
  Service.addSystemCustomTab('Magia', 'fixed');
  const magicTab = Selector.getSystemSheetTabs(Service.state).find((t) => t.label === 'Magia');
  assert.ok(magicTab);

  const created = Service.addSystemBlock('container', { label: 'Conjuros', tabId: magicTab.id });
  assert.ok(created);
  assert.equal(created.kind, 'container');
  assert.equal(created.size, '1/1');
  assert.equal(created.collapsible, true);
  assert.equal(created.compact, false);

  const origId = created.id;
  const origKey = created.key;
  const updated = Service.updateSystemBlock(origId, {
    label: 'Hechizos',
    collapsible: false,
    compact: true
  });
  assert.ok(updated);
  assert.equal(updated.id, origId);
  assert.equal(updated.key, origKey);
  assert.equal(updated.label, 'Hechizos');
  assert.equal(updated.collapsible, false);
  assert.equal(updated.compact, true);

  const row = Service.addSystemRow(magicTab.id, '100');
  assert.ok(row);
  const ok = Service.updateSystemRowMeta(magicTab.id, row.id, { title: 'Trucos', collapsible: true });
  assert.equal(ok, true);
  const persistedRows = Selector.getSystemSheetRows(Service.state);
  const persistedRow = persistedRows.find((r) => r.id === row.id);
  assert.equal(persistedRow.title, 'Trucos');
  assert.equal(persistedRow.collapsible, true);
});

test('S2-RED: renderSheetBlocksInto renders container blocks, collapsible rows, compact items, and >=7 item filter', async () => {
  const fs = await import('node:fs');
  const { SheetBlocksViewMethods } = await import('../js/ui/sheetBlocksView.js?v=20261224c1');
  const { SheetInventoryViewMethods } = await import('../js/ui/sheetInventoryView.js?v=20261224c1');

  assert.equal(typeof SheetInventoryViewMethods.renderItemCollectionInto, 'function');

  const boardInputSrc = fs.readFileSync(
    new URL('../js/ui/boardInputView.js', import.meta.url),
    'utf8'
  );
  assert.match(boardInputSrc, /destObj\?\.mode === 'container'/);

  // Minimal mock element to inspect generated HTML
  const makeMockEl = () => ({
    innerHTML: '',
    querySelectorAll() {
      return [];
    },
    querySelector() {
      return null;
    }
  });

  const ctx = {
    ...SheetInventoryViewMethods,
    ...SheetBlocksViewMethods,
    escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    getItemCategory: (kind) => Selector.resolveItemTabId(Service.state, kind),
    getDefaultItemIcon: () => 'shield',
    renderItemIconSvg: () => '<svg></svg>',
    renderItemIconBadge: () => '<span></span>',
    renderCharacterSheet: () => {}
  };

  Service.applySystemPreset('free');
  Service.ensureGenericBlocksInitialized(true);
  const row = Service.addSystemRow('attrs', '100');
  Service.updateSystemRowMeta('attrs', row.id, { title: 'Magia', collapsible: true });
  const container = Service.addSystemBlock('container', { label: 'Conjuros', tabId: 'attrs', compact: true });
  Service.moveSystemBlockToSlot(container.id, 'attrs', row.id, 0);

  const items = Array.from({ length: 7 }, (_, i) => ({
    uid: `u_${i}`,
    key: `spell_${i}`,
    name: `Conjuro ${i + 1}`,
    badge: `Nivel ${i + 1}`,
    kind: container.id,
    active: true
  }));
  const tok = {
    id: 'tok_1',
    name: 'Mago',
    hp: 10,
    maxHp: 10,
    stats: {},
    resources: [],
    texts: {},
    inventory: items
  };

  const blocks = Selector.getSystemSheetBlocks(Service.state).filter((b) => (b.tabId || 'attrs') === 'attrs');
  const rows = Selector.getSystemSheetRows(Service.state);
  const mount = makeMockEl();
  ctx.renderSheetBlocksInto(mount, blocks, tok, Service.state.systemConfig, {
    zoneId: 'attrs',
    sheetRows: rows
  });

  assert.match(mount.innerHTML, new RegExp(`data-item-container-id="${container.id}"`));
  assert.match(mount.innerHTML, new RegExp(`data-container-toggle="${container.id}"`));
  assert.match(mount.innerHTML, new RegExp(`data-container-filter="${container.id}"`));
  assert.match(mount.innerHTML, new RegExp(`data-row-collapse="${row.id}"`));

  // Collapsing the row hides its grid
  ctx.collapsedSheetRows.add(row.id);
  const collapsedMount = makeMockEl();
  ctx.renderSheetBlocksInto(collapsedMount, blocks, tok, Service.state.systemConfig, {
    zoneId: 'attrs',
    sheetRows: rows
  });
  assert.doesNotMatch(collapsedMount.innerHTML, new RegExp(`data-item-container-id="${container.id}"`));
});

test('S3-RED: BlockInspector & SystemBlockBuilder expose container block UI and row title/collapsible controls', async () => {
  const fs = await import('node:fs');
  const { BLOCK_BADGES, BlockInspectorViewMethods } = await import('../js/ui/blockInspectorView.js?v=20261224c1');
  const { SystemBlockBuilderViewMethods } = await import('../js/ui/systemBlockBuilderView.js?v=20261224c1');

  assert.equal(BLOCK_BADGES.container?.name, 'Contenedor');
  assert.match(BLOCK_BADGES.container?.icon || '', /<svg /);

  const ctx = {
    ...BlockInspectorViewMethods,
    ...SystemBlockBuilderViewMethods,
    escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  };

  const containerBlk = { id: 'blk_c1', kind: 'container', key: 'spells', label: 'Conjuros', tabId: 'attrs', collapsible: true };
  const inspHtml = ctx.renderBlockInspector(Service.state, containerBlk, [{ id: 'attrs', label: 'Atributos' }]);
  assert.match(inspHtml, /data-blk-flag="collapsible"/);
  assert.match(inspHtml, /data-blk-edit="placeholder"/);
  assert.doesNotMatch(inspHtml, /data-blk-textmode/);

  const attrsPalette = ctx.renderAddBlockPalette('attrs');
  assert.match(attrsPalette, /data-sys-add-blk="attrs:container"/);

  const headerPalette = ctx.renderAddBlockPalette('header');
  assert.doesNotMatch(headerPalette, /data-sys-add-blk="header:container"/);

  const builderSrc = fs.readFileSync(
    new URL('../js/ui/systemBlockBuilderView.js', import.meta.url),
    'utf8'
  );
  assert.match(builderSrc, /data-sys-row-title/);
  assert.match(builderSrc, /data-sys-row-collapsible/);
  assert.match(builderSrc, /updateSystemRowMeta/);
});

test('Review fixes RED: row_auto_1 meta persistence, sheetTypes container resolution, Enter blur, globalThis.CSS', async () => {
  const fs = await import('node:fs');

  // 1. row_auto_1 on unmaterialized rows persists on first call
  const blocks = [
    { id: 'b1', tabId: 'attrs', kind: 'number', key: 'str', label: 'FUE', size: '1/2' },
    { id: 'b2', tabId: 'attrs', kind: 'number', key: 'dex', label: 'DES', size: '1/2' }
  ];
  const updated = updateZoneRowMeta(blocks, [], 'attrs', 'row_auto_1', {
    title: 'Magia',
    collapsible: true
  });
  assert.equal(updated.sheetRows.length, 1);
  assert.equal(updated.sheetRows[0].title, 'Magia');
  assert.equal(updated.sheetRows[0].collapsible, true);

  // 2. Multi-sheetTypes container resolution forwards tok
  const multiState = {
    systemConfig: {
      sheetTabs: [{ id: 'attrs', label: 'Atributos', mode: 'fixed' }],
      sheetBlocks: [],
      sheetTypes: [
        { id: 'default', label: 'Personaje', sheetTabs: [{ id: 'attrs', label: 'Atributos', mode: 'fixed' }], sheetBlocks: [] },
        {
          id: 'enemy',
          label: 'Enemigo',
          sheetTabs: [{ id: 'actions', label: 'Acciones', mode: 'fixed' }],
          sheetBlocks: [{ id: 'blk_enemy_atk', kind: 'container', key: 'atks', label: 'Ataques', tabId: 'actions' }]
        }
      ]
    }
  };
  const enemyTok = { id: 'e1', sheetTypeId: 'enemy' };
  assert.equal(Selector.resolveItemTabId(multiState, 'blk_enemy_atk', enemyTok), 'blk_enemy_atk');

  const viewSrc = fs.readFileSync(new URL('../js/core/view.js', import.meta.url), 'utf8');
  assert.match(viewSrc, /getItemCategory\(kind,\s*tok\s*=\s*null\)/);
  assert.match(viewSrc, /resolveItemTabId\(Service\.state,\s*kind,\s*tok\)/);

  const sheetBlocksSrc = fs.readFileSync(new URL('../js/ui/sheetBlocksView.js', import.meta.url), 'utf8');
  assert.match(sheetBlocksSrc, /getItemCategory\(it\.kind,\s*tok\)/);
  assert.match(sheetBlocksSrc, /globalThis\.CSS\?\.escape/);

  const sheetInvSrc = fs.readFileSync(new URL('../js/ui/sheetInventoryView.js', import.meta.url), 'utf8');
  assert.match(sheetInvSrc, /getItemCategory\(item\.kind,\s*tok\)/);

  const builderSrc = fs.readFileSync(new URL('../js/ui/systemBlockBuilderView.js', import.meta.url), 'utf8');
  assert.match(builderSrc, /e\.key\s*===\s*'Enter'[\s\S]*inp\.blur\(\)/);
});

test('Auto-routing RED: dropping items on sheet routes by item.kind without overwriting containerId', async () => {
  const fs = await import('node:fs');
  const sheetBlocksSrc = fs.readFileSync(new URL('../js/ui/sheetBlocksView.js', import.meta.url), 'utf8');
  assert.doesNotMatch(sheetBlocksSrc, /equipItemToToken/);

  const boardInputSrc = fs.readFileSync(new URL('../js/ui/boardInputView.js', import.meta.url), 'utf8');
  assert.doesNotMatch(boardInputSrc, /forcedKind/);
  assert.match(boardInputSrc, /characterSheetDrawer/);
  assert.match(boardInputSrc, /collapsedSheetContainers\?\.delete\(destId\)/);
});
