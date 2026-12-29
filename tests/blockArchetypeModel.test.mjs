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
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { createInitialState } = await import('../js/core/model.js?v=20261227a1');
const {
  BLOCK_ARCHETYPES,
  getBlockArchetypes,
  inferBlockArchetype,
  buildArchetypePatch
} = await import('../js/utils/blockArchetypeModel.js?v=20261227a1');
const { BlockInspectorViewMethods } = await import('../js/ui/blockInspectorView.js?v=20261227a1');

function makeInspectorCtx() {
  return {
    ...BlockInspectorViewMethods,
    escapeHtml(s) {
      return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }
  };
}

test('number archetypes infer and round-trip cleanly through normalizeSheetBlock', () => {
  assert.deepEqual(
    getBlockArchetypes('number').map((a) => a.id),
    ['attr', 'score', 'skill', 'stat', 'die']
  );

  for (const id of ['attr', 'score', 'skill', 'stat', 'die']) {
    const base = { id: `b-${id}`, kind: 'number', key: `k_${id}`, label: id, tabId: 'attrs' };
    const patch = buildArchetypePatch(base, id, '1d20');
    const normalized = Selector.normalizeSheetBlock({ ...base, ...patch });
    assert.equal(inferBlockArchetype(normalized), id, `Expected ${id} to round-trip`);
  }

  assert.equal(BLOCK_ARCHETYPES.number.length, 5);
});

test('resource archetypes infer and round-trip cleanly, including legacy auto style', () => {
  assert.deepEqual(
    getBlockArchetypes('resource').map((a) => a.id),
    ['bar', 'pips', 'free']
  );

  for (const id of ['bar', 'pips', 'free']) {
    const base = { id: `r-${id}`, kind: 'resource', key: `r_${id}`, label: id, tabId: 'attrs', max: 5 };
    const patch = buildArchetypePatch(base, id, '1d20');
    const normalized = Selector.normalizeSheetBlock({ ...base, ...patch });
    assert.equal(inferBlockArchetype(normalized), id, `Expected ${id} to round-trip`);
  }

  assert.equal(
    inferBlockArchetype(Selector.normalizeSheetBlock({ id: 'hp', kind: 'resource', key: 'hp', max: 20, resStyle: 'auto' })),
    'bar'
  );
  assert.equal(
    inferBlockArchetype(Selector.normalizeSheetBlock({ id: 'big', kind: 'resource', key: 'mana', max: 12, resStyle: 'auto' })),
    'bar'
  );
  assert.equal(
    inferBlockArchetype(Selector.normalizeSheetBlock({ id: 'uses', kind: 'resource', key: 'uses', max: 4, resStyle: 'auto' })),
    'pips'
  );
});

test('text archetypes infer and round-trip cleanly', () => {
  assert.deepEqual(
    getBlockArchetypes('text').map((a) => a.id),
    ['field', 'roll', 'select', 'tags']
  );

  for (const id of ['field', 'roll', 'select', 'tags']) {
    const base = { id: `t-${id}`, kind: 'text', key: `t_${id}`, label: id, tabId: 'attrs' };
    const patch = buildArchetypePatch(base, id, '2d6');
    const normalized = Selector.normalizeSheetBlock({ ...base, ...patch });
    assert.equal(inferBlockArchetype(normalized), id, `Expected ${id} to round-trip`);
  }
});

test('custom fallback and container handling are non-destructive', () => {
  assert.equal(
    inferBlockArchetype(Selector.normalizeSheetBlock({ id: 'n1', kind: 'number', key: 'n1', valueMode: 'calc', calcFormula: '10+@des' })),
    'custom'
  );
  assert.equal(
    inferBlockArchetype(Selector.normalizeSheetBlock({ id: 'n2', kind: 'number', key: 'n2', rollMode: 'custom', formula: '2d6' })),
    'custom'
  );
  assert.equal(
    inferBlockArchetype(Selector.normalizeSheetBlock({ id: 'n3', kind: 'number', key: 'n3', hideValue: true })),
    'custom'
  );
  assert.equal(
    inferBlockArchetype(Selector.normalizeSheetBlock({ id: 'r1', kind: 'resource', key: 'r1', maxMode: 'calc', maxFormula: '10+@con' })),
    'custom'
  );
  assert.equal(
    inferBlockArchetype(Selector.normalizeSheetBlock({ id: 'r2', kind: 'resource', key: 'r2', rollMode: 'custom', formula: '1d6' })),
    'custom'
  );
  assert.equal(
    inferBlockArchetype(Selector.normalizeSheetBlock({ id: 't1', kind: 'text', key: 't1', textMode: 'fixed', clickAction: 'announce' })),
    'custom'
  );
  assert.equal(
    inferBlockArchetype(Selector.normalizeSheetBlock({ id: 't2', kind: 'text', key: 't2', textMode: 'input', clickAction: 'roll', formula: '1d20' })),
    'custom'
  );

  assert.deepEqual(getBlockArchetypes('container'), []);
  assert.equal(inferBlockArchetype({ id: 'c1', kind: 'container', key: 'spells' }), null);
});

