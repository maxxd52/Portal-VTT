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

const { Selector } = await import('../js/core/selector.js?v=20261224b1');
const { Service } = await import('../js/core/service.js?v=20261224b1');
const {
  BAND_LAYOUT_SPANS,
  applyVisualBlockDrop,
  buildSheetLayoutBands,
  cleanupOrphanBands,
  detachBlockFromBand,
  normalizeBandLayout,
  setBandLayout,
  ungroupBand
} = await import('../js/utils/sheetLayoutModel.js?v=20261224b1');

test('resolveBlockSize supports 1/4, 1/3, 1/2, 2/3, 1/1 and legacy span values', () => {
  assert.equal(Selector.resolveBlockSize({ kind: 'number', size: '1/4' }), '1/4');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', size: '1/3' }), '1/3');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', size: '1/2' }), '1/2');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', size: '2/3' }), '2/3');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', size: '1/1' }), '1/1');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', span: 1 }), '1/3');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', span: 2 }), '2/3');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', span: 3 }), '1/1');
  assert.equal(Selector.resolveBlockSize({ kind: 'resource' }), '1/2');
  assert.equal(Selector.resolveBlockSize({ kind: 'text' }), '1/1');
  assert.equal(Selector.resolveBlockSize({ kind: 'number' }), '1/3');
});

test('resolveBlockGridSpan maps block sizes onto a 12-column grid', () => {
  assert.equal(Selector.resolveBlockGridSpan({ kind: 'number', size: '1/4' }), 3);
  assert.equal(Selector.resolveBlockGridSpan({ kind: 'number', size: '1/3' }), 4);
  assert.equal(Selector.resolveBlockGridSpan({ kind: 'number', size: '1/2' }), 6);
  assert.equal(Selector.resolveBlockGridSpan({ kind: 'number', size: '2/3' }), 8);
  assert.equal(Selector.resolveBlockGridSpan({ kind: 'number', size: '1/1' }), 12);
});

test('normalizeSheetBlock preserves compact boolean and defaults to false', () => {
  assert.equal(Selector.normalizeSheetBlock({ kind: 'number', key: 'ac', label: 'CA' }).compact, false);
  assert.equal(Selector.normalizeSheetBlock({ kind: 'number', key: 'ac', label: 'CA', compact: true }).compact, true);
  assert.equal(Selector.normalizeSheetBlock({ kind: 'resource', key: 'hp', label: 'PV', compact: true }).compact, true);
  assert.equal(Selector.normalizeSheetBlock({ kind: 'text', key: 'init', label: 'Ini', compact: true }).compact, true);
  assert.equal(Selector.normalizeSheetBlock({ kind: 'roll', key: 'ts', label: 'TS', compact: true }).compact, true);
});



test('normalizeBandLayout defaults unknown layouts to 50-50', () => {
  assert.equal(normalizeBandLayout('50-50'), '50-50');
  assert.equal(normalizeBandLayout('33-67'), '33-67');
  assert.equal(normalizeBandLayout('67-33'), '67-33');
  assert.equal(normalizeBandLayout('33-33-33'), '33-33-33');
  assert.equal(normalizeBandLayout('unknown'), '50-50');
  assert.equal(normalizeBandLayout(undefined), '50-50');
  assert.deepEqual(BAND_LAYOUT_SPANS['33-67'], [4, 8]);
});

