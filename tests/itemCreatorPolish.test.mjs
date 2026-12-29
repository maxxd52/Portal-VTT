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

const { Selector } = await import('../js/core/selector.js?v=20261227a1');
const { sanitizeItemPassives } = await import('../js/utils/sheetSchemaSelector.js?v=20261227a1');
const { findEmptyAlertBlockIndices } = await import('../js/utils/rollAlertsModel.js?v=20261227a1');

test('findEmptyAlertBlockIndices identifies alert passive blocks missing passiveNote', () => {
  assert.equal(typeof findEmptyAlertBlockIndices, 'function');
  assert.deepEqual(findEmptyAlertBlockIndices(null), []);
  const blocks = [
    { type: 'modify', effectMode: 'passive', passiveMode: 'stat', passiveTarget: 'ac', passiveValue: 2 },
    { type: 'roll', rollKind: 'self', label: 'Ataque', formula: '1d20' },
    { type: 'modify', effectMode: 'passive', passiveMode: 'alert', passiveNote: 'Con ventaja', passiveBonusFormula: '+2d6' },
    { type: 'modify', effectMode: 'passive', passiveMode: 'alert', passiveNote: '   ', passiveBonusFormula: '+2d6' },
    { type: 'modify', effectMode: 'passive', passiveMode: 'alert', passiveNote: '' }
  ];
  assert.deepEqual(findEmptyAlertBlockIndices(blocks), [3, 4]);
});

test('sanitizeItemPassives and normalizeItemSchema preserve alert with bonusFormula when note is empty, but drop empty-note/empty-bonus', () => {
  const sanitized = sanitizeItemPassives([
    { mode: 'alert', scope: 'all', note: '   ', bonusFormula: '+2d6' },
    { mode: 'alert', scope: 'all', note: '', bonusFormula: '2d6' },
    { mode: 'alert', scope: 'str', note: '   ' }
  ]);
  assert.equal(sanitized.length, 2);
  assert.equal(sanitized[0].note, 'Bono +2d6');
  assert.equal(sanitized[0].bonusFormula, '+2d6');
  assert.equal(sanitized[1].note, 'Bono 2d6');

  const norm = Selector.normalizeItemSchema({
    name: 'Amuleto',
    passives: [
      { mode: 'alert', scope: 'all', note: '   ', bonusFormula: '+1d4' },
      { mode: 'alert', scope: 'str', note: '   ' }
    ],
    steps: [
      { type: 'modify', effectMode: 'passive', passiveMode: 'alert', passiveScope: 'dex', passiveNote: '', passiveBonusFormula: '+2' }
    ]
  });
  assert.equal(norm.passives.length, 2);
  assert.equal(norm.passives[0].note, 'Bono +1d4');
  assert.equal(norm.passives[1].note, 'Bono +2');
});

test('app.html #customItemForm uses single scroll body and pinned footer outside scroll body', () => {
  const html = fs.readFileSync(path.resolve('app.html'), 'utf8');
  const formMatch = html.match(/<form id="customItemForm"[\s\S]*?<\/form>/);
  assert.ok(formMatch, '#customItemForm should exist in app.html');
  const formHtml = formMatch[0];

  assert.match(formHtml, /<form id="customItemForm"[^>]*overflow-hidden/);
  assert.match(formHtml, /data-item-form-body[^>]*overflow-y-auto/);

  const blocksListMatch = formHtml.match(/id="customItemBlocksList"[^>]*>/);
  assert.ok(blocksListMatch, '#customItemBlocksList should exist');
  assert.doesNotMatch(blocksListMatch[0], /overflow-y-auto/);

  const bodyEndIdx = formHtml.lastIndexOf('</div>', formHtml.indexOf('id="inpCustomItemFolder"'));
  assert.ok(bodyEndIdx > 0, 'body wrapper should close before folder/save footer');
  assert.match(formHtml.slice(bodyEndIdx), /shrink-0[\s\S]*id="inpCustomItemFolder"[\s\S]*type="submit"/);

  const cancelMatch = formHtml.match(/id="btnCancelCustomItem"[^>]*>/);
  const maxUsesHelperMatch = formHtml.match(/id="btnToggleMaxUsesFormulaHelper"[^>]*>/);
  assert.ok(cancelMatch && /\bmin-h-6\b/.test(cancelMatch[0]));
  assert.ok(maxUsesHelperMatch && /\bmin-w-6\b/.test(maxUsesHelperMatch[0]) && /\bmin-h-6\b/.test(maxUsesHelperMatch[0]));
});

