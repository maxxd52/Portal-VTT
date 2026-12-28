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

const {
  parseStepExpr,
  buildStepExpr,
  replaceOrAppendStepExpr,
  formatFormulaTestSummary
} = await import('../js/utils/formulaHumanizerModel.js?v=20261227a1');
const { FormulaHelperViewMethods } = await import('../js/ui/formulaHelperView.js?v=20261227a1');
const { BlockInspectorViewMethods } = await import('../js/ui/blockInspectorView.js?v=20261227a1');
const { createInitialState } = await import('../js/core/model.js?v=20261227a1');

const SAMPLE_STATS = [
  { key: 'str', alias: 'fue', label: 'Fuerza' },
  { key: 'level', alias: 'nivel', label: 'Nivel' }
];

test('parseStepExpr, buildStepExpr, replaceOrAppendStepExpr, and formatFormulaTestSummary handle step() and roll summaries', () => {
  const parsed = parseStepExpr('1d8+step(@Nivel, 1:1, 5:2, 9:3)d6');
  assert.ok(parsed);
  assert.equal(parsed.statKey, 'Nivel');
  assert.equal(parsed.suffix, 'd6');
  assert.deepEqual(parsed.tiers, [
    { min: 1, val: '1' },
    { min: 5, val: '2' },
    { min: 9, val: '3' }
  ]);
  assert.equal(parseStepExpr('2d6+@fue'), null);

  assert.equal(
    buildStepExpr({ statKey: 'Nivel', tiers: [{ min: 5, val: '2' }, { min: 1, val: '1' }], suffix: 'd6' }),
    'step(@Nivel, 1:1, 5:2)d6'
  );

  assert.equal(
    replaceOrAppendStepExpr('1d8+step(@Nivel, 1:1)d6', { statKey: 'Nivel', tiers: [{ min: 1, val: '1' }, { min: 5, val: '3' }], suffix: 'd6' }),
    '1d8+step(@Nivel, 1:1, 5:3)d6'
  );

  assert.equal(
    replaceOrAppendStepExpr('1d20', { statKey: 'Nivel', tiers: [{ min: 1, val: '1' }, { min: 5, val: '2' }], suffix: 'd6' }, '+'),
    '1d20+step(@Nivel, 1:1, 5:2)d6'
  );

  const sumKh = formatFormulaTestSummary({
    total: 21,
    dice: [{ sides: 20, chosen: 18 }, { sides: 20, chosen: 5, dropped: true }]
  });
  assert.match(sumKh, /\[18, 5✗\]/);
  assert.match(sumKh, /21/);

  const sumExp = formatFormulaTestSummary({
    total: 11,
    dice: [{ sides: 6, chosen: 6, exploded: true }, { sides: 6, chosen: 5, isExplosion: true }]
  });
  assert.match(sumExp, /6!/);
  assert.match(sumExp, /11/);
});

test('FormulaHelperViewMethods renders Probar button and visual Escala builder when active', () => {
  const ctx = {
    ...FormulaHelperViewMethods,
    activeFormulaHelperKey: 'block:0:formula',
    activeStepBuilderKey: 'block:0:formula',
    _stepDraft: { statKey: 'nivel', suffix: 'd6', tiers: [{ min: 1, val: '1' }, { min: 5, val: '2' }] },
    creatorFormulaOp: '+',
    creatorBlocks: [{ type: 'roll', formula: '1d20+@fue' }],
    els: {},
    escapeHtml: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  };

  const html = ctx.renderFormulaHelperBar('block:0:formula', SAMPLE_STATS);
  assert.match(html, /data-fh-test="block:0:formula"[^>]*>Probar<\/button>/);
  assert.match(html, /data-fh-test-out="block:0:formula"/);
  assert.match(html, /data-step-stat/);
  assert.match(html, /data-step-suffix/);
  assert.match(html, /data-step-min="0"/);
  assert.match(html, /data-step-val="0"/);
  assert.match(html, /data-step-add/);
  assert.match(html, /data-step-apply/);
});

test('BlockInspectorViewMethods.renderFormulaChipsBar renders human modifier chips and live humanizer feedback', () => {
  const state = createInitialState();
  const ctx = {
    ...BlockInspectorViewMethods,
    escapeHtml: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  };

  const html = ctx.renderFormulaChipsBar(state, {
    opAttr: 'data-sys-base-op',
    opVal: '+',
    dieAttr: 'data-sys-base-die',
    statAttr: 'data-sys-base-stat',
    tokAttr: 'data-sys-base-tok',
    stepAttr: 'data-sys-base-step',
    currentFormula: '2d20kh1+@stat'
  });
  assert.match(html, /data-sys-base-tok="kh1"[^>]*>Mayor<\/button>/);
  assert.match(html, /data-sys-base-tok="kl1"[^>]*>Menor<\/button>/);
  assert.match(html, /data-sys-base-tok="!"[^>]*>Explosivo<\/button>/);
  assert.match(html, /data-sys-base-step="[^"]*"[^>]*>\+Escala<\/button>/);
  assert.match(html, /data-fh-preview[^>]*>[\s\S]*2d20 \(queda el mayor\)/);

  const warnHtml = ctx.renderFormulaChipsBar(state, {
    opAttr: 'data-sys-base-op',
    opVal: '+',
    dieAttr: 'data-sys-base-die',
    statAttr: 'data-sys-base-stat',
    tokAttr: 'data-sys-base-tok',
    currentFormula: '2d20hk1'
  });
  assert.match(warnHtml, /data-fh-warning[^>]*>[\s\S]*kh1 \(Mayor\)/);
});

test('In-play controls in sheetResourcesView, gmScreenView, and tokenContextMenuView meet 24x24px WCAG touch targets', () => {
  const resSrc = fs.readFileSync(path.resolve('js/ui/sheetResourcesView.js'), 'utf8');
  const gmSrc = fs.readFileSync(path.resolve('js/ui/gmScreenView.js'), 'utf8');
  const ctxSrc = fs.readFileSync(path.resolve('js/ui/tokenContextMenuView.js'), 'utf8');

  assert.doesNotMatch(resSrc, /data-res-delta=[^>]*\bw-5 h-5\b/);
  assert.match(resSrc, /data-res-delta=[^>]*\bw-6 h-6\b/);

  assert.doesNotMatch(gmSrc, /data-gm-clk-step=[^>]*\bw-5 h-5\b/);
  assert.doesNotMatch(gmSrc, /data-gm-clk-del=[^>]*\bw-5 h-5\b/);
  assert.doesNotMatch(gmSrc, /data-gm-unpin=[^>]*\bw-5 h-5\b/);
  assert.match(gmSrc, /data-gm-clk-step=[^>]*\bw-6 h-6\b/);
  assert.match(gmSrc, /data-gm-clk-pub=[^>]*\bw-6 h-6\b/);

  assert.doesNotMatch(ctxSrc, /data-ctx-step=[^>]*\bw-5 h-5\b/);
  assert.doesNotMatch(ctxSrc, /data-ctx-focus-tok[^>]*\bw-5 h-5\b/);
  assert.match(ctxSrc, /data-ctx-step=[^>]*\bw-6 h-6\b/);
  assert.match(ctxSrc, /data-ctx-focus-tok[^>]*\bw-6 h-6\b/);
});
