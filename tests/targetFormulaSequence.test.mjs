import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};

const { Selector } = await import('../js/core/selector.js?v=20261224c1');
const { Service } = await import('../js/core/service.js?v=20261224c1');
const { createInitialState } = await import('../js/core/model.js?v=20261224c1');

function makeTestState() {
  const st = createInitialState();
  st.role = 'gm';
  st.sheetSchema = [
    { key: 'str', label: 'FUE', alias: 'fue' },
    { key: 'int', label: 'INT', alias: 'int' }
  ];
  st.systemConfig = {
    ...(st.systemConfig || {}),
    rollFormula: '1d20+@stat',
    stats: [
      { key: 'str', label: 'FUE', alias: 'fue' },
      { key: 'int', label: 'INT', alias: 'int' }
    ]
  };
  st.tokens = [
    { id: 't1', name: 'Mago', x: 100, y: 100, stats: { str: 0, int: 4 } }
  ];
  st.dice = {
    ...(st.dice || {}),
    modifier: 10,
    hand: [6, 6],
    history: [],
    style: { ...(st.dice?.style || {}) }
  };
  return st;
}

test('normalizeItemSchema preserves numeric maxTargets and targetFormula on targets steps', () => {
  const legacy = Selector.normalizeItemSchema({
    name: 'Proyectil',
    steps: [{ type: 'targets', label: 'Objetivos', shape: 'targets', maxTargets: 3 }]
  });
  assert.equal(legacy.steps.length, 1);
  assert.equal(legacy.steps[0].maxTargets, 3);
  assert.equal(legacy.steps[0].targetFormula, undefined);

  const withFormula = Selector.normalizeItemSchema({
    name: 'Rayo caótico',
    steps: [{ type: 'targets', label: 'Objetivos', shape: 'targets', maxTargets: 1, targetFormula: '  1d3+1  ' }]
  });
  assert.equal(withFormula.steps[0].targetFormula, '1d3+1');

  const stringMax = Selector.normalizeItemSchema({
    name: 'Cadena',
    steps: [{ type: 'targets', label: 'Objetivos', shape: 'targets', maxTargets: ' 1d2 ' }]
  });
  assert.equal(stringMax.steps[0].targetFormula, '1d2');
  assert.equal(stringMax.steps[0].maxTargets, 1);
});

test('executeSequenceStep with numeric maxTargets sets maxTargets without calling rollFormula', () => {
  const prevState = Service.state;
  const prevRollFormula = Service.rollFormula;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;

  try {
    let rolled = 0;
    Service.notify = () => {};
    Service.recordEvent = () => {};
    Service.rollFormula = () => {
      rolled += 1;
      return { total: 1 };
    };
    Service.state = makeTestState();

    Service.startItemSequence('t1', {
      name: 'Bendición',
      steps: [{ type: 'targets', label: 'Objetivos', shape: 'targets', maxTargets: 3 }]
    });

    assert.equal(rolled, 0);
    assert.equal(Service.state.areaSelectConfig.maxTargets, 3);
    assert.equal(Service.state.areaSelectConfig.targetFormula, '');
  } finally {
    Service.state = prevState;
    Service.rollFormula = prevRollFormula;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
  }
});

test('executeSequenceStep with dice targetFormula rolls with ignoreTray, clamps 1..20, and ignores tray modifier/hand', () => {
  const prevState = Service.state;
  const prevRollFormula = Service.rollFormula;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;
  const prevBroadcastRoll = Service.broadcastRoll;

  try {
    Service.notify = () => {};
    Service.recordEvent = () => {};
    Service.broadcastRoll = () => {};

    // Part A: spy on rollFormula options and verify clamp [1..20]
    const calls = [];
    let mockTotal = 0;
    Service.rollFormula = (formula, actor, label, msg, opts) => {
      calls.push({ formula, actorId: actor?.id, label, opts });
      return { total: mockTotal };
    };
    Service.state = makeTestState();

    Service.startItemSequence('t1', {
      name: 'Descarga',
      steps: [{ type: 'targets', label: 'Objetivos', shape: 'targets', targetFormula: '1d2' }]
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].formula, '1d2');
    assert.equal(calls[0].opts.resultMode, 'sum');
    assert.equal(calls[0].opts.ignoreTray, true);
    assert.equal(calls[0].opts.silent, false);
    assert.equal(Service.state.areaSelectConfig.maxTargets, 1);
    assert.equal(Service.state.areaSelectConfig.targetFormula, '1d2');

    mockTotal = 35;
    Service.executeSequenceStep(0);
    assert.equal(Service.state.areaSelectConfig.maxTargets, 20);

    // Part B: real rollFormula ignores active dice.modifier (10) and dice.hand ([6, 6])
    Service.rollFormula = prevRollFormula;
    Service.state = makeTestState();
    Service.startItemSequence('t1', {
      name: 'Doble impacto',
      steps: [{ type: 'targets', label: 'Objetivos', shape: 'targets', targetFormula: '1d3+1' }]
    });

    const maxT = Service.state.areaSelectConfig.maxTargets;
    assert.ok(maxT >= 2 && maxT <= 4, `Expected 1d3+1 in [2..4] ignoring tray +10/hand, got ${maxT}`);
    assert.deepEqual(Service.state.dice.hand, [6, 6]);
    assert.equal(Service.state.areaSelectConfig.targetFormula, '1d3+1');
  } finally {
    Service.state = prevState;
    Service.rollFormula = prevRollFormula;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
    Service.broadcastRoll = prevBroadcastRoll;
  }
});