test('itemCreatorView.js and formulaHelperView.js widen formula inputs and enforce 24x24px touch targets', () => {
  const creatorSrc = fs.readFileSync(path.resolve('js/ui/itemCreatorView.js'), 'utf8')
    + '\n' + fs.readFileSync(path.resolve('js/ui/blockSequenceEditorView.js'), 'utf8');
  const helperSrc = fs.readFileSync(path.resolve('js/ui/formulaHelperView.js'), 'utf8');

  assert.doesNotMatch(creatorSrc, /\bw-16\b/, 'w-16 should be removed from itemCreatorView.js');
  assert.doesNotMatch(creatorSrc, /\bw-5\s+h-5\b/, 'w-5 h-5 should be upgraded to w-6 h-6 in itemCreatorView.js');

  assert.match(creatorSrc, /data-b-pbonus="\$\{idx\}"[^>]*\bw-24\b/);
  assert.match(creatorSrc, /data-b-pval="\$\{idx\}"[^>]*\bw-24\b/);
  assert.match(creatorSrc, /data-b-dc="\$\{idx\}"[^>]*\bw-24\b/);
  assert.match(creatorSrc, /data-b-radius="\$\{idx\}"[^>]*\bw-20\b/);

  assert.match(creatorSrc, /data-b-del="\$\{idx\}"[^>]*\bw-6 h-6\b/);
  assert.match(creatorSrc, /data-b-up="\$\{idx\}"[^>]*\bw-6 h-6\b/);
  assert.match(creatorSrc, /data-b-down="\$\{idx\}"[^>]*\bw-6 h-6\b/);

  assert.match(helperSrc, /data-fh-toggle="[^"]*"[^>]*\bmin-w-6 min-h-6\b/);
  assert.match(helperSrc, /data-b-adv="\$\{idx\}"[^>]*\bmin-w-6 min-h-6\b/);
});

test('validateCreatorBlocks blocks empty alert notes, marks aria-invalid, and addCreatorBlock scrolls passives separately', async () => {
  const { FormulaHelperViewMethods } = await import('../js/ui/formulaHelperView.js?v=20261227a1');
  const creatorSrc = fs.readFileSync(path.resolve('js/ui/itemCreatorView.js'), 'utf8')
    + '\n' + fs.readFileSync(path.resolve('js/ui/blockSequenceEditorView.js'), 'utf8');
  assert.match(creatorSrc, /type === 'passive'[\s\S]*?customItemPassivesList/);

  const attrs = new Map();
  const classes = new Set();
  let focused = false;
  let toastMsg = '';
  const mockInput = {
    setAttribute(k, v) { attrs.set(k, v); },
    classList: { add: (...c) => c.forEach((x) => classes.add(x)) },
    scrollIntoView() {},
    focus() { focused = true; }
  };
  const ctx = {
    ...FormulaHelperViewMethods,
    creatorBlocks: [{ type: 'modify', effectMode: 'passive', passiveMode: 'alert', passiveNote: '   ', passiveBonusFormula: '+2d6' }],
    els: { customItemForm: { querySelector: (sel) => (sel === '#ic-pnote-0' ? mockInput : null) } },
    showActionToast(msg) { toastMsg = msg; }
  };

  assert.equal(ctx.validateCreatorBlocks(), false);
  assert.equal(attrs.get('aria-invalid'), 'true');
  assert.equal(classes.has('ring-rose-400'), true);
  assert.equal(focused, true);
  assert.match(toastMsg, /recordatorio/i);

  ctx.creatorBlocks[0].passiveNote = 'Con ventaja';
  assert.equal(ctx.validateCreatorBlocks(), true);

  const safeCtx = { ...FormulaHelperViewMethods, creatorBlocks: [{ type: 'modify', effectMode: 'passive', passiveMode: 'alert', passiveNote: '' }] };
  assert.equal(safeCtx.validateCreatorBlocks(), false);
});
