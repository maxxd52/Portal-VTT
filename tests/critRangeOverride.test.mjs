import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};

const { Service } = await import('../js/core/service.js?v=20261227a1');
const { FormulaHelperViewMethods } = await import('../js/ui/formulaHelperView.js?v=20261227a1');

function faceRng(faces, sides) {
  let i = 0;
  return () => {
    const f = faces[i] ?? 1;
    i += 1;
    return (f - 0.5) / sides;
  };
}

test('computeRollSummary respects critThreshold and fumbleThreshold across high, low, rollUnder, and tiered rules', () => {
  const highOutcome = {
    outcomeRule: 'high',
    showCrits: true,
    tieredHigh: 10,
    tieredMid: 7,
    labels: { crit: 'Crítico', fumble: 'Pifia', success: 'Éxito', partial: 'Parcial', fail: 'Fallo' }
  };
  assert.equal(Service.computeRollSummary([{ sides: 20, chosen: 19 }], 0, 'sum', 6, { outcome: highOutcome }).isCrit, false);
  assert.equal(Service.computeRollSummary([{ sides: 20, chosen: 19 }], 0, 'sum', 6, { outcome: highOutcome, critThreshold: 19 }).isCrit, true);
  assert.equal(Service.computeRollSummary([{ sides: 20, chosen: 2 }], 0, 'sum', 6, { outcome: highOutcome }).isFumble, false);
  assert.equal(Service.computeRollSummary([{ sides: 20, chosen: 2 }], 0, 'sum', 6, { outcome: highOutcome, fumbleThreshold: 2 }).isFumble, true);

  // Overlap guard: crit wins over fumble
  const overlap = Service.computeRollSummary([{ sides: 20, chosen: 10 }], 0, 'sum', 6, {
    outcome: highOutcome,
    critThreshold: 10,
    fumbleThreshold: 10
  });
  assert.equal(overlap.isCrit, true);
  assert.equal(overlap.isFumble, false);

  // Low rule & rollUnder
  const lowOutcome = { ...highOutcome, outcomeRule: 'low' };
  assert.equal(Service.computeRollSummary([{ sides: 100, chosen: 5 }], 0, 'sum', 6, { outcome: lowOutcome }).isCrit, false);
  assert.equal(Service.computeRollSummary([{ sides: 100, chosen: 5 }], 0, 'sum', 6, { outcome: lowOutcome, critThreshold: 5 }).isCrit, true);
  assert.equal(Service.computeRollSummary([{ sides: 100, chosen: 96 }], 0, 'sum', 6, { outcome: lowOutcome, fumbleThreshold: 96 }).isFumble, true);

  const ru = Service.computeRollSummary([{ sides: 100, chosen: 5 }], 0, 'rollUnder', 50, {
    outcome: highOutcome,
    target: 50,
    critThreshold: 5
  });
  assert.equal(ru.isCrit, true);

  // Tiered rule
  const tieredOutcome = { ...highOutcome, outcomeRule: 'tiered' };
  assert.equal(Service.computeRollSummary([{ sides: 12, chosen: 11 }], 0, 'sum', 6, { outcome: tieredOutcome, critThreshold: 11 }).isCrit, true);
});

test('rollFormula and armFormulaToHand + throwDiceHand propagate critThreshold/fumbleThreshold (including kh/kl)', () => {
  Service.resetBoard?.();
  Service.state.role = 'gm';
  Service.state.dice.modifier = 0;
  Service.state.dice.resultMode = 'sum';

  Service.rollFormula('1d20', null, 'Espada', '', { critThreshold: 19, rng: faceRng([19], 20) });
  assert.equal(Service.state.dice.lastRoll.isCrit, true);
  assert.equal(Service.state.dice.lastRoll.critThreshold, 19);

  Service.armFormulaToHand('1d20', null, { source: 'sheet', label: 'Daga', critThreshold: 19, fumbleThreshold: 2 });
  const rCrit = Service.throwDiceHand(null, null, { rng: faceRng([19], 20) });
  assert.equal(rCrit.isCrit, true);

  Service.armFormulaToHand('1d20', null, { source: 'sheet', label: 'Daga', critThreshold: 19, fumbleThreshold: 2 });
  const rFumble = Service.throwDiceHand(null, null, { rng: faceRng([2], 20) });
  assert.equal(rFumble.isFumble, true);

  // Works with 2d20kh1
  Service.armFormulaToHand('2d20kh1', null, { source: 'sheet', label: 'Ventaja', critThreshold: 19 });
  const rKh = Service.throwDiceHand(null, null, { rng: faceRng([19, 4], 20) });
  assert.equal(rKh.isCrit, true);
});

test('sequenceService propagates critThreshold/fumbleThreshold and FormulaHelperViewMethods renders inputs', () => {
  Service.resetBoard?.();
  Service.state.role = 'gm';
  const tok = {
    id: 'tok-crit',
    name: 'Guerrero',
    kind: 'pc',
    x: 1,
    y: 1,
    hp: 20,
    maxHp: 20,
    ac: 14,
    stats: { str: 3, dex: 1, con: 2, int: 0, wis: 0, cha: 0 },
    inventory: [
      {
        uid: 'inv-crit',
        key: 'espada-crit',
        name: 'Estoque',
        kind: 'weapon',
        steps: [
          { type: 'roll', rollKind: 'self', label: 'Ataque', formula: '1d20+@str', critThreshold: 19, fumbleThreshold: 2 }
        ]
      }
    ]
  };
  Service.state.tokens = [tok];
  Service.startItemSequence(tok.id, tok.inventory[0]);
  assert.equal(Service.state.dice.armedRoll?.critThreshold, 19);
  assert.equal(Service.state.dice.armedRoll?.fumbleThreshold, 2);

  const html = FormulaHelperViewMethods.renderRollCritInputsHtml(0, { critThreshold: 19, fumbleThreshold: 2 });
  assert.match(html, /data-b-crit="0"/);
  assert.match(html, /data-b-fumble="0"/);
});
