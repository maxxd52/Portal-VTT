import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};
globalThis.document = globalThis.document || { activeElement: null };
globalThis.localStorage = globalThis.localStorage || {
  _map: new Map(),
  getItem(k) {
    return this._map.has(k) ? this._map.get(k) : null;
  },
  setItem(k, v) {
    this._map.set(k, String(v));
  },
  removeItem(k) {
    this._map.delete(k);
  }
};

const { createInitialState } = await import('../js/core/model.js?v=20261224c2');
const { Selector } = await import('../js/core/selector.js?v=20261224c2');
const { Service } = await import('../js/core/service.js?v=20261224c2');
const { parseFormulaToHand } = await import('../js/utils/armedRollModel.js?v=20261224c2');

test('Selector.normalizeItemSchema strips legacy choice/call steps and when/branch fields', () => {
  const legacyItem = {
    name: 'Poder legado',
    steps: [
      { type: 'roll', rollKind: 'self', label: 'Ataque', formula: '1d20+@des', when: { mode: 'always' }, branch: 'a' },
      { type: 'choice', label: 'Camino', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] },
      { type: 'targets', shape: 'targets', maxTargets: 1, branch: 'b' },
      { type: 'call', label: 'Llamar', callItemName: 'Embate flexible', when: { mode: 'crit' } },
      { type: 'modify', effectMode: 'damage', resourceKey: 'hp', when: { mode: 'nat_gte', value: 15 }, branch: 'a' }
    ]
  };

  const norm = Selector.normalizeItemSchema(legacyItem);
  assert.equal(norm.steps.length, 3);
  assert.deepEqual(
    norm.steps.map((s) => s.type),
    ['roll', 'targets', 'modify']
  );
  for (const s of norm.steps) {
    assert.equal('when' in s, false, 'step.when must be stripped');
    assert.equal('branch' in s, false, 'step.branch must be stripped');
  }
});

test('Parenthesized dice counts like (@nivel)d8 and (1+2)d6+@des resolve and parse into hand', () => {
  const state = createInitialState();
  state.sheetBlocks = [
    { id: 'blk_lvl', key: 'nivel', alias: 'nivel', label: 'Nivel', kind: 'number', valueMode: 'manual' },
    { id: 'blk_des', key: 'des', alias: 'des', label: 'Destreza', kind: 'number', valueMode: 'manual' }
  ];
  const tok = {
    id: 'tok_1',
    name: 'Pícaro',
    level: 3,
    stats: { dex: 4, des: 4 }
  };
  state.tokens = [tok];
  Service.state = state;
  Service.notify = () => {};

  const expr1 = Service.resolveFormulaExpression('(@nivel)d8', tok);
  assert.equal(expr1, '3d8');
  const roll1 = Service.rollFormula('(@nivel)d8', tok, 'Furtivo', '', { silent: true });
  assert.equal(roll1.dice.length, 3);
  assert.ok(roll1.dice.every((d) => d.sides === 8));

  const expr2 = Service.resolveFormulaExpression('(1+2)d6+@des', tok);
  assert.equal(expr2, '3d6+4');
  const parsed = parseFormulaToHand(expr2);
  assert.deepEqual(parsed.hand, [6, 6, 6]);
  assert.equal(parsed.modifier, 4);
});

test('app.html #itemBlockPalette removes choice and call buttons and keeps linear blocks', () => {
  const html = fs.readFileSync(new URL('../app.html', import.meta.url), 'utf8');
  assert.equal(html.includes('data-add-block="choice"'), false);
  assert.equal(html.includes('data-add-block="call"'), false);
  assert.equal(html.includes('creatorCallableItemsList'), false);
  assert.equal(html.includes('data-add-block="roll"'), true);
  assert.equal(html.includes('data-add-block="targets"'), true);
  assert.equal(html.includes('data-add-block="modify"'), true);
  assert.equal(html.includes('data-add-block="passive"'), true);
});
