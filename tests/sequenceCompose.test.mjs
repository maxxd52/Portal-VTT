import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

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

const { createInitialState } = await import('../js/core/model.js?v=20261224b1');
const { Selector } = await import('../js/core/selector.js?v=20261224b1');
const { Service } = await import('../js/core/service.js?v=20261224b1');
const {
  findCompatibleComposeCandidate,
  formatComposePreview
} = await import('../js/utils/sequenceComposeModel.js?v=20261224b1');
const { resolveContextualHint } = await import('../js/utils/tooltipModel.js?v=20261224b1');
const { View } = await import('../js/core/view.js?v=20261224b1');

function makeRogueState() {
  const state = createInitialState();
  state.role = 'gm';
  const tok = {
    id: 'tok_rogue',
    name: 'Pícaro',
    level: 3,
    hp: 20,
    maxHp: 20,
    x: 200,
    y: 200,
    stats: { dex: 4, des: 4 },
    inventory: [
      {
        uid: 'inv_dagger',
        name: 'Daga',
        kind: 'equipment',
        usageMode: 'permanent',
        steps: [
          { type: 'roll', rollKind: 'self', label: 'Daño', formula: '1d4+@des', allowHpAction: true },
          { type: 'modify', effectMode: 'damage', resourceKey: 'hp', targetScope: 'targets' }
        ]
      },
      {
        uid: 'inv_sneak',
        name: 'Ataque furtivo',
        kind: 'ability',
        usageMode: 'charges',
        maxUses: 2,
        uses: 2,
        steps: [
          { type: 'roll', rollKind: 'self', label: 'Daño furtivo', formula: '(@nivel)d6' }
        ]
      },
      {
        uid: 'inv_bow',
        name: 'Arco corto',
        kind: 'equipment',
        usageMode: 'permanent',
        steps: [
          { type: 'roll', rollKind: 'self', label: 'Ataque', formula: '1d20+@des' }
        ]
      },
      {
        uid: 'inv_fireball',
        name: 'Bola de fuego',
        kind: 'spell',
        usageMode: 'permanent',
        steps: [
          { type: 'targets', shape: 'circle', radiusCells: 2, label: 'Área' },
          { type: 'modify', effectMode: 'damage', resourceKey: 'hp', amount: 10 }
        ]
      },
      {
        uid: 'inv_widen',
        name: 'Ampliar área',
        kind: 'ability',
        usageMode: 'charges',
        maxUses: 1,
        uses: 1,
        steps: [
          { type: 'targets', shape: 'circle', radiusCells: 3, label: 'Ampliar' }
        ]
      },
      {
        uid: 'inv_bless',
        name: 'Bendición',
        kind: 'spell',
        usageMode: 'permanent',
        steps: [
          { type: 'modify', effectMode: 'bonus', bonusOp: '+', amountFormula: '1d4' }
        ]
      },
      {
        uid: 'inv_poison',
        name: 'Veneno',
        kind: 'consumable',
        usageMode: 'charges',
        maxUses: 1,
        uses: 1,
        steps: [
          { type: 'modify', effectMode: 'condition', conditionKey: 'poisoned', targetScope: 'targets' }
        ]
      }
    ]
  };
  state.tokens = [tok];
  return { state, tok };
}

