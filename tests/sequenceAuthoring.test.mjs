import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};

const { Selector } = await import('../js/core/selector.js?v=20261224b1');
const { Service } = await import('../js/core/service.js?v=20261224b1');
const { createInitialState } = await import('../js/core/model.js?v=20261224b1');
const { ItemCreatorViewMethods } = await import('../js/ui/itemCreatorView.js?v=20261224b1');
const { FormulaHelperViewMethods } = await import('../js/ui/formulaHelperView.js?v=20261224b1');
const { SequenceViewMethods } = await import('../js/ui/sequenceView.js?v=20261224b1');
const { buildSequenceFlowSummary, parseBarPayloadFormula } = await import('../js/utils/sequenceSummaryModel.js?v=20261224b1');

function makeState() {
  const st = createInitialState();
  st.role = 'gm';
  st.isHostGm = true;
  st.sheetSchema = [
    { key: 'str', label: 'FUE', alias: 'fue' },
    { key: 'dex', label: 'DES', alias: 'des' },
    { key: 'int', label: 'INT', alias: 'int' }
  ];
  st.systemConfig = {
    ...(st.systemConfig || {}),
    rollFormula: '1d20+@stat',
    stats: [
      { key: 'str', label: 'FUE', alias: 'fue' },
      { key: 'dex', label: 'DES', alias: 'des' },
      { key: 'int', label: 'INT', alias: 'int' }
    ]
  };
  return st;
}

function makeFakeEl() {
  const classes = new Set();
  return {
    innerHTML: '',
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains: (c) => classes.has(c)
    },
    querySelectorAll: () => [],
    querySelector: () => null
  };
}

test('buildSequenceFlowSummary formats passives and active steps cleanly', () => {
  const summary = buildSequenceFlowSummary(
    [
      { type: 'modify', effectMode: 'passive', passiveTarget: 'ac', passiveValue: 2 },
      { type: 'modify', effectMode: 'passive', passiveTarget: 'dex', passiveFormula: '@int' },
      { type: 'targets', shape: 'circle', radiusCells: 3 },
      { type: 'roll', rollKind: 'request', label: 'Salvación DES', dcFormula: '8+@int' },
      { type: 'modify', effectMode: 'damage', amountFormula: '8d6', resourceKey: 'hp', targetScope: 'targets' },
      { type: 'modify', effectMode: 'heal', amount: 0, resourceKey: 'mana', targetScope: 'self' },
      { type: 'modify', effectMode: 'condition', conditionKey: 'burned', targetScope: 'targets' },
      { type: 'modify', effectMode: 'bonus', bonusOp: '-', amount: 2 }
    ],
    {
      stats: [
        { key: 'dex', label: 'DES' },
        { key: 'int', label: 'INT' }
      ],
      resources: [
        { key: 'hp', label: 'Salud (HP)' },
        { key: 'mana', label: 'Maná' }
      ],
      statuses: [{ key: 'burned', label: 'Quemado' }]
    }
  );

  assert.deepEqual(summary.passives, ['+2 CA', '@int DES']);
  assert.deepEqual(summary.steps, [
    'Círculo 3c',
    'Salvación DES (CD 8+@int)',
    '− 8d6 HP',
    '+ Tirada Maná (Yo)',
    '+ Quemado',
    '− 2 Barra'
  ]);
});

