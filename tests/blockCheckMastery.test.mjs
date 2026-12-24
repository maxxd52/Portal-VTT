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

const { createInitialState } = await import('../js/core/model.js?v=20261224c2');
const { Selector } = await import('../js/core/selector.js?v=20261224c2');
const { Service } = await import('../js/core/service.js?v=20261224c2');
const { BlockInspectorViewMethods } = await import('../js/ui/blockInspectorView.js?v=20261224c2');
const { SheetBlocksViewMethods } = await import('../js/ui/sheetBlocksView.js?v=20261224c2');
const { buildArchetypePatch } = await import('../js/utils/blockArchetypeModel.js?v=20261224c2');

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

test('normalizeSheetBlock normalizes checkFormula and checkRanks while preserving checkBonus', () => {
  const legacy = Selector.normalizeSheetBlock({
    id: 'sk-1',
    kind: 'number',
    key: 'ath',
    hasCheck: true,
    checkBonus: 3
  });
  assert.equal(legacy.checkBonus, 3);
  assert.equal(legacy.checkFormula, '');
  assert.equal(legacy.checkRanks, 1);

  const upgraded = Selector.normalizeSheetBlock({
    id: 'sk-2',
    kind: 'number',
    key: 'arc',
    hasCheck: true,
    checkFormula: '  @prof  ',
    checkRanks: 2
  });
  assert.equal(upgraded.checkFormula, '@prof');
  assert.equal(upgraded.checkRanks, 2);
});

test('getTokenBlockCheckRank handles legacy booleans, 2-rank numbers, and clamping', () => {
  const blk1 = { id: 'sk-1', kind: 'number', key: 'ath', hasCheck: true, checkRanks: 1 };
  const blk2 = { id: 'sk-2', kind: 'number', key: 'arc', hasCheck: true, checkRanks: 2 };
  const blkNo = { id: 'sk-0', kind: 'number', key: 'fue', hasCheck: false };

  assert.equal(Selector.getTokenBlockCheckRank({ blockChecks: { ath: true } }, blk1), 1);
  assert.equal(Selector.getTokenBlockCheckRank({ blockChecks: { ath: false } }, blk1), 0);
  assert.equal(Selector.getTokenBlockCheckRank({ blockChecks: { ath: 2 } }, blk1), 1);
  assert.equal(Selector.getTokenBlockCheckRank({ blockChecks: { arc: 2 } }, blk2), 2);
  assert.equal(Selector.getTokenBlockCheckRank({ blockChecks: { arc: true } }, blk2), 1);
  assert.equal(Selector.getTokenBlockCheckRank({ blockChecks: { fue: 2 } }, blkNo), 0);
});

test('resolveTokenBlockCheckBonus evaluates static bonus, @prof formula, calc blocks, and guards cycles', () => {
  const state = createInitialState();
  state.systemConfig.sheetBlocks = [
    { id: 'b-lvl', kind: 'number', key: 'nivel', label: 'Nivel', valueMode: 'manual', rollMode: 'none' },
    { id: 'b-prof', kind: 'number', key: 'prof', label: 'Prof', valueMode: 'calc', calcFormula: 'floor(@nivel/2)+1', rollMode: 'none' },
    { id: 'b-ath', kind: 'number', key: 'ath', label: 'Atletismo', hasCheck: true, checkBonus: 3, checkRanks: 2 },
    { id: 'b-arc', kind: 'number', key: 'arc', label: 'Arcano', hasCheck: true, checkFormula: '@prof', checkRanks: 2 },
    { id: 'b-loop', kind: 'number', key: 'loop', label: 'Loop', hasCheck: true, checkFormula: '@loop', checkRanks: 1 }
  ];
  const tok = { id: 't1', stats: { nivel: 5, ath: 2, arc: 1, loop: 4 }, blockChecks: { ath: 2, arc: 2, loop: true } };

  assert.equal(Selector.resolveTokenBlockCheckBonus(state, tok, state.systemConfig.sheetBlocks[2]), 6);
  assert.equal(Selector.resolveTokenBlockCheckBonus(state, tok, state.systemConfig.sheetBlocks[3]), 6);
  assert.equal(Selector.resolveTokenBlockCheckBonus(state, { ...tok, blockChecks: { arc: 1 } }, state.systemConfig.sheetBlocks[3]), 3);
  assert.equal(Selector.resolveTokenBlockCheckBonus(state, { ...tok, blockChecks: { arc: 0 } }, state.systemConfig.sheetBlocks[3]), 0);
  assert.doesNotThrow(() => Selector.resolveTokenBlockCheckBonus(state, tok, state.systemConfig.sheetBlocks[4]));
});