test('buildSheetLayoutBands handles legacy flow-only blocks and mixed flow + column bands', () => {
  const legacy = [
    { id: 'a', kind: 'number', label: 'A' },
    { id: 'b', kind: 'number', label: 'B' }
  ];
  const legacyBands = buildSheetLayoutBands(legacy);
  assert.equal(legacyBands.length, 1);
  assert.equal(legacyBands[0].type, 'flow');
  assert.deepEqual(legacyBands[0].blocks.map((b) => b.id), ['a', 'b']);

  const mixed = [
    { id: 'top', kind: 'number', label: 'Top' },
    { id: 'left1', kind: 'text', label: 'Rasgos', bandId: 'band_1', bandLayout: '33-67', bandCol: 0 },
    { id: 'right1', kind: 'number', label: 'CA', bandId: 'band_1', bandLayout: '33-67', bandCol: 1 },
    { id: 'right2', kind: 'number', label: 'Ini', bandId: 'band_1', bandLayout: '33-67', bandCol: 1 },
    { id: 'bottom', kind: 'resource', label: 'PV' }
  ];
  const mixedBands = buildSheetLayoutBands(mixed);
  assert.equal(mixedBands.length, 3);
  assert.equal(mixedBands[0].type, 'flow');
  assert.deepEqual(mixedBands[0].blocks.map((b) => b.id), ['top']);

  assert.equal(mixedBands[1].type, 'columns');
  assert.equal(mixedBands[1].bandId, 'band_1');
  assert.equal(mixedBands[1].layout, '33-67');
  assert.deepEqual(mixedBands[1].colSpans, [4, 8]);
  assert.deepEqual(mixedBands[1].columns[0].map((b) => b.id), ['left1']);
  assert.deepEqual(mixedBands[1].columns[1].map((b) => b.id), ['right1', 'right2']);

  assert.equal(mixedBands[2].type, 'flow');
  assert.deepEqual(mixedBands[2].blocks.map((b) => b.id), ['bottom']);
});

test('applyVisualBlockDrop creates 50-50 band, stacks inside column, upgrades to 3 cols, and dissolves orphan bands', () => {
  const base = [
    { id: 'b1', kind: 'text', tabId: 'attrs', label: 'Rasgos' },
    { id: 'b2', kind: 'number', tabId: 'attrs', label: 'CA' },
    { id: 'b3', kind: 'number', tabId: 'attrs', label: 'Ini' },
    { id: 'b4', kind: 'number', tabId: 'attrs', label: 'Vel' }
  ];

  // Drop b2 to the right of b1 -> creates 50-50 band
  const step1 = applyVisualBlockDrop(base, {
    sourceId: 'b2',
    targetId: 'b1',
    position: 'right',
    bandIdGenerator: () => 'band_test'
  });
  const s1b1 = step1.find((b) => b.id === 'b1');
  const s1b2 = step1.find((b) => b.id === 'b2');
  assert.equal(s1b1.bandId, 'band_test');
  assert.equal(s1b1.bandLayout, '50-50');
  assert.equal(s1b1.bandCol, 0);
  assert.equal(s1b2.bandId, 'band_test');
  assert.equal(s1b2.bandCol, 1);

  // Drop b3 after b2 -> stacks vertically in column 1 of band_test
  const step2 = applyVisualBlockDrop(step1, {
    sourceId: 'b3',
    targetId: 'b2',
    position: 'after'
  });
  const s2b3 = step2.find((b) => b.id === 'b3');
  assert.equal(s2b3.bandId, 'band_test');
  assert.equal(s2b3.bandCol, 1);

  // Drop b4 to the right of b2 -> upgrades band_test to 33-33-33 and puts b4 in col 2
  const step3 = applyVisualBlockDrop(step2, {
    sourceId: 'b4',
    targetId: 'b2',
    position: 'right'
  });
  assert.equal(step3.find((b) => b.id === 'b1').bandLayout, '33-33-33');
  assert.equal(step3.find((b) => b.id === 'b4').bandCol, 2);

  // Self-drop is a safe no-op
  const noop = applyVisualBlockDrop(step3, { sourceId: 'b1', targetId: 'b1', position: 'left' });
  assert.deepEqual(noop, step3);

  // Moving b2 out of a 2-block band dissolves the orphan band on b1
  const twoOnly = step1;
  const dissolved = applyVisualBlockDrop(twoOnly, {
    sourceId: 'b2',
    targetId: 'b3',
    position: 'after'
  });
  assert.equal(dissolved.find((b) => b.id === 'b1').bandId, undefined);
  assert.equal(dissolved.find((b) => b.id === 'b2').bandId, undefined);
});

