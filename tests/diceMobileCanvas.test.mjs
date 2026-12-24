import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Dice3DEngine } from '../js/services/dice3dEngine.js?v=20261224b1';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('app.html #dice3dCanvas uses fixed inset-0 w-full h-full (never 100vh h-screen/w-screen)', () => {
  const appHtml = fs.readFileSync(path.join(ROOT_DIR, 'app.html'), 'utf8');
  const canvasTagMatch = appHtml.match(/<canvas[^>]*id="dice3dCanvas"[^>]*>/);
  assert.ok(canvasTagMatch, 'app.html must contain #dice3dCanvas');
  assert.match(canvasTagMatch[0], /\bfixed\b/);
  assert.match(canvasTagMatch[0], /\binset-0\b/);
  assert.match(canvasTagMatch[0], /\bw-full\b/);
  assert.match(canvasTagMatch[0], /\bh-full\b/);
  assert.doesNotMatch(canvasTagMatch[0], /\bh-screen\b/);
  assert.doesNotMatch(canvasTagMatch[0], /\bw-screen\b/);
});

test('Dice3DEngine.getCanvasViewportSize reads canvas bounding rect and ignores 100vh mismatch', () => {
  const prevCanvas = Dice3DEngine.canvas;
  try {
    Dice3DEngine.canvas = {
      getBoundingClientRect: () => ({ width: 390.4, height: 780, top: 12 })
    };
    const size = Dice3DEngine.getCanvasViewportSize();
    assert.deepEqual(size, { vw: 390, vh: 780, topOffset: 12 });
  } finally {
    Dice3DEngine.canvas = prevCanvas;
  }
});

test('Dice3DEngine guards closed card minimum height (120px) and applies topOffset to targetY', () => {
  const engineSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/services/dice3dEngine.js'), 'utf8');
  assert.match(engineSrc, /Math\.max\s*\(\s*rawCardRect\.height\s*,\s*120\s*\)/);
  assert.match(engineSrc, /targetY\s*-\s*topOffset/);

  const viewSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/core/view.js'), 'utf8');
  assert.match(viewSrc, /if\s*\(\s*!guestConnectedEarly\s*\|\|\s*!this\._guestInitialSyncReceived\s*\)/);
});
