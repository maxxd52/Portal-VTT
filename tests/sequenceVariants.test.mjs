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
const {
  normalizeVariantMode,
  normalizeVariantRequires,
  normalizeItemVariants,
  resolveVisibleVariants,
  resolveInitialVariant,
  formatVariantRequirement
} = await import('../js/utils/sequenceVariantsModel.js?v=20261227a1');

test('normalizeVariantMode and normalizeVariantRequires enforce clean defaults', () => {
  assert.equal(normalizeVariantMode('select'), 'select');
  assert.equal(normalizeVariantMode('choose'), 'choose');
  assert.equal(normalizeVariantMode('other'), 'choose');

  assert.equal(normalizeVariantRequires(null), null);
  assert.equal(normalizeVariantRequires({ key: '', min: 3 }), null);
  assert.equal(normalizeVariantRequires({ key: 'nivel', min: 0 }), null);
  assert.equal(normalizeVariantRequires({ key: 'nivel', min: -2 }), null);
  assert.deepEqual(normalizeVariantRequires({ key: 'nivel', min: 3.4 }), { key: 'nivel', min: 3 });
});

test('normalizeItemVariants generates unique IDs, default labels, and preserves requires', () => {
  assert.deepEqual(normalizeItemVariants([]), []);
  const res = normalizeItemVariants([
    { label: '', steps: [{ type: 'roll', formula: '1d8' }] },
    { label: 'Dos manos', steps: [{ type: 'roll', formula: '1d10' }], requires: { key: 'fue', min: 2 } },
    { label: 'Dos manos', steps: [{ type: 'roll', formula: '1d12' }], requires: { key: '', min: 5 } }
  ]);
  assert.equal(res.length, 3);
  assert.equal(res[0].id, 'base');
  assert.equal(res[0].label, 'Base');
  assert.equal(res[1].id, 'dos-manos');
  assert.deepEqual(res[1].requires, { key: 'fue', min: 2 });
  assert.equal(res[2].id, 'dos-manos-2');
  assert.equal(res[2].requires, undefined);
});

test('resolveVisibleVariants gates by stat, resource, __uses__, and falls back to base', () => {
  const variants = normalizeItemVariants([
    { id: 'nv1', label: 'Nv 1', steps: [{ type: 'roll', formula: '1d6' }] },
    { id: 'nv3', label: 'Nv 3', steps: [{ type: 'roll', formula: '3d6' }], requires: { key: 'nivel', min: 3 } },
    { id: 'mana3', label: 'Potenciado', steps: [{ type: 'roll', formula: '4d6' }], requires: { key: 'mana', min: 3 } },
    { id: 'cargas3', label: 'Descarga', steps: [{ type: 'roll', formula: '5d6' }], requires: { key: '__uses__', min: 3 } }
  ]);

  const lowActor = { stats: { nivel: 1 }, resources: { mana: { val: 2, max: 5 } } };
  const lowItem = { usageMode: 'charges', uses: 2 };
  assert.deepEqual(
    resolveVisibleVariants(variants, { actor: lowActor, item: lowItem }).map((v) => v.id),
    ['nv1']
  );

  const highActor = { stats: { nivel: 3 }, resources: { mana: { val: 3, max: 5 } } };
  const highItem = { usageMode: 'charges', uses: 3 };
  assert.deepEqual(
    resolveVisibleVariants(variants, { actor: highActor, item: highItem }).map((v) => v.id),
    ['nv1', 'nv3', 'mana3', 'cargas3']
  );

  // Permanent items always satisfy __uses__
  assert.deepEqual(
    resolveVisibleVariants(variants, { actor: lowActor, item: { usageMode: 'permanent' } }).map((v) => v.id),
    ['nv1', 'cargas3']
  );

  // Anti-lockout: if all variants fail their requirement, falls back to [variants[0]]
  const allLocked = normalizeItemVariants([
    { id: 'v1', label: 'Base', steps: [], requires: { key: 'nivel', min: 5 } },
    { id: 'v2', label: 'Avanzado', steps: [], requires: { key: 'nivel', min: 8 } }
  ]);
  assert.deepEqual(
    resolveVisibleVariants(allLocked, { actor: lowActor }).map((v) => v.id),
    ['v1']
  );
});

