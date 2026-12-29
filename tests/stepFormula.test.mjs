import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', href: 'https://portal-vtt.pages.dev/app' },
  innerWidth: 1280,
  innerHeight: 720,
  history: { replaceState() {} }
};
globalThis.localStorage = globalThis.localStorage || {
  _store: new Map(),
  getItem(k) { return this._store.has(k) ? this._store.get(k) : null; },
  setItem(k, v) { this._store.set(k, String(v)); },
  removeItem(k) { this._store.delete(k); }
};

const { Selector } = await import('../js/core/selector.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { createInitialState } = await import('../js/core/model.js?v=20261227a1');

test('resolveStepFunctions handles threshold progressions, unsorted pairs, and escala() alias', () => {
  assert.equal(typeof Selector.resolveStepFunctions, 'function');
  const pairs = '1:1, 3:2, 7:4, 9:8';
  assert.equal(Selector.resolveStepFunctions(`step(0, ${pairs})d6`), '0d6');
  assert.equal(Selector.resolveStepFunctions(`step(1, ${pairs})d6`), '1d6');
  assert.equal(Selector.resolveStepFunctions(`step(2, ${pairs})d6`), '1d6');
  assert.equal(Selector.resolveStepFunctions(`step(3, ${pairs})d6`), '2d6');
  assert.equal(Selector.resolveStepFunctions(`step(6, ${pairs})d6`), '2d6');
  assert.equal(Selector.resolveStepFunctions(`step(7, ${pairs})d6`), '4d6');
  assert.equal(Selector.resolveStepFunctions(`step(8, ${pairs})d6`), '4d6');
  assert.equal(Selector.resolveStepFunctions(`step(9, ${pairs})d6`), '8d6');
  assert.equal(Selector.resolveStepFunctions(`step(15, ${pairs})d6`), '8d6');

  // Unsorted thresholds + Spanish alias
  assert.equal(Selector.resolveStepFunctions('escala(7, 9:8, 1:1, 7:4, 3:2)d6'), '4d6');
});

test('resolveStepFunctions and evaluateArithmeticExpr handle nested parentheses from @var substitution', () => {
  assert.equal(Selector.resolveStepFunctions('step((7), 1:1, 3:2, 7:4, 9:8)'), '4');
  assert.equal(Selector.evaluateArithmeticExpr('10 + step((9), 1:2, 5:3, 9:4)'), 14);
});

test('evaluateTokenFormula resolves step(@nivel, ...) on calculated sheet blocks', () => {
  const state = createInitialState();
  state.systemConfig.sheetBlocks = [
    { id: 'b-lvl', key: 'nivel', label: 'Nivel', kind: 'number', valueMode: 'value', tab: 'stats' }
  ];
  const tok = { id: 't1', name: 'Hero', stats: { nivel: 7 }, hp: 10, maxHp: 10, ac: 10 };
  assert.equal(Selector.evaluateTokenFormula(state, tok, 'step(@nivel, 1:1, 3:2, 7:4, 9:8)'), 4);
  tok.stats.nivel = 9;
  assert.equal(Selector.evaluateTokenFormula(state, tok, 'step(@nivel, 1:1, 3:2, 7:4, 9:8)'), 8);
});

test('Service.rollFormula supports step() for dice count, full dice expressions, and flat modifiers', () => {
  Service.state = createInitialState();
  Service.state.systemConfig.sheetBlocks = [
    { id: 'b-lvl', key: 'nivel', label: 'Nivel', kind: 'number', valueMode: 'value', tab: 'stats' }
  ];
  const tok = { id: 't1', name: 'Mago', stats: { nivel: 7 }, hp: 10, maxHp: 10, ac: 10 };

  const rCount = Service.rollFormula('step(@nivel, 1:1, 3:2, 7:4, 9:8)d6', tok, 'Rayo', '', { silent: true });
  assert.equal(rCount.dice.length, 4);
  assert.ok(rCount.dice.every((d) => d.sides === 6));

  tok.stats.nivel = 5;
  const rFull = Service.rollFormula('step(@nivel, 1:1d4, 5:2d6, 9:4d8)', tok, 'Truco', '', { silent: true });
  assert.equal(rFull.dice.length, 2);
  assert.ok(rFull.dice.every((d) => d.sides === 6));

  tok.stats.nivel = 9;
  const rMod = Service.rollFormula('1d20+step(@nivel, 1:2, 5:3, 9:4)', tok, 'Ataque', '', { silent: true });
  assert.equal(rMod.dice.length, 1);
  assert.equal(rMod.dice[0].sides, 20);
  assert.equal(rMod.total - rMod.dice[0].chosen, 4);
});

test('Selector.appendStepToFormula builds step() snippets cleanly', () => {
  assert.equal(typeof Selector.appendStepToFormula, 'function');
  assert.equal(Selector.appendStepToFormula('', 'nivel', '+'), 'step(@nivel, 1:1, 3:2, 7:4, 9:8)d6');
  assert.equal(Selector.appendStepToFormula('1d20', 'nivel', '+'), '1d20+step(@nivel, 1:1, 3:2, 7:4, 9:8)d6');
  assert.equal(Selector.appendStepToFormula('1d20', 'nivel', '-'), '1d20-step(@nivel, 1:1, 3:2, 7:4, 9:8)d6');
});

test('itemCreatorView and blockInspectorView expose complete dice + escala formula chips', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const creatorSrc = fs.readFileSync(path.resolve('js/ui/itemCreatorView.js'), 'utf8')
    + fs.readFileSync(path.resolve('js/ui/formulaHelperView.js'), 'utf8');
  const inspectorSrc = fs.readFileSync(path.resolve('js/ui/blockInspectorView.js'), 'utf8');
  for (const src of [creatorSrc, inspectorSrc]) {
    assert.match(src, /\b30\b/);
    assert.match(src, /\b100\b/);
    assert.match(src, /dF/);
    assert.match(src, /d2/);
    assert.match(src, /carta/);
    assert.match(src, /escala/);
    assert.match(src, /×/);
    assert.match(src, /÷/);
  }
  assert.match(creatorSrc, /data-b-add-tok/);
  assert.match(inspectorSrc, /tokAttr/);
});

