import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseHexColor,
  relativeLuminance,
  contrastRatio,
  pickContrastInk,
  computeNextFocusIndex
} from '../js/utils/a11yModel.js?v=20261227a1';

test('parseHexColor parses 3-digit and 6-digit hex colors and rejects invalid values', () => {
  assert.deepEqual(parseHexColor('#fff'), { r: 255, g: 255, b: 255 });
  assert.deepEqual(parseHexColor('#000'), { r: 0, g: 0, b: 0 });
  assert.deepEqual(parseHexColor('8b5cf6'), { r: 139, g: 92, b: 246 });
  assert.equal(parseHexColor(''), null);
  assert.equal(parseHexColor('not-a-color'), null);
  assert.equal(parseHexColor('#12345'), null);
});

test('pickContrastInk returns light ink on dark backgrounds and dark ink on bright backgrounds with >= 4.5 contrast', () => {
  for (const darkBg of ['#6d28d9', '#1e293b', '#000000', '#b91c1c', '#000']) {
    const ink = pickContrastInk(darkBg);
    assert.equal(ink, '#ffffff', `Expected white ink on ${darkBg}`);
    assert.ok(contrastRatio(darkBg, ink) >= 4.5, `Expected >= 4.5 contrast on ${darkBg}`);
  }

  for (const lightBg of ['#facc15', '#fde047', '#86efac', '#ffffff', '#38bdf8', '#fff']) {
    const ink = pickContrastInk(lightBg);
    assert.equal(ink, '#0c1015', `Expected dark ink on ${lightBg}`);
    assert.ok(contrastRatio(lightBg, ink) >= 4.5, `Expected >= 4.5 contrast on ${lightBg}`);
  }

  // Mid-tone purple (#8b5cf6) picks whichever ink maximizes WCAG contrast
  const midInk = pickContrastInk('#8b5cf6');
  assert.ok(contrastRatio('#8b5cf6', midInk) > 4.2);

  assert.equal(pickContrastInk(''), '#ffffff');
  assert.equal(pickContrastInk('invalid'), '#ffffff');
  assert.ok(relativeLuminance('#ffffff') > relativeLuminance('#000000'));
});

test('computeNextFocusIndex handles wrapping, home/end, and empty lists', () => {
  assert.equal(computeNextFocusIndex(0, 4, 'next'), 1);
  assert.equal(computeNextFocusIndex(3, 4, 'next'), 0);
  assert.equal(computeNextFocusIndex(0, 4, 'prev'), 3);
  assert.equal(computeNextFocusIndex(2, 4, 'prev'), 1);
  assert.equal(computeNextFocusIndex(2, 4, 'home'), 0);
  assert.equal(computeNextFocusIndex(1, 4, 'end'), 3);
  assert.equal(computeNextFocusIndex(0, 0, 'next'), -1);
  assert.equal(computeNextFocusIndex(-1, 3, 'next'), 0);
  assert.equal(computeNextFocusIndex(-1, 3, 'prev'), 2);
});
