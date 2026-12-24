import test from 'node:test';
import assert from 'node:assert/strict';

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

const { createInitialState } = await import('../js/core/model.js?v=20261224c1');
const { Selector } = await import('../js/core/selector.js?v=20261224c1');
const { Service } = await import('../js/core/service.js?v=20261224c1');

test('Selector.getSystemSheetTypes provides backward-compatible default and resolves per-token layouts', () => {
  const state = createInitialState();
  const legacyTypes = Selector.getSystemSheetTypes(state);
  assert.equal(legacyTypes.length, 1);
  assert.equal(legacyTypes[0].id, 'default');

  state.systemConfig.sheetTypes = [
    {
      id: 'default',
      label: 'Personaje',
      sheetTabs: state.systemConfig.sheetTabs,
      sheetBlocks: state.systemConfig.sheetBlocks
    },
    {
      id: 'enemy',
      label: 'Enemigo',
      sheetTabs: [{ id: 'attrs', label: 'Rasgos', mode: 'fixed', sumTotal: false }],
      sheetBlocks: [
        { id: 'blk_threat', kind: 'number', key: 'amenaza', label: 'Amenaza', rollMode: 'base', tabId: 'attrs', size: '1/2' }
      ]
    }
  ];

  const enemyTok = { id: 't-enemy', sheetTypeId: 'enemy', stats: {} };
  const unknownTok = { id: 't-unk', sheetTypeId: 'missing-id', stats: {} };

  assert.equal(Selector.resolveSheetTypeId(state, enemyTok), 'enemy');
  assert.equal(Selector.resolveSheetTypeId(state, unknownTok), 'default');
  assert.deepEqual(
    Selector.getSystemSheetTabs(state, enemyTok).map((t) => t.id),
    ['attrs']
  );
  assert.deepEqual(
    Selector.getSystemSheetBlocks(state, enemyTok).map((b) => b.id),
    ['blk_threat']
  );
  assert.deepEqual(
    Selector.getSheetStatsDef(state, enemyTok).map((s) => s.key),
    ['amenaza']
  );
  assert.ok(Selector.getSystemSheetBlocks(state, unknownTok).length > 1);
});

test('Service sheetType CRUD isolates edits, keeps default synced, and reassigns removed types', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const defaultCountBefore = Selector.getSystemSheetBlocks(Service.state, 'default').length;
    const enemy = Service.addSystemSheetType('Enemigo', { mode: 'empty' });
    assert.ok(enemy && enemy.id && enemy.id !== 'default');
    assert.equal(Service.getActiveEditSheetTypeId(), enemy.id);

    const addedBlk = Service.addSystemBlock('number', { label: 'Amenaza', tabId: 'attrs', sheetTypeId: enemy.id });
    assert.ok(addedBlk);
    assert.equal(
      Selector.getSystemSheetBlocks(Service.state, enemy.id).some((b) => b.label === 'Amenaza'),
      true
    );
    assert.equal(Selector.getSystemSheetBlocks(Service.state, 'default').length, defaultCountBefore);

    const dup = Service.addSystemSheetType('Jefe', { mode: 'duplicate', fromId: enemy.id });
    assert.ok(dup && dup.id !== enemy.id);
    assert.equal(
      Selector.getSystemSheetBlocks(Service.state, dup.id).some((b) => b.label === 'Amenaza'),
      true
    );

    assert.equal(Service.renameSystemSheetType('default', 'Héroe'), true);
    assert.equal(Selector.getSystemSheetTypes(Service.state)[0].label, 'Héroe');

    Service.state.tokens.push({ id: 'tok-e', name: 'Goblin', sheetTypeId: enemy.id });
    Service.state.customActors.push({ key: 'act-e', name: 'Goblin', isAlly: false, sheetTypeId: enemy.id });

    assert.equal(Service.removeSystemSheetType('default'), false);
    assert.equal(Service.removeSystemSheetType(enemy.id), true);
    assert.equal(Service.state.tokens.find((t) => t.id === 'tok-e').sheetTypeId, '');
    assert.equal(Service.state.customActors.find((a) => a.key === 'act-e').sheetTypeId, '');
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('Compendium actor, spawned token, setTokenSheetType, and P2P redaction preserve sheetTypeId', async () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.state.playerInvites = [{ id: 'seat-1', label: 'Ana', tokenIds: [] }];
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const enemy = Service.addSystemSheetType('Enemigo', { mode: 'empty' });
    const actor = Service.saveCustomActor({
      name: 'Orco',
      isAlly: false,
      sheetTypeId: enemy.id
    });
    assert.equal(actor.sheetTypeId, enemy.id);

    const spawned = await Service.spawnActorFromTemplate(actor, 300, 300);
    assert.ok(spawned);
    assert.equal(spawned.sheetTypeId, enemy.id);

    Service.state.playerInvites[0].tokenIds = [spawned.id];
    spawned.isAlly = true;
    const seatWorld = Selector.extractWorldForSeat(Service.state, 'seat-1');
    assert.ok(Array.isArray(seatWorld.systemConfig.sheetTypes));
    assert.equal(seatWorld.tokens.find((t) => t.id === spawned.id)?.sheetTypeId, enemy.id);

    assert.equal(Service.setTokenSheetType(spawned.id, 'default'), true);
    assert.equal(Service.state.tokens.find((t) => t.id === spawned.id)?.sheetTypeId, '');
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('REV-ST-RED: rollFormula resolves blocks from tok.sheetTypeId and saveCustomActor syncs sheetTypeId to live ally tokens', async () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.state.role = 'gm';
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const enemy = Service.addSystemSheetType('Enemigo', { mode: 'empty' });
    Service.addSystemBlock('number', {
      label: 'Amenaza',
      tabId: 'attrs',
      sheetTypeId: enemy.id,
      hasCheck: true,
      checkBonus: 4
    });

    const hero = Service.saveCustomActor({ name: 'Hero', isAlly: true, sheetTypeId: 'default' });
    const liveHero = await Service.spawnActorFromTemplate(hero, 200, 200);
    assert.equal(liveHero.sheetTypeId, '');

    // Updating Protagonist sheetTypeId in Baul propagates to live token
    Service.saveCustomActor({ key: hero.key, name: 'Hero', isAlly: true, sheetTypeId: enemy.id });
    assert.equal(Service.state.tokens.find((t) => t.id === liveHero.id)?.sheetTypeId, enemy.id);

    // Formula on token with enemy sheetTypeId resolves checkBonus (+4) from enemy's block
    liveHero.stats.amenaza = 2;
    liveHero.blockChecks = { amenaza: true };
    const roll = Service.rollFormula('0+@amenaza', liveHero, 'Amenaza');
    assert.equal(roll.total, 6);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});
