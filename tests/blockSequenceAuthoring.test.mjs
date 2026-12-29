import test from 'node:test';
import assert from 'node:assert/strict';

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

const { Selector } = await import('../js/core/selector.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { createInitialState } = await import('../js/core/model.js?v=20261227a1');
const { inferBlockArchetype } = await import('../js/utils/blockArchetypeModel.js?v=20261227a1');
const { BlockInspectorViewMethods } = await import('../js/ui/blockInspectorView.js?v=20261227a1');
const { SheetBlocksViewMethods } = await import('../js/ui/sheetBlocksView.js?v=20261227a1');
const { BlockSequenceEditorViewMethods } = await import('../js/ui/blockSequenceEditorView.js?v=20261227a1');
const { FormulaHelperViewMethods } = await import('../js/ui/formulaHelperView.js?v=20261227a1');

function makeInspectorCtx() {
  return {
    ...BlockInspectorViewMethods,
    ...BlockSequenceEditorViewMethods,
    ...FormulaHelperViewMethods,
    escapeHtml(s) {
      return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }
  };
}

function makeSheetCtx() {
  return {
    ...SheetBlocksViewMethods,
    escapeHtml(s) {
      return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }
  };
}

const SAMPLE_STEPS = [
  { type: 'targets', shape: 'targets', maxTargets: 1 },
  { type: 'roll', rollKind: 'self', label: 'Ataque vs CA', formula: '1d20+@fue+@nivel', resultMode: 'inherit', allowHpAction: false },
  { type: 'roll', rollKind: 'self', label: 'Daño CaC', formula: '@dado_cac+@fue', resultMode: 'sum', allowHpAction: true },
  { type: 'modify', effectMode: 'damage', targetScope: 'targets', resourceKey: 'hp', amount: 0 }
];

test('Selector.normalizeSheetBlock preserves and normalizes sequence fields on number and text blocks', () => {
  const numBlk = Selector.normalizeSheetBlock({
    id: '13a_dado_cac',
    kind: 'number',
    key: 'dado_cac',
    label: 'CaC',
    valueMode: 'die',
    rollMode: 'sequence',
    sequenceName: '  Ataque CaC  ',
    tags: ['Melee', 'escalation', 'melee'],
    steps: SAMPLE_STEPS
  });
  assert.equal(numBlk.rollMode, 'sequence');
  assert.equal(numBlk.sequenceName, 'Ataque CaC');
  assert.deepEqual(numBlk.tags, ['melee', 'escalation']);
  assert.equal(numBlk.steps.length, 4);
  assert.equal(numBlk.steps[0].type, 'targets');
  assert.equal(numBlk.steps[3].type, 'modify');

  const textBlk = Selector.normalizeSheetBlock({
    id: 'txt_atk',
    kind: 'text',
    key: 'ataque_especial',
    label: 'Golpe Poderoso',
    textMode: 'fixed',
    clickAction: 'sequence',
    sequenceName: 'Golpe Poderoso',
    tags: ['arma', 'Melee'],
    steps: [
      { type: 'roll', rollKind: 'self', label: 'Ataque', formula: '1d20+@fue' },
      { type: 'modify', effectMode: 'damage', targetScope: 'targets', resourceKey: 'hp', amount: 0 }
    ]
  });
  assert.equal(textBlk.clickAction, 'sequence');
  assert.equal(textBlk.sequenceName, 'Golpe Poderoso');
  assert.deepEqual(textBlk.tags, ['arma', 'melee']);
  assert.equal(textBlk.steps.length, 2);
});

test('inferBlockArchetype returns custom for number rollMode=sequence and text clickAction=sequence', () => {
  assert.equal(
    inferBlockArchetype({ id: 'b1', kind: 'number', valueMode: 'die', rollMode: 'sequence', steps: SAMPLE_STEPS }),
    'custom'
  );
  assert.equal(
    inferBlockArchetype({ id: 'b2', kind: 'number', valueMode: 'manual', rollMode: 'sequence', steps: SAMPLE_STEPS }),
    'custom'
  );
  assert.equal(
    inferBlockArchetype({ id: 't1', kind: 'text', textMode: 'fixed', clickAction: 'sequence', steps: SAMPLE_STEPS }),
    'custom'
  );
});

test('Service.addSystemBlock and Service.updateSystemBlock preserve sequence mode, steps, sequenceName, and tagsText', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.notify = () => {};
  try {
    const addedNum = Service.addSystemBlock('number', {
      label: 'CaC',
      tabId: 'header',
      valueMode: 'die',
      rollMode: 'sequence',
      sequenceName: 'Ataque CaC',
      tags: ['melee', 'escalation'],
      steps: SAMPLE_STEPS
    });
    assert.ok(addedNum);
    assert.equal(addedNum.rollMode, 'sequence');
    assert.equal(addedNum.sequenceName, 'Ataque CaC');
    assert.deepEqual(addedNum.tags, ['melee', 'escalation']);
    assert.equal(addedNum.steps.length, 4);

    // Regression: updating an unrelated field must not reset rollMode to 'base' or drop steps/tags
    const updatedUnrelated = Service.updateSystemBlock(addedNum.id, { compact: true, label: 'CaC*' });
    assert.equal(updatedUnrelated.rollMode, 'sequence');
    assert.equal(updatedUnrelated.sequenceName, 'Ataque CaC');
    assert.deepEqual(updatedUnrelated.tags, ['melee', 'escalation']);
    assert.equal(updatedUnrelated.steps.length, 4);

    const updatedTags = Service.updateSystemBlock(addedNum.id, { tagsText: 'Melee, Escalation, melee' });
    assert.deepEqual(updatedTags.tags, ['melee', 'escalation']);
    assert.equal(updatedTags.tagsText, undefined);

    const addedText = Service.addSystemBlock('text', {
      label: 'Embestida',
      tabId: 'attrs',
      textMode: 'fixed',
      clickAction: 'sequence',
      sequenceName: 'Embestida',
      tags: ['melee'],
      steps: [
        { type: 'targets', shape: 'targets', maxTargets: 1 },
        { type: 'roll', rollKind: 'self', label: 'Ataque', formula: '1d20+@fue' }
      ]
    });
    assert.equal(addedText.clickAction, 'sequence');
    assert.equal(addedText.steps.length, 2);

    const updatedText = Service.updateSystemBlock(addedText.id, { compact: true });
    assert.equal(updatedText.clickAction, 'sequence');
    assert.equal(updatedText.steps.length, 2);

    // Alias normalization, collision deduplication, and preservation across label rename
    const nvBlock = Service.addSystemBlock('number', { label: 'Nv', tabId: 'header', rollMode: 'none' });
    const otherBlock = Service.addSystemBlock('number', { label: 'Nivel', tabId: 'header', rollMode: 'none' });
    assert.equal(otherBlock.key, 'nivel');

    const withAlias = Service.updateSystemBlock(nvBlock.id, { alias: 'Nivel!' });
    assert.equal(withAlias.alias, 'nivel_2');
    const renamedKeepAlias = Service.updateSystemBlock(nvBlock.id, { label: 'Nvl' });
    assert.equal(renamedKeepAlias.alias, 'nivel_2');
    const clearedAlias = Service.updateSystemBlock(nvBlock.id, { alias: '' });
    assert.equal(clearedAlias.alias, undefined);
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
  }
});

