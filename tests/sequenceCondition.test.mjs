import test from 'node:test';
import assert from 'node:assert/strict';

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

const { createInitialState } = await import('../js/core/model.js?v=20261223a3');
const { Selector } = await import('../js/core/selector.js?v=20261223a3');
const { Service } = await import('../js/core/service.js?v=20261223a3');
const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261223a3');
const {
  STEP_CONDITION_MODES,
  normalizeStepCondition,
  extractRollMetaForSequence,
  getLatestRollMeta,
  evaluateStepCondition,
  formatStepConditionLabel,
  findNextEligibleStepIndex,
  normalizeChoiceOptions,
  normalizeStepBranch,
  collectDeclaredBranches,
  isStepEligible,
  MAX_SEQUENCE_CALL_DEPTH,
  normalizeCallItemName,
  resolveCallableItem,
  canPushSequenceCall,
  renderStepConditionFieldsHtml,
  nextChoiceOptionId
} = await import('../js/utils/sequenceConditionModel.js?v=20261223a3');

test('Pure model: normalizeStepCondition, extractRollMetaForSequence, evaluateStepCondition, and findNextEligibleStepIndex', () => {
  assert.ok(Array.isArray(STEP_CONDITION_MODES) && STEP_CONDITION_MODES.length >= 8);
  assert.equal(normalizeStepCondition(null), null);
  assert.equal(normalizeStepCondition({ mode: 'always' }), null);
  assert.deepEqual(normalizeStepCondition({ mode: 'even' }), { mode: 'even' });
  assert.deepEqual(normalizeStepCondition({ mode: 'nat_gte', value: '16' }), { mode: 'nat_gte', value: 16 });
  assert.deepEqual(normalizeStepCondition({ mode: 'total_gte', value: 18 }), { mode: 'total_gte', value: 18 });

  const singleMeta = extractRollMetaForSequence({ total: 19, dice: [{ sides: 20, chosen: 14 }] });
  assert.deepEqual(singleMeta, { naturalDie: 14, dieSides: 20, isCrit: false, isFumble: false });

  const critMeta = extractRollMetaForSequence({ total: 25, dice: [{ sides: 20, chosen: 20 }] });
  assert.deepEqual(critMeta, { naturalDie: 20, dieSides: 20, isCrit: true, isFumble: false });

  const constMeta = extractRollMetaForSequence({ total: 7, dice: [] });
  assert.deepEqual(constMeta, { naturalDie: null, dieSides: 0, isCrit: false, isFumble: false });

  assert.equal(evaluateStepCondition(null, null).passed, true);
  assert.equal(evaluateStepCondition({ mode: 'even' }, { naturalDie: 14, total: 19 }).passed, true);
  assert.equal(evaluateStepCondition({ mode: 'odd' }, { naturalDie: 14, total: 19 }).passed, false);
  assert.equal(evaluateStepCondition({ mode: 'nat_gte', value: 16 }, { naturalDie: 16, total: 20 }).passed, true);
  assert.equal(evaluateStepCondition({ mode: 'nat_lte', value: 5 }, { naturalDie: 4, total: 9 }).passed, true);
  assert.equal(evaluateStepCondition({ mode: 'total_gte', value: 18 }, { naturalDie: 12, total: 18 }).passed, true);
  assert.equal(evaluateStepCondition({ mode: 'crit' }, { naturalDie: 20, isCrit: true }).passed, true);
  assert.equal(evaluateStepCondition({ mode: 'fumble' }, { naturalDie: 1, isFumble: true }).passed, true);
  assert.equal(evaluateStepCondition({ mode: 'even' }, null).passed, false);
  assert.equal(evaluateStepCondition({ mode: 'even' }, constMeta).passed, false);

  assert.equal(formatStepConditionLabel({ mode: 'even' }), 'Dado par');
  assert.equal(formatStepConditionLabel({ mode: 'nat_gte', value: 16 }), 'Dado ≥ 16');

  const stepResults = { 0: { total: 17, naturalDie: 14, dieSides: 20, isCrit: false, isFumble: false } };
  assert.deepEqual(getLatestRollMeta(stepResults, 2), stepResults[0]);

  const steps = [
    { type: 'roll', formula: '1d20+3' },
    { type: 'modify', when: { mode: 'odd' } },
    { type: 'modify', when: { mode: 'even' } }
  ];
  assert.equal(findNextEligibleStepIndex(steps, 1, stepResults), 2);
});