test('setBandLayout clamps bandCol when shrinking from 3 columns to 2 columns', () => {
  const blocks = [
    { id: 'a', tabId: 'attrs', bandId: 'b1', bandLayout: '33-33-33', bandCol: 0 },
    { id: 'b', tabId: 'attrs', bandId: 'b1', bandLayout: '33-33-33', bandCol: 1 },
    { id: 'c', tabId: 'attrs', bandId: 'b1', bandLayout: '33-33-33', bandCol: 2 }
  ];
  const updated = setBandLayout(blocks, 'b1', '50-50');
  assert.equal(updated.find((x) => x.id === 'a').bandLayout, '50-50');
  assert.equal(updated.find((x) => x.id === 'c').bandCol, 1);
});

test('ungroupBand and detachBlockFromBand cleanly restore blocks to flow', () => {
  const blocks = [
    { id: 'a', tabId: 'attrs', bandId: 'b1', bandLayout: '50-50', bandCol: 1 },
    { id: 'b', tabId: 'attrs', bandId: 'b1', bandLayout: '50-50', bandCol: 0 },
    { id: 'c', tabId: 'attrs', bandId: 'b1', bandLayout: '50-50', bandCol: 1 }
  ];
  const detached = detachBlockFromBand(blocks, 'a');
  assert.equal(detached.find((x) => x.id === 'a').bandId, undefined);
  assert.equal(detached.find((x) => x.id === 'b').bandId, 'b1');

  const ungrouped = ungroupBand(blocks, 'b1');
  assert.deepEqual(ungrouped.map((x) => x.id), ['b', 'a', 'c']);
  assert.equal(ungrouped.every((x) => x.bandId === undefined), true);

  const cleaned = cleanupOrphanBands([{ id: 'solo', tabId: 'attrs', bandId: 'b9', bandLayout: '50-50', bandCol: 0 }]);
  assert.equal(cleaned[0].bandId, undefined);
});

test('Selector.normalizeSheetBlock preserves band metadata only when bandId is present', () => {
  const plain = Selector.normalizeSheetBlock({ kind: 'number', key: 'str', label: 'FUE' });
  assert.equal('bandId' in plain, false);
  assert.equal('bandLayout' in plain, false);
  assert.equal('bandCol' in plain, false);

  const banded = Selector.normalizeSheetBlock({
    kind: 'text',
    key: 'traits',
    label: 'Rasgos',
    bandId: 'band_x',
    bandLayout: '33-67',
    bandCol: 5
  });
  assert.equal(banded.bandId, 'band_x');
  assert.equal(banded.bandLayout, '33-67');
  assert.equal(banded.bandCol, 1);
});

test('Service band methods and 1/4 block size work when system is unlocked', () => {
  Service.resetAllForTests?.();
  Service.state.role = 'gm';
  Service.state.systemConfig = {
    ...(Service.state.systemConfig || {}),
    preset: 'free',
    locked: false,
    sheetTabs: [{ id: 'attrs', label: 'Atributos', mode: 'fixed', sumTotal: false }],
    sheetBlocks: [
      { id: 'n1', kind: 'number', key: 'str', label: 'FUE', tabId: 'attrs', size: '1/4' },
      { id: 'n2', kind: 'number', key: 'dex', label: 'DES', tabId: 'attrs', size: '1/3' }
    ]
  };
  const added = Service.addSystemBlock('number', { tabId: 'attrs', label: 'CON', size: '1/4' });
  assert.equal(added.size, '1/4');

  const okDrop = Service.reorderSystemBlockVisual('n2', 'n1', 'right');
  assert.equal(okDrop, true);
  const blocksAfterDrop = Selector.getSystemSheetBlocks(Service.state);
  const b1 = blocksAfterDrop.find((b) => b.id === 'n1');
  const b2 = blocksAfterDrop.find((b) => b.id === 'n2');
  assert.ok(b1.bandId);
  assert.equal(b1.bandId, b2.bandId);

  assert.equal(Service.setSystemBandLayout(b1.bandId, '67-33'), true);
  assert.equal(Selector.getSystemSheetBlocks(Service.state).find((b) => b.id === 'n1').bandLayout, '67-33');

  assert.equal(Service.ungroupSystemBand(b1.bandId), true);
  assert.equal(Selector.getSystemSheetBlocks(Service.state).find((b) => b.id === 'n1').bandId, undefined);
});