test('BlockInspector renders sequence mode option and inline sequence editor with step controls', () => {
  const state = createInitialState();
  const prevState = Service.state;
  Service.state = state;
  try {
    const ctx = makeInspectorCtx();
    const numBlk = Selector.normalizeSheetBlock({
      id: 'blk_seq_num',
      kind: 'number',
      key: 'dado_cac',
      label: 'CaC',
      valueMode: 'die',
      rollMode: 'sequence',
      sequenceName: 'Ataque CaC',
      tags: ['melee'],
      steps: SAMPLE_STEPS
    });
    const fixedTargets = [{ id: 'header', label: 'Cabecera' }, { id: 'attrs', label: 'Atributos' }];
    const htmlNum = ctx.renderBlockInspector(state, numBlk, fixedTargets);
    assert.ok(!htmlNum.includes('[object Object]'));
    assert.match(htmlNum, /Obj \(1\) →/);
    assert.match(htmlNum, /value="sequence"/);
    assert.match(htmlNum, /Secuencia del bloque/);
    assert.match(htmlNum, /data-blk-seq-add="targets"/);
    assert.match(htmlNum, /data-blk-seq-add="roll"/);
    assert.match(htmlNum, /data-blk-seq-add="modify"/);
    assert.match(htmlNum, /data-b-rollkind=/);
    assert.match(htmlNum, /data-b-mcat=/);
    assert.match(htmlNum, /data-b-adv=/);
    assert.match(htmlNum, /data-fh-toggle=/);
    assert.ok(htmlNum.indexOf('Secuencia del bloque') > htmlNum.indexOf('data-blk-toggle-adv'));

    const textBlk = Selector.normalizeSheetBlock({
      id: 'blk_seq_txt',
      kind: 'text',
      key: 'embestida',
      label: 'Embestida',
      textMode: 'fixed',
      clickAction: 'sequence',
      sequenceName: 'Embestida',
      steps: [{ type: 'roll', rollKind: 'self', label: 'Ataque', formula: '1d20' }]
    });
    const htmlTxt = ctx.renderBlockInspector(state, textBlk, fixedTargets);
    assert.match(htmlTxt, /data-blk-clickaction="sequence"/);
    assert.match(htmlTxt, /Secuencia del bloque/);
    assert.match(htmlTxt, /data-blk-seq-add="roll"/);
    assert.match(htmlTxt, /data-b-rollkind=/);
    assert.ok(htmlTxt.indexOf('Secuencia del bloque') > htmlTxt.indexOf('data-blk-toggle-adv'));
    const stateNoTags = { ...state, systemConfig: { ...state.systemConfig, capabilities: { ...state.systemConfig.capabilities, tagsAndAlerts: false } } };
    const htmlTxtNoTags = ctx.renderBlockInspector(stateNoTags, textBlk, fixedTargets);
    assert.ok(!htmlTxtNoTags.includes('data-blk-edit="tagsText"'), 'Tags input should stay hidden when tagsAndAlerts is off and blk.tags is empty');

    const customNumBlk = Selector.normalizeSheetBlock({
      id: 'blk_custom_num',
      kind: 'number',
      key: 'espada',
      label: 'Espada',
      rollMode: 'custom',
      formula: '1d20+@fue'
    });
    const htmlCustomNum = ctx.renderBlockInspector(state, customNumBlk, fixedTargets);
    assert.ok(htmlCustomNum.indexOf('Fórmula propia de tirada') > htmlCustomNum.indexOf('data-blk-toggle-adv'));

    const freeResBlk = Selector.normalizeSheetBlock({
      id: 'blk_free_res',
      kind: 'resource',
      key: 'oro',
      label: 'Oro',
      maxMode: 'free',
      max: 0
    });
    const htmlFreeRes = ctx.renderBlockInspector(state, freeResBlk, fixedTargets);
    assert.ok(!htmlFreeRes.includes('Sin tope fijo'));

    const stateWithClase = {
      ...state,
      systemConfig: {
        ...state.systemConfig,
        sheetBlocks: [
          ...(state.systemConfig.sheetBlocks || []),
          { id: '13a_clase', kind: 'text', key: 'clase', label: 'Clase', textMode: 'select', options: ['Guerrero', 'Pícaro'] }
        ]
      }
    };
    const prevSvcState = Service.state;
    Service.state = stateWithClase;
    try {
      const calcResBlk = Selector.normalizeSheetBlock({
        id: '13a_hp',
        kind: 'resource',
        key: 'hp',
        label: 'PV',
        maxMode: 'calc',
        maxFormula: 'escala(@clase, Guerrero:8, Pícaro:6)'
      });
      const calcHtml = ctx.renderBlockInspector(stateWithClase, calcResBlk, fixedTargets);
      assert.match(calcHtml, /data-blk-calc-tok="escala\("/);
      assert.match(calcHtml, /data-blk-calc-tok="mediana\("/);
      assert.match(calcHtml, /data-blk-calc-tok="@clase"/);

      const nvBlk = Selector.normalizeSheetBlock({
        id: '13a_nivel',
        kind: 'number',
        key: 'nv',
        alias: 'nivel',
        label: 'Nv',
        rollMode: 'none'
      });
      const nvHtml = ctx.renderBlockInspector(stateWithClase, nvBlk, fixedTargets);
      assert.match(nvHtml, /data-blk-edit="alias"[^>]*value="nivel"/);

      ctx.blkFormulaHelperOpen = true;
      const customRollHtml = ctx.renderBlockInspector(stateWithClase, customNumBlk, fixedTargets);
      assert.match(customRollHtml, /data-blk-add-tok=/);
      assert.match(customRollHtml, /data-blk-add-step=/);
      assert.match(customRollHtml, /data-blk-add-stat="clase"/);
    } finally {
      Service.state = prevSvcState;
    }
  } finally {
    Service.state = prevState;
  }
});

test('SheetBlocks renders sequence trigger button for text blocks with clickAction=sequence', () => {
  const state = createInitialState();
  const prevState = Service.state;
  Service.state = state;
  try {
    const ctx = makeSheetCtx();
    const tok = { id: 'tok1', name: 'Guerrero', stats: {}, texts: {}, resources: [] };
    const textBlk = Selector.normalizeSheetBlock({
      id: 'blk_seq_txt',
      kind: 'text',
      key: 'embestida',
      label: 'Embestida',
      textMode: 'fixed',
      clickAction: 'sequence',
      sequenceName: 'Embestida',
      steps: [{ type: 'roll', rollKind: 'self', label: 'Ataque', formula: '1d20' }]
    });
    const fakeContainer = { innerHTML: '', querySelectorAll: () => [] };
    ctx.renderSheetBlocksInto(fakeContainer, [textBlk], tok, state.systemConfig);
    const html = fakeContainer.innerHTML;
    assert.match(html, /data-blk-seq-btn="blk_seq_txt"/);
    assert.match(html, /Embestida/);
  } finally {
    Service.state = prevState;
  }
});
