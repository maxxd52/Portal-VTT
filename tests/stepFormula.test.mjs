import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', href: 'https://portal-vtt.pages.dev/app' },
  innerWidth: 1280,
  innerHeight: 720,
  history: { replaceState() {} }
};
globalThis.localStorage = globalThis.localStorage || {
  _store: new Map(),
  getItem(k) { return this._store.has(k) ? this._store.get(k) : null; },
  setItem(k, v) { this._store.set(k, String(v)); },
  removeItem(k) { this._store.delete(k); }
};

const { Selector } = await import('../js/core/selector.js?v=20261220a1');
const { Service } = await import('../js/core/service.js?v=20261220a1');
const { createInitialState } = await import('../js/core/model.js?v=20261220a1');

test('resolveStepFunctions handles threshold progressions, unsorted pairs, and escala() alias', () => {
  assert.equal(typeof Selector.resolveStepFunctions, 'function');
  const pairs = '1:1, 3:2, 7:4, 9:8';
  assert.equal(Selector.resolveStepFunctions(`step(0, ${pairs})d6`), '0d6');
  assert.equal(Selector.resolveStepFunctions(`step(1, ${pairs})d6`), '1d6');
  assert.equal(Selector.resolveStepFunctions(`step(2, ${pairs})d6`), '1d6');
  assert.equal(Selector.resolveStepFunctions(`step(3, ${pairs})d6`), '2d6');
  assert.equal(Selector.resolveStepFunctions(`step(6, ${pairs})d6`), '2d6');
  assert.equal(Selector.resolveStepFunctions(`step(7, ${pairs})d6`), '4d6');
  assert.equal(Selector.resolveStepFunctions(`step(8, ${pairs})d6`), '4d6');
  assert.equal(Selector.resolveStepFunctions(`step(9, ${pairs})d6`), '8d6');
  assert.equal(Selector.resolveStepFunctions(`step(15, ${pairs})d6`), '8d6');

  // Unsorted thresholds + Spanish alias
  assert.equal(Selector.resolveStepFunctions('escala(7, 9:8, 1:1, 7:4, 3:2)d6'), '4d6');
});

test('resolveStepFunctions and evaluateArithmeticExpr handle nested parentheses from @var substitution', () => {
  assert.equal(Selector.resolveStepFunctions('step((7), 1:1, 3:2, 7:4, 9:8)'), '4');
  assert.equal(Selector.evaluateArithmeticExpr('10 + step((9), 1:2, 5:3, 9:4)'), 14);
});

test('evaluateTokenFormula resolves step(@nivel, ...) on calculated sheet blocks', () => {
  const state = createInitialState();
  state.systemConfig.sheetBlocks = [
    { id: 'b-lvl', key: 'nivel', label: 'Nivel', kind: 'number', valueMode: 'value', tab: 'stats' }
  ];
  const tok = { id: 't1', name: 'Hero', stats: { nivel: 7 }, hp: 10, maxHp: 10, ac: 10 };
  assert.equal(Selector.evaluateTokenFormula(state, tok, 'step(@nivel, 1:1, 3:2, 7:4, 9:8)'), 4);
  tok.stats.nivel = 9;
  assert.equal(Selector.evaluateTokenFormula(state, tok, 'step(@nivel, 1:1, 3:2, 7:4, 9:8)'), 8);
});

test('Service.rollFormula supports step() for dice count, full dice expressions, and flat modifiers', () => {
  Service.state = createInitialState();
  Service.state.systemConfig.sheetBlocks = [
    { id: 'b-lvl', key: 'nivel', label: 'Nivel', kind: 'number', valueMode: 'value', tab: 'stats' }
  ];
  const tok = { id: 't1', name: 'Mago', stats: { nivel: 7 }, hp: 10, maxHp: 10, ac: 10 };

  const rCount = Service.rollFormula('step(@nivel, 1:1, 3:2, 7:4, 9:8)d6', tok, 'Rayo', '', { silent: true });
  assert.equal(rCount.dice.length, 4);
  assert.ok(rCount.dice.every((d) => d.sides === 6));

  tok.stats.nivel = 5;
  const rFull = Service.rollFormula('step(@nivel, 1:1d4, 5:2d6, 9:4d8)', tok, 'Truco', '', { silent: true });
  assert.equal(rFull.dice.length, 2);
  assert.ok(rFull.dice.every((d) => d.sides === 6));

  tok.stats.nivel = 9;
  const rMod = Service.rollFormula('1d20+step(@nivel, 1:2, 5:3, 9:4)', tok, 'Ataque', '', { silent: true });
  assert.equal(rMod.dice.length, 1);
  assert.equal(rMod.dice[0].sides, 20);
  assert.equal(rMod.total - rMod.dice[0].chosen, 4);
});

test('Selector.appendStepToFormula builds step() snippets cleanly', () => {
  assert.equal(typeof Selector.appendStepToFormula, 'function');
  assert.equal(Selector.appendStepToFormula('', 'nivel', '+'), 'step(@nivel, 1:1, 3:2, 7:4, 9:8)d6');
  assert.equal(Selector.appendStepToFormula('1d20', 'nivel', '+'), '1d20+step(@nivel, 1:1, 3:2, 7:4, 9:8)d6');
  assert.equal(Selector.appendStepToFormula('1d20', 'nivel', '-'), '1d20-step(@nivel, 1:1, 3:2, 7:4, 9:8)d6');
});

test('itemCreatorView and blockInspectorView expose complete dice + escala formula chips', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const creatorSrc = fs.readFileSync(path.resolve('js/ui/itemCreatorView.js'), 'utf8')
    + fs.readFileSync(path.resolve('js/ui/formulaHelperView.js'), 'utf8');
  const inspectorSrc = fs.readFileSync(path.resolve('js/ui/blockInspectorView.js'), 'utf8');
  for (const src of [creatorSrc, inspectorSrc]) {
    assert.match(src, /\b30\b/);
    assert.match(src, /\b100\b/);
    assert.match(src, /dF/);
    assert.match(src, /d2/);
    assert.match(src, /carta/);
    assert.match(src, /escala/);
    assert.match(src, /×/);
    assert.match(src, /÷/);
  }
  assert.match(creatorSrc, /data-b-add-tok/);
  assert.match(inspectorSrc, /tokAttr/);
});

test('Selector.appendTokenToFormula inserts operators and grouping cleanly', () => {
  assert.equal(typeof Selector.appendTokenToFormula, 'function');
  assert.equal(Selector.appendTokenToFormula('1d20+@fue', '*'), '1d20+@fue*');
  assert.equal(Selector.appendTokenToFormula('', '('), '(');
  assert.equal(Selector.appendTokenToFormula('1d20*', '*'), '1d20*');
});