test('dropping sibling onto left/right of same 2-col band keeps 50-50 without creating empty 3rd col', () => {
  const band2 = [
    { id: 'b1', tabId: 'attrs', bandId: 'band_1', bandLayout: '50-50', bandCol: 0 },
    { id: 'b2', tabId: 'attrs', bandId: 'band_1', bandLayout: '50-50', bandCol: 1 }
  ];
  const swapped = applyVisualBlockDrop(band2, { sourceId: 'b2', targetId: 'b1', position: 'left' });
  const r1 = swapped.find((b) => b.id === 'b1');
  const r2 = swapped.find((b) => b.id === 'b2');
  assert.equal(r1.bandLayout, '50-50');
  assert.equal(r2.bandLayout, '50-50');
  assert.equal(r2.bandCol, 0);
  assert.equal(r1.bandCol, 1);
});

test('cleanupOrphanBands dissolves single-occupied-col bands and compacts 3-col bands with 2 occupied cols', () => {
  const singleCol = [
    { id: 'b1', tabId: 'attrs', bandId: 'band_1', bandLayout: '50-50', bandCol: 1 },
    { id: 'b2', tabId: 'attrs', bandId: 'band_1', bandLayout: '50-50', bandCol: 1 }
  ];
  const dissolved = cleanupOrphanBands(singleCol);
  assert.equal(dissolved.every((b) => b.bandId === undefined), true);

  const sparse3 = [
    { id: 'a', tabId: 'attrs', bandId: 'band_3', bandLayout: '33-33-33', bandCol: 0 },
    { id: 'c', tabId: 'attrs', bandId: 'band_3', bandLayout: '33-33-33', bandCol: 2 }
  ];
  const compacted = cleanupOrphanBands(sparse3);
  assert.equal(compacted[0].bandLayout, '50-50');
  assert.equal(compacted[0].bandCol, 0);
  assert.equal(compacted[1].bandLayout, '50-50');
  assert.equal(compacted[1].bandCol, 1);
});

test('Service.updateSystemBlock changing tabId clears band meta and dissolves orphan band in source tab', () => {
  Service.resetAllForTests?.();
  Service.state.role = 'gm';
  Service.state.systemConfig = {
    ...(Service.state.systemConfig || {}),
    preset: 'free',
    locked: false,
    sheetTabs: [{ id: 'attrs', label: 'Atributos', mode: 'fixed', sumTotal: false }],
    sheetBlocks: [
      { id: 'n1', kind: 'number', key: 'str', label: 'FUE', tabId: 'attrs', bandId: 'b1', bandLayout: '50-50', bandCol: 0 },
      { id: 'n2', kind: 'number', key: 'dex', label: 'DES', tabId: 'attrs', bandId: 'b1', bandLayout: '50-50', bandCol: 1 }
    ]
  };
  Service.updateSystemBlock('n1', { tabId: 'header' });
  const blocks = Selector.getSystemSheetBlocks(Service.state);
  const moved = blocks.find((b) => b.id === 'n1');
  const leftBehind = blocks.find((b) => b.id === 'n2');
  assert.equal(moved.tabId, 'header');
  assert.equal(moved.bandId, undefined);
  assert.equal(leftBehind.bandId, undefined);
});

const {
  ROW_LAYOUT_SPANS,
  buildZoneRows,
  addZoneRow,
  setZoneRowLayout,
  moveZoneRowOrder,
  removeZoneRow,
  moveBlockToSlot
} = await import('../js/utils/sheetLayoutModel.js?v=20261224b1');

