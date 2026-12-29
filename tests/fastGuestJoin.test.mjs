import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Selector } from '../js/core/selector.js?v=20261227a1';
import { RealtimeBridge } from '../js/services/realtimeBridge.js?v=20261227a1';
import { NetworkSyncServiceMethods } from '../js/services/networkSyncService.js?v=20261227a1';
import { WorldLifecycleServiceMethods } from '../js/services/worldLifecycleService.js?v=20261227a1';
import { BrowserVault } from '../js/services/browserVault.js?v=20261227a1';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('RealtimeBridge.getClientReconnectDelayMs uses fast progressive backoff (700 -> 1500 -> 2500)', () => {
  assert.equal(typeof RealtimeBridge.getClientReconnectDelayMs, 'function');
  assert.equal(RealtimeBridge.getClientReconnectDelayMs(0), 700);
  assert.equal(RealtimeBridge.getClientReconnectDelayMs(1), 1500);
  assert.equal(RealtimeBridge.getClientReconnectDelayMs(2), 2500);
  assert.equal(RealtimeBridge.getClientReconnectDelayMs(5), 2500);
});

test('js/main.js ICE provider skips waitUntilAccountReady for non-host guests and allows Free host TURN', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/main.js'), 'utf8');
  const fastPathIdx = mainSrc.indexOf('!isHost && !roomPass');
  const waitIdx = mainSrc.indexOf('waitUntilAccountReady');
  assert.ok(fastPathIdx !== -1, 'main.js must short-circuit !isHost && !roomPass');
  assert.ok(waitIdx !== -1, 'main.js must keep waitUntilAccountReady for host GM');
  assert.ok(fastPathIdx < waitIdx, 'guest fast-path must execute before waitUntilAccountReady');
  assert.match(mainSrc, /if\s*\(\s*isHost\s*\)\s*\{[\s\S]*?waitUntilAccountReady/);
  assert.equal(
    mainSrc.includes('getTableAudioAccess'),
    false,
    'main.js ICE provider must not gate data-only TURN behind getTableAudioAccess'
  );
  assert.match(
    mainSrc,
    /if\s*\(\s*!idToken\s*&&\s*roomPass\s*\)\s*headers\['X-Room-Pass'\]\s*=\s*roomPass/,
    'main.js must only send X-Room-Pass when !idToken so reconnecting hosts refresh roomPass'
  );
});

test('WorldLifecycleServiceMethods.restoreFromVault skips BrowserVault.loadShelf for non-host guests', async () => {
  const origLoadShelf = BrowserVault.loadShelf;
  let shelfLoaded = false;
  BrowserVault.loadShelf = async () => {
    shelfLoaded = true;
    return null;
  };
  try {
    const fakeService = {
      ...WorldLifecycleServiceMethods,
      state: { room: { code: 'MESA1' }, shelfModules: [] },
      loadDiceStyle() {},
      loadUiScale() {},
      loadRailsSwapped() {},
      isHostNetwork() {
        return false;
      }
    };
    await fakeService.restoreFromVault();
    assert.equal(shelfLoaded, false, 'non-host guest must not wait on BrowserVault.loadShelf');
  } finally {
    BrowserVault.loadShelf = origLoadShelf;
  }
});

test('js/core/view.js starts guest RealtimeBridge.connect before Dice3DEngine.init and shows sync status toast', () => {
  const viewSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/core/view.js'), 'utf8');
  const earlyConnectIdx = viewSrc.indexOf('guestConnectedEarly');
  const diceInitIdx = viewSrc.indexOf('Dice3DEngine.init');
  assert.ok(earlyConnectIdx !== -1, 'view.js must connect guests early via guestConnectedEarly');
  assert.ok(diceInitIdx !== -1, 'view.js must still initialize Dice3DEngine');
  assert.ok(earlyConnectIdx < diceInitIdx, 'guest RealtimeBridge.connect must run before Dice3DEngine.init');
  assert.match(viewSrc, /Conectando con la mesa/);
  assert.match(viewSrc, /_guestInitialSyncReceived/);
  assert.match(viewSrc, /Mesa sincronizada/);
});

test('RealtimeBridge host branch auto-reconnects when disconnected from PeerJS broker', () => {
  const bridgeSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/services/realtimeBridge.js'), 'utf8');
  assert.match(bridgeSrc, /if\s*\(\s*isHostRole\s*\)\s*\{[\s\S]*?peer\.on\(\s*['"]disconnected['"][\s\S]*?peer\.reconnect\(\)/);
});

test('NetworkSyncServiceMethods.syncWorldToPeers downgrades back-to-back fromSyncRequest full sync within 1500ms', () => {
  const origExtract = Selector.extractWorldForSeat;
  Selector.extractWorldForSeat = () => ({ moduleTitle: 'Test' });
  try {
    const calls = [];
    const fakeService = {
      ...NetworkSyncServiceMethods,
      state: {},
      isHostNetwork() {
        return true;
      },
      _applyAuthoritativeGlideTargetsToWorld(w) {
        return w;
      },
      _sendCompactedWorld(cacheKey, _meta, _raw, forceFull) {
        calls.push({ cacheKey, forceFull });
      }
    };
    fakeService.syncWorldToPeers('inv-1', { forceFull: true });
    fakeService.syncWorldToPeers('inv-1', { forceFull: true, fromSyncRequest: true });
    assert.deepEqual(calls, [
      { cacheKey: 'inv-1', forceFull: true },
      { cacheKey: 'inv-1', forceFull: false }
    ]);
  } finally {
    Selector.extractWorldForSeat = origExtract;
  }
});

test('js/main.js skips Service.initAccount() for direct non-host ?room= guest joins', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/main.js'), 'utf8');
  assert.match(
    mainSrc,
    /DOMContentLoaded[\s\S]*?Service\.isHostNetwork\?\.\(\)\s*\|\|\s*!new URLSearchParams\(window\.location\.search\)\.has\(['"]room['"]\)[\s\S]*?Service\.initAccount\(\)/
  );
});
