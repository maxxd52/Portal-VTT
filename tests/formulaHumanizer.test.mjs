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

const { Selector } = await import('../js/core/selector.js?v=20261227a1');
const { humanizeFormula } = await import('../js/utils/formulaHumanizerModel.js?v=20261227a1');
const { FormulaHelperViewMethods } = await import('../js/ui/formulaHelperView.js?v=20261227a1');

const SAMPLE_STATS = [
  { key: 'str', alias: 'fue', label: 'Fuerza' },
  { key: 'dex', alias: 'des', label: 'Destreza' },
  { key: 'level', alias: 'nivel', label: 'Nivel' }
];

test('humanizeFormula translates keep, explode, step, and stats into readable Spanish', () => {
  const adv = humanizeFormula('2d20kh1+@fue', SAMPLE_STATS);
  assert.match(adv.summary, /2d20 \(queda el mayor\)/i);
  assert.match(adv.summary, /Fuerza/);
  assert.deepEqual(adv.warnings, []);

  const dis = humanizeFormula('2d20kl1', SAMPLE_STATS);
  assert.match(dis.summary, /2d20 \(queda el menor\)/i);
  assert.deepEqual(dis.warnings, []);

  const exp = humanizeFormula('3d6!', SAMPLE_STATS);
  assert.match(exp.summary, /3d6 \(explosivo\)/i);
  assert.deepEqual(exp.warnings, []);

  const keep3 = humanizeFormula('4d6kh3', SAMPLE_STATS);
  assert.match(keep3.summary, /4d6 \(quedan los 3 mayores\)/i);

  const scaled = humanizeFormula('step(@Nivel, 1:1, 5:2)d6', SAMPLE_STATS);
  assert.match(scaled.summary, /escala según Nivel/i);
  assert.deepEqual(scaled.warnings, []);

  assert.deepEqual(humanizeFormula('13', SAMPLE_STATS), { summary: '', warnings: [] });
  assert.deepEqual(humanizeFormula('', SAMPLE_STATS), { summary: '', warnings: [] });
});

test('humanizeFormula detects dice modifier typos, unknown @stats, and unbalanced parens', () => {
  const typoKh = humanizeFormula('2d20hk1', SAMPLE_STATS);
  assert.ok(typoKh.warnings.length > 0);
  assert.match(typoKh.warnings[0], /kh1.*Mayor/i);

  const typoKl = humanizeFormula('2d20lk1', SAMPLE_STATS);
  assert.ok(typoKl.warnings.length > 0);
  assert.match(typoKl.warnings[0], /kl1.*Menor/i);

  const badStat = humanizeFormula('1d20+@fuerz', SAMPLE_STATS);
  assert.ok(badStat.warnings.length > 0);
  assert.match(badStat.warnings[0], /@fuerz/i);
  assert.match(badStat.warnings[0], /@fue/i);

  const parens = humanizeFormula('(1d20+@fue', SAMPLE_STATS);
  assert.ok(parens.warnings.some((w) => /paréntesis/i.test(w)));
});

test('FormulaHelperViewMethods.renderFormulaHelperBar renders human labels, live preview, and typo warnings', () => {
  const ctx = {
    ...FormulaHelperViewMethods,
    activeFormulaHelperKey: 'block:0:formula',
    creatorFormulaOp: '+',
    creatorBlocks: [{ type: 'roll', formula: '2d20kh1+@fue' }],
    els: {},
    escapeHtml: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  };

  const html = ctx.renderFormulaHelperBar('block:0:formula', SAMPLE_STATS);
  assert.match(html, /data-b-add-tok="block:0:formula:kh1"[^>]*>Mayor<\/button>/);
  assert.match(html, /data-b-add-tok="block:0:formula:kl1"[^>]*>Menor<\/button>/);
  assert.match(html, /data-b-add-tok="block:0:formula:!"[^>]*>Explosivo<\/button>/);
  assert.match(html, /data-fh-preview[^>]*>[\s\S]*2d20 \(queda el mayor\)[\s\S]*Fuerza/);
  assert.doesNotMatch(html, /data-fh-warning/);

  ctx.creatorBlocks[0].formula = '2d20hk1';
  const warnHtml = ctx.renderFormulaHelperBar('block:0:formula', SAMPLE_STATS);
  assert.match(warnHtml, /data-fh-warning[^>]*>[\s\S]*kh1 \(Mayor\)/);
});

test('appendTokenToFormula attaches dice modifiers to last dice term and humanizeFormula formats step suffix cleanly', () => {
  assert.equal(Selector.appendTokenToFormula('1d20+@stat', 'kh1'), '2d20kh1+@stat');
  assert.equal(Selector.appendTokenToFormula('2d20kh1+@stat', 'kl1'), '2d20kl1+@stat');
  assert.equal(Selector.appendTokenToFormula('1d6+@fue', '!'), '1d6!+@fue');
  assert.equal(Selector.appendTokenToFormula('step(@Nivel, 1:1, 5:2)d6', '!'), 'step(@Nivel, 1:1, 5:2)d6!');
  assert.equal(humanizeFormula('step(@Nivel, 1:1, 5:2)d6', SAMPLE_STATS).summary, 'escala según Nivel (d6)');
});

test('humanizeFormula warns when kh/kl or multi-dice formulas are paired with max/min resultMode', () => {
  const khMax = humanizeFormula('2d20kh1+1d4', SAMPLE_STATS, { resultMode: 'max' });
  assert.ok(khMax.warnings.some((w) => /Total \(suma\)/i.test(w)));

  const multiMin = humanizeFormula('1d20+1d4', SAMPLE_STATS, { resultMode: 'min' });
  assert.ok(multiMin.warnings.some((w) => /Máx\/Mín/i.test(w)));

  assert.deepEqual(humanizeFormula('2d20kh1+1d4', SAMPLE_STATS, { resultMode: 'sum' }).warnings, []);
  assert.deepEqual(humanizeFormula('2d20', SAMPLE_STATS, { resultMode: 'max' }).warnings, []);
});
