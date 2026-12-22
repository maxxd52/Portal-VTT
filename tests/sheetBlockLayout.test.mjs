import test from 'node:test';
import assert from 'node:assert/strict';
import { Selector } from '../js/core/selector.js';

test('resolveBlockSize supports 1/4, 1/3, 1/2, 2/3, 1/1 and legacy span values', () => {
  assert.equal(Selector.resolveBlockSize({ kind: 'number', size: '1/4' }), '1/4');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', size: '1/3' }), '1/3');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', size: '1/2' }), '1/2');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', size: '2/3' }), '2/3');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', size: '1/1' }), '1/1');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', span: 1 }), '1/3');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', span: 2 }), '2/3');
  assert.equal(Selector.resolveBlockSize({ kind: 'number', span: 3 }), '1/1');
  assert.equal(Selector.resolveBlockSize({ kind: 'resource' }), '1/2');
  assert.equal(Selector.resolveBlockSize({ kind: 'text' }), '1/1');
  assert.equal(Selector.resolveBlockSize({ kind: 'number' }), '1/3');
});

test('resolveBlockGridSpan maps block sizes onto a 12-column grid', () => {
  assert.equal(Selector.resolveBlockGridSpan({ kind: 'number', size: '1/4' }), 3);
  assert.equal(Selector.resolveBlockGridSpan({ kind: 'number', size: '1/3' }), 4);
  assert.equal(Selector.resolveBlockGridSpan({ kind: 'number', size: '1/2' }), 6);
  assert.equal(Selector.resolveBlockGridSpan({ kind: 'number', size: '2/3' }), 8);
  assert.equal(Selector.resolveBlockGridSpan({ kind: 'number', size: '1/1' }), 12);
});

test('normalizeSheetBlock preserves compact boolean and defaults to false', () => {
  assert.equal(Selector.normalizeSheetBlock({ kind: 'number', key: 'ac', label: 'CA' }).compact, false);
  assert.equal(Selector.normalizeSheetBlock({ kind: 'number', key: 'ac', label: 'CA', compact: true }).compact, true);
  assert.equal(Selector.normalizeSheetBlock({ kind: 'resource', key: 'hp', label: 'PV', compact: true }).compact, true);
  assert.equal(Selector.normalizeSheetBlock({ kind: 'text', key: 'init', label: 'Ini', compact: true }).compact, true);
  assert.equal(Selector.normalizeSheetBlock({ kind: 'roll', key: 'ts', label: 'TS', compact: true }).compact, true);
});
