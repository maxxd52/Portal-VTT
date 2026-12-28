import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};

const {
  normalizeConditionMeta,
  formatConditionPipLabel,
  formatConditionMetaSummary,
  tickTokenConditionsOnRoundAdvance
} = await import('../js/utils/conditionMetaModel.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { collectRollAlerts } = await import('../js/utils/rollAlertsModel.js?v=20261227a1');

test('conditionMetaModel normalizes, formats, and ticks round durations cleanly', () => {
  const norm = normalizeConditionMeta(
    {
      exhaustion: { stacks: 150, rounds: 2 },
      prone: { stacks: 0, rounds: 0 },
      stale: { rounds: 5 }
    },
    ['exhaustion', 'prone']
  );
  assert.deepEqual(norm, { exhaustion: { stacks: 99, rounds: 2 } });

  assert.equal(formatConditionPipLabel({ stacks: 3, rounds: 2 }), '3');
  assert.equal(formatConditionPipLabel({ stacks: 0, rounds: 2 }), '2r');
  assert.equal(formatConditionPipLabel({ stacks: 0, rounds: 0 }), '');

  assert.equal(formatConditionMetaSummary({ stacks: 3, rounds: 2 }), 'Nv.3 · 2r');
  assert.equal(formatConditionMetaSummary({ stacks: 2 }), 'Nv.2');
  assert.equal(formatConditionMetaSummary({ rounds: 4 }), '4r');
  assert.equal(formatConditionMetaSummary({}), '');

  const tokens = [
    {
      id: 't1',
      name: 'Hero',
      conditions: ['stunned', 'exhaustion'],
      conditionMeta: { stunned: { rounds: 1 }, exhaustion: { stacks: 2 } }
    }
  ];
  const tick1 = tickTokenConditionsOnRoundAdvance(tokens, 1);
  assert.equal(tick1.changed, true);
  assert.equal(tick1.expired.length, 1);
  assert.equal(tick1.expired[0].condKey, 'stunned');
  assert.deepEqual(tokens[0].conditions, ['exhaustion']);
  assert.deepEqual(tokens[0].conditionMeta, { exhaustion: { stacks: 2 } });
});

test('Service conditionMeta CRUD, toggleTokenCondition cleanup, and combat round tick', () => {
  Service.resetBoard?.();
  Service.state.role = 'gm';
  const tokA = { id: 'tok-a', name: 'A', kind: 'pc', x: 1, y: 1, hp: 20, maxHp: 20, conditions: [] };
  const tokB = { id: 'tok-b', name: 'B', kind: 'enemy', x: 2, y: 1, hp: 20, maxHp: 20, conditions: [] };
  Service.state.tokens = [tokA, tokB];

  Service.setTokenConditionMeta('tok-a', 'poisoned', { rounds: 2, stacks: 3 });
  assert.equal(tokA.conditions.includes('poisoned'), true);
  assert.deepEqual(tokA.conditionMeta.poisoned, { rounds: 2, stacks: 3 });

  Service.adjustTokenConditionMeta('tok-a', 'poisoned', 'stacks', -3);
  assert.deepEqual(tokA.conditionMeta.poisoned, { rounds: 2 });

  // Combat round advance: Round 1 -> Round 2 decrements 2 -> 1, prevTurn does NOT decrement
  Service.state.combat = {
    active: true,
    round: 1,
    turnIndex: 1,
    order: [
      { kind: 'token', tokenId: 'tok-a', init: 15 },
      { kind: 'token', tokenId: 'tok-b', init: 10 }
    ]
  };
  Service.stepCombatTurn(1); // Round 2
  assert.equal(Service.state.combat.round, 2);
  assert.equal(tokA.conditionMeta.poisoned.rounds, 1);

  Service.stepCombatTurn(-1); // Back to Round 1: must NOT decrement
  assert.equal(tokA.conditionMeta.poisoned.rounds, 1);

  Service.stepCombatTurn(1); // Round 2 again: 1 -> 0 => expired & removed
  assert.equal(tokA.conditions.includes('poisoned'), false);
  assert.equal(tokA.conditionMeta, undefined);

  // Manual toggleTokenCondition removes conditionMeta
  Service.setTokenConditionMeta('tok-a', 'stunned', { stacks: 2 });
  Service.toggleTokenCondition('tok-a', 'stunned');
  assert.equal(tokA.conditions.includes('stunned'), false);
  assert.equal(tokA.conditionMeta, undefined);
});

test('collectRollAlerts includes conditionMeta summary in status alert label', () => {
  const alerts = collectRollAlerts(
    {
      tok: {
        id: 't1',
        conditions: ['exhaustion'],
        conditionMeta: { exhaustion: { stacks: 2, rounds: 3 } },
        inventory: []
      },
      statusDefs: [{ key: 'exhaustion', label: 'Agotamiento', color: '#f59e0b', note: 'Desventaja' }]
    },
    { source: 'sheet', statKey: 'str', label: 'Fuerza' }
  );
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].label, 'Agotamiento (Nv.2 · 3r)');
});

test('worldRedaction preserves conditionMeta in redactTokenForNonOwner and mergeRedactedTokensPreservingGmPrivate', async () => {
  const { redactTokenForNonOwner, mergeRedactedTokensPreservingGmPrivate } = await import('../js/utils/worldRedaction.js?v=20261227a1');
  const tok = {
    id: 'tok-red',
    name: 'Golem',
    conditions: ['poisoned'],
    conditionMeta: { poisoned: { stacks: 2, rounds: 3 } },
    x: 10,
    y: 10
  };
  const redacted = redactTokenForNonOwner(tok);
  assert.deepEqual(redacted.conditionMeta, { poisoned: { stacks: 2, rounds: 3 } });

  const merged = mergeRedactedTokensPreservingGmPrivate(
    [{ id: 'tok-red', name: 'Golem', conditions: [], x: 0, y: 0 }],
    [{ id: 'tok-red', name: 'Golem', conditions: ['poisoned'], conditionMeta: { poisoned: { rounds: 2 } }, x: 5, y: 5, _redacted: true }]
  );
  assert.deepEqual(merged[0].conditionMeta, { poisoned: { rounds: 2 } });

  const cleared = mergeRedactedTokensPreservingGmPrivate(
    [{ id: 'tok-red', name: 'Golem', conditions: ['poisoned'], conditionMeta: { poisoned: { rounds: 2 } }, x: 0, y: 0 }],
    [{ id: 'tok-red', name: 'Golem', conditions: [], x: 5, y: 5, _redacted: true }]
  );
  assert.equal(cleared[0].conditionMeta, undefined);
});