test('executeSequenceStep with stat-only targetFormula evaluates silently without adding roll history', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;

  try {
    Service.notify = () => {};
    Service.recordEvent = () => {};
    Service.state = makeTestState();
    const initialHistLen = Service.state.dice.history.length;

    Service.startItemSequence('t1', {
      name: 'Vínculo Arcano',
      steps: [{ type: 'targets', label: 'Objetivos', shape: 'targets', targetFormula: '@int' }]
    });

    assert.equal(Service.state.areaSelectConfig.maxTargets, 4);
    assert.equal(Service.state.areaSelectConfig.targetFormula, '@int');
    assert.equal(Service.state.dice.history.length, initialHistLen);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
  }
});

test('re-executing targets step re-rolls targetFormula and updates maxTargets', () => {
  const prevState = Service.state;
  const prevRollFormula = Service.rollFormula;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;

  try {
    Service.notify = () => {};
    Service.recordEvent = () => {};
    const totals = [2, 5];
    let idx = 0;
    Service.rollFormula = () => ({ total: totals[idx++] ?? 1 });
    Service.state = makeTestState();

    Service.startItemSequence('t1', {
      name: 'Rebote',
      steps: [{ type: 'targets', label: 'Objetivos', shape: 'targets', targetFormula: '1d6' }]
    });
    assert.equal(Service.state.areaSelectConfig.maxTargets, 2);

    Service.executeSequenceStep(0);
    assert.equal(Service.state.areaSelectConfig.maxTargets, 5);
  } finally {
    Service.state = prevState;
    Service.rollFormula = prevRollFormula;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
  }
});

test('coin / d2 summary maps 1 -> ✕ Cruz (1) and 2 -> ★ Cara (2), and rollCoin/rollSingleHandDie/moneda produce {1, 2}', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;
  const prevBroadcastRoll = Service.broadcastRoll;

  try {
    Service.notify = () => {};
    Service.recordEvent = () => {};
    Service.broadcastRoll = () => {};
    Service.state = makeTestState();

    const tailsSummary = Service.computeRollSummary([{ kind: 'coin', sides: 2, chosen: 1 }], 0, 'sum');
    assert.equal(tailsSummary.headline, '✕ Cruz · 1');
    assert.equal(tailsSummary.detail, '✕ Cruz (1)');
    assert.equal(tailsSummary.total, 1);

    const headsSummary = Service.computeRollSummary([{ kind: 'coin', sides: 2, chosen: 2 }], 0, 'sum');
    assert.equal(headsSummary.headline, '★ Cara · 2');
    assert.equal(headsSummary.detail, '★ Cara (2)');
    assert.equal(headsSummary.total, 2);

    const multiSummary = Service.computeRollSummary([
      { sides: 2, chosen: 2 },
      { sides: 2, chosen: 1 }
    ], 0, 'sum');
    assert.equal(multiSummary.headline, '1★ · 1✕');
    assert.equal(multiSummary.total, 3);

    for (let i = 0; i < 20; i += 1) {
      const handDie = Service.rollSingleHandDie(2);
      assert.ok(handDie.chosen === 1 || handDie.chosen === 2, `Expected hand d2 in {1, 2}, got ${handDie.chosen}`);

      const coinRoll = Service.rollCoin();
      assert.ok(coinRoll.chosen === 1 || coinRoll.chosen === 2, `Expected rollCoin in {1, 2}, got ${coinRoll.chosen}`);
      assert.equal(coinRoll.headline, coinRoll.chosen === 2 ? '★ Cara · 2' : '✕ Cruz · 1');

      const formulaCoin = Service.rollFormula('1moneda', null, '', '', { silent: true });
      assert.ok(formulaCoin.total === 1 || formulaCoin.total === 2, `Expected 1moneda in {1, 2}, got ${formulaCoin.total}`);
      assert.ok(formulaCoin.dice[0].chosen === 1 || formulaCoin.dice[0].chosen === 2);
    }
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
    Service.broadcastRoll = prevBroadcastRoll;
  }
});