test('itemCreatorView separates passives, renders 3-way modify controls, inline scope, and flow summary', () => {
  const prevState = Service.state;
  const fakePassivesBox = makeFakeEl();
  const fakePassivesSection = makeFakeEl();
  const fakeBlocksBox = makeFakeEl();
  const fakeBlocksSection = makeFakeEl();
  const fakeSummary = makeFakeEl();
  try {
    Service.state = makeState();
    const host = {
      ...FormulaHelperViewMethods,
      ...ItemCreatorViewMethods,
      escapeHtml: (v) => String(v ?? ''),
      els: {
        customItemPassivesSection: fakePassivesSection,
        customItemPassivesList: fakePassivesBox,
        customItemBlocksSection: fakeBlocksSection,
        customItemBlocksList: fakeBlocksBox,
        customItemFlowSummary: fakeSummary
      },
      activeAdvBlockIdx: null,
      activeFormulaHelperKey: null,
      creatorBlocks: [
        { type: 'modify', effectMode: 'passive', passiveTarget: 'ac', passiveValue: 1 },
        { type: 'targets', shape: 'targets', maxTargets: 1 },
        { type: 'modify', effectMode: 'damage', targetScope: 'targets', resourceKey: 'hp', amount: 0 },
        { type: 'modify', effectMode: 'bonus', bonusOp: '-', amount: 2 }
      ]
    };
    host.renderCreatorBlocks();

    // Passives separated from active steps, with no reorder buttons or step numbers
    assert.match(fakePassivesBox.innerHTML, /Pasivo/);
    assert.doesNotMatch(fakePassivesBox.innerHTML, /data-b-up=/);
    assert.doesNotMatch(fakePassivesBox.innerHTML, /data-b-down=/);
    assert.doesNotMatch(fakeBlocksBox.innerHTML, /Pasivo/);

    // Active modify card uses 3-way category + single semantic sign toggle + inline scope
    assert.match(fakeBlocksBox.innerHTML, /data-b-mcat="2:resource"/);
    assert.match(fakeBlocksBox.innerHTML, /data-b-mcat="2:condition"/);
    assert.match(fakeBlocksBox.innerHTML, /data-b-mcat="2:bonus"/);
    assert.match(fakeBlocksBox.innerHTML, /data-b-msign="2:heal"[^>]*text-rose-400/);
    assert.doesNotMatch(fakeBlocksBox.innerHTML, /data-b-msign="2:damage"/);
    assert.match(fakeBlocksBox.innerHTML, /data-b-scope="2:self"/);
    assert.match(fakeBlocksBox.innerHTML, /data-b-bop="3:\+"[^>]*text-rose-400/);
    assert.doesNotMatch(fakeBlocksBox.innerHTML, /data-b-bop="3:-"/);

    assert.doesNotMatch(fakeBlocksBox.innerHTML, /data-b-tmode="1:self"/);

    // Live flow summary populated
    assert.match(fakeSummary.innerHTML, /Obj \(1\)/);
    assert.match(fakeSummary.innerHTML, /− Tirada HP/);
    assert.match(fakeSummary.innerHTML, /− 2 Barra/);
  } finally {
    Service.state = prevState;
  }
});

test('sequenceView renders negative bar bonus when bonusOp is minus', () => {
  const slot = makeFakeEl();
  const host = {
    ...SequenceViewMethods,
    escapeHtml: (v) => String(v ?? ''),
    els: {
      sequenceBodySlot: slot
    }
  };
  const st = makeState();
  st.activeSequence = {
    mode: 'modify',
    currentIndex: 0,
    steps: [{ type: 'modify', effectMode: 'bonus', bonusOp: '-', amount: 3 }],
    stepResults: {},
    lastDamageTotal: 0,
    resolvedModifyAmount: null
  };
  host.renderSequenceBodySlot(st);
  assert.match(slot.innerHTML, /data-seq-bonus="-3"/);
  assert.match(slot.innerHTML, /Restar −3 a la barra/);
});

test('deferred sequence consumption does not consume on cancel and consumes once on real execution', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;
  try {
    Service.notify = () => {};
    Service.recordEvent = () => {};
    Service.state = makeState();
    const tok = {
      id: 't1',
      name: 'Mago',
      x: 100,
      y: 100,
      hp: 20,
      maxHp: 20,
      ac: 12,
      stats: { int: 3 },
      inventory: []
    };
    Service.state.tokens = [tok];
    const eq = Service.equipItemToToken('t1', {
      name: 'Varita Ígnea',
      kind: 'equipment',
      usageMode: 'charges',
      maxUses: 3,
      message: 'Descarga arcana',
      steps: [
        { type: 'roll', rollKind: 'self', label: 'Daño', formula: '1d6' }
      ]
    });
    assert.equal(eq.item.uses, 3);

    // Opening with message and cancelling does not consume a charge
    Service.useTokenInventoryItem('t1', eq.item.uid);
    assert.equal(eq.item.uses, 3);
    Service.clearActiveSequence();
    assert.equal(eq.item.uses, 3);

    // Opening and executing step 0 arms, and throwing consumes exactly 1 charge
    Service.useTokenInventoryItem('t1', eq.item.uid);
    Service.executeSequenceStep(0);
    assert.equal(eq.item.uses, 3);
    Service.throwDiceHand();
    assert.equal(eq.item.uses, 2);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
  }
});

