import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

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
const { buildSequenceFlowSummary } = await import('../js/utils/sequenceSummaryModel.js?v=20261227a1');
const {
  collectRollAlerts,
  matchesAlertScope,
  normalizeTagKey,
  normalizeTagList,
  collectActiveRollTags,
  matchesAlertPassive,
  collectSystemTagSuggestions,
  removeTagFromCsv,
  formatAlertTriggerSummary,
  extractLegacyScopeTags,
  normalizeAlertTags,
  formatUnifiedAlertTriggerSummary,
  DEFAULT_STEP_TAGS,
  getSystemStepTags,
  formatStepTagLabel,
  collectSystemTagGroups
} = await import('../js/utils/rollAlertsModel.js?v=20261227a1');

test('normalizeItemSchema preserves numeric passives and normalizes alert passives', () => {
  const norm = Selector.normalizeItemSchema({
    name: 'Ataque Furtivo',
    passives: [
      { target: 'ac', value: 2 },
      { mode: 'alert', scope: 'dex', note: 'Con ventaja o aliado' },
      { mode: 'alert', scope: '', note: 'Siempre activo' },
      { mode: 'alert', scope: 'str', note: '   ' }
    ],
    steps: [
      { type: 'modify', effectMode: 'passive', passiveMode: 'alert', passiveScope: 'saves', passiveNote: 'Ventaja vs veneno' },
      { type: 'modify', effectMode: 'bonus', amountFormula: '2d6' }
    ]
  });

  assert.equal(norm.passives.length, 4);
  assert.deepEqual(norm.passives[0], { target: 'ac', value: 2 });
  assert.deepEqual(norm.passives[1], { mode: 'alert', scope: 'dex', note: 'Con ventaja o aliado' });
  assert.deepEqual(norm.passives[2], { mode: 'alert', scope: 'all', note: 'Siempre activo' });
  assert.deepEqual(norm.passives[3], { mode: 'alert', scope: 'saves', note: 'Ventaja vs veneno' });
  assert.equal(norm.steps.length, 1);
  assert.equal(norm.steps[0].effectMode, 'bonus');
});

test('Selector.getSystemStatuses and getStatusDef preserve optional note', () => {
  const state = createInitialState();
  state.systemConfig.statusesSchema = [
    { key: 'poisoned', label: 'Envenenado', color: '#22c55e', icon: 'skull', note: 'Desventaja en ataques' }
  ];
  const list = Selector.getSystemStatuses(state);
  assert.equal(list[0].note, 'Desventaja en ataques');
  assert.equal(Selector.getStatusDef(state, 'poisoned').note, 'Desventaja en ataques');
  assert.equal(Selector.getStatusDef(state, 'unknown_status').note, '');
});

test('buildSequenceFlowSummary formats alert passives cleanly without 0 CA', () => {
  const summary = buildSequenceFlowSummary([
    { type: 'modify', effectMode: 'passive', passiveMode: 'alert', passiveScope: 'dex', passiveNote: 'Con ventaja o aliado' },
    { type: 'modify', effectMode: 'bonus', amountFormula: '2d6' }
  ]);
  assert.deepEqual(summary.passives, ['Aviso: Con ventaja o aliado']);
  assert.doesNotMatch(summary.passives[0], /\bCA\b/);
});

test('applyTokenPassiveBonus skips alert passives without mutating token stats', () => {
  const prevState = Service.state;
  try {
    Service.state = createInitialState();
    const tok = { id: 't1', name: 'Pícaro', ac: 14, hp: 12, maxHp: 12, stats: { dex: 3 } };
    const item = {
      name: 'Ataque Furtivo',
      passives: [
        { mode: 'alert', scope: 'dex', note: 'Si hay ventaja' },
        { target: 'ac', value: 1 }
      ]
    };
    Service.applyTokenPassiveBonus(tok, item, 1);
    assert.equal(tok.ac, 15);
    assert.equal(tok.stats.dex, 3);
    Service.applyTokenPassiveBonus(tok, item, -1);
    assert.equal(tok.ac, 14);
  } finally {
    Service.state = prevState;
  }
});

test('matchesAlertScope and collectRollAlerts match scopes, exclude inactive/self, and attach compose', () => {
  assert.equal(matchesAlertScope('all', { source: 'sheet' }), true);
  assert.equal(matchesAlertScope('init', { source: 'initiative', label: 'Iniciativa' }), true);
  assert.equal(matchesAlertScope('init', { source: 'sheet', label: 'Fuerza' }), false);
  assert.equal(matchesAlertScope('saves', { source: 'request', label: 'Salvación' }), true);
  assert.equal(matchesAlertScope('saves', { source: 'sheet', isSave: true, label: 'Salv. DES' }), true);
  assert.equal(matchesAlertScope('des', { source: 'item', formula: '1d4+@des', label: 'Daga' }), true);
  assert.equal(matchesAlertScope('des', { source: 'item', formula: '1d4+@des2', label: 'Daga' }), false);
  assert.equal(matchesAlertScope('dex', { source: 'sheet', statKey: 'dex', label: 'Destreza' }), true);

  const tok = {
    id: 'tok-rogue',
    name: 'Lira',
    conditions: ['poisoned'],
    stats: { des: 4 },
    inventory: [
      {
        uid: 'inv-sneak',
        name: 'Ataque Furtivo',
        active: true,
        color: '#f59e0b',
        passives: [{ mode: 'alert', scope: 'des', note: 'Con ventaja o aliado adyacente' }],
        steps: [{ type: 'modify', effectMode: 'bonus', amountFormula: '2d6' }]
      },
      {
        uid: 'inv-inactive',
        name: 'Capa Oculta',
        active: false,
        passives: [{ mode: 'alert', scope: 'all', note: 'No debe salir' }]
      },
      {
        uid: 'inv-dagger',
        name: 'Daga',
        active: true,
        passives: [{ mode: 'alert', scope: 'all', note: 'No debe salir en su propia tirada' }]
      },
      {
        uid: 'inv-empty-uses',
        name: 'Golpe Limitado',
        active: true,
        usageMode: 'charges',
        uses: 0,
        maxUses: 1,
        passives: [{ mode: 'alert', scope: 'all', note: 'Sin usos' }],
        steps: [{ type: 'modify', effectMode: 'bonus', amountFormula: '1d8' }]
      }
    ]
  };

  const alerts = collectRollAlerts(
    {
      tok,
      statusDefs: [{ key: 'poisoned', label: 'Envenenado', color: '#22c55e', icon: 'skull', note: 'Desventaja en ataques' }],
      normalizeItem: (it) => Selector.normalizeItemSchema(it)
    },
    { source: 'item', formula: '1d4+@des', label: 'Lira · Daga', activeInvUid: 'inv-dagger' }
  );

  assert.equal(alerts.length, 3);
  assert.equal(alerts[0].kind, 'status');
  assert.equal(alerts[0].label, 'Envenenado');
  assert.equal(alerts[0].note, 'Desventaja en ataques');

  const sneak = alerts.find((a) => a.invUid === 'inv-sneak');
  assert.ok(sneak);
  assert.equal(sneak.kind, 'passive');
  assert.equal(sneak.sourceName, 'Ataque Furtivo');
  assert.ok(sneak.compose);
  assert.equal(sneak.compose.formula, '2d6');
  assert.equal(sneak.compose.preview, '+2d6');

  const noUses = alerts.find((a) => a.invUid === 'inv-empty-uses');
  assert.ok(noUses);
  assert.equal(noUses.compose, null);
  assert.equal(alerts.some((a) => a.invUid === 'inv-inactive' || a.invUid === 'inv-dagger'), false);
});