test('Selector.normalizeItemSchema preserves normalized step.when and omits always', () => {
  const norm = Selector.normalizeItemSchema({
    name: 'Embate flexible',
    steps: [
      { type: 'roll', formula: '1d20+@fue', when: { mode: 'always' } },
      { type: 'modify', effectMode: 'damage', when: { mode: 'even' } },
      { type: 'modify', effectMode: 'condition', conditionKey: 'prone', when: { mode: 'nat_gte', value: 16 } }
    ]
  });
  assert.equal('when' in norm.steps[0], false);
  assert.deepEqual(norm.steps[1].when, { mode: 'even' });
  assert.deepEqual(norm.steps[2].when, { mode: 'nat_gte', value: 16 });
});

test('SequenceService skips ineligible steps, records roll meta, avoids premature consume, and supports force override', () => {
  const origSend = RealtimeBridge.send;
  RealtimeBridge.send = () => {};
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    const hero = {
      id: 'hero-1',
      name: 'Korin',
      hp: 30,
      maxHp: 30,
      ac: 17,
      stats: { str: 3 },
      inventory: [
        {
          uid: 'inv-1',
          name: 'Espada flexible',
          kind: 'ability',
          uses: 1,
          maxUses: 1,
          steps: [
            { type: 'roll', label: 'Ataque', formula: '1d20+@str' },
            { type: 'modify', label: 'Solo impar', effectMode: 'condition', conditionKey: 'prone', when: { mode: 'odd' } },
            { type: 'modify', label: 'Solo par', effectMode: 'damage', amountFormula: '4', when: { mode: 'even' } }
          ]
        }
      ]
    };
    const foe = { id: 'foe-1', name: 'Goblin', hp: 12, maxHp: 12, ac: 13 };
    Service.state.tokens = [hero, foe];
    Service.state.selectedTokenId = foe.id;

    // Force deterministic roll returning even natural die (14)
    const origRollFormula = Service.rollFormula;
    Service.rollFormula = () => ({ total: 17, headline: '17', isDeckRoll: false, dice: [{ sides: 20, chosen: 14 }] });
    try {
      Service.startItemSequence(hero.id, hero.inventory[0], { deferConsume: true, invUid: 'inv-1' });
      const seq = Service.state.activeSequence;
      assert.equal(seq.stepResults[0].naturalDie, 14);
      assert.equal(seq.currentIndex, 0);

      // Next step (index 1, odd) should be skipped automatically, landing on index 2 (even)
      Service.executeSequenceStep(1);
      assert.equal(seq.currentIndex, 2);
      assert.ok(seq.skippedSteps[1], 'Step 1 should be recorded in skippedSteps');
      assert.equal(seq.skippedSteps[2], undefined);

      // Force override executes step 1 manually
      Service.executeSequenceStep(1, { force: true });
      assert.equal(seq.currentIndex, 1);
      assert.equal(seq.skippedSteps[1], undefined);
    } finally {
      Service.rollFormula = origRollFormula;
    }

    // Edge case: Step 0 itself has an unmet condition -> skips without consuming pendingUse
    const hero2 = {
      id: 'hero-2',
      name: 'Lyra',
      hp: 20,
      maxHp: 20,
      ac: 14,
      inventory: [
        {
          uid: 'inv-2',
          name: 'Reacción imposible',
          kind: 'ability',
          uses: 1,
          maxUses: 1,
          steps: [{ type: 'modify', label: 'Solo crit', effectMode: 'damage', amountFormula: '5', when: { mode: 'crit' } }]
        }
      ]
    };
    Service.state.tokens = [hero2, foe];
    Service.startItemSequence(hero2.id, hero2.inventory[0], { deferConsume: true, invUid: 'inv-2' });
    assert.equal(hero2.inventory[0].uses, 1, 'Skipped sequence must NOT consume item use');
    assert.ok(Service.state.activeSequence.skippedSteps[0]);
  } finally {
    RealtimeBridge.send = origSend;
  }
});

