import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};

const { Selector } = await import('../js/core/selector.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { createInitialState } = await import('../js/core/model.js?v=20261227a1');
const { normalizeItemUsage } = await import('../js/utils/tokenTemplateSync.js?v=20261227a1');
const { ItemCreatorViewMethods } = await import('../js/ui/itemCreatorView.js?v=20261227a1');
const { FormulaHelperViewMethods } = await import('../js/ui/formulaHelperView.js?v=20261227a1');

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
  st.tokens = [
    {
      id: 't1',
      name: 'Kaelen',
      x: 100,
      y: 100,
      hp: 20,
      maxHp: 20,
      ac: 12,
      level: 3,
      proficiency: 2,
      stats: { str: 1, dex: 2, int: 4 },
      inventory: []
    },
    {
      id: 't2',
      name: 'Trasgo',
      x: 180,
      y: 100,
      hp: 10,
      maxHp: 10,
      ac: 13,
      stats: { str: 0, dex: 2, int: -1 },
      inventory: []
    }
  ];
  st.selectedTokenId = 't2';
  st.dice = {
    ...(st.dice || {}),
    modifier: 7,
    hand: [6],
    history: [],
    style: { ...(st.dice?.style || {}) }
  };
  return st;
}

test('normalizeItemSchema and normalizeItemUsage preserve formula fields and promote non-integer strings', () => {
  const norm = Selector.normalizeItemSchema({
    name: 'Conjuro complejo',
    passives: [
      { target: 'ac', value: 0, formula: ' @int ' },
      { target: 'str', value: ' @nivel ' }
    ],
    steps: [
      { type: 'roll', rollKind: 'request', statKey: 'dex', dc: 0, dcFormula: ' 8+@bc+@int ' },
      { type: 'roll', rollKind: 'request', statKey: 'dex', dc: '10+@int' },
      { type: 'modify', effectMode: 'damage', amount: 0, amountFormula: ' @nivel*2 ' },
      { type: 'modify', effectMode: 'heal', amount: '1d4+@int' }
    ]
  });

  assert.equal(norm.passives[0].formula, '@int');
  assert.equal(norm.passives[1].formula, '@nivel');
  assert.equal(norm.passives[1].value, 0);

  assert.equal(norm.steps[0].dcFormula, '8+@bc+@int');
  assert.equal(norm.steps[1].dcFormula, '10+@int');
  assert.equal(norm.steps[1].dc, 0);

  assert.equal(norm.steps[2].amountFormula, '@nivel*2');
  assert.equal(norm.steps[3].amountFormula, '1d4+@int');
  assert.equal(norm.steps[3].amount, 0);

  assert.deepEqual(normalizeItemUsage({ usageMode: 'charges', maxUses: 3 }), {
    usageMode: 'charges',
    maxUses: 3
  });
  assert.deepEqual(normalizeItemUsage({ usageMode: 'charges', maxUses: 1, maxUsesFormula: ' @int ' }), {
    usageMode: 'charges',
    maxUses: 1,
    maxUsesFormula: '@int'
  });
  assert.deepEqual(normalizeItemUsage({ usageMode: 'consumable', maxUses: '@car' }), {
    usageMode: 'consumable',
    maxUses: 1,
    maxUsesFormula: '@car'
  });
});

test('dcFormula on request roll resolves dynamic DC from caster stats without adding roll history', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;

  try {
    Service.notify = () => {};
    Service.recordEvent = () => {};
    Service.state = makeState();
    const histLen = Service.state.dice.history.length;

    Service.startItemSequence('t1', {
      name: 'Bola de fuego',
      steps: [
        { type: 'roll', rollKind: 'request', label: 'Salvación DES', statKey: 'dex', dcFormula: '8+@bc+@int' }
      ]
    });

    assert.equal(Service.state.activeRollRequest.dc, 14);
    assert.equal(Service.state.dice.history.length, histLen);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
  }
});

test('amountFormula on modify step resolves deterministic and dice-based amounts', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;
  const prevBroadcastRoll = Service.broadcastRoll;

  try {
    Service.notify = () => {};
    Service.recordEvent = () => {};
    Service.broadcastRoll = () => {};
    Service.state = makeState();

    // Deterministic formula
    Service.startItemSequence('t1', {
      name: 'Daño por fallo',
      steps: [
        { type: 'modify', effectMode: 'damage', amountFormula: '@nivel*2' }
      ]
    });
    assert.equal(Service.state.activeSequence.resolvedModifyAmount, 6);

    // Dice formula arms the hand and resolves on throwDiceHand
    Service.state.dice.hand = [];
    Service.state.dice.modifier = 0;
    Service.startItemSequence('t1', {
      name: 'Toque vampírico',
      steps: [
        { type: 'modify', effectMode: 'damage', amountFormula: '1d4+@int' }
      ]
    });
    assert.equal(Service.state.activeSequence.mode, 'roll_armed');
    Service.throwDiceHand();
    const amt = Service.state.activeSequence.resolvedModifyAmount;
    assert.ok(amt >= 5 && amt <= 8, `Expected 1d4+4 in [5..8], got ${amt}`);
    assert.deepEqual(Service.state.dice.hand, []);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
    Service.broadcastRoll = prevBroadcastRoll;
  }
});

