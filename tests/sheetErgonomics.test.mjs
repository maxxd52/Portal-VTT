import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '' },
  innerWidth: 1280,
  innerHeight: 720
};
globalThis.localStorage = globalThis.localStorage || {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {}
};

import { createInitialState } from '../js/core/model.js?v=20261224c2';
import { Selector } from '../js/core/selector.js?v=20261224c2';
import {
  getTokenPassiveBonusBreakdown,
  formatPassiveBreakdownTooltip
} from '../js/utils/sheetSchemaSelector.js?v=20261224c2';

test('getTokenPassiveBonusBreakdown sums active numeric/formula passives and ignores inactive/alerts', () => {
  const tok = {
    id: 'tok-1',
    stats: { des: 3 },
    inventory: [
      {
        uid: 'i1',
        name: 'Escudo',
        active: true,
        passives: [{ target: 'ac', value: 2 }]
      },
      {
        uid: 'i2',
        name: 'Anillo',
        active: true,
        passives: [
          { target: 'ac', value: 1 },
          { mode: 'alert', scope: 'all', note: 'Aviso', bonusFormula: '+1d4' }
        ]
      },
      {
        uid: 'i3',
        name: 'Capa Inactiva',
        active: false,
        passives: [{ target: 'ac', value: 5 }]
      },
      {
        uid: 'i4',
        name: 'Maldición',
        active: true,
        passives: [{ target: 'ac', value: -1 }]
      },
      {
        uid: 'i5',
        name: 'Reflejos',
        active: true,
        passives: [{ target: 'ac', value: 0, formula: '@des' }]
      }
    ]
  };

  const breakdown = getTokenPassiveBonusBreakdown(tok, 'ac', (expr) => (expr === '@des' ? 3 : 0));
  assert.equal(breakdown.total, 5);
  assert.deepEqual(breakdown.sources, [
    { name: 'Escudo', value: 2 },
    { name: 'Anillo', value: 1 },
    { name: 'Maldición', value: -1 },
    { name: 'Reflejos', value: 3 }
  ]);

  assert.equal(
    formatPassiveBreakdownTooltip(breakdown),
    'Escudo (+2), Anillo (+1), Maldición (-1), Reflejos (+3)'
  );
  assert.equal(formatPassiveBreakdownTooltip({ total: 0, sources: [] }), '');
});

test('Selector.getTokenPassiveBonusBreakdown evaluates formulas against state', () => {
  const state = createInitialState();
  const tok = {
    id: 'tok-s',
    stats: { fue: 14 },
    inventory: [
      {
        uid: 'i-belt',
        name: 'Cinturón',
        active: true,
        passives: [{ target: 'ac', value: 0, formula: '@fue' }]
      }
    ]
  };
  const res = Selector.getTokenPassiveBonusBreakdown(state, tok, 'ac');
  assert.equal(res.total, 14);
  assert.deepEqual(res.sources, [{ name: 'Cinturón', value: 14 }]);
});

test('getTokenPassiveBonusBreakdown includes legacy acBonus and statTarget/statBonus items', () => {
  const tok = {
    id: 'tok-legacy',
    inventory: [
      { uid: 'l1', name: 'Escudo Antiguo', active: true, acBonus: 2 },
      { uid: 'l2', name: 'Guantes Antiguos', active: true, statTarget: 'fue', statBonus: 3 }
    ]
  };
  const acRes = getTokenPassiveBonusBreakdown(tok, 'ac');
  assert.equal(acRes.total, 2);
  assert.deepEqual(acRes.sources, [{ name: 'Escudo Antiguo', value: 2 }]);

  const fueRes = getTokenPassiveBonusBreakdown(tok, 'fue');
  assert.equal(fueRes.total, 3);
  assert.deepEqual(fueRes.sources, [{ name: 'Guantes Antiguos', value: 3 }]);
});