test('Service.armFormulaToHand attaches alerts and applyRollAlertCompose adds bonus once with deferConsume', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  try {
    Service.state = createInitialState();
    Service.notify = () => {};
    const tok = {
      id: 'tok-1',
      name: 'Lira',
      hp: 16,
      maxHp: 16,
      ac: 14,
      conditions: ['marked'],
      stats: { des: 4 },
      inventory: [
        {
          uid: 'inv-sneak',
          name: 'Ataque Furtivo',
          active: true,
          usageMode: 'charges',
          uses: 2,
          maxUses: 2,
          color: '#f59e0b',
          passives: [{ mode: 'alert', scope: 'des', note: 'Con ventaja o aliado' }],
          steps: [{ type: 'modify', effectMode: 'bonus', amountFormula: '2d6' }]
        }
      ]
    };
    Service.state.tokens = [tok];

    const armedRes = Service.armFormulaToHand('1d4+@des', tok, {
      source: 'item',
      label: 'Lira · Daga',
      rawFormula: '1d4+@des'
    });
    assert.equal(armedRes.armed, true);
    assert.equal(Service.state.dice.armedRoll.tokenId, 'tok-1');
    assert.equal(Service.state.dice.armedRoll.alerts.length, 2);
    assert.deepEqual(Service.state.dice.hand, [4]);

    const appliedFirst = Service.applyRollAlertCompose('tok-1', 'inv-sneak');
    assert.equal(appliedFirst, true);
    assert.deepEqual(Service.state.dice.hand, [4, 6, 6]);
    assert.equal(Service.state.dice.armedRoll.combinedItems.length, 1);
    assert.equal(Service.state.dice.armedRoll.combinedItems[0].deferConsume, true);

    const appliedSecond = Service.applyRollAlertCompose('tok-1', 'inv-sneak');
    assert.equal(appliedSecond, false);
    assert.deepEqual(Service.state.dice.hand, [4, 6, 6]);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
  }
});

test('Slice 2 RED: addSystemStatusDef and updateSystemStatusDef persist note, and UIs wire alert authoring', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const created = Service.addSystemStatusDef({
      label: 'Frenesí',
      color: '#ef4444',
      icon: 'flame',
      note: '+2 daño cuerpo a cuerpo'
    });
    assert.ok(created);
    assert.equal(created.note, '+2 daño cuerpo a cuerpo');
    assert.equal(Selector.getStatusDef(Service.state, created.key).note, '+2 daño cuerpo a cuerpo');

    Service.updateSystemStatusDef(created.key, { note: 'Ventaja en FUE' });
    assert.equal(Selector.getStatusDef(Service.state, created.key).note, 'Ventaja en FUE');
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }

  const root = path.resolve(import.meta.dirname, '..');
  const creatorSrc = fs.readFileSync(path.join(root, 'js/ui/itemCreatorView.js'), 'utf8');
  const sysOptsSrc = fs.readFileSync(path.join(root, 'js/ui/systemOptionsView.js'), 'utf8');

  assert.match(creatorSrc, /data-b-pmode/);
  assert.match(creatorSrc, /data-b-ptags/);
  assert.match(creatorSrc, /data-b-pnote/);
  assert.match(creatorSrc, /passiveMode\s*===\s*'alert'/);
  assert.match(sysOptsSrc, /data-sys-status-note/);
  assert.match(sysOptsSrc, /#inpSysStatusNote/);
});

test('Revision fixes RED: startItemSequence excludes self invUid, revalidates uses, normalizes default status note, and supports direct bonusFormula', () => {
  const defaultStatuses = Selector.getSystemStatuses(createInitialState());
  assert.ok(defaultStatuses.length > 0);
  assert.equal(defaultStatuses.every((s) => s.note === ''), true);

  const norm = Selector.normalizeItemSchema({
    name: 'Ataque Furtivo',
    passives: [{ mode: 'alert', scope: 'kind:weapon', note: 'Con ventaja o aliado', bonusFormula: '2d6' }]
  });
  assert.deepEqual(norm.passives[0], {
    mode: 'alert',
    scope: 'kind:weapon',
    note: 'Con ventaja o aliado',
    bonusFormula: '2d6'
  });

  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecord = Service.recordEvent;
  try {
    Service.state = createInitialState();
    Service.notify = () => {};
    Service.recordEvent = () => {};

    const tok = {
      id: 'tok-seq',
      name: 'Lira',
      hp: 16,
      maxHp: 16,
      ac: 14,
      stats: { des: 4 },
      inventory: [
        {
          uid: 'inv-dagger',
          name: 'Daga Venenosa',
          kind: 'weapon',
          active: true,
          passives: [{ mode: 'alert', scope: 'all', note: 'No debe auto-avisarse' }],
          steps: [{ type: 'roll', label: 'Ataque', formula: '1d4+@des' }]
        },
        {
          uid: 'inv-sneak',
          name: 'Ataque Furtivo',
          kind: 'ability',
          active: true,
          usageMode: 'charges',
          uses: 1,
          maxUses: 1,
          passives: [{ mode: 'alert', scope: 'kind:weapon', note: 'Con ventaja o aliado', bonusFormula: '2d6' }]
        }
      ]
    };
    Service.state.tokens = [tok];

    const started = Service.startItemSequence('tok-seq', tok.inventory[0]);
    assert.equal(started, true);
    assert.equal(Service.state.activeSequence.invUid, 'inv-dagger');
    const alerts = Service.state.dice.armedRoll.alerts;
    assert.equal(alerts.some((a) => a.invUid === 'inv-dagger'), false);
    const sneakAlert = alerts.find((a) => a.invUid === 'inv-sneak');
    assert.ok(sneakAlert?.compose);
    assert.equal(sneakAlert.compose.formula, '2d6');

    // Simulate losing last charge before clicking compose button
    tok.inventory[1].uses = 0;
    assert.equal(Service.applyRollAlertCompose('tok-seq', 'inv-sneak'), false);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecord;
  }

  const root = path.resolve(import.meta.dirname, '..');
  const creatorSrc = fs.readFileSync(path.join(root, 'js/ui/itemCreatorView.js'), 'utf8');
  assert.match(creatorSrc, /data-b-pbonus/);
  assert.ok(creatorSrc.split('\n').length <= 660);
});