test('applySequenceBySave and applySequenceConditionToFailed apply effects according to saveResults', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;
  try {
    Service.notify = () => {};
    Service.recordEvent = () => {};
    Service.state = makeState();
    Service.state.tokens = [
      { id: 'tA', name: 'Goblin A', hp: 20, maxHp: 20, conditions: [] },
      { id: 'tB', name: 'Goblin B', hp: 20, maxHp: 20, conditions: [] },
      { id: 'tC', name: 'Goblin C', hp: 20, maxHp: 20, conditions: [] }
    ];
    Service.state.activeSequence = {
      saveResults: {
        tA: { total: 8, dc: 14, opposed: false },
        tB: { total: 15, dc: 14, opposed: false }
      }
    };

    Service.applySequenceBySave(['tA', 'tB', 'tC'], 'hp', 10, 'half');
    assert.equal(Service.state.tokens[0].hp, 10); // tA failed -> -10
    assert.equal(Service.state.tokens[1].hp, 15); // tB passed -> -5
    assert.equal(Service.state.tokens[2].hp, 20); // tC no save -> untouched

    Service.applySequenceBySave(['tA', 'tB', 'tC'], 'hp', 4, 'none');
    assert.equal(Service.state.tokens[0].hp, 6);  // tA failed -> -4
    assert.equal(Service.state.tokens[1].hp, 15); // tB passed -> 0 in none mode
    assert.equal(Service.state.tokens[2].hp, 20); // tC untouched

    Service.applySequenceConditionToFailed(['tA', 'tB', 'tC'], 'burned');
    assert.deepEqual(Service.state.tokens[0].conditions, ['burned']);
    assert.deepEqual(Service.state.tokens[1].conditions, []);
    assert.deepEqual(Service.state.tokens[2].conditions, []);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
  }
});

test('sequenceView renders stepper numbers/label, roll target chips, save-aware bulk buttons, and prev/finish actions', () => {
  const headerBar = makeFakeEl();
  const bodySlot = makeFakeEl();
  const stepActions = makeFakeEl();
  const host = {
    ...SequenceViewMethods,
    escapeHtml: (v) => String(v ?? ''),
    els: {
      sequenceHeaderBar: headerBar,
      sequenceBodySlot: bodySlot,
      sequenceStepActions: stepActions
    }
  };
  const st = makeState();
  st.tokens = [
    { id: 't1', name: 'Orco 1', hp: 20, maxHp: 20, conditions: [] },
    { id: 't2', name: 'Orco 2', hp: 20, maxHp: 20, conditions: [] }
  ];
  st.activeSequence = {
    mode: 'roll',
    currentIndex: 1,
    itemColor: '#8b5cf6',
    itemMessage: 'Intro',
    targetTokenIds: ['t1', 't2'],
    steps: [
      { type: 'targets', shape: 'targets', label: 'Objetivos' },
      { type: 'roll', rollKind: 'self', label: 'Daño ígneo', formula: '2d6' },
      { type: 'modify', effectMode: 'damage', amount: 8 }
    ],
    stepResults: {},
    saveResults: {
      t1: { total: 5, dc: 12, opposed: false },
      t2: { total: 14, dc: 12, opposed: false }
    }
  };

  host.renderSequenceHeader(st);
  assert.match(headerBar.innerHTML, />1<\/span>/);
  assert.match(headerBar.innerHTML, />2<\/span>/);
  assert.match(headerBar.innerHTML, />3<\/span>/);
  assert.match(headerBar.innerHTML, /Daño ígneo/);

  host.renderSequenceBodySlot(st);
  assert.match(bodySlot.innerHTML, /Orco 1/);
  assert.match(bodySlot.innerHTML, /data-seq-rm-tgt="t1"/);

  host.renderSequenceStepActions(st);
  assert.match(stepActions.innerHTML, /data-seq-prev="0"/);
  assert.match(stepActions.innerHTML, /data-seq-step="2"/);

  // Switch to last step (modify) -> save-aware bulk buttons + Finalizar
  st.activeSequence.mode = 'modify';
  st.activeSequence.currentIndex = 2;
  host.renderSequenceBodySlot(st);
  assert.match(bodySlot.innerHTML, /data-seq-by-save="half"/);
  assert.match(bodySlot.innerHTML, /data-seq-by-save="none"/);
  assert.doesNotMatch(bodySlot.innerHTML, /Todos ½/);

  host.renderSequenceStepActions(st);
  assert.match(stepActions.innerHTML, /data-seq-prev="1"/);
  assert.match(stepActions.innerHTML, /data-seq-finish="1"/);
});

