import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};

const {
  parseRollTableEntry,
  resolveRollTableOutcome
} = await import('../js/utils/rollTableModel.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');
const { GmScreenWidgetsViewMethods } = await import('../js/ui/gmScreenWidgetsView.js?v=20261227a1');

test('parseRollTableEntry parses ranges, single numbers, inverted ranges, and plain lines', () => {
  assert.deepEqual(parseRollTableEntry('1-50: Nada'), {
    min: 1,
    max: 50,
    text: 'Nada',
    hasRange: true
  });
  assert.deepEqual(parseRollTableEntry('51–85 | 2d6 oro'), {
    min: 51,
    max: 85,
    text: '2d6 oro',
    hasRange: true
  });
  assert.deepEqual(parseRollTableEntry('6: Crítico'), {
    min: 6,
    max: 6,
    text: 'Crítico',
    hasRange: true
  });
  assert.deepEqual(parseRollTableEntry('85-51: Invertido'), {
    min: 51,
    max: 85,
    text: 'Invertido',
    hasRange: true
  });
  assert.deepEqual(parseRollTableEntry('3 goblins'), {
    min: null,
    max: null,
    text: '3 goblins',
    hasRange: false
  });
});

test('resolveRollTableOutcome supports plain 1/N, ranged tables, formula totals, and gap fallback', () => {
  const plain = ['A', 'B', 'C'];
  const p0 = resolveRollTableOutcome(plain, { rng: () => 0 });
  assert.equal(p0.index, 1);
  assert.equal(p0.total, 3);
  assert.equal(p0.text, 'A');

  const ranged = ['1-50: Nada', '51-85: Oro', '86-100: Tesoro'];
  const rMid = resolveRollTableOutcome(ranged, { formula: '1d100', rollTotal: 75 });
  assert.equal(rMid.index, 2);
  assert.equal(rMid.rolled, 75);
  assert.equal(rMid.text, 'Oro');
  assert.equal(rMid.rangeLabel, '51-85');

  // Ranged without formula rolls uniformly in [minRange, maxRange]
  const rAuto = resolveRollTableOutcome(ranged, { rng: () => 0.99 });
  assert.equal(rAuto.text, 'Tesoro');

  // Gap fallback picks nearest ranged row
  const gapped = ['1-2: Bajo', '5-6: Alto'];
  const rGap = resolveRollTableOutcome(gapped, { formula: '1d6', rollTotal: 3 });
  assert.equal(rGap.text, 'Bajo');

  // Plain list with formula clamps to [1, rows.length]
  const rClamp = resolveRollTableOutcome(['Uno', 'Dos', 'Tres'], { formula: '2d6', rollTotal: 11 });
  assert.equal(rClamp.index, 3);
  assert.equal(rClamp.text, 'Tres');
});

test('Service GM table CRUD, rollGmTable with formula/ranges, and shareGmTableResultToChat', () => {
  Service.resetBoard?.();
  Service.state.role = 'gm';
  Service.state.chat = [];

  const tbl = Service.addGmTable('Botín', ['1-50: Nada', '51-100: Tesoro'], '1d100');
  assert.equal(tbl.formula, '1d100');

  const res = Service.rollGmTable(tbl.id, () => 0.74); // 1d100 => 75 => Tesoro
  assert.ok(res);
  assert.equal(res.rolled, 75);
  assert.equal(res.text, 'Tesoro');
  assert.equal(tbl.lastRoll.formula, '1d100');

  const msg = Service.shareGmTableResultToChat(tbl.id);
  assert.ok(msg);
  assert.match(msg.text, /1d100 = 75/);
  assert.match(msg.text, /Tesoro/);

  Service.updateGmTable(tbl.id, { formula: '2d6', entries: ['2-6: Común', '7-12: Raro'] });
  assert.equal(tbl.formula, '2d6');
});

test('GmScreenWidgetsViewMethods renders formula input, header badge, and lastRoll formula readout', () => {
  const ctx = {
    ...GmScreenWidgetsViewMethods,
    escapeHtml: (v) => String(v ?? ''),
    gmTableDraft: { id: '', title: 'Nueva', formula: '1d100', entriesText: '1-50: Nada\n51-100: Oro' }
  };
  const gm = {
    tables: [
      {
        id: 'tbl-1',
        title: 'Botín',
        formula: '1d100',
        entries: ['1-50: Nada', '51-100: Oro'],
        lastRoll: { index: 2, total: 2, rolled: 75, formula: '1d100', rangeLabel: '51-100', text: 'Oro' }
      }
    ]
  };
  const html = ctx.renderGmTablesBody({}, gm);
  assert.match(html, /data-gm-tbl-draft-formula/);
  assert.match(html, /1d100/);
  assert.match(html, /1d100=75/);
});