test('Pure sequenceComposeModel: findCompatibleComposeCandidate matches compatible pairs and rejects incompatible ones', () => {
  const sneak = { steps: [{ type: 'roll', rollKind: 'self', formula: '(@nivel)d6' }] };
  const bless = { steps: [{ type: 'modify', effectMode: 'bonus', amountFormula: '1d4' }] };
  const widen = { steps: [{ type: 'targets', shape: 'circle', radiusCells: 3 }] };
  const multiTgt = { steps: [{ type: 'targets', shape: 'targets', maxTargets: 2 }] };
  const extraDmg = { steps: [{ type: 'modify', effectMode: 'damage', amount: 4 }] };
  const poison = { steps: [{ type: 'modify', effectMode: 'condition', conditionKey: 'poisoned' }] };

  const r1 = findCompatibleComposeCandidate({ mode: 'roll_armed' }, sneak, Selector.normalizeItemSchema(sneak));
  assert.equal(r1?.kind, 'roll');
  assert.equal(r1?.formula, '(@nivel)d6');

  const r2 = findCompatibleComposeCandidate({ mode: 'roll_armed' }, bless, Selector.normalizeItemSchema(bless));
  assert.equal(r2?.kind, 'roll');
  assert.equal(r2?.formula, '1d4');

  const r3 = findCompatibleComposeCandidate(
    { mode: 'targets', areaConfirmed: false, areaConfig: { shape: 'circle', radiusCells: 2 } },
    widen,
    Selector.normalizeItemSchema(widen)
  );
  assert.equal(r3?.kind, 'area_radius');
  assert.equal(r3?.deltaValue, 3);
  assert.equal(formatComposePreview(r3), '+3 cas');

  const r4 = findCompatibleComposeCandidate(
    { mode: 'targets', areaConfirmed: false, areaConfig: { shape: 'targets', maxTargets: 1 } },
    multiTgt,
    Selector.normalizeItemSchema(multiTgt)
  );
  assert.equal(r4?.kind, 'targets_count');
  assert.equal(r4?.deltaValue, 2);
  assert.equal(formatComposePreview(r4), '+2 obj');

  const r5 = findCompatibleComposeCandidate({ mode: 'modify' }, extraDmg, Selector.normalizeItemSchema(extraDmg));
  assert.equal(r5?.kind, 'modify_amount');
  assert.equal(r5?.amount, 4);

  const r6 = findCompatibleComposeCandidate({ mode: 'modify' }, poison, Selector.normalizeItemSchema(poison));
  assert.equal(r6?.kind, 'modify_condition');
  assert.equal(r6?.conditionKey, 'poisoned');

  const incompatible = findCompatibleComposeCandidate(
    { mode: 'targets', areaConfirmed: false, areaConfig: { shape: 'circle', radiusCells: 2 } },
    sneak,
    Selector.normalizeItemSchema(sneak)
  );
  assert.equal(incompatible, null);
});

test('Service compose flow: roll_armed + Ataque furtivo adds dice to hand, keeps Daga active, and consumes charge on throw', () => {
  const { state, tok } = makeRogueState();
  Service.state = state;
  Service.notify = () => {};
  Service.recordEvent = () => {};
  Service.broadcastRoll = () => {};

  Service.useTokenInventoryItem(tok.id, 'inv_dagger');
  assert.equal(state.activeSequence.itemName, 'Daga');
  assert.equal(state.activeSequence.mode, 'roll_armed');
  assert.deepEqual(state.dice.hand, [4]);
  assert.equal(state.dice.modifier, 4);

  Service.useTokenInventoryItem(tok.id, 'inv_sneak');
  assert.ok(state.pendingSequenceCompose, 'Expected pendingSequenceCompose to be set');
  assert.equal(state.pendingSequenceCompose.kind, 'roll');
  assert.equal(state.activeSequence.itemName, 'Daga');
  assert.equal(tok.inventory.find((i) => i.uid === 'inv_sneak').uses, 2);

  Service.confirmPendingSequenceCompose();
  assert.equal(state.pendingSequenceCompose, null);
  assert.deepEqual(state.dice.hand, [4, 6, 6, 6]);
  assert.equal(state.dice.modifier, 4);
  assert.equal(state.activeSequence.combinedItems.length, 1);
  assert.equal(state.activeSequence.combinedItems[0].itemName, 'Ataque furtivo');
  assert.equal(tok.inventory.find((i) => i.uid === 'inv_sneak').uses, 2, 'Charge consumes on throw, not on arm');

  const roll = Service.throwDiceHand();
  assert.ok(roll);
  assert.equal(roll.dice.length, 4);
  assert.equal(state.activeSequence.itemName, 'Daga');
  assert.equal(state.activeSequence.mode, 'roll');
  assert.equal(state.activeSequence.lastDamageTotal, roll.total);
  assert.equal(tok.inventory.find((i) => i.uid === 'inv_sneak').uses, 1);
});

test('Service compose flow: targets area + Ampliar área sums radiusCells and consumes charge', () => {
  const { state, tok } = makeRogueState();
  Service.state = state;
  Service.notify = () => {};
  Service.recordEvent = () => {};

  Service.useTokenInventoryItem(tok.id, 'inv_fireball');
  assert.equal(state.activeSequence.mode, 'targets');
  assert.equal(state.areaSelectConfig.radiusCells, 2);

  Service.useTokenInventoryItem(tok.id, 'inv_widen');
  assert.equal(state.pendingSequenceCompose?.kind, 'area_radius');

  Service.confirmPendingSequenceCompose();
  assert.equal(state.pendingSequenceCompose, null);
  assert.equal(state.areaSelectConfig.radiusCells, 5);
  assert.equal(tok.inventory.find((i) => i.uid === 'inv_widen').uses, 0);
  assert.equal(state.activeSequence.combinedItems[0].itemName, 'Ampliar área');
});

