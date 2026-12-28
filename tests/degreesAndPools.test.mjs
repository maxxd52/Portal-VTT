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
const { SystemOptionsViewMethods } = await import('../js/ui/systemOptionsView.js?v=20261227a1');

test('Selector.getSystemOutcomeConfig exposes and clamps critMargin, rollUnderFractions, doubleSuccessOnMax, and botchOnOne', () => {
  const state = createInitialState();
  const def = Selector.getSystemOutcomeConfig(state);
  assert.equal(def.critMargin, 0);
  assert.equal(def.rollUnderFractions, false);
  assert.equal(def.doubleSuccessOnMax, false);
  assert.equal(def.botchOnOne, false);

  state.systemConfig.critMargin = 99;
  state.systemConfig.rollUnderFractions = true;
  state.systemConfig.doubleSuccessOnMax = true;
  state.systemConfig.botchOnOne = true;
  const custom = Selector.getSystemOutcomeConfig(state);
  assert.equal(custom.critMargin, 50);
  assert.equal(custom.rollUnderFractions, true);
  assert.equal(custom.doubleSuccessOnMax, true);
  assert.equal(custom.botchOnOne, true);
});

test('PF2e-style critMargin evaluates crit/fumble by ±margin vs target', () => {
  const state = createInitialState();
  state.systemConfig.outcomeRule = 'high';
  state.systemConfig.critMargin = 10;
  const outcome = Selector.getSystemOutcomeConfig(state);

  const critRes = Service.computeRollSummary([{ sides: 20, chosen: 15 }], 10, 'sum', 6, { target: 15, outcome });
  assert.equal(critRes.total, 25);
  assert.equal(critRes.isCrit, true);
  assert.equal(critRes.isFumble, false);
  assert.equal(critRes.outcomeTag, 'Crítico');
  assert.equal(critRes.outcomeTone, 'success');

  const fumbleRes = Service.computeRollSummary([{ sides: 20, chosen: 4 }], 1, 'sum', 6, { target: 15, outcome });
  assert.equal(fumbleRes.total, 5);
  assert.equal(fumbleRes.isFumble, true);
  assert.equal(fumbleRes.isCrit, false);
  assert.equal(fumbleRes.outcomeTag, 'Pifia');
  assert.equal(fumbleRes.outcomeTone, 'fail');

  const passRes = Service.computeRollSummary([{ sides: 20, chosen: 10 }], 6, 'sum', 6, { target: 15, outcome });
  assert.equal(passRes.total, 16);
  assert.equal(passRes.isCrit, false);
  assert.equal(passRes.isFumble, false);
  assert.equal(passRes.outcomeTag, 'Éxito');
  assert.equal(passRes.outcomeTone, 'success');
});

test('CoC-style rollUnderFractions classifies Extremo (<=1/5), Difícil (<=1/2), Éxito, and Fallo', () => {
  const state = createInitialState();
  state.systemConfig.outcomeRule = 'low';
  state.systemConfig.rollUnderFractions = true;
  const outcome = Selector.getSystemOutcomeConfig(state);

  for (const mode of ['sum', 'rollUnder']) {
    const ext = Service.computeRollSummary([{ sides: 100, chosen: 10 }], 0, mode, 6, { target: 60, outcome });
    assert.equal(ext.outcomeTag, 'Extremo');
    assert.equal(ext.outcomeTone, 'success');

    const hard = Service.computeRollSummary([{ sides: 100, chosen: 25 }], 0, mode, 6, { target: 60, outcome });
    assert.equal(hard.outcomeTag, 'Difícil');
    assert.equal(hard.outcomeTone, 'success');

    const ok = Service.computeRollSummary([{ sides: 100, chosen: 55 }], 0, mode, 6, { target: 60, outcome });
    assert.equal(ok.outcomeTag, 'Éxito');
    assert.equal(ok.outcomeTone, 'success');

    const fail = Service.computeRollSummary([{ sides: 100, chosen: 70 }], 0, mode, 6, { target: 60, outcome });
    assert.equal(fail.outcomeTag, 'Fallo');
    assert.equal(fail.outcomeTone, 'fail');
  }
});

test('Success pools support doubleSuccessOnMax and botchOnOne in high and low modes', () => {
  const state = createInitialState();
  state.systemConfig.outcomeRule = 'high';
  state.systemConfig.doubleSuccessOnMax = true;
  state.systemConfig.botchOnOne = false;
  let outcome = Selector.getSystemOutcomeConfig(state);

  const dbl = Service.computeRollSummary(
    [{ sides: 10, chosen: 10 }, { sides: 10, chosen: 8 }, { sides: 10, chosen: 4 }],
    0,
    'success',
    8,
    { outcome }
  );
  assert.equal(dbl.total, 3);

  state.systemConfig.doubleSuccessOnMax = false;
  state.systemConfig.botchOnOne = true;
  outcome = Selector.getSystemOutcomeConfig(state);
  const botch = Service.computeRollSummary(
    [{ sides: 10, chosen: 8 }, { sides: 10, chosen: 1 }, { sides: 10, chosen: 4 }],
    0,
    'success',
    8,
    { outcome }
  );
  assert.equal(botch.total, 0);
  assert.equal(botch.isFumble, true);

  state.systemConfig.doubleSuccessOnMax = true;
  outcome = Selector.getSystemOutcomeConfig(state);
  const net = Service.computeRollSummary(
    [{ sides: 10, chosen: 10 }, { sides: 10, chosen: 1 }],
    0,
    'success',
    8,
    { outcome }
  );
  assert.equal(net.total, 1);
  assert.equal(net.isFumble, false);

  state.systemConfig.outcomeRule = 'low';
  outcome = Selector.getSystemOutcomeConfig(state);
  const lowPool = Service.computeRollSummary(
    [{ sides: 10, chosen: 1 }, { sides: 10, chosen: 10 }],
    0,
    'success',
    4,
    { outcome }
  );
  assert.equal(lowPool.total, 1);
});

test('systemOptionsView renders critMargin, rollUnderFractions, doubleSuccessOnMax, and botchOnOne controls', () => {
  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const mockBody = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  const ctx = {
    ...SystemOptionsViewMethods,
    sysModalSection: 'rules',
    sysBaseFormulaOp: '+',
    sysInitFormulaOp: '+',
    els: { systemModalBody: mockBody },
    escapeHtml: esc,
    renderStatusSymbolSvg: () => '',
    renderItemIconBadge: () => '',
    bindSystemModalEvents() {}
  };

  const stateHigh = createInitialState();
  stateHigh.systemConfig.mode = 'generic';
  stateHigh.systemConfig.outcomeRule = 'high';
  stateHigh.systemConfig.resultMode = 'success';
  ctx.renderSystemModal(stateHigh);
  assert.match(mockBody.innerHTML, /id="inpSysCritMargin"/);
  assert.match(mockBody.innerHTML, /id="chkSysDoubleSuccess"/);
  assert.match(mockBody.innerHTML, /id="chkSysBotchOnOne"/);

  const stateLow = createInitialState();
  stateLow.systemConfig.mode = 'generic';
  stateLow.systemConfig.outcomeRule = 'low';
  ctx.renderSystemModal(stateLow);
  assert.match(mockBody.innerHTML, /id="chkSysRollUnderFractions"/);
});
