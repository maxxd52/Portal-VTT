import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};

const { Selector } = await import('../js/core/selector.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');

function resetSystemState() {
  Service.state.role = 'gm';
  Service.state.room = { ...(Service.state.room || {}), systemLock: false };
  Service.state.systemConfig = {
    preset: 'free',
    rollFormula: '1d20+@stat',
    resultMode: 'sum',
    outcomeRule: 'high'
  };
  Service.state.dice = {
    hand: [],
    modifier: 0,
    resultMode: 'sum',
    successThreshold: 6,
    visibility: 'public'
  };
}

test('S1-RED: resolveSystemCapabilities defaults all capabilities to true for backward compatibility', async () => {
  const { resolveSystemCapabilities } = await import('../js/utils/systemCapabilitiesModel.js?v=20261227a1');
  const caps = resolveSystemCapabilities({});
  assert.equal(caps.rollUnder, true);
  assert.equal(caps.successPools, true);
  assert.equal(caps.diceRoles, true);
  assert.equal(caps.resultTables, true);
  assert.equal(caps.tagsAndAlerts, true);
  assert.equal(caps.conditionMeta, true);
  assert.equal(caps.sheetScoreAndSkill, true);
  assert.equal(caps.sheetDieAndClock, true);
});

test('S1-RED: getEnabledResultModeOptions filters disabled capabilities while preserving currentMode', () => {
  const state = {
    systemConfig: {
      capabilities: { rollUnder: false, successPools: false }
    }
  };
  const filtered = Selector.getEnabledResultModeOptions(state, { includeInherit: true });
  const keys = filtered.map(([k]) => k);
  assert.equal(keys.includes('inherit'), true);
  assert.equal(keys.includes('sum'), true);
  assert.equal(keys.includes('rollUnder'), false);
  assert.equal(keys.includes('success'), false);

  const preserved = Selector.getEnabledResultModeOptions(state, { includeInherit: true, currentMode: 'rollUnder' });
  assert.equal(preserved.some(([k]) => k === 'rollUnder'), true);
});

test('S1-RED: Service.applySystemArchetype configures d100, pbta, dual, pool, and d20 cleanly', () => {
  resetSystemState();
  assert.equal(Service.applySystemArchetype('d100'), true);
  assert.equal(Service.state.systemConfig.archetypeId, 'd100');
  assert.equal(Service.state.systemConfig.rollFormula, '1d100');
  assert.equal(Service.state.systemConfig.resultMode, 'rollUnder');
  assert.equal(Service.state.systemConfig.rollUnderFractions, true);
  assert.equal(Service.state.systemConfig.capabilities.rollUnder, true);
  assert.equal(Service.state.systemConfig.capabilities.successPools, false);

  assert.equal(Service.applySystemArchetype('dual'), true);
  assert.equal(Service.state.systemConfig.compareDiceRoles, true);
  assert.equal(Service.state.systemConfig.diceRoles.length, 2);

  assert.equal(Service.applySystemArchetype('pool'), true);
  assert.equal(Service.state.systemConfig.resultMode, 'success');
  assert.equal(Service.state.systemConfig.capabilities.successPools, true);

  assert.equal(Service.applySystemArchetype('pbta'), true);
  assert.equal(Service.state.systemConfig.outcomeRule, 'tiered');
  assert.equal(Service.state.systemConfig.rollFormula, '2d6+@stat');

  assert.equal(Service.applySystemArchetype('d20'), true);
  assert.equal(Service.state.systemConfig.rollFormula, '1d20+@stat');
  assert.equal(Service.state.systemConfig.resultMode, 'sum');
});

test('S1-RED: Service.updateSystemCapabilities toggles individual capabilities non-destructively', () => {
  resetSystemState();
  Service.updateSystemCapabilities({ resultTables: false, tagsAndAlerts: false });
  const caps = Selector.getSystemCapabilities(Service.state);
  assert.equal(caps.resultTables, false);
  assert.equal(caps.tagsAndAlerts, false);
  assert.equal(caps.rollUnder, true);
});

test('S2: renderSystemModal renders 3 rules sub-tabs, 5 archetypes, and capability switches', async () => {
  const { SystemOptionsViewMethods } = await import('../js/ui/systemOptionsView.js?v=20261227a1');
  const mockBody = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  const ctx = {
    ...SystemOptionsViewMethods,
    sysModalSection: 'rules',
    els: { systemModalBody: mockBody },
    escapeHtml: (s) => String(s ?? ''),
    renderStatusSymbolSvg: () => '',
    renderSystemPackageCard: () => ''
  };
  resetSystemState();
  ctx.renderSystemModal(Service.state);
  assert.match(mockBody.innerHTML, /data-sys-rules-subtab="profile"/);
  assert.match(mockBody.innerHTML, /data-sys-rules-subtab="dice"/);
  assert.match(mockBody.innerHTML, /data-sys-rules-subtab="table"/);
  assert.match(mockBody.innerHTML, /data-sys-archetype="d20"/);
  assert.match(mockBody.innerHTML, /data-sys-archetype="d100"/);
  assert.match(mockBody.innerHTML, /data-sys-cap="rollUnder"/);
  const rulesStart = mockBody.innerHTML.indexOf('data-sys-pane="rules"');
  const sheetStart = mockBody.innerHTML.indexOf('data-sys-pane="sheet"');
  const rulesSlice = mockBody.innerHTML.slice(rulesStart, sheetStart);
  assert.equal((rulesSlice.match(/<div\b/g) || []).length, (rulesSlice.match(/<\/div>/g) || []).length);
});