test('Service.saveCustomItem and updateTokenInventoryItem persist alert passives and derive clean badge', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevRecord = Service.recordEvent;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.recordEvent = () => {};

    const saved = Service.saveCustomItem({
      name: 'Ataque Furtivo',
      kind: 'ability',
      passives: [{ mode: 'alert', scope: 'kind:weapon', note: 'Con ventaja o aliado', bonusFormula: '2d6' }]
    });
    assert.ok(saved);
    assert.equal(saved.passives.length, 1);
    assert.deepEqual(saved.passives[0], {
      mode: 'alert',
      scope: 'kind:weapon',
      note: 'Con ventaja o aliado',
      bonusFormula: '2d6'
    });
    assert.equal(saved.badge, 'Aviso +2d6');

    const tok = { id: 'tok-save', name: 'Lira', hp: 16, maxHp: 16, ac: 14, stats: { des: 4 }, inventory: [] };
    Service.state.tokens = [tok];
    const eq = Service.equipItemToToken(tok.id, saved);
    assert.ok(eq);
    const invUid = tok.inventory[0]?.uid;
    assert.ok(invUid);

    const updated = Service.updateTokenInventoryItem(tok.id, invUid, {
      passives: [{ mode: 'alert', scope: 'all', note: 'Actualizado', bonusFormula: '3d6' }]
    });
    assert.ok(updated);
    assert.equal(updated.passives.length, 1);
    assert.deepEqual(updated.passives[0], {
      mode: 'alert',
      scope: 'all',
      note: 'Actualizado',
      bonusFormula: '3d6'
    });
    assert.equal(updated.badge, 'Aviso +3d6');
    assert.equal(tok.ac, 14);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.recordEvent = prevRecord;
  }
});

test('Polish RED: applyRollAlertCompose selects exact alertIdx and compendiumView syncs kind options and container tab', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  try {
    Service.state = createInitialState();
    Service.notify = () => {};
    const tok = {
      id: 'tok-multi',
      name: 'Lira',
      hp: 16,
      maxHp: 16,
      ac: 14,
      stats: { des: 4 },
      inventory: [
        {
          uid: 'inv-dual',
          name: 'Estilo Dual',
          kind: 'ability',
          active: true,
          passives: [
            { mode: 'alert', scope: 'kind:weapon', note: 'Golpe ligero', bonusFormula: '1d6' },
            { mode: 'alert', scope: 'kind:weapon', note: 'Golpe preciso', bonusFormula: '2d6' }
          ]
        }
      ]
    };
    Service.state.tokens = [tok];
    Service.armFormulaToHand('1d4+@des', tok, { source: 'item', itemKind: 'weapon', label: 'Daga' });
    assert.equal(Service.state.dice.armedRoll.alerts.length, 2);

    const ok = Service.applyRollAlertCompose('tok-multi', 'inv-dual', 1);
    assert.equal(ok, true);
    assert.deepEqual(Service.state.dice.hand, [4, 6, 6]);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
  }

  const root = path.resolve(import.meta.dirname, '..');
  const compSrc = fs.readFileSync(path.join(root, 'js/ui/compendiumView.js'), 'utf8');
  const seqSrc = fs.readFileSync(path.join(root, 'js/ui/sequenceView.js'), 'utf8');
  assert.match(compSrc, /_syncCustomItemKindOptions/);
  assert.match(compSrc, /destObj\?\.mode === 'container'/);
  assert.match(seqSrc, /data-roll-alert-idx/);
});

test('Slice 2 RED: removeRollAlertCompose and toggleRollAlertCompose reverse bonus dice/modifier without consuming uses', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  Service.notify = () => {};
  try {
    Service.state = createInitialState();
    const tok = {
      id: 'tok-rev',
      name: 'Rogue',
      stats: { des: 3 },
      inventory: [
        {
          uid: 'inv-sneak-rev',
          name: 'Ataque Furtivo',
          active: true,
          usageMode: 'charges',
          uses: 2,
          maxUses: 2,
          passives: [
            { mode: 'alert', scope: 'all', note: 'Con ventaja', bonusFormula: '2d6+1' }
          ]
        }
      ]
    };
    Service.state.tokens = [tok];
    Service.armFormulaToHand('1d20+3', tok, { source: 'stat', statKey: 'des', label: 'Destreza' });
    assert.deepEqual(Service.state.dice.hand, [20]);
    assert.equal(Service.state.dice.modifier, 3);

    const t1 = Service.toggleRollAlertCompose('tok-rev', 'inv-sneak-rev', 0);
    assert.deepEqual(t1, { applied: true, removed: false });
    assert.deepEqual(Service.state.dice.hand, [20, 6, 6]);
    assert.equal(Service.state.dice.modifier, 4);
    assert.equal(Service.state.dice.armedRoll.combinedItems.length, 1);
    assert.deepEqual(Service.state.dice.armedRoll.combinedItems[0].addedDice, [6, 6]);
    assert.equal(Service.state.dice.armedRoll.combinedItems[0].addedModifier, 1);
    assert.equal(tok.inventory[0].uses, 2);

    const t2 = Service.toggleRollAlertCompose('tok-rev', 'inv-sneak-rev', 0);
    assert.deepEqual(t2, { applied: false, removed: true });
    assert.deepEqual(Service.state.dice.hand, [20]);
    assert.equal(Service.state.dice.modifier, 3);
    assert.equal(Service.state.dice.armedRoll.combinedItems.length, 0);
    assert.equal(tok.inventory[0].uses, 2);

    const t3 = Service.toggleRollAlertCompose('tok-rev', 'inv-sneak-rev', 0);
    assert.deepEqual(t3, { applied: true, removed: false });
    assert.deepEqual(Service.state.dice.hand, [20, 6, 6]);
    assert.equal(Service.state.dice.modifier, 4);

    assert.equal(Service.removeRollAlertCompose('tok-rev', 'inv-missing'), false);
    assert.deepEqual(Service.state.dice.hand, [20, 6, 6]);
    assert.equal(Service.state.dice.modifier, 4);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
  }
});