test('resolveInitialVariant handles choose vs select modes and legacy steps', () => {
  const chooseItem = {
    variantMode: 'choose',
    variants: [
      { id: 'v1', label: '1 Mano', steps: [{ type: 'roll', formula: '1d8' }] },
      { id: 'v2', label: '2 Manos', steps: [{ type: 'roll', formula: '1d10' }], requires: { key: 'fue', min: 3 } }
    ]
  };
  const weak = resolveInitialVariant(chooseItem, { actor: { stats: { fue: 1 } } });
  assert.equal(weak.mode, 'choose');
  assert.equal(weak.showPicker, false);
  assert.equal(weak.activeVariant.id, 'v1');

  const strong = resolveInitialVariant(chooseItem, { actor: { stats: { fue: 4 } } });
  assert.equal(strong.showPicker, true);
  assert.equal(strong.visibleVariants.length, 2);

  const selectItem = {
    variantMode: 'select',
    activeVariantId: 'champ',
    variants: [
      { id: 'base', label: 'Base', steps: [{ type: 'roll', formula: '1d8' }] },
      { id: 'adv', label: 'Aventurero', steps: [{ type: 'roll', formula: '2d8' }], requires: { key: 'nivel', min: 2 } },
      { id: 'champ', label: 'Campeón', steps: [{ type: 'roll', formula: '3d8' }], requires: { key: 'nivel', min: 5 } }
    ]
  };
  const lvl5 = resolveInitialVariant(selectItem, { actor: { stats: { nivel: 5 } } });
  assert.equal(lvl5.mode, 'select');
  assert.equal(lvl5.showPicker, false);
  assert.equal(lvl5.activeVariant.id, 'champ');

  const lvl2 = resolveInitialVariant(selectItem, { actor: { stats: { nivel: 2 } } });
  assert.equal(lvl2.activeVariant.id, 'base');
  assert.equal(lvl2.showPicker, false);

  const legacy = resolveInitialVariant({ steps: [{ type: 'roll', formula: '1d6' }] });
  assert.equal(legacy.activeVariant.id, 'base');
  assert.equal(legacy.showPicker, false);
});

test('formatVariantRequirement formats stats, resources, and charges cleanly', () => {
  const opts = {
    stats: [{ key: 'fue', label: 'Fuerza' }],
    resources: [{ key: 'mana', label: 'Maná' }]
  };
  assert.equal(formatVariantRequirement({ key: '__uses__', min: 3 }, opts), 'Cargas ≥ 3');
  assert.equal(formatVariantRequirement({ key: 'fue', min: 2 }, opts), 'Fuerza ≥ 2');
  assert.equal(formatVariantRequirement({ key: 'mana', min: 4 }, opts), 'Maná ≥ 4');
  assert.equal(formatVariantRequirement({ key: 'hp', min: 10 }, opts), 'HP ≥ 10');
});

test('Selector.normalizeItemSchema normalizes variants, nested steps, variantMode, and activeVariantId', () => {
  const norm = Selector.normalizeItemSchema({
    name: 'Bola de Fuego',
    variantMode: 'select',
    activeVariantId: 'nv5',
    variants: [
      {
        id: 'nv3',
        label: 'Nv 3',
        steps: [
          { type: 'area', shape: 'circle', radiusCells: '3' },
          { type: 'save_request', statKey: 'des', dc: '14' }
        ]
      },
      {
        id: 'nv5',
        label: 'Nv 5',
        requires: { key: 'nivel', min: 5 },
        steps: [{ type: 'roll', formula: '10d6' }]
      }
    ]
  });

  assert.equal(norm.variantMode, 'select');
  assert.equal(norm.activeVariantId, 'nv5');
  assert.equal(norm.variants.length, 2);
  assert.equal(norm.variants[0].steps[0].type, 'targets');
  assert.equal(norm.variants[0].steps[1].type, 'roll');
  assert.equal(norm.variants[0].steps[1].rollKind, 'request');
  assert.deepEqual(norm.variants[1].requires, { key: 'nivel', min: 5 });
  assert.equal(norm.steps.length, 2);
});