test('Dice3DEngine and presenceView map coin value 1 -> ✕ and 2 -> ★', () => {
  const engineSrc = fs.readFileSync(new URL('../js/services/dice3dEngine.js', import.meta.url), 'utf8');
  assert.match(engineSrc, /Number\(item\.value\)\s*>=\s*2/);
  assert.doesNotMatch(engineSrc, /item\.kind === 'coin' \|\| sides === 2[\s\S]{0,160}Number\(item\.value\)\s*>=\s*1/);

  const presenceSrc = fs.readFileSync(new URL('../js/ui/presenceView.js', import.meta.url), 'utf8');
  assert.match(presenceSrc, /Number\(d\.chosen\)\s*===\s*2/);
  assert.match(presenceSrc, /\?\s*'★2'\s*:\s*'✕1'/);
});

test('1d3 is NOT hijacked as Fudge (dF) in computeRollSummary or Dice3DEngine', () => {
  const prevState = Service.state;
  try {
    Service.state = makeTestState();

    const d3Summary = Service.computeRollSummary([{ sides: 3, chosen: 2 }], 0, 'sum');
    assert.equal(d3Summary.headline, '2');
    assert.equal(d3Summary.detail, 'Natural: 2');
    assert.equal(d3Summary.total, 2);

    const fudgeSummary = Service.computeRollSummary([{ kind: 'fudge', sides: 3, chosen: 1 }], 0, 'sum');
    assert.equal(fudgeSummary.headline, '+1');
    assert.equal(fudgeSummary.detail, '1dF [+]');

    const engineSrc = fs.readFileSync(new URL('../js/services/dice3dEngine.js', import.meta.url), 'utf8');
    assert.doesNotMatch(engineSrc, /item\.kind === 'fudge' \|\| sides === 3/);
    assert.match(engineSrc, /else if \(sides === 3\)/);
  } finally {
    Service.state = prevState;
  }
});

test('coin + modifier (1d2+1) shows total including modifier in computeRollSummary and presenceView', () => {
  const prevState = Service.state;
  try {
    Service.state = makeTestState();

    const tailsPlusOne = Service.computeRollSummary([{ sides: 2, chosen: 1 }], 1, 'sum');
    assert.equal(tailsPlusOne.total, 2);
    assert.equal(tailsPlusOne.headline, '✕ Cruz · 2');

    const headsPlusOne = Service.computeRollSummary([{ sides: 2, chosen: 2 }], 1, 'sum');
    assert.equal(headsPlusOne.total, 3);
    assert.equal(headsPlusOne.headline, '★ Cara · 3');

    const presenceSrc = fs.readFileSync(new URL('../js/ui/presenceView.js', import.meta.url), 'utf8');
    assert.match(presenceSrc, /allCoins && diceList\.length === 1 && modNum === 0/);
  } finally {
    Service.state = prevState;
  }
});

test('useTokenInventoryItem resolves dynamic maxUsesFormula when depleted', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;
  try {
    Service.notify = () => {};
    Service.recordEvent = () => {};
    Service.state = makeTestState();
    const tok = Service.state.tokens[0];
    tok.stats.int = 2;

    const { item } = Service.equipItemToToken(tok.id, {
      name: 'Orbe',
      kind: 'ability',
      usageMode: 'charges',
      maxUses: 1,
      maxUsesFormula: '@int'
    });
    assert.equal(item.maxUses, 2);
    Service.adjustTokenItemUses(tok.id, item.uid, -2);
    assert.equal(item.uses, 0);

    tok.stats.int = 5;
    const msg = Service.useTokenInventoryItem(tok.id, item.uid);
    assert.match(msg, /sin cargas \(0\/5\)/);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
  }
});