test('ROW_LAYOUT_SPANS includes 100 and 25-25-25-25 templates and buildZoneRows packs legacy blocks cleanly', () => {
  assert.deepEqual(ROW_LAYOUT_SPANS['100'], [12]);
  assert.deepEqual(ROW_LAYOUT_SPANS['25-25-25-25'], [3, 3, 3, 3]);

  const legacy = [
    { id: 's1', kind: 'number', tabId: 'attrs', size: '1/3' },
    { id: 's2', kind: 'number', tabId: 'attrs', size: '1/3' },
    { id: 's3', kind: 'number', tabId: 'attrs', size: '1/3' },
    { id: 'n1', kind: 'text', tabId: 'attrs', size: '1/1' }
  ];
  const rows = buildZoneRows(legacy, [], (b) => Selector.resolveBlockGridSpan(b));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].layout, '33-33-33');
  assert.deepEqual(rows[0].columns.map((c) => c.map((b) => b.id)), [['s1'], ['s2'], ['s3']]);
  assert.equal(rows[1].layout, '100');
  assert.deepEqual(rows[1].columns[0].map((b) => b.id), ['n1']);
});

test('explicit row/slot operations: addZoneRow, moveBlockToSlot (preserves empty slots), setZoneRowLayout, moveZoneRowOrder, removeZoneRow', () => {
  const blocks = [
    { id: 'b1', tabId: 'attrs', size: '1/2' },
    { id: 'b2', tabId: 'attrs', size: '1/2' }
  ];
  const spanFn = (b) => Selector.resolveBlockGridSpan(b);

  // Add an empty 50-50 row
  const added = addZoneRow(blocks, [], 'attrs', '50-50', spanFn, () => 'row_new');
  assert.equal(added.sheetRows.filter((r) => r.tabId === 'attrs').length, 2);
  const firstRowId = added.sheetRows[0].id;

  // Move b2 into empty slot 1 of row_new -> firstRow col 1 stays empty (no auto-dissolve!)
  const moved = moveBlockToSlot(added.sheetBlocks, added.sheetRows, {
    sourceId: 'b2',
    targetTabId: 'attrs',
    targetRowId: 'row_new',
    targetCol: 1,
    resolveBlockSpanFn: spanFn
  });
  const builtAfterMove = buildZoneRows(
    moved.sheetBlocks.filter((b) => b.tabId === 'attrs'),
    moved.sheetRows.filter((r) => r.tabId === 'attrs'),
    spanFn
  );
  assert.equal(builtAfterMove.length, 2);
  assert.deepEqual(builtAfterMove[0].columns[0].map((b) => b.id), ['b1']);
  assert.deepEqual(builtAfterMove[0].columns[1], []);
  assert.deepEqual(builtAfterMove[1].columns[1].map((b) => b.id), ['b2']);

  // Change row_new layout to 33-67
  const resized = setZoneRowLayout(moved.sheetBlocks, moved.sheetRows, 'attrs', 'row_new', '33-67', spanFn);
  assert.equal(resized.sheetRows.find((r) => r.id === 'row_new').layout, '33-67');

  // Reorder row_new up
  const reordered = moveZoneRowOrder(resized.sheetBlocks, resized.sheetRows, 'attrs', 'row_new', -1, spanFn);
  assert.equal(reordered.sheetRows[0].id, 'row_new');
  assert.equal(reordered.sheetRows[1].id, firstRowId);

  // Removing row_new moves its block (b2) to remaining row instead of deleting b2
  const removed = removeZoneRow(reordered.sheetBlocks, reordered.sheetRows, 'attrs', 'row_new', spanFn);
  assert.equal(removed.sheetRows.length, 1);
  assert.equal(removed.sheetBlocks.length, 2);
  assert.equal(removed.sheetBlocks.find((b) => b.id === 'b2').bandId, firstRowId);
});