test('roll with allowHpAction: false does not pollute lastDamageTotal or modify roll picker', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;
  const prevRollSingle = Service.rollSingleHandDie;
  try {
    Service.notify = () => {};
    Service.recordEvent = () => {};
    Service.state = makeState();
    Service.state.tokens = [{ id: 't1', name: 'Guerrero', hp: 20, maxHp: 20, stats: { str: 3 } }];

    let rollSeq = 0;
    Service.rollSingleHandDie = (sides) => {
      rollSeq += 1;
      return { sides: Number(sides) || 20, chosen: rollSeq === 1 ? 15 : 4 };
    };

    Service.startItemSequence('t1', {
      name: 'Espada',
      steps: [
        { type: 'roll', rollKind: 'self', label: 'Ataque', formula: '1d20+@fue', allowHpAction: false, isDamage: false },
        { type: 'roll', rollKind: 'self', label: 'Daño', formula: '1d8+@fue', allowHpAction: true, isDamage: true },
        { type: 'modify', effectMode: 'damage', amount: 0 }
      ]
    });
    Service.throwDiceHand();

    // Step 0 is Ataque (allowHpAction: false) -> lastDamageTotal remains 0, feedsModify: false
    assert.equal(Service.state.activeSequence.lastDamageTotal, 0);
    assert.equal(Service.state.activeSequence.stepResults[0].feedsModify, false);

    // Step 1 is Daño -> sets lastDamageTotal to 7
    Service.executeSequenceStep(1);
    Service.throwDiceHand();
    assert.equal(Service.state.activeSequence.lastDamageTotal, 7);
    assert.equal(Service.state.activeSequence.stepResults[1].feedsModify, true);

    // Verify sequenceView only includes feeding rolls in dmgPickerHtml (so with 1 feeding roll, no picker clutter)
    const slot = makeFakeEl();
    const host = { ...SequenceViewMethods, escapeHtml: (v) => String(v ?? ''), els: { sequenceBodySlot: slot } };
    Service.executeSequenceStep(2);
    host.renderSequenceBodySlot(Service.state);
    assert.doesNotMatch(slot.innerHTML, /data-seq-dmg-pick="0"/);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
    Service.rollSingleHandDie = prevRollSingle;
  }
});

test('addCreatorBlock decouples Ataque when adding a 2nd roll and renders data-b-feeds', () => {
  const prevState = Service.state;
  const fakeBox = makeFakeEl();
  const fakeSection = makeFakeEl();
  try {
    Service.state = makeState();
    const host = {
      ...FormulaHelperViewMethods,
      ...ItemCreatorViewMethods,
      escapeHtml: (v) => String(v ?? ''),
      els: { customItemBlocksList: fakeBox, customItemBlocksSection: fakeSection },
      activeAdvBlockIdx: 0,
      activeFormulaHelperKey: null,
      creatorBlocks: []
    };
    host.addCreatorBlock('roll');
    assert.equal(host.creatorBlocks[0].label, 'Ataque');
    assert.equal(host.creatorBlocks[0].allowHpAction, true);

    host.addCreatorBlock('roll');
    assert.equal(host.creatorBlocks[1].label, 'Daño');
    assert.equal(host.creatorBlocks[0].allowHpAction, false);
    assert.equal(host.creatorBlocks[0].isDamage, false);
    assert.match(fakeBox.innerHTML, /data-b-feeds="0"/);
  } finally {
    Service.state = prevState;
  }
});

