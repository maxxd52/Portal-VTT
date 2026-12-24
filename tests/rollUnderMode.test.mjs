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
const { Service } = await import('../js/core/service.js?v=20261224c2');
const { BlockInspectorViewMethods } = await import('../js/ui/blockInspectorView.js?v=20261224c2');
const { SheetBlocksViewMethods } = await import('../js/ui/sheetBlocksView.js?v=20261224c2');

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

test('computeRollSummary evaluates rollUnder (<= target), multi-dice, crits, and threshold fallback', () => {
  Service.state = createInitialState();

  const pass = Service.computeRollSummary([{ sides: 100, chosen: 42 }], 0, 'rollUnder', 6, { target: 65 });
  assert.equal(pass.total, 42);
  assert.equal(pass.outcomeTone, 'success');
  assert.equal(pass.outcomeTag, 'Éxito');
  assert.match(pass.detail, /≤ 65/);
  assert.equal(pass.isCrit, false);
  assert.equal(pass.isFumble, false);

  const fail = Service.computeRollSummary([{ sides: 100, chosen: 78 }], 0, 'rollUnder', 6, { target: 65 });
  assert.equal(fail.total, 78);
  assert.equal(fail.outcomeTone, 'fail');
  assert.equal(fail.outcomeTag, 'Fallo');
  assert.match(fail.detail, /> 65/);

  const crit = Service.computeRollSummary([{ sides: 100, chosen: 1 }], 0, 'rollUnder', 6, { target: 65 });
  assert.equal(crit.isCrit, true);
  assert.equal(crit.isFumble, false);

  const fumble = Service.computeRollSummary([{ sides: 100, chosen: 100 }], 0, 'rollUnder', 6, { target: 65 });
  assert.equal(fumble.isCrit, false);
  assert.equal(fumble.isFumble, true);

  const gurps = Service.computeRollSummary(
    [{ sides: 6, chosen: 4 }, { sides: 6, chosen: 3 }, { sides: 6, chosen: 4 }],
    0,
    'rollUnder',
    6,
    { target: 12 }
  );
  assert.equal(gurps.total, 11);
  assert.equal(gurps.outcomeTone, 'success');
  assert.match(gurps.detail, /≤ 12/);

  const thrFallback = Service.computeRollSummary([{ sides: 20, chosen: 12 }], 0, 'rollUnder', 12);
  assert.equal(thrFallback.outcomeTone, 'success');
  assert.match(thrFallback.detail, /≤ 12/);
});

test('rollSheetCheck handles rollUnder on high-outcome systems, stripping +@stat and passing target', () => {
  Service.state = createInitialState();
  Service.listeners = [];
  Service.state.systemConfig.rollFormula = '1d20+@stat';
  Service.state.systemConfig.outcomeRule = 'high';
  const tok = { id: 't1', name: 'Investigator', stats: { cordura: 65, fue: 14 } };

  const res1 = Service.rollSheetCheck(tok, 'Fuerza', 14, '', { resultMode: 'rollUnder' });
  assert.equal(res1.armedRoll.formula, '1d20');
  assert.equal(res1.armedRoll.target, 14);
  assert.equal(res1.armedRoll.resultMode, 'rollUnder');

  const res2 = Service.rollSheetCheck(tok, 'Cordura', 65, '1d100', { resultMode: 'rollUnder' });
  assert.equal(res2.armedRoll.formula, '1d100');
  assert.equal(res2.armedRoll.target, 65);
  assert.equal(res2.armedRoll.resultMode, 'rollUnder');

  Service.rollSheetCheck(tok, 'Cordura', 65, '1d100', { resultMode: 'rollUnder', immediate: true });
  assert.equal(Service.state.dice.lastRoll.resultMode, 'rollUnder');
  assert.equal(Service.state.dice.lastRoll.target, 65);
});

test('setDiceResultMode accepts rollUnder and recomputes lastRoll', () => {
  Service.state = createInitialState();
  Service.listeners = [];
  Service.state.dice.lastRoll = {
    sides: 100,
    chosen: 40,
    mod: 0,
    total: 40,
    target: 50,
    resultMode: 'sum',
    dice: [{ sides: 100, chosen: 40 }]
  };

  Service.setDiceResultMode('rollUnder');
  assert.equal(Service.state.dice.resultMode, 'rollUnder');
  assert.equal(Service.state.dice.lastRoll.resultMode, 'rollUnder');
  assert.equal(Service.state.dice.lastRoll.total, 40);
});

test('BlockInspector renders rollUnder option and threshold input only for non-number roll blocks', () => {
  Service.state = createInitialState();
  const ctx = { ...BlockInspectorViewMethods, escapeHtml: esc };
  const targets = [{ id: 'attrs', label: 'Atributos' }];

  const numBlk = {
    id: 'n-ru',
    kind: 'number',
    key: 'fue',
    label: 'Fuerza',
    tabId: 'attrs',
    rollMode: 'base',
    resultMode: 'rollUnder'
  };
  ctx.sysInspectorAdvState = { 'n-ru': true };
  const numHtml = ctx.renderBlockInspector(Service.state, numBlk, targets);
  assert.match(numHtml, /value="rollUnder"/);
  assert.doesNotMatch(numHtml, /data-blk-edit="successThreshold"/);

  const textBlk = {
    id: 't-ru',
    kind: 'text',
    key: 'suerte',
    label: 'Suerte',
    tabId: 'attrs',
    textMode: 'fixed',
    clickAction: 'roll',
    formula: '1d20',
    resultMode: 'rollUnder',
    successThreshold: 12
  };
  ctx.sysInspectorAdvState = { 't-ru': true };
  const textHtml = ctx.renderBlockInspector(Service.state, textBlk, targets);
  assert.match(textHtml, /value="rollUnder"/);
  assert.match(textHtml, /data-blk-edit="successThreshold"/);

  let clickHandler = null;
  const rollBtnStub = { dataset: { blkRollBtn: 't-ru' }, addEventListener: (ev, fn) => { if (ev === 'click') clickHandler = fn; } };
  const box = {
    innerHTML: '',
    querySelectorAll: (sel) => (sel === '[data-blk-roll-btn]' ? [rollBtnStub] : [])
  };
  const sheetCtx = { ...SheetBlocksViewMethods, escapeHtml: esc };
  Service.state.systemConfig.sheetBlocks = [textBlk];
  sheetCtx.renderSheetBlocksInto(box, [textBlk], { id: 't1', name: 'Hero', stats: {} }, Service.state.systemConfig);
  assert.ok(clickHandler, 'Expected click handler on data-blk-roll-btn');
  clickHandler();
  assert.equal(Service.state.dice.armedRoll.target, 12);
  assert.equal(Service.state.dice.armedRoll.resultMode, 'rollUnder');
});
