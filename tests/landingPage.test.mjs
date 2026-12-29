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
  assert.match(html, /Free/i);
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
  const { parseInviteInput, buildJoinAppUrl } = await import('../js/landing.js?v=20261227a1');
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

test('index.html and app.html include SEO, Open Graph, Twitter Card, theme-color, and manifest metadata', () => {
  for (const file of ['index.html', 'app.html']) {
    const html = fs.readFileSync(path.join(ROOT_DIR, file), 'utf8');
    assert.match(html, /<meta\s+name=["']description["']\s+content=["'][^"']+["']/i, `${file} must have meta description`);
    assert.match(html, /<meta\s+property=["']og:title["']\s+content=["'][^"']+["']/i, `${file} must have og:title`);
    assert.match(html, /<meta\s+property=["']og:description["']\s+content=["'][^"']+["']/i, `${file} must have og:description`);
    assert.match(html, /<meta\s+name=["']twitter:card["']\s+content=["'][^"']+["']/i, `${file} must have twitter:card`);
    assert.match(html, /<meta\s+name=["']theme-color["']\s+content=["']#[0-9a-fA-F]{6}["']/i, `${file} must have theme-color`);
    assert.match(html, /<link\s+rel=["']manifest["']\s+href=["']manifest\.json["']/i, `${file} must link manifest.json`);
  }
});

test('index.html aligns Free and Pro cards with 2-tier model, uses PORTAL-8B5H, and exposes Privacidad and Términos', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.match(html, /PORTAL-8B5H/);
  assert.doesNotMatch(html, /RATTLE-8B5H/);
  assert.doesNotMatch(html, /<h3 class="plan-name">Core<\/h3>/);
  assert.match(html, /<h3 class="plan-name">Free<\/h3>/);
  assert.match(html, /\.rattle-system\.json/);
  assert.match(html, /\.dd2vtt/);
  assert.match(html, /TURN/);
  assert.match(html, /\$20\/año/);
  assert.match(html, /\$25\/año/);
  assert.match(html, /de por vida/i);
  assert.match(html, /Clima/);
  assert.match(html, /AFX/);
  assert.match(html, /Voz/);
  assert.match(html, /2 GB/);
  assert.match(html, /Próximamente/);
  assert.match(html, /Beta Abierta/);
  assert.match(html, /Privacidad/);
  assert.match(html, /Términos/);
});