test('Service.toggleTokenBlockCheck cycles boolean for 1-rank and 0->1->2->0 for 2-rank', () => {
  Service.state = createInitialState();
  Service.listeners = [];
  Service.state.systemConfig.sheetBlocks = [
    { id: 'b1', kind: 'number', key: 'ath', label: 'Atletismo', hasCheck: true, checkRanks: 1 },
    { id: 'b2', kind: 'number', key: 'arc', label: 'Arcano', hasCheck: true, checkRanks: 2 }
  ];
  Service.state.tokens = [{ id: 'tok-1', name: 'Hero', stats: {}, blockChecks: { arc: true } }];

  Service.toggleTokenBlockCheck('tok-1', 'ath');
  assert.equal(Service.state.tokens[0].blockChecks.ath, true);
  Service.toggleTokenBlockCheck('tok-1', 'ath');
  assert.equal(Service.state.tokens[0].blockChecks.ath, false);

  Service.toggleTokenBlockCheck('tok-1', 'arc');
  assert.equal(Service.state.tokens[0].blockChecks.arc, 2);
  Service.toggleTokenBlockCheck('tok-1', 'arc');
  assert.equal(Service.state.tokens[0].blockChecks.arc, 0);
  Service.toggleTokenBlockCheck('tok-1', 'arc');
  assert.equal(Service.state.tokens[0].blockChecks.arc, 1);
});

test('Service.updateSystemBlock and resolveFormulaVariables apply checkFormula x rank', () => {
  Service.state = createInitialState();
  Service.listeners = [];
  Service.state.systemConfig.sheetBlocks = [
    { id: 'b-prof', kind: 'number', key: 'prof', label: 'Prof', valueMode: 'manual', rollMode: 'none' },
    { id: 'b-arc', kind: 'number', key: 'arc', label: 'Arcano', hasCheck: true, checkBonus: 2, checkRanks: 1 }
  ];
  Service.state.tokens = [{ id: 'tok-1', name: 'Hero', stats: { prof: 3, arc: 2 }, blockChecks: { arc: 2 } }];
  Service.state.selectedTokenId = 'tok-1';

  Service.updateSystemBlock('b-arc', { checkFormula: '@prof', checkRanks: 2 });
  const updatedBlk = Selector.getSystemSheetBlocks(Service.state).find((b) => b.id === 'b-arc');
  assert.equal(updatedBlk.checkFormula, '@prof');
  assert.equal(updatedBlk.checkRanks, 2);

  const resolved = Service.resolveFormulaExpression('1d20+@arc', Service.state.tokens[0]);
  assert.equal(resolved, '1d20+8');

  const skillPatch = buildArchetypePatch(updatedBlk, 'skill');
  assert.equal(skillPatch.checkFormula, '@prof');
  assert.equal(skillPatch.checkRanks, 2);
});

test('Inspector and SheetBlocks render checkBonusExpr, checkRanks, and 0/1/2 mastery dots', () => {
  Service.state = createInitialState();
  const blk = {
    id: 'b-arc',
    kind: 'number',
    key: 'arc',
    label: 'Arcano',
    tabId: 'attrs',
    hasCheck: true,
    checkFormula: '@prof',
    checkRanks: 2
  };
  Service.state.systemConfig.sheetBlocks = [
    { id: 'b-prof', kind: 'number', key: 'prof', label: 'Prof', tabId: 'attrs', valueMode: 'manual' },
    blk
  ];
  const inspCtx = { ...BlockInspectorViewMethods, escapeHtml: esc };
  const inspHtml = inspCtx.renderBlockInspector(Service.state, blk, [{ id: 'attrs', label: 'Atributos' }]);
  assert.match(inspHtml, /data-blk-edit="checkBonusExpr"/);
  assert.match(inspHtml, /data-blk-check-ranks="2"/);

  const sheetCtx = { ...SheetBlocksViewMethods, escapeHtml: esc };
  const makeBox = () => ({ innerHTML: '', querySelectorAll: () => [] });
  const boxRank2 = makeBox();
  const tokRank2 = { id: 't1', stats: { prof: 3, arc: 1 }, blockChecks: { arc: 2 } };
  sheetCtx.renderSheetBlocksInto(boxRank2, [blk], tokRank2, Service.state.systemConfig);
  assert.match(boxRank2.innerHTML, /\+6/);
  assert.match(boxRank2.innerHTML, /Pericia/);

  const boxRank0 = makeBox();
  const tokRank0 = { id: 't1', stats: { prof: 3, arc: 1 }, blockChecks: { arc: 0 } };
  sheetCtx.renderSheetBlocksInto(boxRank0, [blk], tokRank0, Service.state.systemConfig);
  assert.doesNotMatch(boxRank0.innerHTML, /\+6/);
});