test('Service explicit row methods work end-to-end when system is unlocked', () => {
  Service.resetAllForTests?.();
  Service.state.role = 'gm';
  Service.state.systemConfig = {
    ...(Service.state.systemConfig || {}),
    preset: 'free',
    locked: false,
    sheetTabs: [{ id: 'attrs', label: 'Atributos', mode: 'fixed', sumTotal: false }],
    sheetBlocks: [
      { id: 'n1', kind: 'number', key: 'str', label: 'FUE', tabId: 'attrs', size: '1/2' },
      { id: 'n2', kind: 'number', key: 'dex', label: 'DES', tabId: 'attrs', size: '1/2' }
    ],
    sheetRows: []
  };
  const newRow = Service.addSystemRow('attrs', '33-67');
  assert.ok(newRow && newRow.id);
  const rows1 = Selector.getSystemSheetRows(Service.state);
  assert.equal(rows1.length, 2);

  assert.equal(Service.moveSystemBlockToSlot('n2', 'attrs', newRow.id, 1), true);
  assert.equal(Selector.getSystemSheetBlocks(Service.state).find((b) => b.id === 'n2').bandCol, 1);

  assert.equal(Service.setSystemRowLayout('attrs', newRow.id, '100'), true);
  assert.equal(Selector.getSystemSheetBlocks(Service.state).find((b) => b.id === 'n2').bandCol, 0);
});

test('updateSystemBlock and removeSystemBlock preserve bandId/bandCol when tab uses explicit sheetRows', () => {
  Service.resetAllForTests?.();
  Service.state.role = 'gm';
  Service.state.systemConfig = {
    ...(Service.state.systemConfig || {}),
    preset: 'free',
    locked: false,
    sheetTabs: [{ id: 'attrs', label: 'Atributos', mode: 'fixed', sumTotal: false }],
    sheetRows: [
      { id: 'r1', tabId: 'attrs', layout: '50-50' },
      { id: 'r2', tabId: 'attrs', layout: '100' }
    ],
    sheetBlocks: [
      { id: 'n1', kind: 'number', key: 'str', label: 'FUE', tabId: 'attrs', bandId: 'r1', bandLayout: '50-50', bandCol: 1 },
      { id: 'n2', kind: 'number', key: 'dex', label: 'DES', tabId: 'attrs', bandId: 'r2', bandLayout: '100', bandCol: 0 }
    ]
  };
  Service.updateSystemBlock('n1', { compact: true });
  const afterUpdate = Selector.getSystemSheetBlocks(Service.state).find((b) => b.id === 'n1');
  assert.equal(afterUpdate.bandId, 'r1');
  assert.equal(afterUpdate.bandCol, 1);
  assert.equal(afterUpdate.compact, true);

  Service.removeSystemBlock('n2');
  const afterRemove = Selector.getSystemSheetBlocks(Service.state).find((b) => b.id === 'n1');
  assert.equal(afterRemove.bandId, 'r1');
  assert.equal(afterRemove.bandCol, 1);
});

test('addSystemSheetType duplicate preserves sheetRows and removeSystemCustomTab cleans sheetRows', () => {
  Service.resetAllForTests?.();
  Service.state.role = 'gm';
  Service.state.systemConfig = {
    ...(Service.state.systemConfig || {}),
    preset: 'free',
    locked: false,
    sheetTabs: [
      { id: 'attrs', label: 'Atributos', mode: 'fixed', sumTotal: false },
      { id: 'magic', label: 'Magia', mode: 'fixed', sumTotal: false }
    ],
    sheetRows: [
      { id: 'r1', tabId: 'attrs', layout: '50-50' },
      { id: 'r_magic', tabId: 'magic', layout: '33-67' }
    ],
    sheetBlocks: [
      { id: 'n1', kind: 'number', key: 'str', label: 'FUE', tabId: 'attrs', bandId: 'r1', bandLayout: '50-50', bandCol: 0 }
    ]
  };
  const dup = Service.addSystemSheetType('Enemigo', { mode: 'duplicate', fromId: 'default' });
  assert.equal(Array.isArray(dup.sheetRows), true);
  assert.equal(dup.sheetRows.length, 2);

  assert.equal(Service.removeSystemCustomTab('magic', { sheetTypeId: 'default' }), true);
  const defRows = Selector.getSystemSheetRows(Service.state, 'default');
  assert.equal(defRows.some((r) => r.tabId === 'magic'), false);
});