test('Selector.appendTokenToFormula inserts operators and grouping cleanly', () => {
  assert.equal(typeof Selector.appendTokenToFormula, 'function');
  assert.equal(Selector.appendTokenToFormula('1d20+@fue', '*'), '1d20+@fue*');
  assert.equal(Selector.appendTokenToFormula('', '('), '(');
  assert.equal(Selector.appendTokenToFormula('1d20*', '*'), '1d20*');
});

test('Service.resolveFormulaExpression evaluates valueMode="score" blocks to their calculated modifier', async () => {
  const { createInitialState } = await import('../js/core/model.js?v=20261227a1');
  const { Service } = await import('../js/core/service.js?v=20261227a1');
  const savedState = Service.state;
  const savedListeners = Service.listeners;
  try {
    Service.listeners = [];
    Service.state = createInitialState();
    Service.state.systemConfig.sheetBlocks = [
      { id: 'b_nv', kind: 'number', key: 'nivel', alias: 'nivel', label: 'Nv', valueMode: 'manual', rollMode: 'none', tabId: 'header', size: '1/4' },
      { id: 'b_fue', kind: 'number', key: 'fue', alias: 'fue', label: 'FUE', valueMode: 'score', calcFormula: 'floor((@valor-10)/2)', rollMode: 'base', tabId: 'attrs', size: '1/3' }
    ];
    const actor = { name: 'Guerrero', stats: { nivel: 1, fue: 16 } };
    assert.equal(Service.resolveFormulaExpression('1d20+@fue+@nivel', actor), '1d20+3+1');
  } finally {
    Service.state = savedState;
    Service.listeners = savedListeners;
  }
});

test('die blocks support rollMode="sequence" and centered select styling in sheetBlocksView', async () => {
  const { readFileSync } = await import('node:fs');
  const normalized = Selector.normalizeSheetBlock({
    id: '13a_dado_cac',
    kind: 'number',
    key: 'dado_cac',
    label: 'CaC',
    valueMode: 'die',
    rollMode: 'sequence',
    sequenceName: 'Ataque CaC',
    tags: ['melee', 'escalation'],
    steps: [{ type: 'targets', shape: 'targets', maxTargets: 1 }]
  });
  assert.equal(normalized.rollMode, 'sequence');
  assert.equal(normalized.sequenceName, 'Ataque CaC');
  assert.deepEqual(normalized.tags, ['melee', 'escalation']);
  assert.equal(normalized.steps.length, 1);

  const viewSrc = readFileSync(new URL('../js/ui/sheetBlocksView.js', import.meta.url), 'utf8');
  assert.match(viewSrc, /focus-within:border-\[var\(--accent-primary\)\][\s\S]*flex items-center justify-center[\s\S]*<select data-blk-die=.*opacity-0/);
  assert.match(viewSrc, /focus-within:border-\[var\(--accent-primary\)\][\s\S]*flex items-center justify-center[\s\S]*<select data-blk-text=.*opacity-0/);
  assert.match(viewSrc, /blk\.rollMode === 'sequence'[\s\S]*Service\.startItemSequence/);
});