test('S3: BlockInspectorView renderFormulaEditor collapses chips by default and exposes fx + Probar', async () => {
  const { BlockInspectorViewMethods } = await import('../js/ui/blockInspectorView.js?v=20261227a1');
  const ctx = {
    ...BlockInspectorViewMethods,
    escapeHtml: (s) => String(s ?? '')
  };
  resetSystemState();
  const collapsed = ctx.renderFormulaEditor(Service.state, { formula: '1d20+@fue' }, 'Fórmula', '1d20');
  assert.match(collapsed, /data-blk-formula-toggle/);
  assert.match(collapsed, /data-blk-formula-test/);
  assert.doesNotMatch(collapsed, /data-blk-add-die/);

  ctx.blkFormulaHelperOpen = true;
  const expanded = ctx.renderFormulaEditor(Service.state, { formula: '1d20+@fue' }, 'Fórmula', '1d20');
  assert.match(expanded, /data-blk-add-die/);
});

test('S4: renderPassiveBonusInputHtml renders unified +/- toggle and preserves negative values', async () => {
  const { FormulaHelperViewMethods } = await import('../js/ui/formulaHelperView.js?v=20261227a1');
  const posHtml = FormulaHelperViewMethods.renderPassiveBonusInputHtml.call(
    { escapeHtml: (s) => String(s ?? '') },
    0,
    { passiveValue: 2, passiveFormula: '' }
  );
  assert.match(posHtml, /data-b-psign="0"/);
  assert.match(posHtml, />\+<\/button>/);

  const negHtml = FormulaHelperViewMethods.renderPassiveBonusInputHtml.call(
    { escapeHtml: (s) => String(s ?? '') },
    1,
    { passiveValue: -2, passiveFormula: '' }
  );
  assert.match(negHtml, /−<\/button>/);
  assert.match(negHtml, /value="2"/);
});

test('Revision: switching from dual to d20 clears diceRoles to []', () => {
  resetSystemState();
  Service.applySystemArchetype('dual');
  assert.equal(Service.state.systemConfig.diceRoles.length, 2);
  Service.applySystemArchetype('d20');
  assert.deepEqual(Service.state.systemConfig.diceRoles, []);
});

test('Revision: BlockInspector filters sheetScoreAndSkill and sheetDieAndClock non-destructively', async () => {
  const { BlockInspectorViewMethods } = await import('../js/ui/blockInspectorView.js?v=20261227a1');
  const ctx = {
    ...BlockInspectorViewMethods,
    escapeHtml: (s) => String(s ?? '')
  };
  resetSystemState();
  Service.updateSystemCapabilities({ sheetScoreAndSkill: false, sheetDieAndClock: false });

  const numHtml = ctx.renderBlockInspector(Service.state, { id: 'b1', kind: 'number', key: 'fue', label: 'Fuerza' }, []);
  assert.doesNotMatch(numHtml, /data-blk-archetype="score"/);
  assert.doesNotMatch(numHtml, /data-blk-archetype="skill"/);
  assert.doesNotMatch(numHtml, /data-blk-archetype="die"/);

  // Preserves existing archetype if already configured on block
  const existingScoreHtml = ctx.renderBlockInspector(Service.state, { id: 'b2', kind: 'number', key: 'des', label: 'Destreza', valueMode: 'score' }, []);
  assert.match(existingScoreHtml, /data-blk-archetype="score"/);

  const resHtml = ctx.renderBlockInspector(Service.state, { id: 'r1', kind: 'resource', key: 'hp', label: 'Salud', max: 10 }, []);
  assert.doesNotMatch(resHtml, /value="clock"/);
});

test('Revision: Pasivo +/- toggle flips passiveValue 0 to -1', async () => {
  const { ItemCreatorViewMethods } = await import('../js/ui/itemCreatorView.js?v=20261227a1');
  const blk = { type: 'modify', effectMode: 'passive', passiveMode: 'stat', passiveTarget: 'ac', passiveValue: 0, passiveFormula: '' };
  const btn = { dataset: { bPsign: '0' }, addEventListener: (_e, fn) => fn() };
  const mockBox = {
    querySelectorAll: (sel) => (sel === '[data-b-psign]' ? [btn] : [])
  };
  const ctx = {
    ...ItemCreatorViewMethods,
    creatorBlocks: [blk],
    els: { customItemForm: null },
    renderCreatorBlocks: () => {},
    bindFormulaHelperEvents: () => {}
  };
  ctx.bindCreatorBlockInputs(mockBox, []);
  assert.equal(blk.passiveValue, -1);
});
