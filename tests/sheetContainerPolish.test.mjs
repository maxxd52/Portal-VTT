import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.window = globalThis.window || {
  location: { search: '' },
  innerWidth: 1280,
  innerHeight: 720
};
globalThis.localStorage = globalThis.localStorage || {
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

const { Selector } = await import('../js/core/selector.js?v=20261224c2');
const { Service } = await import('../js/core/service.js?v=20261224c2');
const { SystemBlockBuilderViewMethods } = await import('../js/ui/systemBlockBuilderView.js?v=20261224c2');
const { SheetInventoryViewMethods } = await import('../js/ui/sheetInventoryView.js?v=20261224c2');
const { SheetBlocksViewMethods } = await import('../js/ui/sheetBlocksView.js?v=20261224c2');

test('M1-RED: Service.rechargeTokenContainerItems recharges only charged items in target container', () => {
  Service.applySystemPreset('free');
  Service.ensureGenericBlocksInitialized(true);
  const c1 = Service.addSystemBlock('container', { label: 'Conjuros', tabId: 'attrs' });
  const c2 = Service.addSystemBlock('container', { label: 'Equipo', tabId: 'attrs' });

  const tok = {
    id: 'tok_m1',
    name: 'Lyra',
    hp: 10,
    maxHp: 10,
    stats: {},
    resources: [],
    inventory: [
      { uid: 'i1', key: 'wand', name: 'Varita', kind: c1.id, usageMode: 'charges', maxUses: 3, uses: 1 },
      { uid: 'i2', key: 'orb', name: 'Orbe', kind: c1.id, usageMode: 'charges', maxUses: 2, uses: 2 },
      { uid: 'i3', key: 'scroll', name: 'Pergamino', kind: c1.id, usageMode: 'consumable', maxUses: 2, uses: 1 },
      { uid: 'i4', key: 'shield', name: 'Escudo', kind: c2.id, usageMode: 'charges', maxUses: 4, uses: 0 }
    ]
  };
  Service.state.tokens = [tok];

  assert.equal(typeof Service.rechargeTokenContainerItems, 'function');
  const count = Service.rechargeTokenContainerItems('tok_m1', c1.id);
  assert.equal(count, 1);
  assert.equal(tok.inventory[0].uses, 3);
  assert.equal(tok.inventory[1].uses, 2);
  assert.equal(tok.inventory[2].uses, 1);
  assert.equal(tok.inventory[3].uses, 0);

  assert.equal(Service.rechargeTokenContainerItems('tok_m1', c1.id), 0);
});

test('M1-RED: renderGenericSheetPane omits selSysNewTabMode for unified tab creation', () => {
  Service.applySystemPreset('free');
  Service.ensureGenericBlocksInitialized(true);
  const ctx = {
    ...SystemBlockBuilderViewMethods,
    escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  };
  const html = ctx.renderGenericSheetPane(Service.state);
  assert.doesNotMatch(html, /id="selSysNewTabMode"/);
});

test('M1-RED: renderItemCollectionInto supports activeOnly and compactEmpty', () => {
  const box = {
    innerHTML: '',
    querySelectorAll() {
      return [];
    },
    querySelector() {
      return null;
    }
  };
  const ctx = {
    ...SheetInventoryViewMethods,
    escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    getItemCategory: () => 'c1',
    renderItemIconBadge: () => '<span></span>'
  };
  const tok = {
    id: 't1',
    inventory: [
      { uid: 'u1', name: 'Espada Activa', kind: 'c1', active: true },
      { uid: 'u2', name: 'Daga Inactiva', kind: 'c1', active: false }
    ]
  };
  ctx.renderItemCollectionInto(box, tok, 'c1', { activeOnly: true });
  assert.match(box.innerHTML, /Espada Activa/);
  assert.doesNotMatch(box.innerHTML, /Daga Inactiva/);

  ctx.renderItemCollectionInto(box, { id: 't2', inventory: [] }, 'c1', { compactEmpty: true });
  assert.match(box.innerHTML, /py-1\.5/);
});

test('M1-RED: container header renders +, recharge, active-only, full-width inspect, and boardInputView expands parent row + pulse', () => {
  const makeMockEl = () => ({
    innerHTML: '',
    querySelectorAll() {
      return [];
    },
    querySelector() {
      return null;
    }
  });
  Service.applySystemPreset('free');
  Service.ensureGenericBlocksInitialized(true);
  const c1 = Service.addSystemBlock('container', { label: 'Conjuros', tabId: 'attrs', size: '1/2' });
  const tok = {
    id: 'tok_c',
    name: 'Mago',
    hp: 10,
    maxHp: 10,
    stats: {},
    resources: [],
    texts: {},
    inventory: [
      { uid: 'u1', name: 'Varita', kind: c1.id, usageMode: 'charges', maxUses: 3, uses: 1, active: true },
      { uid: 'u2', name: 'Trampa', kind: c1.id, active: false }
    ]
  };
  Service.state.role = 'gm';
  Service.state.playerPreview = false;

  const ctx = {
    ...SheetInventoryViewMethods,
    ...SheetBlocksViewMethods,
    escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    getItemCategory: (k, t) => Selector.resolveItemTabId(Service.state, k, t),
    getDefaultItemIcon: () => 'shield',
    renderItemIconSvg: () => '<svg></svg>',
    renderItemIconBadge: () => '<span></span>',
    renderCharacterSheet: () => {}
  };

  const blocks = Selector.getSystemSheetBlocks(Service.state).filter((b) => (b.tabId || 'attrs') === 'attrs');
  const rows = Selector.getSystemSheetRows(Service.state);
  const mount = makeMockEl();
  ctx.renderSheetBlocksInto(mount, blocks, tok, Service.state.systemConfig, { zoneId: 'attrs', sheetRows: rows });

  assert.match(mount.innerHTML, new RegExp(`data-container-add="${c1.id}"`));
  assert.match(mount.innerHTML, new RegExp(`data-container-recharge="${c1.id}"`));
  assert.match(mount.innerHTML, new RegExp(`data-container-active-only="${c1.id}"`));

  // Inspecting an item inside container expands it full width
  ctx.inspectingInvTokenId = tok.id;
  ctx.inspectingInvCategoryId = c1.id;
  ctx.inspectingInvUid = 'u1';
  const inspectMount = makeMockEl();
  ctx.renderSheetBlocksInto(inspectMount, blocks, tok, Service.state.systemConfig, { zoneId: 'attrs', sheetRows: rows });
  assert.match(inspectMount.innerHTML, /grid-column:\s*1\s*\/\s*-1/);

  const boardInputSrc = fs.readFileSync(new URL('../js/ui/boardInputView.js', import.meta.url), 'utf8');
  assert.match(boardInputSrc, /collapsedSheetRows\?\.delete/);
  assert.match(boardInputSrc, /_flashContainerId/);
});

test('M2-RED: consumeResourceKey deducts 1 from linked resource and blocks when 0', () => {
  Service.applySystemPreset('free');
  Service.ensureGenericBlocksInitialized(true);
  const resBlk = Service.addSystemBlock('resource', { label: 'Espacios 1', tabId: 'attrs', max: 3 });
  assert.ok(resBlk);

  const tok = {
    id: 'tok_m2',
    name: 'Maga',
    hp: 10,
    maxHp: 10,
    stats: {},
    resources: [{ id: resBlk.id, name: 'Espacios 1', cur: 1, max: 3, kind: 'pips' }],
    inventory: [
      {
        uid: 'sp1',
        key: 'magic_missile',
        name: 'Proyectil Mágico',
        kind: 'ability',
        usageMode: 'permanent',
        consumeResourceKey: resBlk.key,
        message: '3 dardos de fuerza'
      }
    ]
  };
  Service.state.tokens = [tok];

  Service.useTokenInventoryItem('tok_m2', 'sp1');
  assert.equal(tok.resources[0].cur, 0);

  const blockedMsg = Service.useTokenInventoryItem('tok_m2', 'sp1');
  assert.match(blockedMsg, /sin\s+Espacios 1/i);
  assert.equal(tok.resources[0].cur, 0);
});

test('M2-RED: groupByBadge renders group headers and container shows Agrupar toggle for >=4 items & >=2 badges', () => {
  const makeMockEl = () => ({
    innerHTML: '',
    querySelectorAll() {
      return [];
    },
    querySelector() {
      return null;
    }
  });
  const ctx = {
    ...SheetInventoryViewMethods,
    ...SheetBlocksViewMethods,
    escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    getItemCategory: (k, t) => Selector.resolveItemTabId(Service.state, k, t),
    getDefaultItemIcon: () => 'shield',
    renderItemIconSvg: () => '<svg></svg>',
    renderItemIconBadge: () => '<span></span>',
    renderCharacterSheet: () => {}
  };

  Service.applySystemPreset('free');
  Service.ensureGenericBlocksInitialized(true);
  const cSpells = Service.addSystemBlock('container', { label: 'Conjuros', tabId: 'attrs' });
  const box = makeMockEl();
  const tok = {
    id: 'tok_grp',
    name: 'Mago',
    hp: 10,
    maxHp: 10,
    stats: {},
    resources: [],
    texts: {},
    inventory: [
      { uid: 's1', name: 'Luz', badge: 'Truco', kind: cSpells.id, active: true },
      { uid: 's2', name: 'Escudo', badge: 'Nv 1', kind: cSpells.id, active: true },
      { uid: 's3', name: 'Mano de Mago', badge: 'Truco', kind: cSpells.id, active: true },
      { uid: 's4', name: 'Orbe', badge: 'Nv 1', kind: cSpells.id, active: true }
    ]
  };
  ctx.renderItemCollectionInto(box, tok, cSpells.id, { groupByBadge: true });
  assert.match(box.innerHTML, /Truco/);
  assert.match(box.innerHTML, /Nv 1/);

  const blocks = Selector.getSystemSheetBlocks(Service.state).filter((b) => (b.tabId || 'attrs') === 'attrs');
  const rows = Selector.getSystemSheetRows(Service.state);
  const mount = makeMockEl();
  ctx.renderSheetBlocksInto(mount, blocks, tok, Service.state.systemConfig, { zoneId: 'attrs', sheetRows: rows });
  assert.match(mount.innerHTML, new RegExp(`data-container-group="${cSpells.id}"`));

  const appHtml = fs.readFileSync(new URL('../app.html', import.meta.url), 'utf8');
  assert.match(appHtml, /id="selCustomItemConsumeRes"/);
  const domCacheSrc = fs.readFileSync(new URL('../js/ui/domCache.js', import.meta.url), 'utf8');
  assert.match(domCacheSrc, /selCustomItemConsumeRes/);
});

test('Review fixes RED: consumeResourceKey persists across saveCustomItem/equip/update, _consumeInventoryItemUse returns consumed, and creatingTokenContainer resets', () => {
  Service.applySystemPreset('free');
  Service.ensureGenericBlocksInitialized(true);
  const resBlk = Service.addSystemBlock('resource', { label: 'Espacios 3', tabId: 'attrs', max: 2 });
  const resBlk4 = Service.addSystemBlock('resource', { label: 'Espacios 4', tabId: 'attrs', max: 1 });
  const tok = {
    id: 'tok_rfix',
    name: 'Maga',
    hp: 10,
    maxHp: 10,
    stats: {},
    resources: [
      { id: resBlk.id, name: 'Espacios 3', cur: 2, max: 2, kind: 'pips' },
      { id: resBlk4.id, name: 'Espacios 4', cur: 1, max: 1, kind: 'pips' }
    ],
    inventory: []
  };
  Service.state.tokens = [tok];
  Service.state.role = 'gm';

  const saved = Service.saveCustomItem({
    name: 'Bola de Fuego',
    kind: 'ability',
    consumeResourceKey: resBlk.key
  });
  assert.equal(saved.consumeResourceKey, resBlk.key);

  const equipped = Service.equipItemToToken(tok.id, saved);
  assert.equal(equipped.item.consumeResourceKey, resBlk.key);

  const updated = Service.updateTokenInventoryItem(tok.id, equipped.item.uid, {
    consumeResourceKey: resBlk4.key
  });
  assert.equal(updated.consumeResourceKey, resBlk4.key);

  const consumeRes = Service._consumeInventoryItemUse(tok, updated);
  assert.equal(consumeRes.consumed, true);
  assert.equal(tok.resources[1].cur, 0);

  const cleared = Service.updateTokenInventoryItem(tok.id, equipped.item.uid, {
    consumeResourceKey: ''
  });
  assert.equal('consumeResourceKey' in cleared, false);

  const eventsSrc = fs.readFileSync(new URL('../js/ui/compendiumEventsView.js', import.meta.url), 'utf8');
  assert.match(eventsSrc, /closeAllCompendiumForms[\s\S]*this\.creatingTokenContainer\s*=\s*null/);
  assert.match(eventsSrc, /prevCreateTarget/);
});
