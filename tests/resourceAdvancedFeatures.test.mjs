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

test('normalizeSheetBlock normalizes resStyle=clock, hasTemp, and startEmpty with legacy defaults', () => {
  const legacy = Selector.normalizeSheetBlock({ id: 'r1', kind: 'resource', key: 'hp', max: 20 });
  assert.equal(legacy.hasTemp, false);
  assert.equal(legacy.startEmpty, false);
  assert.equal(legacy.resStyle, 'auto');

  const clk = Selector.normalizeSheetBlock({
    id: 'r2',
    kind: 'resource',
    key: 'estres',
    max: 6,
    resStyle: 'clock',
    hasTemp: true,
    startEmpty: true
  });
  assert.equal(clk.resStyle, 'clock');
  assert.equal(clk.hasTemp, true);
  assert.equal(clk.startEmpty, true);
});

test('setTokenResourceTemp and damage absorption work for both HP and custom resources', () => {
  Service.state = createInitialState();
  Service.listeners = [];
  Service.state.systemConfig.sheetBlocks = [
    { id: 'res-hp', kind: 'resource', key: 'hp', label: 'HP', max: 20, hasTemp: true },
    { id: 'res-sh', kind: 'resource', key: 'barrera', label: 'Barrera', max: 10, hasTemp: true }
  ];
  Service.state.tokens = [
    {
      id: 't1',
      name: 'Vanguard',
      hp: 20,
      maxHp: 20,
      resources: [{ id: 'res-sh', name: 'Barrera', cur: 10, max: 10 }]
    }
  ];

  Service.setTokenResourceTemp('t1', 'hp', 5);
  assert.equal(Service.state.tokens[0].tempHp, 5);

  Service.adjustTokenHp('t1', -3);
  assert.equal(Service.state.tokens[0].tempHp, 2);
  assert.equal(Service.state.tokens[0].hp, 20);

  Service.adjustTokenHp('t1', -5);
  assert.equal(Service.state.tokens[0].tempHp, 0);
  assert.equal(Service.state.tokens[0].hp, 17);

  Service.adjustTokenHp('t1', 2);
  assert.equal(Service.state.tokens[0].hp, 19);
  assert.equal(Service.state.tokens[0].tempHp, 0);

  Service.setTokenResourceTemp('t1', 'res-sh', 4);
  assert.equal(Service.state.tokens[0].resources[0].temp, 4);
  Service.adjustTokenResource('t1', 'res-sh', -6);
  assert.equal(Service.state.tokens[0].resources[0].temp, 0);
  assert.equal(Service.state.tokens[0].resources[0].cur, 8);
});

test('startEmpty=true seeds new token resources and ensureTokRes at 0', async () => {
  Service.state = createInitialState();
  Service.listeners = [];
  Service.state.systemConfig.sheetBlocks = [
    { id: 'res-mana', kind: 'resource', key: 'mana', label: 'Maná', max: 8, startEmpty: false },
    { id: 'res-stress', kind: 'resource', key: 'estres', label: 'Estrés', max: 6, startEmpty: true, resStyle: 'clock' }
  ];

  const created = await Service.spawnActorFromTemplate({ name: 'Scoundrel' }, 100, 100);
  const manaRes = created.resources.find((r) => r.id === 'res-mana');
  const stressRes = created.resources.find((r) => r.id === 'res-stress');
  assert.equal(manaRes.cur, 8);
  assert.equal(stressRes.cur, 0);

  const bareTok = { id: 't-bare', name: 'Bare', hp: 10, maxHp: 10, resources: [] };
  const sheetCtx = { ...SheetBlocksViewMethods, escapeHtml: esc };
  const box = { innerHTML: '', querySelectorAll: () => [] };
  sheetCtx.renderSheetBlocksInto(box, Service.state.systemConfig.sheetBlocks, bareTok, Service.state.systemConfig);
  const ensuredStress = bareTok.resources.find((r) => r.id === 'res-stress');
  assert.equal(ensuredStress.cur, 0);

  Service.state.tokens = [{ id: 't-existing', name: 'Existing', hp: 10, maxHp: 10, resources: [] }];
  Service.addSystemBlock('resource', {
    tabId: 'attrs',
    label: 'Corrupción',
    max: 6,
    resStyle: 'clock',
    startEmpty: true
  });
  const addedRes = Service.state.tokens[0].resources.find((r) => r.name === 'Corrupción');
  assert.equal(addedRes.cur, 0);
});

test('Inspector and SheetBlocks render clock option, hasTemp/startEmpty flags, +Temp input, and radial clock SVG', () => {
  Service.state = createInitialState();
  const hpBlk = { id: 'res-hp', kind: 'resource', key: 'hp', label: 'HP', tabId: 'attrs', max: 20, resStyle: 'bar', hasTemp: true };
  const plainBlk = { id: 'res-mp', kind: 'resource', key: 'mp', label: 'MP', tabId: 'attrs', max: 10, resStyle: 'bar', hasTemp: false };
  const clkBlk = { id: 'res-clk', kind: 'resource', key: 'reloj', label: 'Reloj', tabId: 'attrs', max: 6, resStyle: 'clock', startEmpty: true };
  Service.state.systemConfig.sheetBlocks = [hpBlk, plainBlk, clkBlk];

  const inspCtx = { ...BlockInspectorViewMethods, escapeHtml: esc };
  inspCtx.sysInspectorAdvState = { 'res-hp': true };
  const inspHtml = inspCtx.renderBlockInspector(Service.state, hpBlk, [{ id: 'attrs', label: 'Atributos' }]);
  assert.match(inspHtml, /value="clock"/);
  assert.match(inspHtml, /data-blk-flag="hasTemp"/);
  assert.match(inspHtml, /data-blk-flag="startEmpty"/);

  const sheetCtx = { ...SheetBlocksViewMethods, escapeHtml: esc };
  const box = { innerHTML: '', querySelectorAll: () => [] };
  const tok = {
    id: 't1',
    name: 'Hero',
    hp: 15,
    maxHp: 20,
    tempHp: 4,
    resources: [
      { id: 'res-mp', name: 'MP', cur: 10, max: 10 },
      { id: 'res-clk', name: 'Reloj', cur: 2, max: 6 }
    ]
  };
  sheetCtx.renderSheetBlocksInto(box, [hpBlk, plainBlk, clkBlk], tok, Service.state.systemConfig);
  assert.match(box.innerHTML, /data-blk-res-temp="res-hp"/);
  assert.doesNotMatch(box.innerHTML, /data-blk-res-temp="res-mp"/);
  assert.match(box.innerHTML, /data-blk-res-clock="res-clk"/);
  assert.match(box.innerHTML, /<path /);

  const compactClockBox = { innerHTML: '', querySelectorAll: () => [] };
  sheetCtx.renderSheetBlocksInto(
    compactClockBox,
    [{ ...clkBlk, compact: true }],
    tok,
    Service.state.systemConfig
  );
  assert.doesNotMatch(compactClockBox.innerHTML, /portal-res-bg-fill/);
});
