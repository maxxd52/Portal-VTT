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

const { createInitialState } = await import('../js/core/model.js?v=20261224c2');
const { Selector } = await import('../js/core/selector.js?v=20261224c2');
const { Service } = await import('../js/core/service.js?v=20261224c2');
const { BlockInspectorViewMethods } = await import('../js/ui/blockInspectorView.js?v=20261224c2');
const { SheetBlocksViewMethods } = await import('../js/ui/sheetBlocksView.js?v=20261224c2');

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

test('normalizeSheetBlock and resolveContainerMaxSlots handle fixed, formula, and unlimited slots', () => {
  const unlimited = Selector.normalizeSheetBlock({ id: 'c0', kind: 'container', key: 'mochila' });
  assert.equal(unlimited.maxSlots, 0);
  assert.equal(unlimited.maxSlotsFormula, '');

  const state = createInitialState();
  state.systemConfig.sheetBlocks = [
    { id: 'b-fue', kind: 'number', key: 'fue', label: 'Fuerza', valueMode: 'manual' },
    { id: 'b-con', kind: 'number', key: 'con', label: 'Constitución', valueMode: 'manual' },
    { id: 'c-fixed', kind: 'container', key: 'prep', maxSlots: 10 },
    { id: 'c-fue', kind: 'container', key: 'equipo', maxSlotsFormula: '@fue' },
    { id: 'c-expr', kind: 'container', key: 'carga', maxSlotsFormula: '10+@con' }
  ];
  const tok = { id: 't1', stats: { fue: 14, con: 2 } };

  assert.equal(Selector.resolveContainerMaxSlots(state, tok, unlimited), 0);
  assert.equal(Selector.resolveContainerMaxSlots(state, tok, state.systemConfig.sheetBlocks[2]), 10);
  assert.equal(Selector.resolveContainerMaxSlots(state, tok, state.systemConfig.sheetBlocks[3]), 14);
  assert.equal(Selector.resolveContainerMaxSlots(state, tok, state.systemConfig.sheetBlocks[4]), 12);
});

test('Service.updateSystemBlock persists maxSlots and maxSlotsFormula on container blocks', () => {
  Service.state = createInitialState();
  Service.listeners = [];
  Service.state.systemConfig.sheetBlocks = [
    { id: 'c1', kind: 'container', key: 'mochila', label: 'Mochila', tabId: 'attrs' }
  ];

  Service.updateSystemBlock('c1', { maxSlots: 8, maxSlotsFormula: '' });
  let blk = Selector.getSystemSheetBlocks(Service.state).find((b) => b.id === 'c1');
  assert.equal(blk.maxSlots, 8);
  assert.equal(blk.maxSlotsFormula, '');

  Service.updateSystemBlock('c1', { maxSlots: 0, maxSlotsFormula: '@fue' });
  blk = Selector.getSystemSheetBlocks(Service.state).find((b) => b.id === 'c1');
  assert.equal(blk.maxSlots, 0);
  assert.equal(blk.maxSlotsFormula, '@fue');
});

test('Inspector and SheetBlocks render container maxSlotsExpr, N/Max readout, and overload highlight', () => {
  Service.state = createInitialState();
  const cPlain = { id: 'c-plain', kind: 'container', key: 'notas', label: 'Notas', tabId: 'attrs' };
  const cSlots = { id: 'c-slots', kind: 'container', key: 'mochila', label: 'Mochila', tabId: 'attrs', maxSlots: 10 };
  const cOver = { id: 'c-over', kind: 'container', key: 'cinturon', label: 'Cinturón', tabId: 'attrs', maxSlots: 2 };
  Service.state.systemConfig.sheetBlocks = [cPlain, cSlots, cOver];

  const inspCtx = { ...BlockInspectorViewMethods, escapeHtml: esc };
  const plainInsp = inspCtx.renderBlockInspector(Service.state, cPlain, [{ id: 'attrs', label: 'Atributos' }]);
  assert.match(plainInsp, /data-blk-toggle-adv="c-plain"/);
  assert.doesNotMatch(plainInsp, /data-blk-edit="maxSlotsExpr"/);

  const slotsInsp = inspCtx.renderBlockInspector(Service.state, cSlots, [{ id: 'attrs', label: 'Atributos' }]);
  assert.match(slotsInsp, /data-blk-edit="maxSlotsExpr"/);

  const sheetCtx = {
    ...SheetBlocksViewMethods,
    escapeHtml: esc,
    getItemCategory: (kind) => kind,
    renderInventoryItemCard: (it) => `<div>${it.name}</div>`
  };
  const tok = {
    id: 't1',
    name: 'Delver',
    inventory: [
      { uid: '1', name: 'Antorcha', kind: 'c-plain' },
      { uid: '2', name: 'Cuerda', kind: 'c-plain' },
      { uid: '3', name: 'Espada', kind: 'c-slots' },
      { uid: '4', name: 'Escudo', kind: 'c-slots' },
      { uid: '5', name: 'Poción 1', kind: 'c-over' },
      { uid: '6', name: 'Poción 2', kind: 'c-over' },
      { uid: '7', name: 'Poción 3', kind: 'c-over' }
    ]
  };
  const box = { innerHTML: '', querySelectorAll: () => [] };
  sheetCtx.renderSheetBlocksInto(box, [cPlain, cSlots, cOver], tok, Service.state.systemConfig);
  assert.match(box.innerHTML, />2<\/span>/);
  assert.match(box.innerHTML, />2\/10<\/span>/);
  assert.match(box.innerHTML, /Sobrecarga \(3\/2 ranuras\)/);
  assert.match(box.innerHTML, /text-rose-300/);
});