test('addSystemBlock assigns bandId/bandLayout/bandCol when tab already has explicit sheetRows', () => {
  Service.resetAllForTests?.();
  Service.setActiveEditSheetType('default');
  Service.state.role = 'gm';
  Service.state.systemConfig = {
    ...(Service.state.systemConfig || {}),
    preset: 'free',
    locked: false,
    sheetTabs: [{ id: 'attrs', label: 'Atributos', mode: 'fixed', sumTotal: false }],
    sheetRows: [{ id: 'r_last', tabId: 'attrs', layout: '33-67' }],
    sheetBlocks: []
  };
  const blk = Service.addSystemBlock('number', { tabId: 'attrs', label: 'Suerte' });
  assert.equal(blk.bandId, 'r_last');
  assert.equal(blk.bandLayout, '33-67');
  assert.equal(blk.bandCol, 0);
});

test('valueMode "score" computes derived bonus from editable base score in a single block', () => {
  const norm = Selector.normalizeSheetBlock({
    kind: 'number',
    key: 'fue',
    label: 'Fuerza',
    valueMode: 'score',
    calcFormula: 'floor((@valor-10)/2)'
  });
  assert.equal(norm.valueMode, 'score');
  assert.equal(norm.calcFormula, 'floor((@valor-10)/2)');

  const state = {
    systemConfig: {
      sheetBlocks: [norm]
    }
  };
  const tok18 = { stats: { fue: 18 } };
  assert.equal(Selector.resolveTokenBlockValue(state, tok18, norm), 4);
  assert.equal(Selector.evaluateTokenFormula(state, tok18, '@fue + @fue_base'), 22);

  const tok8 = { stats: { fue: 8 } };
  assert.equal(Selector.resolveTokenBlockValue(state, tok8, norm), -1);

  const tok10 = { stats: { fue: 10 } };
  assert.equal(Selector.resolveTokenBlockValue(state, tok10, norm), 0);
});

test('Service.updateSystemBlock persists valueMode "score"', () => {
  Service.resetAllForTests?.();
  Service.setActiveEditSheetType('default');
  Service.state.role = 'gm';
  Service.state.systemConfig = {
    ...(Service.state.systemConfig || {}),
    preset: 'free',
    locked: false,
    sheetTabs: [{ id: 'attrs', label: 'Atributos', mode: 'fixed', sumTotal: false }],
    sheetBlocks: [{ id: 'b_str', kind: 'number', key: 'fue', label: 'Fuerza', tabId: 'attrs' }]
  };
  const updated = Service.updateSystemBlock('b_str', {
    valueMode: 'score',
    calcFormula: 'floor((@valor-10)/2)',
    showSign: true
  });
  assert.equal(updated.valueMode, 'score');
  assert.equal(updated.calcFormula, 'floor((@valor-10)/2)');
});

test('evaluateTokenFormula resolves @key and @key_base for secondary sheetTypeId tokens', () => {
  const state = {
    systemConfig: {
      sheetBlocks: [],
      sheetTypes: [
        { id: 'default', label: 'Personaje', sheetTabs: [{ id: 'attrs', label: 'Atributos', mode: 'fixed' }], sheetBlocks: [] },
        {
          id: 'st_enemy',
          label: 'Enemigo',
          sheetTabs: [{ id: 'attrs', label: 'Atributos', mode: 'fixed' }],
          sheetBlocks: [
            { id: 'e_str', kind: 'number', key: 'fue', label: 'Fuerza', valueMode: 'score', calcFormula: 'floor((@valor-10)/2)', tabId: 'attrs' }
          ]
        }
      ]
    }
  };
  const enemyTok = { sheetTypeId: 'st_enemy', stats: { fue: 16 } };
  assert.equal(Selector.evaluateTokenFormula(state, enemyTok, '@fue'), 3);
  assert.equal(Selector.evaluateTokenFormula(state, enemyTok, '@fue_base'), 16);
});