test('Service compose flow: replaceWithPendingSequenceCompose switches active sequence and manual hand composes cleanly', () => {
  const { state, tok } = makeRogueState();
  Service.state = state;
  Service.notify = () => {};
  Service.recordEvent = () => {};

  Service.useTokenInventoryItem(tok.id, 'inv_dagger');
  Service.useTokenInventoryItem(tok.id, 'inv_bow');
  assert.equal(state.pendingSequenceCompose?.itemName, 'Arco corto');

  Service.replaceWithPendingSequenceCompose();
  assert.equal(state.pendingSequenceCompose, null);
  assert.equal(state.activeSequence.itemName, 'Arco corto');
  assert.deepEqual(state.dice.hand, [20]);

  // Manual hand without active sequence
  Service.clearActiveSequence();
  Service.clearDiceHand();
  state.dice.hand = [20];
  Service.useTokenInventoryItem(tok.id, 'inv_bless');
  assert.equal(state.pendingSequenceCompose?.kind, 'roll');
  Service.confirmPendingSequenceCompose();
  assert.deepEqual(state.dice.hand, [20, 4]);
});

test('SequenceView renderSequenceBodySlot renders compose prompt, combined chips, and combinedConditions', () => {
  const { state, tok } = makeRogueState();
  const prevEls = View.els;
  const makeFakeEl = () => ({
    innerHTML: '',
    classList: {
      _set: new Set(['hidden']),
      add(...cls) { cls.forEach((c) => this._set.add(c)); },
      remove(...cls) { cls.forEach((c) => this._set.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (this._set.has(c)) this._set.delete(c);
          else this._set.add(c);
        } else if (force) this._set.add(c);
        else this._set.delete(c);
      },
      contains(c) { return this._set.has(c); }
    },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  });

  try {
    const slot = makeFakeEl();
    View.els = { ...(prevEls || {}), sequenceBodySlot: slot };
    Service.state = state;
    Service.notify = () => {};
    Service.recordEvent = () => {};

    // 1. roll_armed + pendingSequenceCompose + combinedItems
    Service.useTokenInventoryItem(tok.id, 'inv_dagger');
    Service.useTokenInventoryItem(tok.id, 'inv_sneak');
    Service.confirmPendingSequenceCompose();
    Service.useTokenInventoryItem(tok.id, 'inv_bless');
    View.renderSequenceBodySlot(state);

    assert.equal(slot.classList.contains('hidden'), false);
    assert.ok(slot.innerHTML.includes('data-seq-compose-confirm'), 'Must render + Sumar button');
    assert.ok(slot.innerHTML.includes('data-seq-compose-replace'), 'Must render Reemplazar button');
    assert.ok(slot.innerHTML.includes('data-seq-compose-dismiss'), 'Must render dismiss button');
    assert.ok(slot.innerHTML.includes('+ Ataque furtivo'), 'Must render combined chip');

    // 2. modify with combinedConditions
    state.pendingSequenceCompose = null;
    state.activeSequence.mode = 'modify';
    state.activeSequence.currentIndex = 1;
    state.activeSequence.targetTokenIds = [tok.id];
    state.activeSequence.combinedConditions = ['poisoned'];
    View.renderSequenceBodySlot(state);
    assert.ok(slot.innerHTML.includes('data-seq-all-cond="poisoned"'), 'Must render combined condition button');

    // 3. manual hand without activeSequence
    state.activeSequence = null;
    state.dice.armedRoll = null;
    state.dice.hand = [20];
    Service.useTokenInventoryItem(tok.id, 'inv_bless');
    View.renderSequenceBodySlot(state);
    assert.equal(slot.classList.contains('hidden'), false);
    assert.ok(slot.innerHTML.includes('data-seq-compose-confirm'));
  } finally {
    View.els = prevEls;
  }
});

