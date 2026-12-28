import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};

const { Selector } = await import('../js/core/selector.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { FormulaHelperViewMethods } = await import('../js/ui/formulaHelperView.js?v=20261227a1');

function resetMinimalState() {
  Service.state.role = 'gm';
  Service.state.dice = {
    hand: [],
    modifier: 0,
    resultMode: 'sum',
    successThreshold: 6,
    visibility: 'public',
    armedRoll: null,
    pendingCombinedUses: [],
    lastRoll: null,
    style: {}
  };
  Service.state.tokens = [];
  Service.state.events = [];
  Service.state.activeSequence = null;
}

/* ==========================================================================
   SLICE 1: resultTable post-roll interpreter in Tirada
   ========================================================================== */

test('S1: normalizeItemSchema preserves non-empty resultTable on roll steps and omits when empty', () => {
  const norm = Selector.normalizeItemSchema({
    name: 'Ataque de Mantícora',
    steps: [
      { type: 'roll', rollKind: 'self', label: 'Tabla', formula: '1d6', resultTable: '  1-2: Mordisco\n3-6: Aguijón  ' },
      { type: 'roll', rollKind: 'self', label: 'Sin tabla', formula: '1d20', resultTable: '   ' }
    ]
  });
  assert.equal(norm.steps[0].resultTable, '1-2: Mordisco\n3-6: Aguijón');
  assert.equal(norm.steps[1].resultTable, undefined);
});

test('S1: armFormulaToHand + rollHand resolves resultTable using rolled total and logs outcome', () => {
  resetMinimalState();
  const table = '1-2: Mordisco (2d6)\n3-4: Coletazo\n5-6: Aliento ácido';
  Service.armFormulaToHand('1d6', null, {
    label: 'Ataque de Dragón',
    resultTable: table
  });
  assert.equal(Service.state.dice.armedRoll.resultTable, table);

  // rng returning 0.7 on 1d6 -> Math.floor(0.7 * 6) + 1 = 5 -> "Aliento ácido"
  const roll = Service.throwDiceHand(null, null, { rng: () => 0.7 });
  assert.equal(roll.total, 5);
  assert.ok(roll.tableOutcome);
  assert.equal(roll.tableOutcome.text, 'Aliento ácido');
  assert.equal(roll.tableOutcome.rangeLabel, '5-6');
  assert.ok(Service.state.events.some((e) => String(e.detail).includes('Aliento ácido')));
});

test('S1: rollFormula attaches tableOutcome when opts.resultTable is provided and omits when empty', () => {
  resetMinimalState();
  const resWithTable = Service.rollFormula('1d4', null, 'Rasgo', '', {
    resultTable: '1: Escamas\n2: Alas\n3-4: Aliento',
    rng: () => 0.9 // 4 -> Aliento
  });
  assert.equal(resWithTable.total, 4);
  assert.equal(Service.state.dice.lastRoll.tableOutcome?.text, 'Aliento');

  const resNoTable = Service.rollFormula('1d4', null, 'Simple', '', { rng: () => 0.1 });
  assert.equal(resNoTable.tableOutcome, undefined);
  assert.equal(Service.state.dice.lastRoll.tableOutcome, undefined);
});

test('S1: extractWorldForSeat keeps enemy inventory items with resultTable redacted from players', () => {
  const state = {
    room: {},
    tokens: [
      {
        id: 'tok_enemy',
        name: 'Dragón',
        team: 'enemy',
        visible: true,
        inventory: [{ uid: 'inv1', name: 'Tabla de Ataques', steps: [{ type: 'roll', formula: '1d6', resultTable: '1-6: Fuego' }] }]
      }
    ],
    seats: [{ key: 'p1', role: 'player', name: 'Ana', claimedTokenId: '' }]
  };
  const world = Selector.extractWorldForSeat(state, 'p1');
  const enemy = world.tokens.find((t) => t.id === 'tok_enemy');
  assert.ok(enemy);
  assert.equal(enemy.inventory, undefined);
});

/* ==========================================================================
   SLICE 2: Roll-Under (<= objetivo) in Tirada
   ========================================================================== */

test('S2: normalizeItemSchema preserves targetFormula on rollUnder roll steps', () => {
  const norm = Selector.normalizeItemSchema({
    name: 'Estocada',
    steps: [
      { type: 'roll', rollKind: 'self', label: 'Espadas', formula: '1d20', resultMode: 'rollUnder', targetFormula: ' @espadas ' }
    ]
  });
  assert.equal(norm.steps[0].resultMode, 'rollUnder');
  assert.equal(norm.steps[0].targetFormula, '@espadas');
});

test('S2: executeSequenceStep resolves targetFormula against caster for rollUnder and classifies success/fail', () => {
  resetMinimalState();
  Service.state.systemConfig = { outcomeRule: 'high', rollUnderFractions: true };
  Service.state.tokens = [
    {
      id: 'tok_pc',
      name: 'Caballero',
      team: 'ally',
      stats: { espadas: 14 },
      inventory: [
        {
          uid: 'inv_sword',
          name: 'Espada',
          steps: [
            { type: 'roll', rollKind: 'self', label: 'Espadas', formula: '1d20', resultMode: 'rollUnder', targetFormula: '@espadas' }
          ]
        }
      ]
    }
  ];
  Service.startItemSequence('tok_pc', Service.state.tokens[0].inventory[0]);
  assert.equal(Service.state.dice.armedRoll.resultMode, 'rollUnder');
  assert.equal(Service.state.dice.armedRoll.target, 14);

  // rng 0.5 -> d20 = 11 (<= 14 -> success)
  const roll = Service.throwDiceHand(null, null, { rng: () => 0.5 });
  const summary = Service.computeRollSummary(roll.dice, roll.mod, roll.resultMode, roll.successThreshold, { target: roll.target });
  assert.equal(roll.total, 11);
  assert.equal(summary.outcomeTone, 'success');
});

/* ==========================================================================
   SLICE 3: Rondas / Cargas / Quitar in Modificar > Estado
   ========================================================================== */

test('S3: normalizeItemSchema preserves conditionAction, conditionRounds, conditionStacks on modify condition steps', () => {
  const norm = Selector.normalizeItemSchema({
    name: 'Veneno y Antídoto',
    steps: [
      { type: 'modify', effectMode: 'condition', conditionKey: 'poisoned', conditionAction: 'apply', conditionRounds: 3, conditionStacks: 2 },
      { type: 'modify', effectMode: 'condition', conditionKey: 'poisoned', conditionAction: 'remove' }
    ]
  });
  assert.equal(norm.steps[0].conditionAction, undefined); // default 'apply' omitted or kept clean
  assert.equal(norm.steps[0].conditionRounds, 3);
  assert.equal(norm.steps[0].conditionStacks, 2);
  assert.equal(norm.steps[1].conditionAction, 'remove');
});

test('S3: applySequenceConditionToAll applies rounds/stacks and remove clears condition without adding to clean tokens', () => {
  resetMinimalState();
  Service.state.tokens = [
    { id: 't1', name: 'A', conditions: [], conditionMeta: {} },
    { id: 't2', name: 'B', conditions: ['poisoned'], conditionMeta: { poisoned: { rounds: 1, stacks: 1 } } }
  ];

  // Apply poisoned with 3 rounds and 2 stacks to both
  Service.applySequenceConditionToAll(['t1', 't2'], 'poisoned', { action: 'apply', rounds: 3, stacks: 2 });
  assert.ok(Service.state.tokens[0].conditions.includes('poisoned'));
  assert.deepEqual(Service.state.tokens[0].conditionMeta.poisoned, { rounds: 3, stacks: 2 });
  assert.ok(Service.state.tokens[1].conditions.includes('poisoned'));
  assert.deepEqual(Service.state.tokens[1].conditionMeta.poisoned, { rounds: 3, stacks: 2 });

  // Remove poisoned from t2 only; t1 has it too, let's test removing from t1 and a clean t3
  Service.state.tokens.push({ id: 't3', name: 'C', conditions: [] });
  Service.applySequenceConditionToAll(['t2', 't3'], 'poisoned', { action: 'remove' });
  assert.equal(Service.state.tokens[1].conditions.includes('poisoned'), false);
  assert.equal(Service.state.tokens[1].conditionMeta?.poisoned, undefined);
  assert.equal(Service.state.tokens[2].conditions.includes('poisoned'), false);
});

test('Revision: applySequenceConditionToToken toggles OFF on second click even with rounds/stacks', () => {
  resetMinimalState();
  Service.state.tokens = [{ id: 't1', name: 'A', conditions: [], conditionMeta: {} }];
  Service.applySequenceConditionToToken('t1', 'poisoned', { action: 'apply', rounds: 3, stacks: 2 });
  assert.equal(Service.state.tokens[0].conditions.includes('poisoned'), true);
  assert.deepEqual(Service.state.tokens[0].conditionMeta.poisoned, { rounds: 3, stacks: 2 });

  Service.applySequenceConditionToToken('t1', 'poisoned', { action: 'apply', rounds: 3, stacks: 2 });
  assert.equal(Service.state.tokens[0].conditions.includes('poisoned'), false);
  assert.equal(Service.state.tokens[0].conditionMeta?.poisoned, undefined);
});

test('Revision: renderRollTargetInputHtml does not prefill ghost 6 from successThreshold', () => {
  const html = FormulaHelperViewMethods.renderRollTargetInputHtml.call(
    { escapeHtml: (s) => String(s || '') },
    0,
    { resultMode: 'rollUnder', successThreshold: 6, targetFormula: '' }
  );
  assert.match(html, /value=""/);
});