test('buildArchetypePatch preserves existing formulas, bonuses, and valid max values', () => {
  const scorePatch = buildArchetypePatch(
    { id: 'n1', kind: 'number', key: 'fue', calcFormula: 'floor((@valor-12)/2)' },
    'score'
  );
  assert.equal(scorePatch.calcFormula, 'floor((@valor-12)/2)');
  assert.equal(scorePatch.showSign, true);

  const scoreDefaultPatch = buildArchetypePatch({ id: 'n2', kind: 'number', key: 'des' }, 'score');
  assert.equal(scoreDefaultPatch.calcFormula, 'floor((@valor-10)/2)');

  const skillPatch = buildArchetypePatch({ id: 'n3', kind: 'number', key: 'ath', checkBonus: 4 }, 'skill');
  assert.equal(skillPatch.checkBonus, 4);
  const skillDefaultPatch = buildArchetypePatch({ id: 'n4', kind: 'number', key: 'arc' }, 'skill');
  assert.equal(skillDefaultPatch.checkBonus, 2);

  const barKeep = buildArchetypePatch({ id: 'r1', kind: 'resource', key: 'hp', max: 25 }, 'bar');
  assert.equal(barKeep.max, 25);
  const barDefault = buildArchetypePatch({ id: 'r2', kind: 'resource', key: 'hp', max: 0 }, 'bar');
  assert.equal(barDefault.max, 10);

  const pipsKeep = buildArchetypePatch({ id: 'r3', kind: 'resource', key: 'fate', max: 4 }, 'pips');
  assert.equal(pipsKeep.max, 4);
  const pipsClamp = buildArchetypePatch({ id: 'r4', kind: 'resource', key: 'mana', max: 20 }, 'pips');
  assert.equal(pipsClamp.max, 3);

  const rollKeep = buildArchetypePatch({ id: 't1', kind: 'text', key: 'atk', formula: '1d20+5' }, 'roll', '2d6');
  assert.equal(rollKeep.formula, '1d20+5');
  const rollFallback = buildArchetypePatch({ id: 't2', kind: 'text', key: 'atk' }, 'roll', '2d6');
  assert.equal(rollFallback.formula, '2d6');

  assert.deepEqual(buildArchetypePatch({ id: 'x', kind: 'number' }, 'nonexistent'), {});

  const attrPatch = buildArchetypePatch({ id: 'n5', kind: 'number', showSign: false }, 'attr');
  assert.equal(attrPatch.showSign, true);
});

test('renderBlockInspector renders archetypes, collapsible advanced toggle, and auto-expands custom blocks', () => {
  Service.state = createInitialState();
  const ctx = makeInspectorCtx();
  const targets = [{ id: 'attrs', label: 'Atributos' }];

  const attrBlk = { id: 'b-attr', kind: 'number', key: 'fue', label: 'Fuerza', tabId: 'attrs', valueMode: 'manual', rollMode: 'base' };
  const attrHtml = ctx.renderBlockInspector(Service.state, attrBlk, targets);
  assert.match(attrHtml, /data-blk-archetype="attr"/);
  assert.match(attrHtml, /data-blk-toggle-adv="b-attr"/);
  assert.doesNotMatch(attrHtml, /data-blk-valuemode=/, 'Advanced controls stay collapsed by default for standard archetypes');

  ctx.sysInspectorAdvState = { 'b-attr': true };
  const attrAdvHtml = ctx.renderBlockInspector(Service.state, attrBlk, targets);
  assert.match(attrAdvHtml, /data-blk-valuemode=/, 'Advanced controls render when toggled open');

  const customBlk = { id: 'b-calc', kind: 'number', key: 'ca', label: 'CA', tabId: 'attrs', valueMode: 'calc', calcFormula: '10+@des', rollMode: 'none' };
  const customHtml = ctx.renderBlockInspector(Service.state, customBlk, targets);
  assert.match(customHtml, /Personalizado/);
  assert.match(customHtml, /data-blk-valuemode=/, 'Custom blocks auto-expand advanced options');

  const calcResBlk = { id: 'r-calc', kind: 'resource', key: 'mana', label: 'Maná', tabId: 'attrs', maxMode: 'calc', maxFormula: '10+@int' };
  const calcResHtml = ctx.renderBlockInspector(Service.state, calcResBlk, targets);
  assert.match(calcResHtml, /Fórmula de máximo \(fx\)/);
  assert.doesNotMatch(calcResHtml, /data-blk-edit="max"/);

  const freeResBlk = { id: 'r-free', kind: 'resource', key: 'oro', label: 'Oro', tabId: 'attrs', maxMode: 'free' };
  const freeResHtml = ctx.renderBlockInspector(Service.state, freeResBlk, targets);
  assert.doesNotMatch(freeResHtml, /data-blk-edit="max"/);
  assert.doesNotMatch(freeResHtml, /Sin tope fijo/);
});