test('Tags Engine RED: normalizeTagKey, collectActiveRollTags, matchesAlertPassive, and schema tags preservation', () => {
  assert.equal(normalizeTagKey(' #Daño '), 'damage');
  assert.equal(normalizeTagKey('Ataque'), 'attack');
  assert.equal(normalizeTagKey('Cuerpo a cuerpo'), 'cuerpo-a-cuerpo');
  assert.deepEqual(normalizeTagList('melee, #Fuego, melee, '), ['melee', 'fuego']);

  const tags = collectActiveRollTags({
    stepPhase: 'damage',
    itemKind: 'weapon',
    formula: '1d8+@fue',
    itemTags: ['Melee', '#Fuego'],
    stepTags: ['cortante']
  });
  assert.ok(tags.has('damage'));
  assert.ok(tags.has('weapon'));
  assert.ok(tags.has('kind:weapon'));
  assert.ok(tags.has('fue'));
  assert.ok(tags.has('melee'));
  assert.ok(tags.has('fuego'));
  assert.ok(tags.has('cortante'));

  assert.equal(matchesAlertScope('phase:damage', { stepPhase: 'damage' }), true);
  assert.equal(matchesAlertScope('phase:damage', { stepPhase: 'attack' }), false);
  assert.equal(matchesAlertScope('phase:attack', { stepPhase: 'attack' }), true);
  assert.equal(matchesAlertScope('tag:fuego', { stepTags: ['Fuego'] }), true);

  const sneakPassive = { mode: 'alert', scope: 'phase:damage', requireTags: ['melee', 'weapon'], note: 'Furtivo' };
  assert.equal(matchesAlertPassive(sneakPassive, { stepPhase: 'attack', itemKind: 'weapon', itemTags: ['melee'] }), false);
  assert.equal(matchesAlertPassive(sneakPassive, { stepPhase: 'damage', itemKind: 'weapon', itemTags: ['melee'] }), true);
  assert.equal(matchesAlertPassive(sneakPassive, { stepPhase: 'damage', itemKind: 'spell', itemTags: ['melee'] }), false);

  const norm = Selector.normalizeItemSchema({
    name: 'Espada',
    tags: ['#Melee', 'Fuego'],
    passives: [{ mode: 'alert', scope: 'phase:damage', requireTags: ['melee'], note: 'Extra' }],
    steps: [{ type: 'roll', label: 'Impacto', formula: '1d20', tags: ['Ataque'] }]
  });
  assert.deepEqual(norm.tags, ['melee', 'fuego']);
  assert.deepEqual(norm.passives[0].requireTags, ['melee']);
  assert.deepEqual(norm.steps[0].tags, ['attack']);
});

test('Tags Engine RED: 2-step Weapon sequence isolates phase:damage + requireTags alerts from Attack step', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  Service.notify = () => {};
  try {
    Service.state = createInitialState();
    const tok = {
      id: 'tok-tags-seq',
      name: 'Lyra',
      hp: 20,
      maxHp: 20,
      stats: { fue: 3 },
      inventory: [
        {
          uid: 'inv-sword',
          name: 'Espada Corta',
          kind: 'weapon',
          tags: ['melee'],
          active: true,
          steps: [
            { type: 'roll', label: 'Impactar', formula: '1d20+@fue', isDamage: false, allowHpAction: false },
            { type: 'roll', label: 'Daño', formula: '1d6+@fue', isDamage: true, allowHpAction: true }
          ]
        },
        {
          uid: 'inv-sneak-tag',
          name: 'Ataque Furtivo',
          kind: 'ability',
          active: true,
          passives: [
            { mode: 'alert', scope: 'phase:damage', requireTags: ['melee'], note: 'Con ventaja', bonusFormula: '2d6' }
          ]
        }
      ]
    };
    Service.state.tokens = [tok];

    Service.startItemSequence('tok-tags-seq', tok.inventory[0], { invUid: 'inv-sword' });
    const step0Alerts = Service.state.dice.armedRoll?.alerts || [];
    assert.equal(step0Alerts.some((a) => a.sourceName === 'Ataque Furtivo'), false);

    // Advance to Step 1 (Damage)
    Service.executeSequenceStep(1);
    const step1Alerts = Service.state.dice.armedRoll?.alerts || [];
    assert.equal(step1Alerts.some((a) => a.sourceName === 'Ataque Furtivo'), true);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
  }
});

test('Slice 2 Tags UI RED: saveCustomItem, updateTokenInventoryItem, and buildSequenceFlowSummary preserve tags and requireTags', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  Service.notify = () => {};
  try {
    Service.state = createInitialState();
    const saved = Service.saveCustomItem({
      name: 'Hoja Ígnea',
      kind: 'weapon',
      tags: ['Melee', '#Fuego'],
      passives: [{ mode: 'alert', scope: 'phase:damage', requireTags: ['melee'], note: 'Arde', bonusFormula: '1d4' }],
      steps: [{ type: 'roll', label: 'Daño', formula: '1d8', tags: ['Cortante'] }]
    });
    assert.deepEqual(saved.tags, ['melee', 'fuego']);
    assert.deepEqual(saved.passives[0].requireTags, ['melee']);
    assert.deepEqual(saved.steps[0].tags, ['cortante']);

    const tok = { id: 'tok-upd', name: 'Hero', inventory: [{ uid: 'inv-1', name: 'Hoja', kind: 'weapon', active: true }] };
    Service.state.tokens = [tok];
    const equipped = Service.equipItemToToken('tok-upd', saved);
    assert.deepEqual(equipped.item.tags, ['melee', 'fuego']);

    Service.updateTokenInventoryItem('tok-upd', 'inv-1', {
      name: 'Hoja +1',
      kind: 'weapon',
      tags: ['Sutil'],
      passives: [{ mode: 'alert', scope: 'phase:damage', requireTags: ['sutil'], note: 'Furtivo' }]
    });
    assert.deepEqual(tok.inventory[0].tags, ['sutil']);
    assert.deepEqual(tok.inventory[0].passives[0].requireTags, ['sutil']);

    const summary = buildSequenceFlowSummary([
      { type: 'modify', effectMode: 'passive', passiveMode: 'alert', passiveScope: 'phase:damage', passiveRequireTags: ['melee'], passiveNote: 'Arde', passiveBonusFormula: '1d4' }
    ]);
    assert.ok(summary.passives[0].includes('#melee'));
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
  }
});

