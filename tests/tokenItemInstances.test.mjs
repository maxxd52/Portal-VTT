import test from 'node:test';
import assert from 'node:assert/strict';

if (!globalThis.window) {
  globalThis.window = { location: { search: '' }, innerWidth: 1280, innerHeight: 720 };
}

const { createInitialState } = await import('../js/core/model.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { getTokenEquippedLightMeters, resolveTokenLightMeters } = await import('../js/utils/lightingModel.js?v=20261227a1');
const { SheetInventoryViewMethods } = await import('../js/ui/sheetInventoryView.js?v=20261227a1');
const { CompendiumViewMethods } = await import('../js/ui/compendiumView.js?v=20261227a1');

function setupToken() {
  Service.cancelAllTokenGlides();
  Service.listeners = [];
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.isHostGm = true;
  const tok = {
    id: 'tok-inst-1',
    name: 'Tester',
    isAlly: true,
    x: 400,
    y: 400,
    hp: 15,
    maxHp: 20,
    ac: 14,
    lightMeters: 0,
    stats: { str: 2, dex: 1, con: 0 },
    inventory: []
  };
  Service.state.tokens = [tok];
  return tok;
}

test('S1: equipItemToToken sets active=true by default and respects active=false', () => {
  const tok = setupToken();
  const activeRes = Service.equipItemToToken(tok.id, {
    key: 'shield-1',
    name: 'Escudo',
    kind: 'equipment',
    passives: [{ target: 'ac', value: 2 }]
  });
  assert.equal(activeRes.item.active, true);
  assert.equal(tok.ac, 16);

  const inactiveRes = Service.equipItemToToken(tok.id, {
    key: 'ring-1',
    name: 'Anillo apagado',
    kind: 'equipment',
    active: false,
    passives: [{ target: 'ac', value: 3 }]
  });
  assert.equal(inactiveRes.item.active, false);
  assert.equal(tok.ac, 16);
});

test('S1: legacy items with active===undefined are treated as active for light and toggling', () => {
  const tok = setupToken();
  tok.inventory.push({
    uid: 'legacy-torch',
    key: 'torch',
    name: 'Antorcha legacy',
    kind: 'light',
    lightMeters: 6
  });
  assert.equal(getTokenEquippedLightMeters(tok), 6);
  assert.equal(resolveTokenLightMeters(tok), 6);

  const toggled = Service.toggleTokenInventoryItemActive(tok.id, 'legacy-torch');
  assert.equal(toggled.active, false);
  assert.equal(getTokenEquippedLightMeters(tok), 0);
  assert.equal(resolveTokenLightMeters(tok), 0);
});

test('S1: toggleTokenInventoryItemActive reverts and restores passives, light, and blocks inactive use', () => {
  const tok = setupToken();
  const { item } = Service.equipItemToToken(tok.id, {
    key: 'relic-1',
    name: 'Reliquia solar',
    kind: 'equipment',
    usageMode: 'charges',
    maxUses: 3,
    lightMeters: 6,
    formula: '1d6',
    passives: [
      { target: 'ac', value: 2 },
      { target: 'maxHp', value: 5 },
      { target: 'str', value: 1 }
    ]
  });

  assert.equal(tok.ac, 16);
  assert.equal(tok.maxHp, 25);
  assert.equal(tok.hp, 20);
  assert.equal(tok.stats.str, 3);
  assert.equal(resolveTokenLightMeters(tok), 6);

  Service.toggleTokenInventoryItemActive(tok.id, item.uid);
  assert.equal(item.active, false);
  assert.equal(tok.ac, 14);
  assert.equal(tok.maxHp, 20);
  assert.equal(tok.hp, 20);
  assert.equal(tok.stats.str, 2);
  assert.equal(resolveTokenLightMeters(tok), 0);

  const msg = Service.useTokenInventoryItem(tok.id, item.uid);
  assert.equal(msg, 'Reliquia solar está inactivo.');
  assert.equal(item.uses, 3);

  Service.toggleTokenInventoryItemActive(tok.id, item.uid);
  assert.equal(item.active, true);
  assert.equal(tok.ac, 16);
  assert.equal(tok.maxHp, 25);
  assert.equal(tok.stats.str, 3);
  assert.equal(resolveTokenLightMeters(tok), 6);
});

test('S1: removing an inactive item does not double-subtract passives', () => {
  const tok = setupToken();
  const { item } = Service.equipItemToToken(tok.id, {
    key: 'cloak-1',
    name: 'Capa',
    kind: 'equipment',
    passives: [{ target: 'ac', value: 2 }]
  });
  assert.equal(tok.ac, 16);

  Service.toggleTokenInventoryItemActive(tok.id, item.uid, false);
  assert.equal(tok.ac, 14);

  Service.removeTokenInventoryItem(tok.id, item.uid);
  assert.equal(tok.ac, 14);
  assert.equal(tok.inventory.length, 0);
});

test('S1: updateTokenInventoryItem is GM-only (ignores playerPreview) and edits instance without mutating customItems', () => {
  const tok = setupToken();
  const baseItem = Service.saveCustomItem({
    key: 'custom-sword',
    name: 'Espada base',
    kind: 'equipment',
    usageMode: 'charges',
    maxUses: 4,
    formula: '1d8',
    message: 'Corte básico',
    passives: [{ target: 'ac', value: 1 }]
  });
  const { item } = Service.equipItemToToken(tok.id, baseItem);
  assert.equal(tok.ac, 15);

  // Non-GM cannot edit
  Service.state.role = 'player';
  const denied = Service.updateTokenInventoryItem(tok.id, item.uid, { name: 'Hack' });
  assert.equal(denied, null);
  assert.equal(item.name, 'Espada base');

  // GM with playerPreview enabled still has GM authority
  Service.state.role = 'gm';
  Service.state.playerPreview = true;
  const updated = Service.updateTokenInventoryItem(tok.id, item.uid, {
    name: 'Espada mejorada',
    kind: 'equipment',
    usageMode: 'charges',
    maxUses: 2,
    formula: '2d8',
    message: 'Dote de campeón',
    passives: [{ target: 'ac', value: 3 }, { target: 'str', value: 2 }],
    color: '#ef4444',
    icon: 'sword'
  });

  assert.ok(updated);
  assert.equal(updated.uid, item.uid);
  assert.equal(updated.key, 'custom-sword');
  assert.equal(updated.name, 'Espada mejorada');
  assert.equal(updated.uses, 2); // clamped from 4 to new maxUses 2
  assert.equal(updated.badge, '2d8');
  assert.equal(tok.ac, 17); // 14 base + 3
  assert.equal(tok.stats.str, 4); // 2 base + 2

  // Base item in Baúl remains untouched
  const vaultItem = Service.state.customItems.find((x) => x.key === 'custom-sword');
  assert.equal(vaultItem.name, 'Espada base');
  assert.equal(vaultItem.maxUses, 4);
  assert.equal(vaultItem.passives[0].value, 1);

  // Editing an inactive item updates passives without applying until re-activated
  Service.toggleTokenInventoryItemActive(tok.id, item.uid, false);
  assert.equal(tok.ac, 14);
  assert.equal(tok.stats.str, 2);
  Service.updateTokenInventoryItem(tok.id, item.uid, {
    name: 'Espada épica',
    usageMode: 'permanent',
    passives: [{ target: 'ac', value: 4 }]
  });
  assert.equal(item.active, false);
  assert.equal(item.uses, undefined);
  assert.equal(tok.ac, 14);
  Service.toggleTokenInventoryItemActive(tok.id, item.uid, true);
  assert.equal(tok.ac, 18);
});

function createMockInventoryView() {
  const listeners = new Map();
  const listEl = {
    innerHTML: '',
    querySelectorAll(sel) {
      if (!this.innerHTML.includes(sel.replace(/[\[\]]/g, ''))) return [];
      const el = {
        dataset: {},
        style: {},
        classList: { add() {}, remove() {} },
        addEventListener(ev, fn) {
          listeners.set(`${sel}:${ev}`, fn);
        }
      };
      const uidMatch = this.innerHTML.match(/data-inv-uid="([^"]+)"/);
      if (uidMatch) {
        el.dataset.invUid = uidMatch[1];
        el.dataset.invInspect = uidMatch[1];
      }
      return [el];
    }
  };
  return {
    ...SheetInventoryViewMethods,
    els: { sheetInventoryList: listEl },
    listeners,
    escapeHtml: (v) => String(v || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    getItemCategory: (k) => (k === 'ability' ? 'ability' : k === 'consumable' ? 'consumable' : 'equipment'),
    renderItemIconBadge: (it) => `<button type="button" data-use-inv="${it.uid}">ICON</button>`,
    renderItemIconSvg: () => '<svg></svg>',
    showActionToast() {},
    openListContextMenu() {}
  };
}

test('S2: SheetInventoryView renders Read view on inspect without consuming charges, and hides Editar for players/preview', () => {
  const tok = setupToken();
  const { item } = Service.equipItemToToken(tok.id, {
    key: 'power-1',
    name: 'Golpe de Trueno',
    kind: 'ability',
    usageMode: 'charges',
    maxUses: 3,
    formula: '1d20+@str',
    message: 'Impacta con fuerza sónica y empuja 3m.',
    passives: [{ target: 'ac', value: 1 }]
  });
  const view = createMockInventoryView();
  view.renderSheetInventory(tok, 'ability', true);
  assert.ok(view.els.sheetInventoryList.innerHTML.includes(`data-inv-inspect="${item.uid}"`));

  // Clicking row opens Read view without decrementing uses
  const clickInspect = view.listeners.get('[data-inv-inspect]:click');
  assert.equal(typeof clickInspect, 'function');
  clickInspect({ target: { closest: () => null }, stopPropagation() {} });
  assert.equal(item.uses, 3);
  assert.equal(view.inspectingInvUid, item.uid);
  assert.ok(view.els.sheetInventoryList.innerHTML.includes('Impacta con fuerza sónica y empuja 3m.'));
  assert.ok(view.els.sheetInventoryList.innerHTML.includes('data-inv-back'));
  assert.ok(view.els.sheetInventoryList.innerHTML.includes('data-inv-toggle-active'));
  assert.ok(view.els.sheetInventoryList.innerHTML.includes('data-inv-edit'));

  // Player preview hides Editar
  Service.state.playerPreview = true;
  view.renderSheetInventory(tok, 'ability', true);
  assert.ok(!view.els.sheetInventoryList.innerHTML.includes('data-inv-edit'));

  // Player role hides Editar
  Service.state.playerPreview = false;
  Service.state.role = 'player';
  view.renderSheetInventory(tok, 'ability', true);
  assert.ok(!view.els.sheetInventoryList.innerHTML.includes('data-inv-edit'));
});

test('S3: openTokenItemEditor populates customItemForm for GM and guards against non-GM', () => {
  const tok = setupToken();
  const { item } = Service.equipItemToToken(tok.id, {
    key: 'base-1',
    name: 'Maza rúnica',
    kind: 'equipment',
    usageMode: 'charges',
    maxUses: 3,
    formula: '1d8',
    message: 'Brilla con runas.'
  });

  const folderClasses = new Set();
  let openedForm = false;
  const mockCompendiumView = {
    ...CompendiumViewMethods,
    compendiumTab: 'actors',
    itemIconDefs: { shield: ['Escudo'], sword: ['Espada'] },
    els: {
      lblCustomItemFormTitle: { textContent: '' },
      inpCustomItemName: { value: '' },
      selCustomItemKind: { value: '' },
      inpCustomItemMaxUses: { value: '' },
      inpCustomItemFolder: {
        value: '',
        classList: {
          add: (c) => folderClasses.add(c),
          remove: (c) => folderClasses.delete(c),
          toggle: (c, force) => (force === undefined ? (folderClasses.has(c) ? folderClasses.delete(c) : folderClasses.add(c)) : (force ? folderClasses.add(c) : folderClasses.delete(c)))
        }
      },
      customItemForm: {},
      btnToggleCustomToken: {}
    },
    getItemCategory: (k) => (k === 'ability' ? 'ability' : k === 'consumable' ? 'consumable' : 'equipment'),
    getDefaultItemIcon: () => 'shield',
    syncCustomItemUsageSeg() {},
    loadItemIntoCreatorBlocks() {},
    renderCustomColorGrids() {},
    renderCustomItemIconGrid() {},
    openCompendiumForm() {
      openedForm = true;
      mockCompendiumView.els.lblCustomItemFormTitle.textContent = 'Nuevo complemento';
    }
  };

  // Non-GM blocked
  Service.state.role = 'player';
  mockCompendiumView.openTokenItemEditor(tok.id, item.uid);
  assert.equal(openedForm, false);
  assert.equal(mockCompendiumView.editingTokenItem, undefined);

  // GM opens editor in centered modal without mutating drawerOpen / journalOpen
  Service.state.role = 'gm';
  Service.state.drawerOpen = false;
  Service.state.journalOpen = true;
  mockCompendiumView.openTokenItemEditor(tok.id, item.uid);
  assert.equal(openedForm, true);
  assert.deepEqual(mockCompendiumView.editingTokenItem, { tokenId: tok.id, invUid: item.uid });
  assert.equal(mockCompendiumView.editingCompendiumKey, null);
  assert.equal(mockCompendiumView.compendiumTab, 'items');
  assert.equal(Service.state.drawerOpen, false);
  assert.equal(Service.state.journalOpen, true);
  assert.equal(mockCompendiumView.els.lblCustomItemFormTitle.textContent, `Editar en ${tok.name}`);
  assert.equal(mockCompendiumView.els.inpCustomItemName.value, 'Maza rúnica');
  assert.ok(folderClasses.has('hidden'));

  // saveCustomItem preserves formula passives too and derives formula badge
  const formulaItem = Service.saveCustomItem({
    name: 'Túnica ágil',
    kind: 'equipment',
    passives: [{ target: 'ac', value: 0, formula: '@dex' }]
  });
  assert.deepEqual(formulaItem.passives, [{ target: 'ac', value: 0, formula: '@dex' }]);
  assert.equal(formulaItem.badge, '@dex Defensa');
});

test('Review fix: removing all passives via updateTokenInventoryItem does not resurrect legacy statBonus', () => {
  const tok = setupToken();
  const { item } = Service.equipItemToToken(tok.id, {
    key: 'shield-res',
    name: 'Escudo viejo',
    kind: 'equipment',
    acBonus: 2,
    statBonus: 2,
    passives: [{ target: 'ac', value: 2 }]
  });
  assert.equal(tok.ac, 16);

  const updated = Service.updateTokenInventoryItem(tok.id, item.uid, { passives: [] });
  assert.ok(updated);
  assert.deepEqual(updated.passives, []);
  assert.equal(updated.statBonus, 0);
  assert.equal(updated.acBonus, 0);
  assert.equal(tok.ac, 14);

  Service.toggleTokenInventoryItemActive(tok.id, item.uid, false);
  Service.toggleTokenInventoryItemActive(tok.id, item.uid, true);
  assert.equal(tok.ac, 14);
});

test('Review fix: submitCustomItemForm routes editingTokenItem to instance update and otherwise saves to Baúl', () => {
  const tok = setupToken();
  const base = Service.saveCustomItem({ key: 'base-x', name: 'Daga base', kind: 'equipment', formula: '1d4' });
  const { item } = Service.equipItemToToken(tok.id, base);

  let resetCalled = 0;
  let closedCalled = 0;
  const toasts = [];
  const view = {
    ...CompendiumViewMethods,
    editingTokenItem: { tokenId: tok.id, invUid: item.uid },
    editingCompendiumKey: null,
    selectedItemIcon: 'dagger',
    selectedItemColor: '#3b82f6',
    els: {
      inpCustomItemName: { value: 'Daga +1' },
      selCustomItemKind: { value: 'equipment' },
      inpCustomItemMsg: { value: 'Mágica' },
      inpCustomItemFolder: { value: '' }
    },
    parseMaxUsesInput: () => ({ usageMode: 'permanent', maxUses: 0, maxUsesFormula: '' }),
    getCreatorPayload: () => ({ passives: [], steps: [{ type: 'roll', rollKind: 'self', formula: '1d4+1' }] }),
    resetItemCreatorBlocks: () => { resetCalled += 1; },
    showActionToast: (m) => { toasts.push(m); }
  };

  view.submitCustomItemForm(() => { closedCalled += 1; });
  assert.equal(resetCalled, 1);
  assert.equal(closedCalled, 1);
  assert.equal(item.name, 'Daga +1');
  assert.equal(Service.state.customItems.find((x) => x.key === 'base-x').name, 'Daga base');
  assert.equal(toasts[0], 'Daga +1 actualizado en ficha.');

  view.editingTokenItem = null;
  view.els.inpCustomItemName.value = 'Nueva Poción';
  view.els.selCustomItemKind.value = 'consumable';
  view.els.inpCustomItemFolder.value = 'Alquimia';
  view.submitCustomItemForm(() => { closedCalled += 1; });
  assert.ok(Service.state.customItems.some((x) => x.name === 'Nueva Poción' && x.folder === 'Alquimia'));
  assert.equal(toasts[1], 'Nueva Poción guardado en Complementos.');
});


