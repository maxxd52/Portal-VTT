import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};

const { Service } = await import('../js/core/service.js?v=20261227a1');
const { Selector } = await import('../js/core/selector.js?v=20261227a1');
const { SequenceViewMethods } = await import('../js/ui/sequenceView.js?v=20261227a1');
const { ItemCreatorViewMethods } = await import('../js/ui/itemCreatorView.js?v=20261227a1');
const rollAlertsMod = await import('../js/utils/rollAlertsModel.js?v=20261227a1');
const sheetSchemaMod = await import('../js/utils/sheetSchemaSelector.js?v=20261227a1');

test('Multi-bonus per item (invUid:alertIdx): toggle independently and consume at most 1 charge', () => {
  Service.resetBoard?.();
  Service.state.role = 'gm';
  Service.state.dice.hand = [];
  Service.state.dice.modifier = 0;
  Service.state.dice.armedRoll = null;
  Service.state.activeSequence = null;

  const tok = {
    id: 'tok-multi',
    name: 'Hero',
    kind: 'pc',
    x: 1,
    y: 1,
    hp: 20,
    maxHp: 20,
    ac: 12,
    stats: { str: 2, dex: 1, con: 1, int: 0, wis: 0, cha: 0 },
    inventory: [
      {
        uid: 'inv-multi',
        key: 'bless-ring',
        name: 'Anillo de Bendición',
        kind: 'equipment',
        usageMode: 'charges',
        maxUses: 3,
        uses: 3,
        active: true,
        passives: [
          { mode: 'alert', scope: 'all', note: 'Bono de dado', bonusFormula: '+1d4' },
          { mode: 'alert', scope: 'all', note: 'Bono fijo', bonusFormula: '+2' }
        ],
        steps: []
      }
    ]
  };
  Service.state.tokens = [tok];

  const armRes = Service.armFormulaToHand('1d20', tok, { source: 'sheet', label: 'Ataque' });
  assert.equal(armRes.armed, true);
  assert.equal(armRes.armedRoll.alerts.length, 2);

  // Apply alert 0 (+1d4)
  const t0 = Service.toggleRollAlertCompose(tok.id, 'inv-multi', 0);
  assert.equal(t0.applied, true);
  assert.deepEqual(Service.state.dice.hand, [20, 4]);
  assert.equal(Service.state.dice.modifier, 0);

  // Check SequenceView._renderRollAlertsHtml renders alert 0 pressed, alert 1 unpressed
  const html = SequenceViewMethods._renderRollAlertsHtml.call(
    { escapeHtml: (v) => String(v || '') },
    Service.state,
    (v) => String(v || '')
  );
  assert.match(html, /data-roll-alert-idx="0"[^>]*aria-pressed="true"/);
  assert.match(html, /data-roll-alert-idx="1"[^>]*aria-pressed="false"/);

  // Apply alert 1 (+2) simultaneously
  const t1 = Service.toggleRollAlertCompose(tok.id, 'inv-multi', 1);
  assert.equal(t1.applied, true);
  assert.deepEqual(Service.state.dice.hand, [20, 4]);
  assert.equal(Service.state.dice.modifier, 2);

  // Remove ONLY alert 0; alert 1 (+2) must remain
  const r0 = Service.toggleRollAlertCompose(tok.id, 'inv-multi', 0);
  assert.equal(r0.removed, true);
  assert.deepEqual(Service.state.dice.hand, [20]);
  assert.equal(Service.state.dice.modifier, 2);

  // Re-apply alert 0 so both are active, then throw -> consumes only 1 charge (3 -> 2)
  Service.toggleRollAlertCompose(tok.id, 'inv-multi', 0);
  const roll = Service.throwDiceHand();
  assert.ok(roll);
  assert.equal(tok.inventory[0].uses, 2);
});

