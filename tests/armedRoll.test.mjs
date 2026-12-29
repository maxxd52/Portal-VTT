import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};

const { parseFormulaToHand, formatArmedHandSummary } = await import('../js/utils/armedRollModel.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { SequenceViewMethods } = await import('../js/ui/sequenceView.js?v=20261227a1');
const { DiceViewMethods } = await import('../js/ui/diceView.js?v=20261227a1');

test('parseFormulaToHand parses standard, fudge, card, coin, parenthesized, constant, negative, and cap', () => {
  assert.deepEqual(parseFormulaToHand('1d20+5'), {
    hand: [20],
    modifier: 5,
    hasDice: true,
    hasNegativeDice: false,
    hasComplexDice: false,
    constantTotal: 5
  });

  assert.deepEqual(parseFormulaToHand('2d6 + 1d4 - 2'), {
    hand: [6, 6, 4],
    modifier: -2,
    hasDice: true,
    hasNegativeDice: false,
    hasComplexDice: false,
    constantTotal: -2
  });

  assert.deepEqual(parseFormulaToHand('4df+3'), {
    hand: ['fudge', 'fudge', 'fudge', 'fudge'],
    modifier: 3,
    hasDice: true,
    hasNegativeDice: false,
    hasComplexDice: false,
    constantTotal: 3
  });

  assert.deepEqual(parseFormulaToHand('1carta'), {
    hand: ['card'],
    modifier: 0,
    hasDice: true,
    hasNegativeDice: false,
    hasComplexDice: false,
    constantTotal: 0
  });

  assert.deepEqual(parseFormulaToHand('2moneda+1'), {
    hand: [2, 2],
    modifier: 1,
    hasDice: true,
    hasNegativeDice: false,
    hasComplexDice: false,
    constantTotal: 1
  });

  assert.deepEqual(parseFormulaToHand('(3)d8+2'), {
    hand: [8, 8, 8],
    modifier: 2,
    hasDice: true,
    hasNegativeDice: false,
    hasComplexDice: false,
    constantTotal: 2
  });

  assert.deepEqual(parseFormulaToHand('5+2'), {
    hand: [],
    modifier: 7,
    hasDice: false,
    hasNegativeDice: false,
    hasComplexDice: false,
    constantTotal: 7
  });

  const neg = parseFormulaToHand('1d20-1d4');
  assert.equal(neg.hasNegativeDice, true);
  assert.equal(neg.hasDice, true);

  // 20 physical dice cap (d100 costs 2 slots -> max 10 d100s)
  const capD100 = parseFormulaToHand('12d100+1');
  assert.equal(capD100.hand.length, 10);
  assert.equal(capD100.modifier, 1);

  const capMixed = parseFormulaToHand('19d6 + 1d100');
  assert.equal(capMixed.hand.length, 19);
});

test('formatArmedHandSummary formats dice hand and modifier cleanly', () => {
  assert.equal(formatArmedHandSummary([20], 5), '1d20 +5');
  assert.equal(formatArmedHandSummary([6, 6, 4], -1), '2d6 + 1d4 −1');
  assert.equal(formatArmedHandSummary(['fudge', 'fudge'], 0), '2dF');
});

test('Service.armFormulaToHand, throwDiceHand, re-arming, clearDiceHand, constant fallback, and sequence preservation', () => {
  Service.resetBoard?.();
  Service.state.dice.hand = [];
  Service.state.dice.modifier = 0;
  Service.state.dice.armedRoll = null;
  Service.state.dice.history = [];
  Service.state.activeSequence = null;
  Service.state.activeRollRequest = null;

  // 1. Arming '1d20+5'
  const res1 = Service.armFormulaToHand('1d20+5', null, { source: 'sheet', label: 'Fuerza' });
  assert.equal(res1.armed, true);
  assert.deepEqual(Service.state.dice.hand, [20]);
  assert.equal(Service.state.dice.modifier, 5);
  assert.equal(Service.state.dice.armedRoll?.label, 'Fuerza');
  assert.equal(Service.state.dice.armedRoll?.prevTrayModifier, 0);

  // 2. Add situational die + tweak modifier, then throw
  Service.addDieToHand(4);
  Service.state.dice.modifier += 2; // 5 + 2 = 7
  const roll1 = Service.throwDiceHand();
  assert.ok(roll1);
  assert.equal(roll1.dice.length, 2);
  assert.equal(roll1.mod, 7);
  assert.equal(roll1.label, 'Fuerza');
  assert.deepEqual(Service.state.dice.hand, []);
  assert.equal(Service.state.dice.armedRoll, null);
  assert.equal(Service.state.dice.modifier, 0);

  // 3. Re-arming replaces previous armed dice/base mod while preserving manually added extra die
  Service.armFormulaToHand('1d20+5', null, { source: 'sheet', label: 'Fuerza' });
  Service.addDieToHand(4); // manual extra die
  const res2 = Service.armFormulaToHand('1d8+3', null, { source: 'item', label: 'Espada' });
  assert.equal(res2.armed, true);
  assert.deepEqual(Service.state.dice.hand, [4, 8]);
  assert.equal(Service.state.dice.modifier, 3);
  assert.equal(Service.state.dice.armedRoll?.label, 'Espada');

  // 4. clearDiceHand restores prevTrayModifier and clears armedRoll
  const cleared = Service.clearDiceHand();
  assert.equal(cleared, true);
  assert.deepEqual(Service.state.dice.hand, []);
  assert.equal(Service.state.dice.armedRoll, null);
  assert.equal(Service.state.dice.modifier, 0);

  // 5. Constant-only formula resolves immediately without arming
  const resConst = Service.armFormulaToHand('4+2', null, { source: 'item', label: 'Fijo' });
  assert.equal(resConst.armed, false);
  assert.equal(resConst.roll?.total, 6);
  assert.deepEqual(Service.state.dice.hand, []);
  assert.equal(Service.state.dice.armedRoll, null);

  // 6. Sequence preservation vs free roll clearing
  Service.state.activeSequence = { id: 'seq-1', steps: [] };
  Service.armFormulaToHand('1d20+2', null, { source: 'sequence', label: 'Ataque' });
  Service.throwDiceHand();
  assert.ok(Service.state.activeSequence, 'Sequence must be preserved when armed source is sequence');

  // Free roll clears activeSequence
  Service.addDieToHand(20);
  Service.throwDiceHand();
  assert.equal(Service.state.activeSequence, null);
});

test('S2: sequence roll & opposed steps, area auto-advance, clearActiveSequence, sheet check, roll request, and item formula', () => {
  Service.resetBoard?.();
  Service.state.dice.hand = [];
  Service.state.dice.modifier = 0;
  Service.state.dice.armedRoll = null;
  Service.state.dice.history = [];
  Service.state.activeSequence = null;
  Service.state.activeRollRequest = null;
  Service.state.pendingRollRequests = [];

  const caster = {
    id: 'tok-caster',
    name: 'Kael',
    x: 100,
    y: 100,
    hp: 20,
    maxHp: 20,
    stats: { fue: 4, des: 2 },
    inventory: []
  };
  const target = {
    id: 'tok-target',
    name: 'Goblin',
    x: 120,
    y: 120,
    hp: 10,
    maxHp: 10,
    stats: { fue: 1, des: 1 },
    inventory: []
  };
  Service.state.tokens = [caster, target];

  // 1. Sequence area -> confirms targets without auto-advancing -> manual step 1 arms roll -> throwDiceHand completes step
  Service.startItemSequence(caster.id, {
    name: 'Bola de Fuego',
    steps: [
      { type: 'area', label: 'Área', shape: 'circle', radiusCells: 2 },
      { type: 'roll', label: 'Daño', formula: '2d6+3', isDamage: true },
      { type: 'modify', label: 'Aplicar', effectMode: 'damage' }
    ]
  });
  assert.equal(Service.state.activeSequence.mode, 'targets');
  Service.confirmAreaSelection(115, 115, 160);
  assert.equal(Service.state.activeSequence.currentIndex, 0);
  assert.equal(Service.state.activeSequence.areaConfirmed, true);
  assert.equal(Service.state.activeSequence.mode, 'targets');
  assert.equal(Service.state.tool, 'select');
  Service.executeSequenceStep(1);
  assert.equal(Service.state.activeSequence.currentIndex, 1);
  assert.equal(Service.state.activeSequence.mode, 'roll_armed');
  assert.deepEqual(Service.state.dice.hand, [6, 6]);
  assert.equal(Service.state.dice.modifier, 3);
  assert.equal(Service.state.activeSequence.stepResults[1], undefined);

  // 1b. toggleTargetPick reaching maxTargets confirms targets without auto-advancing
  Service.startItemSequence(caster.id, {
    name: 'Ataque CaC',
    steps: [
      { type: 'targets', shape: 'targets', maxTargets: 1 },
      { type: 'roll', label: 'Ataque', formula: '1d20+4' }
    ]
  });
  Service.toggleTargetPick(target.id);
  assert.equal(Service.state.activeSequence.currentIndex, 0);
  assert.equal(Service.state.activeSequence.areaConfirmed, true);
  assert.equal(Service.state.areaSelectConfig, null);
  assert.equal(Service.state.tool, 'select');
  assert.deepEqual(Service.state.activeSequence.targetTokenIds, [target.id]);
  Service.clearActiveSequence();
  Service.startItemSequence(caster.id, {
    name: 'Bola de Fuego',
    steps: [
      { type: 'area', label: 'Área', shape: 'circle', radiusCells: 2 },
      { type: 'roll', label: 'Daño', formula: '2d6+3', isDamage: true },
      { type: 'modify', label: 'Aplicar', effectMode: 'damage' }
    ]
  });
  Service.confirmAreaSelection(115, 115, 160);
  Service.executeSequenceStep(1);

  const dmgRoll = Service.throwDiceHand();
  assert.ok(dmgRoll);
  assert.equal(Service.state.activeSequence.mode, 'roll');
  assert.equal(Service.state.activeSequence.stepResults[1].total, dmgRoll.total);
  assert.equal(Service.state.dice.modifier, 0);

  // 2. clearActiveSequence clears armed sequence roll & restores modifier
  Service.executeSequenceStep(1, { force: true });
  assert.equal(Service.state.activeSequence.mode, 'roll_armed');
  assert.equal(Service.state.dice.modifier, 3);
  Service.clearActiveSequence();
  assert.equal(Service.state.activeSequence, null);
  assert.deepEqual(Service.state.dice.hand, []);
  assert.equal(Service.state.dice.armedRoll, null);
  assert.equal(Service.state.dice.modifier, 0);

  // 3. Sequence opposed step arms caster roll first, then sends request on throw
  Service.startItemSequence(caster.id, {
    name: 'Agarre',
    steps: [
      { type: 'roll', rollKind: 'opposed', label: 'Agarre', formula: '1d20+4', opposedFormula: '1d20+1' }
    ]
  });
  Service.state.activeSequence.targetTokenIds = [target.id];
  assert.equal(Service.state.activeSequence.mode, 'roll_armed');
  assert.equal(Service.state.activeRollRequest, null);
  const oppRoll = Service.throwDiceHand();
  assert.ok(oppRoll);
  assert.equal(Service.state.activeSequence.mode, 'roll_request');
  assert.equal(Service.state.activeRollRequest.opposed, true);
  assert.equal(Service.state.activeRollRequest.casterTotal, oppRoll.total);
  Service.clearActiveSequence();

  // 4. Sheet check arms hand & restores modifier on throw
  const sheetRes = Service.rollSheetCheck(caster, 'Kael · Fuerza', 4, '1d20+@stat');
  assert.equal(sheetRes.armed, true);
  assert.deepEqual(Service.state.dice.hand, [20]);
  assert.equal(Service.state.dice.modifier, 4);
  const sheetRoll = Service.throwDiceHand();
  assert.equal(sheetRoll.label, 'Kael · Fuerza');
  assert.equal(Service.state.dice.modifier, 0);

  // 5. Incoming roll request arms hand and delivers response on throw; respondToAll stays immediate
  Service.state.activeRollRequest = {
    requestId: 'req-1',
    label: 'Salvación',
    dc: 12,
    targets: [{ id: caster.id, name: caster.name }],
    responses: {}
  };
  Service.state.pendingRollRequests = [
    { requestId: 'req-1', tokenId: caster.id, tokenName: caster.name, label: 'Salvación', formula: '1d20+2', dc: 12 }
  ];
  Service.respondToRollRequest('req-1', caster.id);
  assert.equal(Service.state.pendingRollRequests.length, 1);
  assert.equal(Service.state.dice.armedRoll?.source, 'request');
  const reqRoll = Service.throwDiceHand();
  assert.equal(Service.state.pendingRollRequests.length, 0);
  assert.equal(Service.state.activeRollRequest.responses[caster.id]?.total, reqRoll.total);

  // respondToAllRollRequests remains immediate
  Service.state.pendingRollRequests = [
    { requestId: 'req-2', tokenId: caster.id, tokenName: caster.name, label: 'Iniciativa', formula: '1d20+2', dc: 0 },
    { requestId: 'req-2', tokenId: target.id, tokenName: target.name, label: 'Iniciativa', formula: '1d20+1', dc: 0 }
  ];
  Service.respondToAllRollRequests();
  assert.equal(Service.state.pendingRollRequests.length, 0);
  assert.equal(Service.state.dice.armedRoll, null);

  // 6. Legacy item formula arms hand and consumes consumable on throw
  caster.inventory = [
    { uid: 'pot-1', name: 'Poción', kind: 'consumable', usageMode: 'consumable', uses: 1, maxUses: 1, formula: '1d4+2' }
  ];
  caster.hp = 10;
  Service.useTokenInventoryItem(caster.id, 'pot-1');
  assert.equal(caster.inventory.length, 1);
  assert.equal(Service.state.dice.armedRoll?.source, 'item');
  const potRoll = Service.throwDiceHand();
  assert.equal(caster.inventory.length, 0);
  assert.equal(caster.hp, Math.min(20, 10 + potRoll.total));
});

test('S3: UI renders armed roll card, Lanzar button, suppresses competing step action, and prevents auto-hide', () => {
  const makeFakeEl = () => ({
    innerHTML: '',
    classes: new Set(),
    classList: {
      add(...cls) { cls.forEach((c) => this._owner.classes.add(c)); },
      remove(...cls) { cls.forEach((c) => this._owner.classes.delete(c)); },
      toggle(c, force) {
        const on = force === undefined ? !this._owner.classes.has(c) : Boolean(force);
        if (on) this._owner.classes.add(c); else this._owner.classes.delete(c);
      },
      contains(c) { return this._owner.classes.has(c); }
    },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  });
  const makeHost = () => {
    const slot = makeFakeEl();
    slot.classList._owner = slot;
    const stepActions = makeFakeEl();
    stepActions.classList._owner = stepActions;
    return {
      host: {
        ...SequenceViewMethods,
        escapeHtml: (v) => String(v ?? ''),
        els: { sequenceBodySlot: slot, sequenceStepActions: stepActions }
      },
      slot,
      stepActions
    };
  };

  // 1. Sequence roll_armed
  const { host: h1, slot: s1, stepActions: a1 } = makeHost();
  const seqState = {
    activeSequence: {
      mode: 'roll_armed',
      currentIndex: 0,
      itemColor: '#8b5cf6',
      steps: [
        { type: 'roll', label: 'Ataque', formula: '1d20+5' },
        { type: 'modify', label: 'Daño', effectMode: 'damage', amount: 4 }
      ],
      stepResults: {}
    },
    dice: {
      hand: [20],
      modifier: 5,
      armedRoll: { id: 'a1', source: 'sequence', label: 'Ataque' }
    }
  };
  h1.renderSequenceBodySlot(seqState);
  assert.match(s1.innerHTML, /1d20 \+5/);
  assert.match(s1.innerHTML, /data-armed-throw="1"/);
  assert.doesNotMatch(s1.innerHTML, /Clic en la mesa para lanzar/);

  h1.renderSequenceStepActions(seqState);
  assert.doesNotMatch(a1.innerHTML, /data-seq-step=/);

  // 2. Standalone armed roll (sheet / request / item)
  const { host: h2, slot: s2 } = makeHost();
  const standaloneState = {
    activeSequence: null,
    activeRollRequest: null,
    dice: {
      hand: [6, 6],
      modifier: 2,
      armedRoll: { id: 'a2', source: 'sheet', label: 'Fuerza' }
    }
  };
  h2.renderSequenceBodySlot(standaloneState);
  assert.match(s2.innerHTML, /2d6 \+2/);
  assert.match(s2.innerHTML, /data-armed-throw="1"/);
  assert.doesNotMatch(s2.innerHTML, /data-armed-cancel="1"/);

  // 3. Auto-hide disabled while armedRoll is active
  assert.equal(DiceViewMethods.shouldAutoHideRollCard(standaloneState), false);
});

test('Revision fixes: empty-hand re-arm, live resultMode/threshold tweaks, complex dice fallback, and Escape cancel', () => {
  // 1. Complex dice arithmetic (* or / on dice or parenthesized dice)
  assert.equal(parseFormulaToHand('2*1d6+3').hasComplexDice, true);
  assert.equal(parseFormulaToHand('(1d8+2)*2').hasComplexDice, true);
  assert.equal(parseFormulaToHand('1d20/2').hasComplexDice, true);
  assert.equal(parseFormulaToHand('1d20+2*3').hasComplexDice, false);

  Service.resetBoard?.();
  Service.state.dice.hand = [];
  Service.state.dice.modifier = 0;
  Service.state.dice.armedRoll = null;
  Service.state.dice.resultMode = 'sum';
  Service.state.dice.successThreshold = 6;
  const complexRes = Service.armFormulaToHand('2*1d6+3', null, { source: 'item', label: 'Crítico x2' });
  assert.equal(complexRes.armed, false);
  assert.deepEqual(Service.state.dice.hand, []);

  // 2. Live resultMode ('max' advantage) & successThreshold tweaks respected on throw, then restored
  Service.armFormulaToHand('1d20+2', null, { source: 'sheet', label: 'Atletismo', resultMode: 'sum' });
  Service.addDieToHand(20);
  Service.setDiceResultMode('max');
  const origRollSingle = Service.rollSingleHandDie;
  let dieIdx = 0;
  Service.rollSingleHandDie = (sides) => {
    dieIdx += 1;
    return { sides: Number(sides) || 20, chosen: dieIdx === 1 ? 5 : 17 };
  };
  try {
    const advRoll = Service.throwDiceHand();
    assert.equal(advRoll.resultMode, 'max');
    assert.equal(advRoll.total, 19); // max(5, 17) + 2
    assert.equal(Service.state.dice.resultMode, 'sum');
  } finally {
    Service.rollSingleHandDie = origRollSingle;
  }

  // 3. Sequence roll_armed with empty hand renders Re-cargar button instead of dead Lanzar
  const makeFakeEl = () => {
    const classes = new Set();
    return {
      innerHTML: '',
      textContent: '',
      style: { setProperty() {} },
      classes,
      classList: {
        add(...cls) { cls.forEach((c) => classes.add(c)); },
        remove(...cls) { cls.forEach((c) => classes.delete(c)); },
        toggle(c, force) {
          const on = force === undefined ? !classes.has(c) : Boolean(force);
          if (on) classes.add(c); else classes.delete(c);
        },
        contains(c) { return classes.has(c); }
      },
      querySelector() { return null; },
      querySelectorAll() { return []; }
    };
  };
  const slot = makeFakeEl();
  slot.classList._owner = slot;
  const seqHost = { ...SequenceViewMethods, escapeHtml: (v) => String(v ?? ''), els: { sequenceBodySlot: slot } };
  seqHost.renderSequenceBodySlot({
    activeSequence: { mode: 'roll_armed', currentIndex: 0, itemColor: '#8b5cf6', steps: [{ type: 'roll', label: 'Ataque' }] },
    dice: { hand: [], modifier: 0, armedRoll: null }
  });
  assert.match(slot.innerHTML, /data-armed-rearm="1"/);
  assert.doesNotMatch(slot.innerHTML, /data-armed-throw="1"/);

  // 4. Standalone Escape cancel closes dice3dOverlay and does not reopen previous lastRoll
  const overlay = makeFakeEl();
  overlay.classList._owner = overlay;
  const diceHost = {
    ...DiceViewMethods,
    clearRollCardAutoHide() {},
    syncDiceStyleUI() {},
    renderDiceHistory() {},
    els: {
      lblDiceMod: makeFakeEl(),
      lblDiceFormula: makeFakeEl(),
      lblDiceBadge: makeFakeEl(),
      lblDiceTotal: makeFakeEl(),
      lblDiceDetail: makeFakeEl(),
      lblDiceMessage: makeFakeEl(),
      diceDeckActions: makeFakeEl(),
      dice3dOverlay: overlay
    }
  };
  const prevRoll = { rollId: 'r-prev', sides: 20, chosen: 12, mod: 0, total: 12, dice: [{ sides: 20, chosen: 12 }] };
  diceHost.renderDiceReadout({
    activeSequence: null,
    activeRollRequest: null,
    dice: { modifier: 0, resultMode: 'sum', successThreshold: 6, visibility: 'public', hand: [20], armedRoll: { id: 'a-esc', label: 'Fuerza' }, lastRoll: prevRoll, history: [] }
  });
  assert.equal(overlay.classList.contains('is-open'), true);

  // Simulate Escape -> clearDiceHand() clears armedRoll while lastRoll is unchanged
  diceHost.renderDiceReadout({
    activeSequence: null,
    activeRollRequest: null,
    dice: { modifier: 0, resultMode: 'sum', successThreshold: 6, visibility: 'public', hand: [], armedRoll: null, lastRoll: prevRoll, history: [] }
  });
  assert.equal(overlay.classList.contains('is-open'), false);
  assert.equal(diceHost.dismissedRoll, prevRoll);
});

test('Cleanup slice: rollTokenInitiative arms hand and contextMenuView clears armedRoll before quick throw', async () => {
  const { readFileSync } = await import('node:fs');
  Service.resetBoard?.();
  Service.state.dice.hand = [];
  Service.state.dice.modifier = 0;
  Service.state.dice.armedRoll = null;
  Service.state.combat = { active: true, round: 1, turnIndex: 0, order: [] };
  const tok = { id: 'tok-init', name: 'Lyra', x: 0, y: 0, hp: 10, maxHp: 10, stats: { des: 3 } };
  Service.state.tokens = [tok];

  const initRes = Service.rollTokenInitiative(tok);
  assert.equal(initRes.armed, true);
  assert.equal(Service.state.dice.armedRoll?.source, 'initiative');
  assert.equal(Service.state.combat.order.length, 0);

  const thrown = Service.throwDiceHand();
  assert.ok(thrown);
  assert.equal(Service.state.combat.order.length, 1);
  assert.equal(Service.state.combat.order[0].init, thrown.total);

  // Batch immediate mode
  const tok2 = { id: 'tok-init-2', name: 'Orco', x: 50, y: 50, hp: 10, maxHp: 10, stats: { des: 1 } };
  Service.state.tokens.push(tok2);
  const imm = Service.rollTokenInitiative(tok2, { immediate: true });
  assert.ok(imm && typeof imm.total === 'number');
  assert.equal(Service.state.dice.armedRoll, null);
  assert.equal(Service.state.combat.order.length, 2);

  // contextMenuView clears armedRoll before quick throws
  const ctxSrc = readFileSync(new URL('../js/ui/contextMenuView.js', import.meta.url), 'utf8');
  assert.match(ctxSrc, /clearArmedRoll\?\.\(\{\s*clearHand:\s*true,\s*silent:\s*true\s*\}\)/);
});

test('Polish points: bonus auto-load, pre-selected target preserved in targets step, and modify dice formula armed', () => {
  Service.resetBoard?.();
  Service.state.dice.hand = [];
  Service.state.dice.modifier = 0;
  Service.state.dice.armedRoll = null;
  Service.state.activeSequence = null;

  const caster = { id: 'tok-c', name: 'Clérigo', x: 0, y: 0, hp: 15, maxHp: 20, stats: {} };
  const foe = { id: 'tok-f', name: 'Esqueleto', x: 100, y: 0, hp: 12, maxHp: 12, stats: {} };
  Service.state.tokens = [caster, foe];
  Service.state.selectedTokenId = foe.id;

  // 1. Bonus auto-load with dice+modifier (bonusApplied must be true BEFORE notify fires)
  let bonusSeenAtNotify = false;
  const origNotify = Service.notify;
  Service.notify = (...args) => {
    if (Service.state.activeSequence?.bonusApplied) bonusSeenAtNotify = true;
    return origNotify.apply(Service, args);
  };
  try {
    Service.startItemSequence(caster.id, {
      name: 'Bendición',
      steps: [{ type: 'modify', label: 'Bono', effectMode: 'bonus', amountFormula: '1d4+2' }]
    });
  } finally {
    Service.notify = origNotify;
  }
  assert.equal(bonusSeenAtNotify, true);
  assert.deepEqual(Service.state.dice.hand, [4]);
  assert.equal(Service.state.dice.modifier, 2);
  assert.equal(Service.state.activeSequence.bonusApplied, true);

  // Reset hand/mod and test flat numeric bonus
  Service.clearDiceHand();
  Service.state.dice.modifier = 0;
  Service.startItemSequence(caster.id, {
    name: 'Inspiración',
    steps: [{ type: 'modify', label: 'Bono', effectMode: 'bonus', amount: 2 }]
  });
  assert.equal(Service.state.dice.modifier, 2);
  assert.equal(Service.state.activeSequence.bonusApplied, true);
  Service.state.dice.modifier = 0;

  // 2. Pre-selected foe preserved in targets step (but caster self-selection is not)
  Service.state.selectedTokenId = foe.id;
  Service.startItemSequence(caster.id, {
    name: 'Proyectil',
    steps: [{ type: 'targets', label: 'Objetivos', shape: 'targets', maxTargets: 2 }]
  });
  assert.deepEqual(Service.state.activeSequence.targetTokenIds, [foe.id]);

  Service.state.selectedTokenId = caster.id;
  Service.startItemSequence(caster.id, {
    name: 'Proyectil',
    steps: [{ type: 'targets', label: 'Objetivos', shape: 'targets', maxTargets: 2 }]
  });
  assert.deepEqual(Service.state.activeSequence.targetTokenIds, []);

  // 3. modify with dice amountFormula arms hand, then resolves to modify on throw
  Service.state.selectedTokenId = foe.id;
  Service.startItemSequence(caster.id, {
    name: 'Curar heridas',
    steps: [{ type: 'modify', label: 'Curar', effectMode: 'heal', amountFormula: '1d6+2' }]
  });
  assert.equal(Service.state.activeSequence.mode, 'roll_armed');
  assert.deepEqual(Service.state.dice.hand, [6]);
  assert.equal(Service.state.dice.modifier, 2);
  const healRoll = Service.throwDiceHand();
  assert.equal(Service.state.activeSequence.mode, 'modify');
  assert.equal(Service.state.activeSequence.resolvedModifyAmount, healRoll.total);
  assert.equal(Service.state.dice.modifier, 0);

  // Constant amountFormula resolves immediately without arming
  Service.startItemSequence(caster.id, {
    name: 'Toque fijo',
    steps: [{ type: 'modify', label: 'Daño', effectMode: 'damage', amountFormula: '4' }]
  });
  assert.equal(Service.state.activeSequence.mode, 'modify');
  assert.equal(Service.state.activeSequence.resolvedModifyAmount, 4);
  assert.deepEqual(Service.state.dice.hand, []);
});