test('escala() supports text-keyed lookups from select blocks and calculates 13th Age max HP', () => {
  assert.equal(Selector.resolveStepFunctions('escala(Paladín, Guerrero:8, Paladín:8, Mago:6, *:7)'), '8');
  assert.equal(Selector.resolveStepFunctions('escala(mago, Guerrero:8, Paladín:8, Mago:6, *:7)'), '6');
  assert.equal(Selector.resolveStepFunctions('escala(Desconocido, Guerrero:8, Paladín:8, Mago:6, *:7)'), '7');

  const hpBlk = {
    id: '13a_hp',
    kind: 'resource',
    key: 'hp',
    label: 'PV',
    maxMode: 'calc',
    maxFormula: '(escala(@clase, Guerrero:8, Paladín:8, Bárbaro:7, Mago:6, *:7)+@con)*escala(@nivel, 1:3, 2:4, 3:5, 4:6, 5:8, 6:10, 7:12, 8:16, 9:20, 10:24)',
    tabId: 'header',
    size: '1/2'
  };
  const state = {
    systemConfig: {
      sheetBlocks: [
        hpBlk,
        { id: '13a_nivel', kind: 'number', key: 'nivel', label: 'Nv', valueMode: 'manual', tabId: 'header', size: '1/4' },
        { id: '13a_con', kind: 'number', key: 'con', label: 'CON', valueMode: 'score', calcFormula: 'floor((@valor-10)/2)', tabId: 'header', size: '1/3' },
        { id: '13a_clase', kind: 'text', textMode: 'select', key: 'clase', label: 'Clase', selectOptions: ['Paladín', 'Mago'], tabId: 'historia', size: '1/2' }
      ]
    }
  };
  const tok = {
    id: 't1',
    stats: { nivel: 1, con: 14 },
    texts: { clase: 'Paladín' }
  };
  assert.equal(Selector.resolveResourceMax(state, tok, hpBlk), 30);

  tok.stats.nivel = 2;
  assert.equal(Selector.resolveResourceMax(state, tok, hpBlk), 40);

  tok.stats.nivel = 1;
  tok.texts.clase = 'Mago';
  assert.equal(Selector.resolveResourceMax(state, tok, hpBlk), 24);
});

