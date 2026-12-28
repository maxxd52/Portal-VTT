import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};

const {
  parseDiceTerm,
  evaluateDiceTerm,
  extractFormulaDiceTerms,
  summarizeDiceModifiers
} = await import('../js/utils/diceTermModel.js?v=20261227a1');
const { parseFormulaToHand } = await import('../js/utils/armedRollModel.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { DiceViewMethods } = await import('../js/ui/diceView.js?v=20261227a1');

function seqRng(values) {
  let i = 0;
  return () => {
    const v = values[i] ?? 0.5;
    i += 1;
    return v;
  };
}

// Converts desired 1-based die faces into Math.random() [0, 1) values for given sides
function faceRng(faces, sides) {
  return seqRng(faces.map((f) => (f - 0.5) / sides));
}

test('parseDiceTerm parses kh, kl, explode, thresholds, and combined modifiers', () => {
  assert.deepEqual(parseDiceTerm('4', '6', 'kh3'), {
    count: 4,
    sides: 6,
    keep: { mode: 'kh', count: 3 },
    explode: null,
    hasModifiers: true
  });

  assert.deepEqual(parseDiceTerm('2', '20', 'kh'), {
    count: 2,
    sides: 20,
    keep: { mode: 'kh', count: 1 },
    explode: null,
    hasModifiers: true
  });

  assert.deepEqual(parseDiceTerm('2', '20', 'kl1'), {
    count: 2,
    sides: 20,
    keep: { mode: 'kl', count: 1 },
    explode: null,
    hasModifiers: true
  });

  assert.deepEqual(parseDiceTerm('3', '6', 'kl2'), {
    count: 3,
    sides: 6,
    keep: { mode: 'kl', count: 2 },
    explode: null,
    hasModifiers: true
  });

  assert.deepEqual(parseDiceTerm('1', '6', '!'), {
    count: 1,
    sides: 6,
    keep: null,
    explode: { threshold: 6 },
    hasModifiers: true
  });

  assert.deepEqual(parseDiceTerm('2', '10', '!9'), {
    count: 2,
    sides: 10,
    keep: null,
    explode: { threshold: 9 },
    hasModifiers: true
  });

  assert.deepEqual(parseDiceTerm('1', '6', '!1'), {
    count: 1,
    sides: 6,
    keep: null,
    explode: { threshold: 2 },
    hasModifiers: true
  });

  assert.deepEqual(parseDiceTerm('4', '6', '!kh3'), {
    count: 4,
    sides: 6,
    keep: { mode: 'kh', count: 3 },
    explode: { threshold: 6 },
    hasModifiers: true
  });

  assert.deepEqual(parseDiceTerm('4', '6', 'kh3!'), {
    count: 4,
    sides: 6,
    keep: { mode: 'kh', count: 3 },
    explode: { threshold: 6 },
    hasModifiers: true
  });

  assert.deepEqual(parseDiceTerm('2', '8', ''), {
    count: 2,
    sides: 8,
    keep: null,
    explode: null,
    hasModifiers: false
  });
});

test('evaluateDiceTerm handles kh, kl, explode, explosion cap, and combined !kh', () => {
  // 4d6kh3 rolling [2, 6, 4, 1] -> drops 1, keeps 2+6+4 = 12
  const khTerm = parseDiceTerm('4', '6', 'kh3');
  const khRes = evaluateDiceTerm(khTerm, { rng: faceRng([2, 6, 4, 1], 6) });
  assert.equal(khRes.subtotal, 12);
  assert.equal(khRes.dice.filter((d) => d.dropped).length, 1);
  assert.equal(khRes.dice.find((d) => d.chosen === 1)?.dropped, true);

  // 2d20kl1 rolling [18, 5] -> drops 18, keeps 5
  const klTerm = parseDiceTerm('2', '20', 'kl1');
  const klRes = evaluateDiceTerm(klTerm, { rng: faceRng([18, 5], 20) });
  assert.equal(klRes.subtotal, 5);
  assert.equal(klRes.dice[0].dropped, true);
  assert.equal(klRes.dice[1].dropped, undefined);

  // 1d6! rolling [6, 6, 3] -> 15, first two exploded, last two isExplosion
  const expTerm = parseDiceTerm('1', '6', '!');
  const expRes = evaluateDiceTerm(expTerm, { rng: faceRng([6, 6, 3], 6) });
  assert.equal(expRes.subtotal, 15);
  assert.equal(expRes.dice.length, 3);
  assert.equal(expRes.dice[0].exploded, true);
  assert.equal(expRes.dice[1].exploded, true);
  assert.equal(expRes.dice[1].isExplosion, true);
  assert.equal(expRes.dice[2].isExplosion, true);
  assert.equal(expRes.dice[2].exploded, undefined);

  // Explosion cap: maxExplosionsPerDie = 3 and remainingSlots = 5
  const capRes = evaluateDiceTerm(expTerm, {
    rng: faceRng([6, 6, 6, 6, 6, 6], 6),
    maxExplosionsPerDie: 3,
    remainingSlots: 5
  });
  assert.equal(capRes.dice.length, 4); // 1 base + 3 explosions
  assert.equal(capRes.physicalUsed, 4);

  const slotCapRes = evaluateDiceTerm(expTerm, {
    rng: faceRng([6, 6, 6, 6], 6),
    maxExplosionsPerDie: 10,
    remainingSlots: 2
  });
  assert.equal(slotCapRes.dice.length, 2);
  assert.equal(slotCapRes.physicalUsed, 2);

  // Combined 4d6!kh3: base [6, 2, 4, 1], explosion on 6 -> [5] => [6, 5, 2, 4, 1] -> keep 3 highest (6+5+4=15)
  const combTerm = parseDiceTerm('4', '6', '!kh3');
  const combRes = evaluateDiceTerm(combTerm, { rng: faceRng([6, 2, 4, 1, 5], 6) });
  assert.equal(combRes.dice.length, 5);
  assert.equal(combRes.subtotal, 15);
  assert.equal(combRes.dice.filter((d) => d.dropped).length, 2);
});

test('parseFormulaToHand preserves 6-key shape for kh/kl/! and detects negative dice', () => {
  assert.deepEqual(parseFormulaToHand('4d6kh3 + 1d4 + 2'), {
    hand: [6, 6, 6, 6, 4],
    modifier: 2,
    hasDice: true,
    hasNegativeDice: false,
    hasComplexDice: false,
    constantTotal: 2
  });

  assert.deepEqual(parseFormulaToHand('1d6! + 3'), {
    hand: [6],
    modifier: 3,
    hasDice: true,
    hasNegativeDice: false,
    hasComplexDice: false,
    constantTotal: 3
  });

  const neg = parseFormulaToHand('2d20kh1 - 1d4');
  assert.equal(neg.hasNegativeDice, true);
  assert.equal(neg.hasDice, true);

  const extracted = extractFormulaDiceTerms('2d20kh1 + 1d4 + 3');
  assert.equal(extracted.hasAdvanced, true);
  assert.equal(extracted.terms.length, 2);
  assert.equal(extracted.terms[0].keep?.mode, 'kh');
  assert.equal(extracted.terms[1].sides, 4);
});

test('Service.rollFormula and computeRollSummary handle mixed kh/kl, crits, explosions, and modes', () => {
  Service.resetBoard?.();
  Service.state.dice.modifier = 0;
  Service.state.dice.resultMode = 'sum';
  Service.state.dice.history = [];

  // Mixed formula: 2d20kh1 + 1d4 + 3 -> d20 rolls [4, 18] (keeps 18), d4 rolls [3] => 18 + 3 + 3 = 24
  const mixedRng = seqRng([3.5 / 20, 17.5 / 20, 2.5 / 4]);
  const resMix = Service.rollFormula('2d20kh1 + 1d4 + 3', null, 'Ataque', '', { rng: mixedRng });
  assert.equal(resMix.total, 24);
  assert.equal(resMix.dice.length, 3);
  assert.equal(resMix.dice[0].dropped, true);
  assert.equal(resMix.dice[1].dropped, undefined);

  // 2d20kh1 rolling [20, 4] sets isCrit: true
  const critRng = faceRng([20, 4], 20);
  const resCrit = Service.rollFormula('2d20kh1', null, 'Ventaja', '', { rng: critRng });
  assert.equal(resCrit.total, 20);
  assert.equal(Service.state.dice.lastRoll.isCrit, true);

  // 1d6! with deterministic rng
  const expRoll = Service.rollFormula('1d6!', null, 'Explosivo', '', { rng: faceRng([6, 4], 6) });
  assert.equal(expRoll.total, 10);
  assert.equal(expRoll.dice[0].exploded, true);
  assert.equal(expRoll.dice[1].isExplosion, true);

  // Dropped dice excluded across computeRollSummary modes
  const sampleDice = [
    { sides: 6, chosen: 1, dropped: true },
    { sides: 6, chosen: 5 },
    { sides: 6, chosen: 6 }
  ];
  assert.equal(Service.computeRollSummary(sampleDice, 2, 'sum').total, 13);
  assert.equal(Service.computeRollSummary(sampleDice, 0, 'success', 5).total, 2);
  assert.equal(Service.computeRollSummary(sampleDice, 0, 'rollUnder', 10, { target: 11 }).outcomeTone, 'success');
  assert.equal(Service.computeRollSummary(sampleDice, 1, 'max').total, 7);
  assert.equal(Service.computeRollSummary(sampleDice, 1, 'min').total, 6);
  assert.equal(Service.computeRollSummary(sampleDice, 1, 'each').headline, '6 · 7');
});

test('Service.armFormulaToHand + throwDiceHand supports kh3 + situational die and exploding dice', () => {
  Service.resetBoard?.();
  Service.state.dice.hand = [];
  Service.state.dice.modifier = 0;
  Service.state.dice.armedRoll = null;
  Service.state.dice.resultMode = 'sum';

  const armRes = Service.armFormulaToHand('4d6kh3 + 2', null, { source: 'sheet', label: 'Fuerza' });
  assert.equal(armRes.armed, true);
  assert.deepEqual(Service.state.dice.hand, [6, 6, 6, 6]);
  assert.equal(Service.state.dice.modifier, 2);
  assert.ok(Array.isArray(Service.state.dice.armedRoll.advancedTerms));

  // Add situational d4
  Service.addDieToHand(4);
  const throwRng = seqRng([0.5 / 6, 5.5 / 6, 4.5 / 6, 3.5 / 6, 2.5 / 4]); // [1, 6, 5, 4] + d4[3] -> keep 6+5+4 + 3 + 2 = 20
  const thrown = Service.throwDiceHand(null, null, { rng: throwRng });
  assert.ok(thrown);
  assert.equal(thrown.dice.length, 5);
  assert.equal(thrown.dice[0].dropped, true);
  assert.equal(thrown.dice[4].dropped, undefined);
  assert.equal(thrown.total, 20);

  // Arming 1d6! + 1
  Service.armFormulaToHand('1d6! + 1', null, { source: 'sheet', label: 'Daño' });
  const thrownExp = Service.throwDiceHand(null, null, { rng: faceRng([6, 2], 6) });
  assert.equal(thrownExp.total, 9);
  assert.equal(thrownExp.dice[0].exploded, true);
  assert.equal(thrownExp.dice[1].isExplosion, true);

  // Combined bonus with exploding dice on a plain armed roll
  Service.armFormulaToHand('1d20', null, { source: 'sheet', label: 'Ataque' });
  Service.addFormulaToArmedHand('1d6!', null, { invUid: 'inv-exp', itemName: 'Furia' });
  const combRng = seqRng([5.5 / 6, 3.5 / 6, 9.5 / 20]); // d6!=6+4=10, d20=10 => total 20
  const combThrow = Service.throwDiceHand(null, null, { rng: combRng });
  assert.equal(combThrow.total, 20);
  assert.equal(combThrow.dice.some((d) => d.exploded), true);

  // Removing a die from hand after arming 4d6kh3 respects the reduced hand (3 dice, not 4)
  Service.armFormulaToHand('4d6kh3', null, { source: 'sheet', label: 'Atributo' });
  Service.removeDieFromHand(6);
  const reducedThrow = Service.throwDiceHand(null, null, { rng: faceRng([3, 4, 5], 6) });
  assert.equal(reducedThrow.dice.length, 3);
  assert.equal(reducedThrow.total, 12);
});

test('DiceViewMethods renders .is-dropped and .is-exploded chips and summary detail', () => {
  const chipsEl = {
    classes: new Set(['hidden']),
    classList: {
      add: (c) => chipsEl.classes.add(c),
      remove: (c) => chipsEl.classes.delete(c),
      contains: (c) => chipsEl.classes.has(c)
    },
    innerHTML: ''
  };
  const detailEl = {
    classes: new Set(),
    classList: {
      add: (c) => detailEl.classes.add(c),
      remove: (c) => detailEl.classes.delete(c)
    },
    textContent: ''
  };
  const makeNoopEl = () => {
    const classes = new Set();
    return {
      classes,
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        toggle: (c, f) => (f ? classes.add(c) : classes.delete(c)),
        contains: (c) => classes.has(c)
      },
      style: { setProperty: () => {} },
      dataset: {},
      textContent: '',
      querySelectorAll: () => []
    };
  };

  if (!globalThis.document) globalThis.document = { activeElement: null, getElementById: () => null };
  const ctx = {
    ...DiceViewMethods,
    _mobileRollSwitchInitialized: true,
    renderDiceHistory: () => {},
    els: {
      dice3dOverlay: makeNoopEl(),
      stage: makeNoopEl(),
      lblDiceDetail: detailEl,
      lblDiceFormula: makeNoopEl(),
      lblDiceMessage: makeNoopEl(),
      lblDiceBadge: makeNoopEl(),
      lblDiceTotal: makeNoopEl(),
      diceRollChips: chipsEl,
      diceHandCursor: makeNoopEl(),
      diceTrayBar: makeNoopEl(),
      btnDiceModMinus: makeNoopEl(),
      btnDiceModPlus: makeNoopEl(),
      diceResultSeg: makeNoopEl(),
      diceVisibilitySeg: makeNoopEl(),
      diceHandCount: makeNoopEl(),
      lblDiceMod: makeNoopEl(),
      inpDiceThreshold: { value: '6', classList: makeNoopEl().classList }
    }
  };

  const state = {
    role: 'gm',
    dice: {
      hand: [],
      modifier: 0,
      resultMode: 'sum',
      successThreshold: 6,
      visibility: 'public',
      lastRoll: {
        rollId: 'r1',
        sides: 6,
        chosen: 6,
        mod: 0,
        total: 15,
        label: '4d6!kh3',
        dice: [
          { sides: 6, chosen: 6, exploded: true },
          { sides: 6, chosen: 5, isExplosion: true },
          { sides: 6, chosen: 4 },
          { sides: 6, chosen: 1, dropped: true }
        ]
      }
    },
    systemConfig: {}
  };

  const modMeta = summarizeDiceModifiers(state.dice.lastRoll.dice);
  assert.equal(modMeta.hasDropped, true);
  assert.equal(modMeta.hasExploded, true);
  assert.equal(modMeta.keptCount, 3);
  assert.equal(modMeta.totalCount, 4);

  // Trigger renderDiceReadout
  ctx.renderDiceReadout(state);
  assert.equal(chipsEl.classes.has('hidden'), false);
  assert.ok(chipsEl.innerHTML.includes('is-dropped'));
  assert.ok(chipsEl.innerHTML.includes('is-exploded'));
  assert.ok(detailEl.textContent.includes('Mantenidos: 3/4'));
  assert.ok(detailEl.textContent.includes('1💥'));
});