test('radiusFormula on area step is normalized, summarized, rendered with fx, and resolved dynamically', () => {
  const norm = Selector.normalizeItemSchema({
    name: 'Nova Arcana',
    steps: [{ type: 'area', shape: 'circle', radiusCells: '@int+1' }]
  });
  assert.equal(norm.steps[0].radiusFormula, '@int+1');
  assert.equal(norm.steps[0].radiusCells, 2);

  const summary = buildSequenceFlowSummary(norm.steps);
  assert.deepEqual(summary.steps, ['Círculo @int+1c']);

  const prevState = Service.state;
  const prevNotify = Service.notify;
  const fakeBox = makeFakeEl();
  const fakeSection = makeFakeEl();
  try {
    Service.notify = () => {};
    Service.state = makeState();
    Service.state.tokens = [{ id: 't1', name: 'Mago', x: 160, y: 160, stats: { int: 3 } }];

    const host = {
      ...FormulaHelperViewMethods,
      ...ItemCreatorViewMethods,
      escapeHtml: (v) => String(v ?? ''),
      els: { customItemBlocksList: fakeBox, customItemBlocksSection: fakeSection },
      activeAdvBlockIdx: null,
      activeFormulaHelperKey: null,
      creatorBlocks: [{ type: 'targets', shape: 'circle', radiusCells: 2, radiusFormula: '@int+1' }]
    };
    host.renderCreatorBlocks();
    assert.match(fakeBox.innerHTML, /data-fh-toggle="block:0:radius"/);
    assert.match(fakeBox.innerHTML, /value="@int\+1"/);

    Service.startItemSequence('t1', norm);
    assert.equal(Service.state.areaSelectConfig.radiusCells, 4);
    assert.equal(Service.state.areaSelectConfig.radiusFormula, '@int+1');

    // Flow summary stays hidden when there is only 1 active step
    const singleSummary = makeFakeEl();
    const singleHost = {
      ...FormulaHelperViewMethods,
      ...ItemCreatorViewMethods,
      escapeHtml: (v) => String(v ?? ''),
      els: { customItemBlocksList: fakeBox, customItemBlocksSection: fakeSection, customItemFlowSummary: singleSummary },
      activeAdvBlockIdx: null,
      activeFormulaHelperKey: null,
      creatorBlocks: [{ type: 'targets', shape: 'targets', maxTargets: 1 }]
    };
    singleHost.renderCreatorBlocks();
    assert.equal(singleSummary.innerHTML, '');
    assert.ok(singleSummary.classList.contains('hidden'));
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
  }
});

test('parseBarPayloadFormula parses dice pools, parenthesized counts, cards, fudge, modifiers, and 0d10', () => {
  assert.deepEqual(parseBarPayloadFormula('3d10', 1), {
    dice: [{ sides: 10, count: 3 }],
    modifier: 0,
    hasDiceSyntax: true
  });
  assert.deepEqual(parseBarPayloadFormula('(3+2)d10', 1), {
    dice: [{ sides: 10, count: 5 }],
    modifier: 0,
    hasDiceSyntax: true
  });
  assert.deepEqual(parseBarPayloadFormula('2d10+1d6+2', 1), {
    dice: [{ sides: 10, count: 2 }, { sides: 6, count: 1 }],
    modifier: 2,
    hasDiceSyntax: true
  });
  assert.deepEqual(parseBarPayloadFormula('4dF+2carta', 1), {
    dice: [{ sides: 'fudge', count: 4 }, { sides: 'card', count: 2 }],
    modifier: 0,
    hasDiceSyntax: true
  });
  assert.deepEqual(parseBarPayloadFormula('2d10', -1), {
    dice: [{ sides: 10, count: -2 }],
    modifier: 0,
    hasDiceSyntax: true
  });
  assert.deepEqual(parseBarPayloadFormula('0d10', 1), {
    dice: [],
    modifier: 0,
    hasDiceSyntax: true
  });
});

test('modify bonus step with dice formula resolves bar payload without rolling and loads/removes dice in hand', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;
  const prevRollFormula = Service.rollFormula;
  try {
    Service.notify = () => {};
    Service.recordEvent = () => {};
    Service.state = makeState();
    Service.state.tokens = [{ id: 't1', name: 'Brujah', hp: 20, maxHp: 20, stats: { str: 3, int: 2 } }];
    Service.state.dice.hand = [];
    Service.state.dice.modifier = 0;

    let rolled = false;
    Service.rollFormula = () => {
      rolled = true;
      return { total: 99 };
    };

    Service.startItemSequence('t1', {
      name: 'Pelea + Fuerza',
      steps: [{ type: 'modify', effectMode: 'bonus', bonusOp: '+', amountFormula: '(@fue+@int)d10' }]
    });

    assert.equal(rolled, false);
    assert.deepEqual(Service.state.activeSequence.resolvedBarPayload, {
      dice: [{ sides: 10, count: 5 }],
      modifier: 0,
      hasDiceSyntax: true,
      formula: '(@fue+@int)d10'
    });

    assert.deepEqual(Service.state.dice.hand, [10, 10, 10, 10, 10]);

    // Removing 1d10 leaves 4 dice in hand
    Service.applySequenceBarPayload({ dice: [{ sides: 10, count: -1 }], modifier: 0 });
    assert.deepEqual(Service.state.dice.hand, [10, 10, 10, 10]);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
    Service.rollFormula = prevRollFormula;
  }
});

