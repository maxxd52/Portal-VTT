import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('app.html pins external CDN scripts with SHA-384 SRI integrity and crossorigin=anonymous', () => {
  const appHtml = fs.readFileSync(path.join(ROOT_DIR, 'app.html'), 'utf8');
  for (const scriptUrl of [
    'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
    'https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js',
    'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'
  ]) {
    const escaped = scriptUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tagMatch = appHtml.match(new RegExp(`<script[^>]*src="${escaped}"[^>]*>`, 'i'));
    assert.ok(tagMatch, `app.html must include ${scriptUrl}`);
    assert.match(tagMatch[0], /integrity="sha384-[A-Za-z0-9+/=]+"/, `${scriptUrl} must have SHA-384 integrity`);
    assert.match(tagMatch[0], /crossorigin="anonymous"/, `${scriptUrl} must set crossorigin="anonymous"`);
  }
});

test('js/main.js registers throttled global error and unhandledrejection handlers', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/main.js'), 'utf8');
  assert.match(mainSrc, /window\.addEventListener\(\s*['"]error['"]/);
  assert.match(mainSrc, /window\.addEventListener\(\s*['"]unhandledrejection['"]/);
  assert.match(mainSrc, /ResizeObserver/);
  assert.match(mainSrc, /Script error\./);
  assert.match(mainSrc, /showActionToast/);
});