test('Save-request tags RED: buildWireRollRequest and respondToRollRequest propagate requestTags to defender alerts', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  Service.notify = () => {};
  try {
    Service.state = createInitialState();
    const wire = Selector.buildWireRollRequest({
      id: 'req-w',
      label: 'Salvación',
      statKey: 'con',
      formula: '1d20',
      dc: 14,
      requestTags: ['veneno']
    });
    assert.deepEqual(wire.requestTags, ['veneno']);

    const caster = { id: 'tok-c', name: 'Mago', stats: { int: 4 }, inventory: [] };
    const defender = {
      id: 'tok-d',
      name: 'Enano',
      stats: { con: 3 },
      inventory: [
        {
          uid: 'inv-res-veneno',
          name: 'Resistencia Enana',
          kind: 'ability',
          active: true,
          passives: [
            { mode: 'alert', scope: 'saves', requireTags: ['veneno'], note: 'Ventaja vs veneno', bonusFormula: '+2' },
            { mode: 'alert', scope: 'saves', requireTags: ['fuego'], note: 'Ventaja vs fuego' }
          ]
        }
      ]
    };
    Service.state.tokens = [caster, defender];

    Service.sendRollRequest({
      label: 'Nube Tóxica',
      statKey: 'con',
      formula: '1d20+@con',
      dc: 14,
      targetTokenIds: ['tok-d'],
      requestTags: ['Veneno']
    });
    const reqId = Service.state.activeRollRequest?.requestId;
    assert.ok(reqId);
    assert.deepEqual(Service.state.activeRollRequest.requestTags, ['veneno']);

    const wireReq = Selector.buildWireRollRequest(Service.state.activeRollRequest);
    Service.receiveRollRequest({ ...wireReq, senderId: 'gm-other' });
    Service.respondToRollRequest(reqId, 'tok-d');
    const alerts = Service.state.dice.armedRoll?.alerts || [];
    assert.equal(alerts.some((a) => a.sourceName === 'Resistencia Enana' && a.note === 'Ventaja vs veneno'), true);
    assert.equal(alerts.some((a) => a.note === 'Ventaja vs fuego'), false);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
  }
});