test('Phase 2 RED: choice options, branch tags, schema normalization, and Service.chooseSequenceBranch flow', () => {
  assert.deepEqual(normalizeChoiceOptions(null), [
    { id: 'a', label: 'Opción A' },
    { id: 'b', label: 'Opción B' }
  ]);
  assert.equal(normalizeChoiceOptions([
    { id: '1', label: 'Empujar' },
    { id: '2', label: 'Derribar' },
    { id: '3', label: 'Desarmar' },
    { id: '4', label: 'Aturdir' },
    { id: '5', label: 'Extra ignorada' }
  ]).length, 4);
  assert.equal(normalizeStepBranch('  b '), 'b');
  assert.equal(normalizeStepBranch(''), '');

  const branchSteps = [
    { type: 'choice', label: 'Táctica', options: [{ id: 'a', label: 'Empujar' }, { id: 'b', label: 'Derribar' }] },
    { type: 'modify', label: 'Empuje', branch: 'a' },
    { type: 'modify', label: 'Derribo', branch: 'b' },
    { type: 'modify', label: 'Común' }
  ];
  assert.deepEqual(collectDeclaredBranches(branchSteps), [
    { id: 'a', label: 'Empujar' },
    { id: 'b', label: 'Derribar' }
  ]);
  assert.equal(isStepEligible(branchSteps[1], 1, {}, 'b'), false);
  assert.equal(isStepEligible(branchSteps[2], 2, {}, 'b'), true);
  assert.equal(isStepEligible(branchSteps[3], 3, {}, 'b'), true);
  assert.equal(findNextEligibleStepIndex(branchSteps, 1, {}, 'b'), 2);

  const norm = Selector.normalizeItemSchema({
    name: 'Maniobra',
    steps: [
      { type: 'choice', options: [{ id: 'a', label: 'Empujar' }, { id: 'b', label: 'Derribar' }] },
      { type: 'modify', branch: 'b', effectMode: 'condition', conditionKey: 'prone' },
      { type: 'modify', branch: '   ', effectMode: 'damage', amountFormula: '3' }
    ]
  });
  assert.equal(norm.steps[0].type, 'choice');
  assert.equal(norm.steps[0].options.length, 2);
  assert.equal(norm.steps[1].branch, 'b');
  assert.equal('branch' in norm.steps[2], false);

  const origSend = RealtimeBridge.send;
  RealtimeBridge.send = () => {};
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    const hero = {
      id: 'hero-b',
      name: 'Korin',
      hp: 30,
      maxHp: 30,
      ac: 17,
      inventory: [{
        uid: 'inv-b',
        name: 'Maniobra táctica',
        kind: 'ability',
        uses: 1,
        maxUses: 1,
        steps: [
          { type: 'choice', label: 'Elegir maniobra', options: [{ id: 'a', label: 'Empujar' }, { id: 'b', label: 'Derribar' }] },
          { type: 'modify', label: 'Empuje', branch: 'a', effectMode: 'damage', amountFormula: '2' },
          { type: 'modify', label: 'Derribo', branch: 'b', effectMode: 'condition', conditionKey: 'prone' },
          { type: 'modify', label: 'Cierre común', effectMode: 'damage', amountFormula: '4' }
        ]
      }]
    };
    const foe = { id: 'foe-b', name: 'Orco', hp: 15, maxHp: 15, ac: 13 };
    Service.state.tokens = [hero, foe];
    Service.state.selectedTokenId = foe.id;

    Service.startItemSequence(hero.id, hero.inventory[0], { deferConsume: true, invUid: 'inv-b' });
    const seq = Service.state.activeSequence;
    assert.equal(seq.mode, 'choice');
    assert.equal(seq.currentIndex, 0);
    assert.equal(hero.inventory[0].uses, 1, 'Choice step alone must not consume pendingUse');

    Service.chooseSequenceBranch('b');
    assert.equal(seq.selectedBranch, 'b');
    assert.equal(seq.currentIndex, 2);
    assert.ok(seq.skippedSteps[1], 'Branch A step must be skipped when B is chosen');

    // Converge onto shared trailing step 3
    Service.executeSequenceStep(3);
    assert.equal(seq.currentIndex, 3);
  } finally {
    RealtimeBridge.send = origSend;
  }
});