test('Service integration: saveCustomItem, equipItemToToken, choose gating, and selectTokenItemVariant', () => {
  const prevState = Service.state;
  const prevNotify = Service.notify;
  const prevSync = Service.syncWorldToPeers;
  try {
    Service.state = createInitialState();
    Service.notify = () => {};
    Service.syncWorldToPeers = () => {};

    const saved = Service.saveCustomItem({
      name: 'Bola de Fuego',
      kind: 'spell',
      variantMode: 'choose',
      variants: [
        { id: 'nv3', label: 'Nv 3', steps: [{ type: 'roll', label: 'Daño', formula: '8d6', isDamage: true }] },
        { id: 'nv5', label: 'Nv 5', requires: { key: 'nivel', min: 5 }, steps: [{ type: 'roll', label: 'Daño', formula: '10d6', isDamage: true }] }
      ]
    });
    assert.equal(saved.variants.length, 2);
    assert.equal(saved.variantMode, 'choose');

    const tok = { id: 'tok-mage', name: 'Mago', hp: 20, maxHp: 20, stats: { nivel: 3 }, inventory: [] };
    Service.state.tokens = [tok];
    const { item: inv } = Service.equipItemToToken(tok.id, saved);
    assert.equal(inv.variants.length, 2);

    // At level 3, only Nv 3 meets requirement -> picker hidden, launches 8d6
    Service.startItemSequence(tok.id, inv, { invUid: inv.uid });
    assert.equal(Service.state.activeSequence.showVariantPicker, false);
    assert.equal(Service.state.activeSequence.activeVariantId, 'nv3');
    assert.equal(Service.state.activeSequence.steps[0].formula, '8d6');

    // At level 5, both meet requirement -> picker visible, switching variant updates steps
    tok.stats.nivel = 5;
    Service.startItemSequence(tok.id, inv, { invUid: inv.uid });
    assert.equal(Service.state.activeSequence.showVariantPicker, true);
    assert.equal(Service.state.activeSequence.visibleVariants.length, 2);
    assert.equal(Service.selectActiveSequenceVariant('nv5'), true);
    assert.equal(Service.state.activeSequence.activeVariantId, 'nv5');
    assert.equal(Service.state.activeSequence.steps[0].formula, '10d6');

    // Switch to 'select' mode on sheet
    Service.updateTokenInventoryItem(tok.id, inv.uid, { variantMode: 'select' });
    assert.equal(inv.variantMode, 'select');

    // Locked variant cannot be selected
    tok.stats.nivel = 3;
    assert.equal(Service.selectTokenItemVariant(tok.id, inv.uid, 'nv5'), null);

    // Unlocked variant can be selected and launches directly without picker
    tok.stats.nivel = 5;
    assert.ok(Service.selectTokenItemVariant(tok.id, inv.uid, 'nv5'));
    assert.equal(inv.activeVariantId, 'nv5');
    Service.startItemSequence(tok.id, inv, { invUid: inv.uid });
    assert.equal(Service.state.activeSequence.showVariantPicker, false);
    assert.equal(Service.state.activeSequence.activeVariantId, 'nv5');
    assert.equal(Service.state.activeSequence.steps[0].formula, '10d6');

    // Regression: switching selectTokenItemVariant while sequence is active updates activeSequence live
    assert.ok(Service.selectTokenItemVariant(tok.id, inv.uid, 'nv3'));
    assert.equal(Service.state.activeSequence.activeVariantId, 'nv3');
    assert.equal(Service.state.activeSequence.steps[0].formula, '8d6');
  } finally {
    Service.state = prevState;
    Service.notify = prevNotify;
    Service.syncWorldToPeers = prevSync;
  }
});

test('Static wiring: app.html & js/ wire variants UI and have zero stale itemModifiers references', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const appHtml = fs.readFileSync(path.join(root, 'app.html'), 'utf8');
  assert.match(appHtml, /id="btnAddItemVariant"/);
  assert.match(appHtml, /id="customItemVariantsBar"/);
  assert.doesNotMatch(appHtml, /itemModifiers|btnAddItemModifier|customItemModifiersSection/);

  const creatorSrc = fs.readFileSync(path.join(root, 'js/ui/itemCreatorView.js'), 'utf8');
  assert.match(creatorSrc, /itemVariantsEditorView\.js/);
  assert.doesNotMatch(creatorSrc, /itemModifiers/);
});