test('mediana() and @clase in diceFormulaService compute 13th Age defenses and class-aware CaC attacks', async () => {
  assert.equal(Selector.evaluateArithmeticExpr('mediana(3, 0, 2)'), 2);
  assert.equal(Selector.evaluateArithmeticExpr('median(1, 3, 2)'), 2);

  const acBlk = { id: '13a_ac', kind: 'number', key: 'ac', label: 'CA', valueMode: 'calc', calcFormula: 'escala(@clase, Paladín:16, Mago:10, *:12)+mediana(@con,@des,@sab)+@nivel' };
  const dfBlk = { id: '13a_df', kind: 'number', key: 'df', label: 'DF', valueMode: 'calc', calcFormula: 'escala(@clase, Paladín:10, Mago:10, *:10)+mediana(@con,@des,@fue)+@nivel' };
  const dmBlk = { id: '13a_dm', kind: 'number', key: 'dm', label: 'DM', valueMode: 'calc', calcFormula: 'escala(@clase, Paladín:12, Mago:12, *:10)+mediana(@int,@sab,@car)+@nivel' };

  const state = {
    systemConfig: {
      sheetBlocks: [
        { id: '13a_nivel', kind: 'number', key: 'nivel', label: 'Nv', valueMode: 'manual' },
        acBlk, dfBlk, dmBlk,
        { id: '13a_fue', kind: 'number', key: 'fue', label: 'FUE', valueMode: 'score', calcFormula: 'floor((@valor-10)/2)' },
        { id: '13a_des', kind: 'number', key: 'des', label: 'DES', valueMode: 'score', calcFormula: 'floor((@valor-10)/2)' },
        { id: '13a_con', kind: 'number', key: 'con', label: 'CON', valueMode: 'score', calcFormula: 'floor((@valor-10)/2)' },
        { id: '13a_int', kind: 'number', key: 'int', label: 'INT', valueMode: 'score', calcFormula: 'floor((@valor-10)/2)' },
        { id: '13a_sab', kind: 'number', key: 'sab', label: 'SAB', valueMode: 'score', calcFormula: 'floor((@valor-10)/2)' },
        { id: '13a_car', kind: 'number', key: 'car', label: 'CAR', valueMode: 'score', calcFormula: 'floor((@valor-10)/2)' },
        { id: '13a_clase', kind: 'text', textMode: 'select', key: 'clase', label: 'Clase', options: ['Paladín', 'Pícaro', 'Mago'] }
      ]
    }
  };
  const pal = {
    id: 'p1',
    stats: { nivel: 1, fue: 16, des: 10, con: 14, int: 10, sab: 12, car: 15 },
    texts: { clase: 'Paladín' }
  };
  assert.equal(Selector.resolveTokenBlockValue(state, pal, acBlk), 18);
  assert.equal(Selector.resolveTokenBlockValue(state, pal, dfBlk), 13);
  assert.equal(Selector.resolveTokenBlockValue(state, pal, dmBlk), 14);
  pal.stats.nivel = 2;
  assert.equal(Selector.resolveTokenBlockValue(state, pal, acBlk), 19);
  assert.equal(Selector.resolveTokenBlockValue(state, pal, dfBlk), 14);
  assert.equal(Selector.resolveTokenBlockValue(state, pal, dmBlk), 15);

  const { createInitialState } = await import('../js/core/model.js?v=20261227a1');
  const { Service } = await import('../js/core/service.js?v=20261227a1');
  const savedState = Service.state;
  const savedListeners = Service.listeners;
  try {
    Service.listeners = [];
    Service.state = createInitialState();
    Service.state.systemConfig.sheetBlocks = state.systemConfig.sheetBlocks;
    const rog = {
      name: 'Pícaro',
      stats: { nivel: 1, fue: 10, des: 17, con: 12, int: 12, sab: 10, car: 14 },
      texts: { clase: 'Pícaro' }
    };
    pal.stats.nivel = 1;
    assert.equal(Service.resolveFormulaExpression('1d20+escala(@clase, Pícaro:@des, *:@fue)+@nivel', rog), '1d20+3+1');
    assert.equal(Service.resolveFormulaExpression('1d20+escala(@clase, Pícaro:@des, *:@fue)+@nivel', pal), '1d20+3+1');
    assert.equal(Service.resolveFormulaExpression('1d20+mediana(@fue,@des,@con)', pal), '1d20+2');

    // Text with commas/parens does not break escala(@clase, ...)
    const weird = { id: 'w1', name: 'Weird', stats: { fue: 16, nivel: 1 }, texts: { clase: 'Mago (Fuego), élite' } };
    assert.equal(Selector.evaluateTokenFormula(state, weird, 'escala(@clase, Paladín:8, *:7)'), 7);
    assert.equal(Service.resolveFormulaExpression('1d20+escala(@clase, Pícaro:@des, *:@fue)+@nivel', weird), '1d20+3+1');

    // startItemSequence works without invUid (synthetic die-block sequence)
    Service.state.tokens = [{ ...pal, id: 'p1', name: 'Paladín' }];
    const started = Service.startItemSequence('p1', {
      name: 'Ataque CaC',
      kind: 'weapon',
      tags: ['melee'],
      steps: [{ type: 'targets', shape: 'targets', maxTargets: 1 }]
    });
    assert.equal(started, true);
    assert.equal(Service.state.activeSequence?.itemName, 'Ataque CaC');
    Service.clearActiveSequence();
  } finally {
    Service.state = savedState;
    Service.listeners = savedListeners;
  }
});