test('Phase 3 RED: call step pushes callStack, blocks cycles/depth, and returns to parent sequence', () => {
  assert.equal(MAX_SEQUENCE_CALL_DEPTH, 3);
  assert.equal(normalizeCallItemName('  Embate flexible '), 'Embate flexible');

  const invChild = { uid: 'c1', name: 'Embate flexible', kind: 'ability', steps: [{ type: 'modify', label: 'Empuje', effectMode: 'damage', amountFormula: '3' }] };
  const compChild = { id: 'comp-1', name: 'Embate flexible', kind: 'ability', steps: [{ type: 'modify', label: 'Desde Baúl', effectMode: 'damage', amountFormula: '1' }] };
  const mockState = createInitialState();
  mockState.tokens = [{ id: 't1', inventory: [invChild] }];
  mockState.customItems = [compChild];
  assert.equal(resolveCallableItem(mockState, 't1', 'Embate flexible'), invChild, 'Inventory item must take priority over compendium');
  assert.equal(resolveCallableItem(mockState, 't2', 'Embate flexible'), compChild, 'Falls back to state.customItems when not in inventory');
  assert.equal(resolveCallableItem(mockState, 't1', 'No existe'), null);

  assert.equal(nextChoiceOptionId([{ id: 'a' }, { id: 'c' }]), 'b', 'nextChoiceOptionId must avoid colliding with existing IDs');
  const escapedHtml = renderStepConditionFieldsHtml(0, { type: 'modify' }, [{ id: 'a"x', label: 'Ataque <Fuerte>' }]);
  assert.ok(escapedHtml.includes('Ataque &lt;Fuerte&gt;'), 'Branch label must be HTML-escaped');
  assert.ok(escapedHtml.includes('value="a&quot;x"'), 'Branch id must be HTML-escaped');

  assert.equal(canPushSequenceCall({ itemName: 'Espada', callStack: [] }, 'Espada').allowed, false, 'Self-recursion must be blocked');
  assert.equal(canPushSequenceCall({ itemName: 'B', callStack: [{ itemName: 'A' }] }, 'A').allowed, false, 'Indirect cycle must be blocked');
  assert.equal(canPushSequenceCall({ itemName: 'D', callStack: [{ itemName: 'A' }, { itemName: 'B' }, { itemName: 'C' }] }, 'E').allowed, false, 'Depth >= 3 must be blocked');
  assert.equal(canPushSequenceCall({ itemName: 'Espada', callStack: [] }, 'Embate flexible').allowed, true);

  const norm = Selector.normalizeItemSchema({
    name: 'Espada',
    steps: [{ type: 'call', callItemName: '  Embate flexible ', when: { mode: 'even' } }]
  });
  assert.equal(norm.steps[0].type, 'call');
  assert.equal(norm.steps[0].callItemName, 'Embate flexible');
  assert.equal(norm.steps[0].label, 'Embate flexible');

  const origSend = RealtimeBridge.send;
  RealtimeBridge.send = () => {};
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    const hero = {
      id: 'hero-c',
      name: 'Korin',
      hp: 30,
      maxHp: 30,
      ac: 17,
      inventory: [
        {
          uid: 'inv-parent',
          name: 'Espada',
          kind: 'equipment',
          steps: [
            { type: 'roll', label: 'Ataque', formula: '1d20+3' },
            { type: 'call', callItemName: 'Embate flexible', when: { mode: 'even' } },
            { type: 'modify', label: 'Daño base', effectMode: 'damage', amountFormula: '4' }
          ]
        },
        invChild
      ]
    };
    const foe = { id: 'foe-c', name: 'Goblin', hp: 12, maxHp: 12, ac: 13 };
    Service.state.tokens = [hero, foe];
    Service.state.selectedTokenId = foe.id;

    const origRollFormula = Service.rollFormula;
    Service.rollFormula = () => ({ total: 17, headline: '17', isDeckRoll: false, dice: [{ sides: 20, chosen: 14 }] });
    try {
      Service.startItemSequence(hero.id, hero.inventory[0]);
      const seq = Service.state.activeSequence;
      assert.equal(seq.itemName, 'Espada');
      assert.equal(seq.currentIndex, 0);

      // Execute step 1 (call Embate flexible)
      Service.executeSequenceStep(1);
      assert.equal(seq.itemName, 'Embate flexible');
      assert.equal(seq.callStack.length, 1);
      assert.equal(seq.callStack[0].itemName, 'Espada');
      assert.equal(seq.currentIndex, 0);

      // Return to parent -> resumes at step 2 (Daño base)
      assert.equal(Service.returnFromSequenceCall(), true);
      assert.equal(seq.itemName, 'Espada');
      assert.equal(seq.callStack.length, 0);
      assert.equal(seq.currentIndex, 2);
    } finally {
      Service.rollFormula = origRollFormula;
    }

    // Missing target skips cleanly without crashing
    Service.startItemSequence(hero.id, {
      name: 'Prueba rota',
      steps: [
        { type: 'call', callItemName: 'Fantasma' },
        { type: 'modify', label: 'Fallback', effectMode: 'damage', amountFormula: '2' }
      ]
    });
    assert.equal(Service.state.activeSequence.itemName, 'Prueba rota');
    assert.equal(Service.state.activeSequence.currentIndex, 1);
    assert.ok(Service.state.activeSequence.skippedSteps[0]);
  } finally {
    RealtimeBridge.send = origSend;
  }
});