test('sequenceView renders Cargar a la mano button when resolvedBarPayload contains dice', () => {
  const slot = makeFakeEl();
  const host = {
    ...SequenceViewMethods,
    escapeHtml: (v) => String(v ?? ''),
    els: { sequenceBodySlot: slot }
  };
  const st = makeState();
  st.activeSequence = {
    mode: 'modify',
    currentIndex: 0,
    steps: [{ type: 'modify', effectMode: 'bonus', bonusOp: '+', amountFormula: '(@fue+@int)d10' }],
    stepResults: {},
    resolvedBarPayload: { dice: [{ sides: 10, count: 5 }], modifier: 0, formula: '(@fue+@int)d10' }
  };
  host.renderSequenceBodySlot(st);
  assert.match(slot.innerHTML, /data-seq-bar-payload="1"/);
  assert.match(slot.innerHTML, /\+5d10/);
});

test('revision fixes: 0d10 bar payload does not roll, deferred consume persists to vault, finish dismisses roll, and live summary updates', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;
  const prevRollFormula = Service.rollFormula;
  try {
    const notifyCalls = [];
    Service.notify = (opts = {}) => notifyCalls.push(opts);
    Service.recordEvent = () => {};
    Service.state = makeState();
    Service.state.tokens = [{ id: 't1', name: 'Brujah', hp: 20, maxHp: 20, stats: { int: 0 }, inventory: [] }];

    let rolled = false;
    Service.rollFormula = () => {
      rolled = true;
      return { total: 5 };
    };
    Service.startItemSequence('t1', {
      name: 'Reserva cero',
      steps: [{ type: 'modify', effectMode: 'bonus', bonusOp: '+', amountFormula: '(@int)d10' }]
    });
    assert.equal(rolled, false);
    assert.equal(Service.state.activeSequence.resolvedBarPayload.hasDiceSyntax, true);
    assert.deepEqual(Service.state.activeSequence.resolvedBarPayload.dice, []);

    // Deferred consume persists (calls notify without skipVaultSave: true) even when lightMeters is false
    const eq = Service.equipItemToToken('t1', {
      name: 'Poción',
      kind: 'equipment',
      usageMode: 'consumable',
      maxUses: 2,
      message: 'Bebe',
      steps: [{ type: 'modify', effectMode: 'heal', amount: 4, targetScope: 'self' }]
    });
    notifyCalls.length = 0;
    Service.useTokenInventoryItem('t1', eq.item.uid);
    Service.executeSequenceStep(0);
    assert.equal(eq.item.uses, 1);
    assert.ok(notifyCalls.some((c) => !c.skipVaultSave), 'Expected notify without skipVaultSave on deferred consume');

    // Finish button delegates to btnCloseDice3d.click() so dismissedRoll is updated
    let closeClicked = false;
    let finishHandler = null;
    const stepActions = {
      innerHTML: '',
      classList: { add: () => {}, remove: () => {} },
      querySelector: (sel) => (sel === '[data-seq-finish]' ? { addEventListener: (_, fn) => { finishHandler = fn; } } : null)
    };
    const host = {
      ...SequenceViewMethods,
      escapeHtml: (v) => String(v ?? ''),
      els: {
        sequenceStepActions: stepActions,
        btnCloseDice3d: { click: () => { closeClicked = true; } }
      }
    };
    Service.state.activeSequence = {
      currentIndex: 0,
      steps: [{ type: 'modify', effectMode: 'heal', amount: 4 }]
    };
    host.renderSequenceStepActions(Service.state);
    assert.ok(typeof finishHandler === 'function');
    finishHandler();
    assert.equal(closeClicked, true);

    // updateCreatorFlowSummary updates summary HTML directly on in-place block edits
    const summaryEl = makeFakeEl();
    const creatorHost = {
      ...FormulaHelperViewMethods,
      ...ItemCreatorViewMethods,
      escapeHtml: (v) => String(v ?? ''),
      els: { customItemFlowSummary: summaryEl },
      creatorBlocks: [
        { type: 'targets', shape: 'targets', maxTargets: 1 },
        { type: 'modify', effectMode: 'damage', resourceKey: 'hp', amount: 0 }
      ]
    };
    creatorHost.creatorBlocks[1].amountFormula = '8d6';
    creatorHost.updateCreatorFlowSummary();
    assert.match(summaryEl.innerHTML, /8d6/);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
    Service.rollFormula = prevRollFormula;
  }
});