test('Selector.resolveResourceMax applies flat and @base formula passives to hp/maxHp and other resources', () => {
  const hpBlk = { id: 'e_hp', kind: 'resource', key: 'hp', label: 'PV', max: 40, maxMode: 'fixed' };
  const recBlk = { id: '13a_rec', kind: 'resource', key: 'recuperaciones', label: 'Rec.', max: 8, maxMode: 'fixed' };
  const state = { systemConfig: { sheetBlocks: [hpBlk, recBlk] } };

  const makeTok = (inventory) => ({ id: 't1', maxHp: 40, hp: 40, inventory });

  // 1. Flat maxHp + hp passives
  assert.equal(
    Selector.resolveResourceMax(state, makeTok([{ active: true, passives: [{ target: 'maxHp', value: 10 }, { target: 'hp', value: 5 }] }]), hpBlk),
    55
  );
  // 2. @base formula passives (Doble Fuerza, Triple Fuerza, +1 Nivel, -1 Nivel)
  assert.equal(
    Selector.resolveResourceMax(state, makeTok([{ active: true, passives: [{ target: 'maxHp', formula: '@base' }] }]), hpBlk),
    80
  );
  assert.equal(
    Selector.resolveResourceMax(state, makeTok([{ active: true, passives: [{ target: 'maxHp', formula: '@base*2' }] }]), hpBlk),
    120
  );
  assert.equal(
    Selector.resolveResourceMax(state, makeTok([{ active: true, passives: [{ target: 'maxHp', formula: 'round(@base/4)' }] }]), hpBlk),
    50
  );
  assert.equal(
    Selector.resolveResourceMax(state, makeTok([{ active: true, passives: [{ target: 'maxHp', formula: '0-round(@base/4)' }] }]), hpBlk),
    30
  );
  // 3. Non-HP resource
  assert.equal(
    Selector.resolveResourceMax(state, makeTok([{ active: true, passives: [{ target: 'recuperaciones', value: 1 }] }]), recBlk, { id: '13a_rec', cur: 8, max: 8 }),
    9
  );
  // 4. Inactive item does not apply
  assert.equal(
    Selector.resolveResourceMax(state, makeTok([{ active: false, passives: [{ target: 'maxHp', formula: '@base' }] }]), hpBlk),
    40
  );
});

test('applyTokenPassiveBonus does not double-count maxHp or pollute stats, and updateTokenHp respects per-token sheetType', async () => {
  const { createInitialState } = await import('../js/core/model.js?v=20261227a1');
  const { Service } = await import('../js/core/service.js?v=20261227a1');
  const savedState = Service.state;
  const savedListeners = Service.listeners;
  try {
    Service.listeners = [];
    Service.state = createInitialState();
    const hpBlk = { id: 'e_hp', kind: 'resource', key: 'hp', label: 'PV', max: 18, maxMode: 'fixed' };
    const recBlk = { id: '13a_rec', kind: 'resource', key: 'recuperaciones', label: 'Rec.', max: 8, maxMode: 'fixed' };
    Service.state.systemConfig.sheetBlocks = [
      { id: '13a_hp', kind: 'resource', key: 'hp', label: 'PV', maxMode: 'calc', maxFormula: '10' },
      recBlk
    ];
    Service.state.systemConfig.sheetTypes = [
      { id: 'default', label: 'PJ', sheetTabs: [], sheetBlocks: Service.state.systemConfig.sheetBlocks },
      { id: 'enemy', label: 'Enemigo', sheetTabs: [], sheetBlocks: [hpBlk, recBlk] }
    ];
    const enemy = {
      id: 'gob-1',
      name: 'Goblin',
      sheetTypeId: 'enemy',
      hp: 18,
      maxHp: 18,
      stats: {},
      inventory: []
    };
    Service.state.tokens = [enemy];

    // 1. Flat maxHp passive must not double-count even when tok.maxHp was mutated
    const ring = { name: 'Amuleto', active: true, passives: [{ target: 'maxHp', value: 10 }, { target: 'recuperaciones', value: 1 }] };
    enemy.inventory.push(ring);
    Service.applyTokenPassiveBonus(enemy, ring, 1);
    assert.equal(enemy.maxHp, 28);
    assert.equal(enemy.stats.recuperaciones, undefined);
    assert.equal(Selector.resolveResourceMax(Service.state, enemy, hpBlk), 28);

    // 2. Enemy Doble Fuerza + adjustTokenHp uses enemy's e_hp (36), not default's calc (10)
    enemy.hp = 18;
    enemy.maxHp = 18;
    enemy.inventory = [{ name: 'Doble Fuerza', active: true, passives: [{ target: 'maxHp', formula: '@base' }] }];
    Service.adjustTokenHp(enemy.id, 15);
    assert.equal(enemy.hp, 33);
  } finally {
    Service.state = savedState;
    Service.listeners = savedListeners;
  }
});





