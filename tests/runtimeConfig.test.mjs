import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const {
  DEFAULT_TURN_ENDPOINT,
  DEFAULT_ICE_TIMEOUT_MS,
  DEFAULT_FIREBASE_CONFIG,
  normalizeFirebaseConfig,
  normalizePeerJsConfig,
  resolveRuntimeConfig
} = await import('../js/config/runtimeConfig.js?v=20261203a1');

test('resolveRuntimeConfig({}) returns defaults for local environment', () => {
  const cfg = resolveRuntimeConfig({});
  assert.equal(cfg.turnEndpoint, DEFAULT_TURN_ENDPOINT);
  assert.equal(cfg.iceTimeoutMs, DEFAULT_ICE_TIMEOUT_MS);
  assert.deepEqual(cfg.firebase, DEFAULT_FIREBASE_CONFIG);
  assert.equal(cfg.authEnabled, true);
  assert.equal(cfg.peerJs, null);
  assert.equal(cfg.environment, 'local');

  const disabledAuth = resolveRuntimeConfig({ PORTAL_RUNTIME_CONFIG: { authDisabled: true } });
  assert.equal(disabledAuth.firebase, null);
  assert.equal(disabledAuth.authEnabled, false);

  const nullFirebase = resolveRuntimeConfig({ PORTAL_RUNTIME_CONFIG: { firebase: null } });
  assert.equal(nullFirebase.firebase, null);
  assert.equal(nullFirebase.authEnabled, false);
});

test('turnEndpoint respects legacy PORTAL_TURN_ENDPOINT, PORTAL_RUNTIME_CONFIG override, and turnDisabled', () => {
  const legacyCfg = resolveRuntimeConfig({
    PORTAL_TURN_ENDPOINT: 'https://legacy-turn.example.com/'
  });
  assert.equal(legacyCfg.turnEndpoint, 'https://legacy-turn.example.com/');

  const runtimeOverrideCfg = resolveRuntimeConfig({
    PORTAL_TURN_ENDPOINT: 'https://legacy-turn.example.com/',
    PORTAL_RUNTIME_CONFIG: {
      turnEndpoint: 'https://modern-turn.example.com/',
      iceTimeoutMs: 4000
    }
  });
  assert.equal(runtimeOverrideCfg.turnEndpoint, 'https://modern-turn.example.com/');
  assert.equal(runtimeOverrideCfg.iceTimeoutMs, 4000);

  const disabledCfg = resolveRuntimeConfig({
    PORTAL_TURN_ENDPOINT: 'https://legacy-turn.example.com/',
    PORTAL_RUNTIME_CONFIG: {
      turnEndpoint: 'https://modern-turn.example.com/',
      turnDisabled: true
    }
  });
  assert.equal(disabledCfg.turnEndpoint, '');
});

test('normalizeFirebaseConfig validates required keys and sets authEnabled accordingly', () => {
  assert.equal(normalizeFirebaseConfig(null), null);
  assert.equal(normalizeFirebaseConfig({ apiKey: 'k', authDomain: 'd' }), null);
  assert.equal(normalizeFirebaseConfig({ apiKey: '  ', authDomain: 'd', projectId: 'p' }), null);

  const normalized = normalizeFirebaseConfig({
    apiKey: ' AIzaTestKey ',
    authDomain: ' portal-vtt.firebaseapp.com ',
    projectId: ' portal-vtt ',
    appId: ' 1:123:web:abc '
  });
  assert.deepEqual(normalized, {
    apiKey: 'AIzaTestKey',
    authDomain: 'portal-vtt.firebaseapp.com',
    projectId: 'portal-vtt',
    appId: '1:123:web:abc'
  });

  const cfg = resolveRuntimeConfig({
    PORTAL_RUNTIME_CONFIG: {
      firebase: normalized
    }
  });
  assert.deepEqual(cfg.firebase, normalized);
  assert.equal(cfg.authEnabled, true);
});

test('normalizePeerJsConfig sanitizes host and optional signaling fields', () => {
  assert.equal(normalizePeerJsConfig(null), null);
  assert.equal(normalizePeerJsConfig({ host: '   ' }), null);

  const peer = normalizePeerJsConfig({
    host: ' signal.portal-vtt.dev ',
    port: '443',
    path: ' /peerjs ',
    secure: true,
    key: ' custom '
  });
  assert.deepEqual(peer, {
    host: 'signal.portal-vtt.dev',
    port: 443,
    path: '/peerjs',
    secure: true,
    key: 'custom'
  });

  const cfg = resolveRuntimeConfig({
    PORTAL_RUNTIME_CONFIG: {
      peerJs: { host: 'signal.example.com' }
    }
  });
  assert.deepEqual(cfg.peerJs, { host: 'signal.example.com' });
});

test('environment resolves production for pages.dev and local for localhost/127.0.0.1', () => {
  assert.equal(
    resolveRuntimeConfig({ location: { hostname: 'portal-vtt.pages.dev' } }).environment,
    'production'
  );
  assert.equal(
    resolveRuntimeConfig({ location: { hostname: 'localhost' } }).environment,
    'local'
  );
  assert.equal(
    resolveRuntimeConfig({ location: { hostname: '127.0.0.1' } }).environment,
    'local'
  );
});

test('deployment hygiene: app.html uses jsDelivr for peerjs and _headers sets no-cache on /app.html', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'app.html'), 'utf8');
  assert.match(indexHtml, /https:\/\/cdn\.jsdelivr\.net\/npm\/peerjs@1\.5\.4\/dist\/peerjs\.min\.js/);
  assert.doesNotMatch(indexHtml, /unpkg\.com\/peerjs/);

  const headersPath = path.join(ROOT_DIR, '_headers');
  assert.equal(fs.existsSync(headersPath), true, '_headers file must exist at repo root');
  const headersContent = fs.readFileSync(headersPath, 'utf8');
  assert.match(headersContent, /\/index\.html[\s\S]*?Cache-Control:\s*no-cache/i);
  assert.match(headersContent, /\/app\.html[\s\S]*?Cache-Control:\s*no-cache/i);
});