test('Contextual hints live in resolveContextualHint, not duplicated inside sequenceBodySlot', () => {
  const { state, tok } = makeRogueState();
  const prevEls = View.els;
  const makeFakeEl = () => ({
    innerHTML: '',
    classList: {
      _set: new Set(['hidden']),
      add(...cls) { cls.forEach((c) => this._set.add(c)); },
      remove(...cls) { cls.forEach((c) => this._set.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (this._set.has(c)) this._set.delete(c);
          else this._set.add(c);
        } else if (force) this._set.add(c);
        else this._set.delete(c);
      },
      contains(c) { return this._set.has(c); }
    },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  });

  try {
    const slot = makeFakeEl();
    View.els = { ...(prevEls || {}), sequenceBodySlot: slot };
    Service.state = state;
    Service.notify = () => {};
    Service.recordEvent = () => {};

    // 1. roll_armed with dice in hand
    Service.useTokenInventoryItem(tok.id, 'inv_dagger');
    View.renderSequenceBodySlot(state);
    assert.equal(slot.innerHTML.includes('Clic en la mesa para lanzar'), false);
    assert.equal(resolveContextualHint(state)?.text, 'Clic en la mesa para lanzar · Clic derecho o Esc para vaciar');

    // 2. roll_armed with empty hand
    state.dice.hand = [];
    View.renderSequenceBodySlot(state);
    assert.equal(slot.innerHTML.includes('Re-carga los dados del paso'), false);
    assert.equal(resolveContextualHint(state)?.text, 'Re-carga los dados del paso o Esc para cancelar');

    // 3. areaSelect (circle)
    Service.useTokenInventoryItem(tok.id, 'inv_fireball');
    View.renderSequenceBodySlot(state);
    assert.equal(slot.innerHTML.includes('Clic para marcar'), false);
    assert.equal(slot.innerHTML.includes('Arrastra para apuntar'), false);
    assert.equal(resolveContextualHint(state)?.text, 'Clic para fijar área · Q/E o Shift+Rueda rota · Esc cancela');

    // 4. areaSelect (targets)
    state.areaSelectConfig.shape = 'targets';
    View.renderSequenceBodySlot(state);
    assert.equal(slot.innerHTML.includes('Toca los tokens en el mapa'), false);
    assert.equal(resolveContextualHint(state)?.text, 'Toca los tokens en el mapa · Esc cancela');
  } finally {
    View.els = prevEls;
  }
});

test('Revision fixes: modify_amount on fixed amount, unconsumed deferConsume prune on step re-arm, and manual compose overlay cleanup', () => {
  const { state, tok } = makeRogueState();
  tok.inventory.push({
    uid: 'inv_extra_dmg',
    name: 'Golpe extra',
    kind: 'ability',
    usageMode: 'permanent',
    steps: [{ type: 'modify', effectMode: 'damage', amount: 4 }]
  });
  Service.state = state;
  Service.notify = () => {};
  Service.recordEvent = () => {};
  Service.broadcastRoll = () => {};

  // 1. modify_amount on fixed step.amount (Bola de fuego damage 10 + Golpe extra 4 = 14)
  Service.useTokenInventoryItem(tok.id, 'inv_fireball');
  Service.executeSequenceStep(1);
  assert.equal(state.activeSequence.mode, 'modify');
  Service.useTokenInventoryItem(tok.id, 'inv_extra_dmg');
  assert.equal(state.pendingSequenceCompose?.kind, 'modify_amount');
  Service.confirmPendingSequenceCompose();
  assert.equal(state.activeSequence.resolvedModifyAmount, 14);

  // 2. Unconsumed deferConsume entries are pruned when re-arming a step
  Service.clearActiveSequence();
  Service.useTokenInventoryItem(tok.id, 'inv_dagger');
  Service.useTokenInventoryItem(tok.id, 'inv_sneak');
  Service.confirmPendingSequenceCompose();
  assert.equal(state.activeSequence.combinedItems.length, 1);
  Service.executeSequenceStep(0, { force: true });
  assert.equal(state.activeSequence.combinedItems.length, 0);
  Service.throwDiceHand();
  assert.equal(tok.inventory.find((i) => i.uid === 'inv_sneak').uses, 2, 'Aborted combined charge must not be consumed');

  // 3. diceView manual-hand compose has single branch, valid els, and closes on dismiss
  const diceViewSrc = fs.readFileSync(new URL('../js/ui/diceView.js', import.meta.url), 'utf8');
  const branchMatches = diceViewSrc.match(/if \(!seq && !armed && state\.pendingSequenceCompose\)/g) || [];
  assert.equal(branchMatches.length, 1, 'Expected single pendingSequenceCompose branch in diceView.js');
  assert.equal(diceViewSrc.includes('lblDiceLabel'), false);
  assert.equal(diceViewSrc.includes('lblDiceBreakdown'), false);
  assert.equal(diceViewSrc.includes('_wasManualCompose'), true);
});