test('tagsSchema and tag suggestion helpers aggregate, normalize, and deduplicate tags', () => {
  Service.resetBoard?.();
  Service.state.role = 'gm';
  Service.state.systemConfig = { ...(Service.state.systemConfig || {}) };

  Service.setSystemTagsSchema('Fuego, Cuerpo a cuerpo, fuego');
  assert.deepEqual(Service.state.systemConfig.tagsSchema, ['fuego', 'cuerpo-a-cuerpo']);

  Service.state.compendium = {
    ...(Service.state.compendium || {}),
    items: [
      {
        key: 'sword-fire',
        name: 'Espada Ígnea',
        tags: ['magico', 'fuego'],
        passives: [{ mode: 'alert', note: 'Extra', requireTags: ['cuerpo-a-cuerpo'] }],
        steps: [{ type: 'roll', tags: ['cortante'] }]
      }
    ]
  };
  const tok = { id: 'tok-mago', name: 'Mago', kind: 'pc', x: 2, y: 2, inventory: [{ uid: 'inv-1', name: 'Amuleto', tags: ['arcano'] }] };
  Service.state.tokens = [tok];

  const suggestions = rollAlertsMod.collectSystemTagSuggestions(Service.state);
  assert.deepEqual(suggestions, ['arcano', 'cortante', 'cuerpo-a-cuerpo', 'fuego', 'magico']);

  assert.equal(rollAlertsMod.appendTagToCsv('fuego', 'magico'), 'fuego, magico');
  assert.equal(rollAlertsMod.appendTagToCsv('fuego, magico', 'Fuego'), 'fuego, magico');
});

test('Per-type starter sequence templates persist and auto-fill empty creatorBlocks only', () => {
  Service.resetBoard?.();
  Service.state.role = 'gm';
  Service.state.systemConfig = { ...(Service.state.systemConfig || {}) };

  const baseTypes = Selector.getSystemItemTypes(Service.state);
  assert.ok(baseTypes.length > 0);
  assert.equal(baseTypes[0].starterTemplate || 'none', 'none');

  Service.updateSystemItemType('equipment', { starterTemplate: 'attack_damage' });
  const eqDef = Selector.getItemTypeDef(Service.state, 'equipment');
  assert.equal(eqDef.starterTemplate, 'attack_damage');

  const atkBlocks = sheetSchemaMod.buildStarterBlocksForTemplate('attack_damage', {
    stats: [{ key: 'str', alias: 'fue', label: 'Fuerza' }],
    statuses: [{ key: 'prone', label: 'Derribado' }]
  });
  assert.equal(atkBlocks.length, 3);
  assert.equal(atkBlocks[0].type, 'targets');
  assert.equal(atkBlocks[1].type, 'roll');
  assert.equal(atkBlocks[1].label, 'Ataque');
  assert.equal(atkBlocks[2].type, 'roll');
  assert.equal(atkBlocks[2].label, 'Daño');

  const areaBlocks = sheetSchemaMod.buildStarterBlocksForTemplate('save_area', {
    stats: [{ key: 'dex', alias: 'des', label: 'Destreza' }]
  });
  assert.equal(areaBlocks[0].shape, 'area');
  assert.equal(areaBlocks[1].rollKind, 'request');

  const healBlocks = sheetSchemaMod.buildStarterBlocksForTemplate('heal_consumable');
  assert.equal(healBlocks[0].type, 'targets');
  assert.equal(healBlocks[1].effectMode, 'heal');

  const passiveBlocks = sheetSchemaMod.buildStarterBlocksForTemplate('passive_alert');
  assert.equal(passiveBlocks[0].effectMode, 'passive');
  assert.equal(passiveBlocks[0].passiveMode, 'alert');

  assert.deepEqual(sheetSchemaMod.buildStarterBlocksForTemplate('none'), []);

  // ItemCreatorViewMethods.applyStarterTemplateForKind populates only when empty
  const creatorCtx = {
    ...ItemCreatorViewMethods,
    creatorBlocks: [],
    els: {},
    renderCreatorBlocks: () => {}
  };
  const applied = creatorCtx.applyStarterTemplateForKind('equipment', { onlyIfEmpty: true });
  assert.equal(applied, true);
  assert.equal(creatorCtx.creatorBlocks.length, 3);

  // Refuses to overwrite non-empty creatorBlocks
  const blocked = creatorCtx.applyStarterTemplateForKind('equipment', { onlyIfEmpty: true });
  assert.equal(blocked, false);
});

test('Revision fixes: applyWorldState resets tagsSchema/itemTypesSchema and +Nuevo applies starter template', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  Service.resetBoard?.();
  Service.state.role = 'gm';
  Service.setSystemTagsSchema('fuego, sutil');
  Service.updateSystemItemType('equipment', { starterTemplate: 'attack_damage' });

  Service.applyFullWorldState({ systemConfig: { preset: 'free' }, tokens: [], scenes: [] }, true);
  assert.deepEqual(Service.state.systemConfig.tagsSchema, []);
  assert.equal(Service.state.systemConfig.itemTypesSchema, null);

  const compEvSrc = fs.readFileSync(path.resolve('js/ui/compendiumEventsView.js'), 'utf8');
  assert.match(compEvSrc, /resetItemCreatorBlocks\(\{\s*applyTemplate:\s*true\s*\}\)/);
});