test('Slice 1 RED: removeTagFromCsv, customItems tag suggestions, phase:heal/kind matching, and formatAlertTriggerSummary', () => {
  assert.equal(removeTagFromCsv('fuego, melee, sutil', 'Melee'), 'fuego, sutil');
  assert.equal(removeTagFromCsv('fuego, sutil', 'inexistente'), 'fuego, sutil');

  const suggestions = collectSystemTagSuggestions({
    systemConfig: { tagsSchema: ['fuego'] },
    customItems: [
      {
        name: 'Espada',
        tags: ['Sutil'],
        steps: [{ type: 'roll', tags: ['cortante'] }],
        passives: [{ mode: 'alert', requireTags: ['arcano'] }]
      }
    ],
    compendium: { items: [] },
    tokens: []
  });
  assert.deepEqual(suggestions, ['arcano', 'cortante', 'fuego', 'sutil']);

  assert.equal(matchesAlertScope('phase:heal', { stepPhase: 'heal' }), true);
  assert.equal(
    matchesAlertPassive(
      { mode: 'alert', scope: 'phase:attack', requireTags: ['kind:weapon', 'sutil'] },
      { stepPhase: 'attack', itemKind: 'weapon', itemTags: ['sutil'] }
    ),
    true
  );
  assert.equal(
    matchesAlertPassive(
      { mode: 'alert', scope: 'phase:attack', requireTags: ['kind:weapon', 'sutil'] },
      { stepPhase: 'attack', itemKind: 'spell', itemTags: ['sutil'] }
    ),
    false
  );

  const sAll = formatAlertTriggerSummary('all', []);
  assert.match(sAll, /todas las tiradas/i);

  const sAtk = formatAlertTriggerSummary('phase:attack', ['kind:weapon', 'sutil'], {
    itemTypes: [{ key: 'weapon', label: 'Arma' }]
  });
  assert.match(sAtk, /Ataque/);
  assert.match(sAtk, /Arma/);
  assert.match(sAtk, /#sutil/);

  const sHeal = formatAlertTriggerSummary('phase:heal', ['magico']);
  assert.match(sHeal, /Curación/);
  assert.match(sHeal, /#magico/);

  const sSave = formatAlertTriggerSummary('saves', ['veneno']);
  assert.match(sSave, /Salvaciones/);
  assert.match(sSave, /#veneno/);
});

test('Unified alert tags: extractLegacyScopeTags, normalizeAlertTags, tag-only matching, and summary', () => {
  assert.deepEqual(extractLegacyScopeTags('all'), []);
  assert.deepEqual(extractLegacyScopeTags('phase:damage'), ['damage']);
  assert.deepEqual(extractLegacyScopeTags('kind:weapon'), ['weapon']);
  assert.deepEqual(extractLegacyScopeTags('saves'), ['saves']);
  assert.deepEqual(extractLegacyScopeTags('des'), ['des']);

  assert.deepEqual(
    normalizeAlertTags({ mode: 'alert', scope: 'phase:attack', requireTags: ['kind:weapon', 'sutil'], tags: ['sutil', 'melee'] }),
    ['attack', 'kind:weapon', 'sutil', 'melee']
  );

  assert.equal(
    matchesAlertPassive(
      { mode: 'alert', tags: ['weapon', 'damage'], note: 'Bono +1d6' },
      { itemKind: 'weapon', stepPhase: 'damage' }
    ),
    true
  );
  assert.equal(
    matchesAlertPassive(
      { mode: 'alert', tags: ['weapon', 'damage'], note: 'Bono +1d6' },
      { itemKind: 'spell', stepPhase: 'damage' }
    ),
    false
  );
  assert.equal(
    matchesAlertPassive({ mode: 'alert', tags: [], note: 'Siempre' }, { itemKind: 'spell' }),
    true
  );

  assert.equal(formatUnifiedAlertTriggerSummary([]), 'Salta en todas las tiradas');
  assert.equal(
    formatUnifiedAlertTriggerSummary(['weapon', 'damage', 'fuego'], { itemTypes: [{ key: 'weapon', label: 'Arma' }] }),
    'Salta en Arma · Daño · #fuego'
  );

  const variantTags = collectSystemTagSuggestions({
    customItems: [
      {
        name: 'Poder',
        variants: [{ id: 'v1', label: 'Base', steps: [{ type: 'roll', tags: ['arcano'] }] }],
        passives: [{ mode: 'alert', tags: ['radiante'], note: 'Aviso' }]
      }
    ]
  });
  assert.deepEqual(variantTags, ['arcano', 'radiante']);
});

test('Regression: sanitizeItemPassives preserves unified alert tags on saveCustomItem and updateTokenInventoryItem', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  Service.notify = () => {};
  Service.syncWorldToPeers = () => {};
  try {
    Service.state = createInitialState();
    const saved = Service.saveCustomItem({
      name: 'Golpe Preciso',
      kind: 'ability',
      passives: [{ mode: 'alert', scope: 'all', tags: ['weapon', 'damage'], note: 'Solo armas en daño', bonusFormula: '+1d6' }]
    });
    assert.deepEqual(saved.passives[0].tags, ['weapon', 'damage']);

    const tok = { id: 't-tag', name: 'Guerrero', hp: 20, maxHp: 20, stats: {}, inventory: [] };
    Service.state.tokens = [tok];
    const { item: inv } = Service.equipItemToToken(tok.id, saved);
    Service.updateTokenInventoryItem(tok.id, inv.uid, {
      name: 'Golpe Preciso',
      passives: [{ mode: 'alert', scope: 'all', tags: ['spell', 'heal'], note: 'Solo curación mágica' }]
    });
    assert.deepEqual(inv.passives[0].tags, ['spell', 'heal']);
    assert.equal(matchesAlertPassive(inv.passives[0], { itemKind: 'spell', stepPhase: 'heal' }), true);
    assert.equal(matchesAlertPassive(inv.passives[0], { itemKind: 'weapon', stepPhase: 'damage' }), false);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }

  const root = path.resolve(import.meta.dirname, '..');
  const sysOptsSrc = fs.readFileSync(path.join(root, 'js/ui/systemOptionsView.js'), 'utf8');
  const stepEdSrc = fs.readFileSync(path.join(root, 'js/ui/blockSequenceEditorView.js'), 'utf8');
  const formulaSrc = fs.readFileSync(path.join(root, 'js/ui/formulaHelperView.js'), 'utf8');
  const creatorSrc = fs.readFileSync(path.join(root, 'js/ui/itemCreatorView.js'), 'utf8');

  assert.match(sysOptsSrc, /sysStepTagsSchemaBox/);
  assert.match(sysOptsSrc, /setSystemStepTagsSchema/);
  assert.match(stepEdSrc, /getSystemStepTags/);
  assert.match(formulaSrc, /suggestionGroups/);
  assert.match(creatorSrc, /collectSystemTagGroups/);
});

test('Group A cleanup: system-aware stepPhase fallback, dynamic badges, and default roll formula', async () => {
  const { createSequenceStepBlock } = await import('../js/ui/blockSequenceEditorView.js?v=20261227a1');
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  Service.notify = () => {};
  Service.syncWorldToPeers = () => {};
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.state.systemConfig.rollFormula = '2d6+@stat';
    Service.state.systemConfig.stepTagsSchema = ['accion', 'cordura'];
    Service.state.systemConfig.itemTypesSchema = [{ key: 'implant', label: 'Implante', icon: 'sparkle' }];
    Service.state.systemConfig.sheetBlocks = [
      { id: 'b_vol', kind: 'number', key: 'vol', alias: 'vol', label: 'Voluntad', defaultValue: 2 }
    ];

    // 1. No phantom D&D phase tags when stepTagsSchema is custom
    const tok = {
      id: 'tok-sys',
      name: 'Agente',
      hp: 10,
      maxHp: 10,
      stats: { vol: 2 },
      inventory: [
        {
          uid: 'inv-atk',
          name: 'Tiro',
          kind: 'implant',
          active: true,
          steps: [{ type: 'roll', label: 'Accion', formula: '2d6+@vol', isDamage: true }]
        },
        {
          uid: 'inv-alert-dnd',
          name: 'Solo daño D&D',
          kind: 'implant',
          active: true,
          passives: [{ mode: 'alert', tags: ['damage'], note: 'No debe saltar en CoC/PbtA' }]
        }
      ]
    };
    Service.state.tokens = [tok];
    Service.startItemSequence(tok.id, tok.inventory[0], { invUid: 'inv-atk' });
    assert.equal(Service.state.dice.armedRoll?.alerts?.some((a) => a.invUid === 'inv-alert-dnd'), false);

    // 2. Dynamic itemType and stat label in badges
    const itemTypeBadge = Service.saveCustomItem({ name: 'Córtex', kind: 'implant' });
    assert.equal(itemTypeBadge.badge, 'Implante');
    const statBadge = Service.saveCustomItem({
      name: 'Foco',
      kind: 'implant',
      passives: [{ target: 'vol', value: 2 }]
    });
    assert.equal(statBadge.badge, '+2 Voluntad');

    // 3. createSequenceStepBlock uses systemConfig.rollFormula and stepTagsSchema
    const blk = createSequenceStepBlock('roll', [], Service.state);
    assert.equal(blk.label, 'Accion');
    assert.equal(blk.formula, '2d6+@vol');

    // 4. Regression: property tag ('fuego') on damage step still preserves inferred 'damage' phase in default system
    Service.state = createInitialState();
    Service.state.tokens = [
      {
        id: 'tok-fire',
        name: 'Piro',
        hp: 10,
        maxHp: 10,
        stats: {},
        inventory: [
          {
            uid: 'inv-orb',
            name: 'Orbe',
            kind: 'spell',
            active: true,
            steps: [{ type: 'roll', label: 'Daño', formula: '2d6', isDamage: true, tags: ['fuego'] }]
          },
          {
            uid: 'inv-fire-mastery',
            name: 'Maestría Ígnea',
            kind: 'ability',
            active: true,
            passives: [{ mode: 'alert', tags: ['damage', 'fuego'], note: '+1d4 por maestría' }]
          }
        ]
      }
    ];
    Service.startItemSequence('tok-fire', Service.state.tokens[0].inventory[0], { invUid: 'inv-orb' });
    assert.equal(Service.state.dice.armedRoll?.alerts?.some((a) => a.invUid === 'inv-fire-mastery'), true);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('3-level system tag taxonomy: stepTagsSchema, Service.setSystemStepTagsSchema, and collectSystemTagGroups', () => {
  assert.deepEqual(getSystemStepTags({}), DEFAULT_STEP_TAGS);
  assert.deepEqual(
    getSystemStepTags({ systemConfig: { stepTagsSchema: ['Acción', 'Resistencia', 'Cordura'] } }),
    ['accion', 'resistencia', 'cordura']
  );

  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  Service.notify = () => {};
  Service.syncWorldToPeers = () => {};
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    const savedSteps = Service.setSystemStepTagsSchema('Acción, Cordura');
    assert.deepEqual(savedSteps, ['accion', 'cordura']);
    assert.deepEqual(Service.state.systemConfig.stepTagsSchema, ['accion', 'cordura']);

    Service.setSystemTagsSchema('Fuego, Sutil, cordura');
    const groups = collectSystemTagGroups(Service.state, {
      itemTypes: [{ key: 'weapon', label: 'Arma' }, { key: 'spell', label: 'Conjuro' }]
    });
    assert.deepEqual(groups.itemTypes, [
      { tag: 'weapon', label: 'Arma' },
      { tag: 'spell', label: 'Conjuro' }
    ]);
    assert.deepEqual(groups.stepTags, [
      { tag: 'accion', label: 'Accion' },
      { tag: 'cordura', label: 'Cordura' }
    ]);
    assert.deepEqual(groups.itemTags, [
      { tag: 'fuego', label: '#fuego' },
      { tag: 'sutil', label: '#sutil' }
    ]);

    assert.equal(
      matchesAlertPassive(
        { mode: 'alert', tags: ['cordura'], note: 'Test' },
        { stepTags: ['Cordura'] }
      ),
      true
    );
    assert.equal(
      formatUnifiedAlertTriggerSummary(['spell', 'cordura', 'fuego'], {
        itemTypes: [{ key: 'spell', label: 'Conjuro' }],
        stepTags: Service.state.systemConfig.stepTagsSchema
      }),
      'Salta en Conjuro · Cordura · #fuego'
    );
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('Slice 4: rollAlerts timing (before/after/both) and post-roll reroll/bonus actions', async () => {
  const alertsMod = await import('../js/utils/rollAlertsModel.js?v=20261227a1');
  assert.equal(typeof alertsMod.normalizeAlertTiming, 'function', 'normalizeAlertTiming must be exported');
  assert.equal(alertsMod.normalizeAlertTiming(undefined), 'before');
  assert.equal(alertsMod.normalizeAlertTiming('after'), 'after');
  assert.equal(alertsMod.normalizeAlertTiming('both'), 'both');
  assert.equal(alertsMod.normalizeAlertTiming('invalid'), 'before');

  const tok = {
    id: 'tok-s4',
    name: 'Kael',
    conditions: ['flame'],
    stats: { vig: 3 },
    inventory: [
      {
        uid: 'inv-pre',
        name: 'Pre',
        active: true,
        passives: [{ mode: 'alert', scope: 'all', note: 'Solo antes', timing: 'before' }]
      },
      {
        uid: 'inv-post',
        name: 'Post',
        active: true,
        passives: [{ mode: 'alert', scope: 'all', note: 'Solo despues', timing: 'after', bonusFormula: '+1d6' }]
      },
      {
        uid: 'inv-both',
        name: 'Ambos',
        active: true,
        passives: [{ mode: 'alert', scope: 'all', note: 'Antes y despues', timing: 'both' }]
      }
    ]
  };
  const deps = {
    tok,
    statusDefs: [{ key: 'flame', label: 'Ardiendo', note: 'Daño' }],
    normalizeItem: (it) => ({ passives: it.passives || [], steps: [] })
  };

  const beforeAlerts = alertsMod.collectRollAlerts(deps, { source: 'sheet', timing: 'before' });
  assert.equal(beforeAlerts.some((a) => a.kind === 'status'), true);
  assert.equal(beforeAlerts.some((a) => a.note === 'Solo antes'), true);
  assert.equal(beforeAlerts.some((a) => a.note === 'Antes y despues'), true);
  assert.equal(beforeAlerts.some((a) => a.note === 'Solo despues'), false);

  const afterAlerts = alertsMod.collectRollAlerts(deps, { source: 'sheet', timing: 'after' });
  assert.equal(afterAlerts.some((a) => a.kind === 'status'), false);
  assert.equal(afterAlerts.some((a) => a.note === 'Solo antes'), false);
  assert.equal(afterAlerts.some((a) => a.note === 'Solo despues'), true);
  assert.equal(afterAlerts.some((a) => a.note === 'Antes y despues'), true);

  // Post-roll reroll & bonus
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevClientId = Service.clientId;
  try {
    Service.state = createInitialState();
    Service.state.role = 'player';
    Service.state.isHostGm = false;
    Service.clientId = 'client-owner';
    Service.notify = () => {};

    const baseRoll = Service.recordRoll({
      sides: 20,
      chosen: 7,
      mod: 2,
      total: 9,
      resultMode: 'sum',
      label: 'Ataque',
      dice: [{ sides: 20, chosen: 7 }],
      rollerClientId: 'client-owner'
    });
    assert.equal(baseRoll.total, 9);

    const modRoll = Service.addBonusToLastRoll('+2', 'Inspiración');
    assert.ok(modRoll);
    assert.equal(modRoll.mod, 4);
    assert.equal(modRoll.total, 11);

    const dieRoll = Service.addBonusToLastRoll('1d6', 'Bardo');
    assert.ok(dieRoll);
    assert.equal(dieRoll.dice.length, 2);
    assert.equal(dieRoll.dice[1].isBonus, true);
    assert.equal(dieRoll.total, dieRoll.dice[0].chosen + dieRoll.dice[1].chosen + 4);

    const rerolled = Service.rerollLastDice();
    assert.ok(rerolled);
    assert.equal(rerolled.rerolled, true);

    // Non-owner player cannot modify
    Service.clientId = 'other-player';
    assert.equal(Service.addBonusToLastRoll('+1'), null);
    assert.equal(Service.rerollLastDice(), null);

    // Deck roll cannot be rerolled
    Service.clientId = 'client-owner';
    Service.recordRoll({ sides: 54, chosen: 1, mod: 0, total: 1, isDeckRoll: true, dice: [{ sides: 54, chosen: 1, kind: 'card' }], rollerClientId: 'client-owner' });
    assert.equal(Service.rerollLastDice(), null);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.clientId = prevClientId;
  }
});

test('Slice 4 Revision fixes: alert timing round-trip, max/min bonus die, and resultTable recompute', async () => {
  const { sanitizeItemPassives } = await import('../js/utils/sheetSchemaSelector.js?v=20261227a1');
  const { Selector } = await import('../js/core/selector.js?v=20261227a1');

  // 1. sanitizeItemPassives & Selector.normalizeItemSchema preserve timing ('after' | 'both') and omit 'before'
  const sanitized = sanitizeItemPassives([
    { mode: 'alert', scope: 'all', note: 'Pre', timing: 'before' },
    { mode: 'alert', scope: 'all', note: 'Post', timing: 'after', bonusFormula: '+1d6' },
    { mode: 'alert', scope: 'all', note: 'Ambos', timing: 'both' }
  ]);
  assert.equal(sanitized[0].timing, undefined);
  assert.equal(sanitized[1].timing, 'after');
  assert.equal(sanitized[2].timing, 'both');

  const normalized = Selector.normalizeItemSchema({ name: 'Test', passives: sanitized });
  assert.equal(normalized.passives[0].timing, undefined);
  assert.equal(normalized.passives[1].timing, 'after');
  assert.equal(normalized.passives[2].timing, 'both');

  // 2. addBonusToLastRoll('1d6') on resultMode:'max' adds bonus die to total instead of Math.max(20, 6)
  // 3. rerollLastDice & addBonusToLastRoll recompute tableOutcome when resultTable is present
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevClientId = Service.clientId;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.clientId = 'gm-1';
    Service.notify = () => {};

    Service.recordRoll({
      sides: 20,
      chosen: 15,
      mod: 2,
      total: 17,
      resultMode: 'max',
      label: 'Ventaja',
      dice: [{ sides: 20, chosen: 15 }, { sides: 20, chosen: 8 }],
      resultTable: '1-10: Fallo\n11-20: Éxito\n21-99: Crítico',
      tableOutcome: { text: 'Éxito', rangeLabel: '11-20' },
      rollerClientId: 'gm-1'
    });

    const withBonusDie = Service.addBonusToLastRoll('1d6', 'Bardo');
    assert.ok(withBonusDie);
    assert.ok(withBonusDie.total >= 18 && withBonusDie.total <= 23, `Expected 17 + 1d6, got ${withBonusDie.total}`);

    const withFlatBonus = Service.addBonusToLastRoll('+10', 'Épico');
    assert.ok(withFlatBonus);
    assert.equal(withFlatBonus.tableOutcome?.text, 'Crítico');

    const rerolled = Service.rerollLastDice();
    assert.ok(rerolled);
    assert.ok(rerolled.tableOutcome?.text, 'rerollLastDice must recompute tableOutcome');
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.clientId = prevClientId;
  }
});

test('Slice 4 Polish: post-roll alert applies once, consumes charges, and triggers 3D flight for dice', async () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevClientId = Service.clientId;
  const prevFlight = Service.playSeatDiceFlight;
  const flights = [];
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.clientId = 'gm-1';
    Service.notify = () => {};
    Service.playSeatDiceFlight = (roll, diceItems) => {
      flights.push({ rollId: roll?.rollId, count: diceItems?.length || 0, sides: diceItems?.[0]?.sides });
    };

    const tok = {
      id: 'tok-p1',
      name: 'Kael',
      inventory: [{ uid: 'inv-bardo', name: 'Inspiración', usageMode: 'charges', uses: 2, maxUses: 2 }]
    };
    Service.state.tokens = [tok];

    Service.recordRoll({
      sides: 20,
      chosen: 10,
      mod: 0,
      total: 10,
      resultMode: 'sum',
      label: 'Ataque',
      tokenId: tok.id,
      dice: [{ sides: 20, chosen: 10 }],
      afterAlerts: [
        {
          kind: 'passive',
          invUid: 'inv-bardo',
          sourceName: 'Inspiración',
          note: 'Suma 1d6',
          compose: { tokenId: tok.id, invUid: 'inv-bardo', formula: '+1d6', usageMode: 'charges' }
        }
      ],
      rollerClientId: 'gm-1'
    });

    // Flat +1 does NOT launch 3D flight
    Service.addBonusToLastRoll('+1');
    assert.equal(flights.length, 0);

    // Post-roll alert with 1d6 launches 3D flight, marks applied, and decrements charges 2 -> 1
    const first = Service.addBonusToLastRoll('+1d6', 'Inspiración', { alertIdx: 0 });
    assert.ok(first);
    assert.equal(first.afterAlerts[0].applied, true);
    assert.equal(tok.inventory[0].uses, 1);
    assert.equal(flights.length, 1);
    assert.equal(flights[0].sides, 6);

    // Second click on same alertIdx must be blocked (no infinite stacking)
    const second = Service.addBonusToLastRoll('+1d6', 'Inspiración', { alertIdx: 0 });
    assert.equal(second, null);
    assert.equal(tok.inventory[0].uses, 1);

    // Reroll launches 3D flight
    const rerolled = Service.rerollLastDice();
    assert.ok(rerolled);
    assert.equal(flights.length, 2);

    // P2P redaction: broadcastRoll strips afterAlerts from wire payload
    const { RealtimeBridge } = await import('../js/services/realtimeBridge.js?v=20261227a1');
    const sentPayloads = [];
    const origSend = RealtimeBridge.send;
    RealtimeBridge.send = (msg) => sentPayloads.push(msg);
    try {
      Service.broadcastRoll(first);
      assert.equal(sentPayloads.length, 1);
      assert.equal(sentPayloads[0].roll.afterAlerts, undefined, 'afterAlerts must never be broadcast over P2P');
    } finally {
      RealtimeBridge.send = origSend;
    }
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.clientId = prevClientId;
    Service.playSeatDiceFlight = prevFlight;
  }
});
