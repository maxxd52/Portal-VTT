import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('index.html is a lightweight product landing page (no heavy VTT bundles)', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /three\.min\.js/i);
  assert.doesNotMatch(html, /peerjs/i);
  assert.doesNotMatch(html, /cdn\.tailwindcss\.com/i);
  assert.doesNotMatch(html, /js\/main\.js/i);

  assert.match(html, /css\/landing\.css\?v=/);
  assert.match(html, /js\/landing\.js\?v=/);
});

test('index.html redirects ?room= invites to ./app.html and exposes landing CTAs, auth, join form, and plans', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.match(html, /URLSearchParams[\s\S]*?has\(['"]room['"]\)[\s\S]*?\.\/app\.html/);
  assert.match(html, /href=["']\.\/app\.html["']/);
  assert.match(html, /data-landing-auth/);
  assert.match(html, /id=["']landingJoinForm["']/);
  assert.match(html, /Core/i);
  assert.match(html, /Pro/i);
  assert.match(html, /GM[\s\S]*?(voz|audio)[\s\S]*?(invitados|jugadores|mesa)/i);
});

test('app.html hosts the full VTT app and _headers sets no-cache on both /index.html and /app.html', () => {
  const appHtml = fs.readFileSync(path.join(ROOT_DIR, 'app.html'), 'utf8');
  assert.match(appHtml, /id=["']vttStage["']/);
  assert.match(appHtml, /id=["']portalLobby["']/);
  assert.match(appHtml, /js\/main\.js\?v=/);

  const headers = fs.readFileSync(path.join(ROOT_DIR, '_headers'), 'utf8');
  assert.match(headers, /\/index\.html[\s\S]*?Cache-Control:\s*no-cache/i);
  assert.match(headers, /\/app\.html[\s\S]*?Cache-Control:\s*no-cache/i);
  assert.match(headers, /X-Frame-Options:\s*DENY/i);
});

test('landing.js preserves &tp= room pass when pasting invite URLs', async () => {
  const { parseInviteInput, buildJoinAppUrl } = await import('../js/landing.js?v=20261130a3');
  assert.deepEqual(
    parseInviteInput('https://portal-vtt.pages.dev/?room=portal-abcd&role=player&tp=abc.123'),
    { room: 'PORTAL-ABCD', tp: 'abc.123' }
  );
  assert.equal(
    buildJoinAppUrl('https://portal-vtt.pages.dev/?room=portal-abcd&role=player&tp=abc.123'),
    './app.html?room=PORTAL-ABCD&role=player&tp=abc.123'
  );
  assert.equal(
    buildJoinAppUrl('portal-abcd'),
    './app.html?room=PORTAL-ABCD&role=player'
  );
});