test('maxUsesFormula resolves on equip and updates on rechargeTokenItem', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;

  try {
    Service.notify = () => {};
    Service.recordEvent = () => {};
    Service.state = makeState();

    const res = Service.equipItemToToken('t1', {
      name: 'Foco arcano',
      kind: 'ability',
      usageMode: 'charges',
      maxUses: 1,
      maxUsesFormula: '@int',
      message: 'Poder arcano'
    });

    assert.equal(res.item.maxUses, 4);
    assert.equal(res.item.uses, 4);
    assert.equal(res.item.maxUsesFormula, '@int');

    Service.adjustTokenItemUses('t1', res.item.uid, -2);
    assert.equal(res.item.uses, 2);

    // Stat increases -> recharge re-evaluates maxUsesFormula
    res.token.stats.int = 5;
    Service.rechargeTokenItem('t1', res.item.uid);
    assert.equal(res.item.maxUses, 5);
    assert.equal(res.item.uses, 5);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
  }
});

test('passive formula applies resolved delta on equip and reverses exact applied delta on unequip', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecordEvent = Service.recordEvent;

  try {
    Service.notify = () => {};
    Service.recordEvent = () => {};
    Service.state = makeState();

    const res = Service.equipItemToToken('t1', {
      name: 'Armadura de mago',
      kind: 'equipment',
      usageMode: 'permanent',
      passives: [{ target: 'ac', value: 0, formula: '@int' }]
    });

    assert.equal(res.token.ac, 16); // 12 + 4
    assert.deepEqual(res.item._appliedPassives, [{ target: 'ac', value: 4 }]);

    // Even if int changes later, unequipping reverses exact applied 4
    res.token.stats.int = 6;
    Service.applyTokenPassiveBonus(res.token, res.item, -1);
    assert.equal(res.token.ac, 12);
    assert.equal(res.item._appliedPassives, undefined);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecordEvent;
  }
});

test('itemCreatorView uses unified 2-row + fx + adv drawer anatomy across all 3 sequence cards', () => {
  const src = fs.readFileSync(new URL('../js/ui/itemCreatorView.js', import.meta.url), 'utf8');
  const seqSrc = fs.readFileSync(new URL('../js/ui/blockSequenceEditorView.js', import.meta.url), 'utf8');
  const helperSrc = fs.readFileSync(new URL('../js/ui/formulaHelperView.js', import.meta.url), 'utf8');
  const combined = src + seqSrc + helperSrc;
  assert.match(src, /activeAdvBlockIdx\s*:\s*null/);
  assert.match(combined, /renderAdvToggle\s*\(/);
  assert.match(combined, /data-b-adv=/);
  assert.match(combined, /data-b-tmode=/);
  const lineCount = src.split(/\r?\n/).length;
  assert.ok(lineCount <= 660, `Expected itemCreatorView.js <= 660 lines, got ${lineCount}`);
});

test('itemCreatorView renders advanced drawer on roll blocks (self, opposed, request) without throwing', () => {
  const prevState = Service.state;
  const fakeBox = {
    innerHTML: '',
    querySelectorAll: () => [],
    querySelector: () => null
  };
  const fakeSection = {
    classList: {
      toggle: () => {}
    }
  };
  try {
    Service.state = makeState();
    const cases = [
      {
        block: { type: 'roll', rollKind: 'self', label: 'Ataque', formula: '1d20+@fue', resultMode: 'inherit', message: '' },
        expectedAttr: 'data-b-rmode="0"'
      },
      {
        block: { type: 'roll', rollKind: 'opposed', label: 'Enfrentada', formula: '1d20+@fue', opposedStatKey: '', opposedFormula: '', message: '' },
        expectedAttr: 'data-b-opp-stat="0"'
      },
      {
        block: { type: 'roll', rollKind: 'request', label: 'Salvación', statKey: 'dex', dc: 13, formula: '', message: '' },
        expectedAttr: 'data-b-formula="0"'
      }
    ];
    for (const { block, expectedAttr } of cases) {
      fakeBox.innerHTML = '';
      const host = {
        ...FormulaHelperViewMethods,
        ...ItemCreatorViewMethods,
        escapeHtml: (v) => String(v ?? ''),
        els: {
          customItemBlocksList: fakeBox,
          customItemBlocksSection: fakeSection
        },
        activeAdvBlockIdx: 0,
        activeFormulaHelperKey: null,
        creatorBlocks: [block]
      };
      host.renderCreatorBlocks();
      assert.match(fakeBox.innerHTML, /data-b-label="0"/);
      assert.match(fakeBox.innerHTML, /data-b-msg="0"/);
      assert.ok(fakeBox.innerHTML.includes(expectedAttr), `Expected ${expectedAttr} for rollKind=${block.rollKind}`);
    }
  } finally {
    Service.state = prevState;
  }
});
