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

const { createInitialState } = await import('../js/core/model.js?v=20261227a1');
const { Selector } = await import('../js/core/selector.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { parseDiceTerm, evaluateDiceTerm, extractFormulaDiceTerms } = await import('../js/utils/diceTermModel.js?v=20261227a1');
const { humanizeFormula } = await import('../js/utils/formulaHumanizerModel.js?v=20261227a1');
const { parseFormulaToHand } = await import('../js/utils/armedRollModel.js?v=20261227a1');
const { BlockInspectorViewMethods } = await import('../js/ui/blockInspectorView.js?v=20261227a1');

test('Selector.getSystemDiceRoles normalizes up to 2 dice roles and clamps alertOn', () => {
  const state = createInitialState();
  assert.deepEqual(Selector.getSystemDiceRoles(state), []);

  state.systemConfig.diceRoles = [
    { key: 'Esperanza', label: 'Esperanza', color: '#f59e0b', alertOn: 0 },
    { label: 'Estrés', color: 'bad', alertOn: 150 },
    { label: 'Extra', color: '#22c55e', alertOn: 1 }
  ];
  const roles = Selector.getSystemDiceRoles(state);
  assert.equal(roles.length, 2);
  assert.deepEqual(roles[0], { key: 'esperanza', label: 'Esperanza', color: '#f59e0b', alertOn: 0 });
  assert.deepEqual(roles[1], { key: 'estres', label: 'Estrés', color: '#a855f7', alertOn: 100 });
});

test('parseDiceTerm, extractFormulaDiceTerms, and evaluateDiceTerm support [role] tags', () => {
  const term = parseDiceTerm('1', '12', '', 'esperanza');
  assert.equal(term.count, 1);
  assert.equal(term.sides, 12);
  assert.equal(term.roleKey, 'esperanza');
  assert.equal(term.hasModifiers, true);

  const extracted = extractFormulaDiceTerms('1d12[esperanza] + 1d12[miedo] + 2');
  assert.equal(extracted.hasAdvanced, true);
  assert.equal(extracted.terms.length, 2);
  assert.equal(extracted.terms[0].roleKey, 'esperanza');
  assert.equal(extracted.terms[1].roleKey, 'miedo');

  const roleMap = new Map([['esperanza', { key: 'esperanza', label: 'Esperanza', color: '#f59e0b', alertOn: 0 }]]);
  const res = evaluateDiceTerm(term, { roleMap, rng: () => 0.5 });
  assert.equal(res.dice[0].colorHex, '#f59e0b');
  assert.equal(res.dice[0].roleKey, 'esperanza');
  assert.equal(res.dice[0].roleLabel, 'Esperanza');
  assert.equal(res.dice[0].roleColor, '#f59e0b');
});

test('Daggerheart-style Dual comparison evaluates Con Esperanza, Con Miedo, and Crítico on tie', () => {
  const state = createInitialState();
  state.systemConfig.compareDiceRoles = true;
  state.systemConfig.diceRoles = [
    { key: 'esperanza', label: 'Esperanza', color: '#f59e0b', alertOn: 0 },
    { key: 'miedo', label: 'Miedo', color: '#a855f7', alertOn: 0 }
  ];
  const outcome = Selector.getSystemOutcomeConfig(state);
  const diceRoles = Selector.getSystemDiceRoles(state);

  const hopeWin = Service.computeRollSummary(
    [{ sides: 12, chosen: 9, roleKey: 'esperanza' }, { sides: 12, chosen: 4, roleKey: 'miedo' }],
    2,
    'sum',
    6,
    { outcome, diceRoles }
  );
  assert.equal(hopeWin.total, 15);
  assert.equal(hopeWin.outcomeTag, 'Con Esperanza');
  assert.equal(hopeWin.outcomeTone, 'success');
  assert.equal(hopeWin.isCrit, false);

  const fearWin = Service.computeRollSummary(
    [{ sides: 12, chosen: 3, roleKey: 'esperanza' }, { sides: 12, chosen: 10, roleKey: 'miedo' }],
    2,
    'sum',
    6,
    { outcome, diceRoles }
  );
  assert.equal(fearWin.total, 15);
  assert.equal(fearWin.outcomeTag, 'Con Miedo');
  assert.equal(fearWin.outcomeTone, 'partial');
  assert.equal(fearWin.isCrit, false);

  const tieCrit = Service.computeRollSummary(
    [{ sides: 12, chosen: 7, roleKey: 'esperanza' }, { sides: 12, chosen: 7, roleKey: 'miedo' }],
    2,
    'sum',
    6,
    { outcome, diceRoles }
  );
  assert.equal(tieCrit.total, 16);
  assert.equal(tieCrit.isCrit, true);
  assert.equal(tieCrit.outcomeTag, 'Crítico');
  assert.equal(tieCrit.outcomeTone, 'success');
});

test('Alien/V5-style Risk die triggers alert when matching alertOn value', () => {
  const state = createInitialState();
  state.systemConfig.diceRoles = [{ key: 'estres', label: 'Estrés', color: '#ef4444', alertOn: 1 }];
  const outcome = Selector.getSystemOutcomeConfig(state);
  const diceRoles = Selector.getSystemDiceRoles(state);

  const riskHit = Service.computeRollSummary(
    [{ sides: 6, chosen: 6 }, { sides: 6, chosen: 1, roleKey: 'estres' }],
    0,
    'success',
    6,
    { outcome, diceRoles }
  );
  assert.equal(riskHit.total, 1);
  assert.match(riskHit.detail, /Estrés/);
  assert.equal(riskHit.outcomeTag, '¡Estrés!');
  assert.equal(riskHit.outcomeTone, 'fail');

  const safeRoll = Service.computeRollSummary(
    [{ sides: 6, chosen: 6 }, { sides: 6, chosen: 4, roleKey: 'estres' }],
    0,
    'success',
    6,
    { outcome, diceRoles }
  );
  assert.equal(safeRoll.total, 1);
  assert.equal(safeRoll.outcomeTag, '');
});

test('humanizeFormula and appendTokenToFormula support [role] tags cleanly', () => {
  const h = humanizeFormula('1d12[esperanza]+1d12[miedo]', []);
  assert.match(h.summary, /1d12 \(esperanza\)/);
  assert.match(h.summary, /1d12 \(miedo\)/);
  assert.deepEqual(h.warnings, []);

  assert.equal(Selector.appendTokenToFormula('1d12+@fue', '[esperanza]'), '1d12[esperanza]+@fue');
  assert.equal(Selector.appendTokenToFormula('1d12[miedo]+@fue', '[esperanza]'), '1d12[esperanza]+@fue');
});

test('parseFormulaToHand, resolveFormulaExpression, and BlockInspectorViewMethods handle [role] edge cases', () => {
  const armed = parseFormulaToHand('1d12[rol1]+2');
  assert.deepEqual(armed.hand, [12]);
  assert.equal(armed.modifier, 2);

  const parenArmed = parseFormulaToHand('(2)d6[estres]+1');
  assert.deepEqual(parenArmed.hand, [6, 6]);
  assert.equal(parenArmed.modifier, 1);

  assert.equal(Service.resolveFormulaExpression('(@str)d6[estres]', { stats: { str: 3 } }), '3d6[estres]');

  const stateWithRoles = createInitialState();
  stateWithRoles.systemConfig.diceRoles = [{ key: 'esperanza', label: 'Esperanza', color: '#f59e0b', alertOn: 0 }];
  const ctx = {
    ...BlockInspectorViewMethods,
    escapeHtml: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  };
  const html = ctx.renderFormulaChipsBar(stateWithRoles, {
    opAttr: 'data-sys-base-op',
    opVal: '+',
    dieAttr: 'data-sys-base-die',
    statAttr: 'data-sys-base-stat',
    tokAttr: 'data-sys-base-tok'
  });
  assert.match(html, /data-sys-base-tok="\[esperanza\]"/);
});
