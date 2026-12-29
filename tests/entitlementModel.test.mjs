import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

if (typeof globalThis.window === 'undefined') {
  globalThis.window = { location: { search: '' }, innerWidth: 1280, innerHeight: 720 };
}

const {
  PLAN_TIERS,
  normalizePlanTier,
  resolveEntitlements,
  resolveTableAudioAccess,
  resolveTableMusicAccess
} = await import('../js/utils/entitlementModel.js?v=20261227a1');
const { AuthService } = await import('../js/services/authService.js?v=20261227a1');
const { createInitialState } = await import('../js/core/model.js?v=20261227a1');
const { Selector } = await import('../js/core/selector.js?v=20261227a1');
const { Service } = await import('../js/core/service.js?v=20261227a1');

test('resolveEntitlements returns local/guest defaults when unconfigured (Free authoring/P2P open, Pro/Cloud locked)', () => {
  const ent = resolveEntitlements({ configured: false });
  assert.equal(ent.status, 'local');
  assert.equal(ent.plan, PLAN_TIERS.GUEST);
  assert.equal(ent.isAuthenticated, false);
  assert.deepEqual(ent.capabilities, {
    canPlayP2P: true,
    canAuthorSystems: true,
    canUseTurn: false,
    canUseWeather: false,
    canUseAfx: false,
    canStreamTableAudio: false,
    canUsePremiumCosmetics: false,
    canUseVoice: false,
    canUseCloudVault: false
  });
});

test('resolveEntitlements never trusts userDoc without authenticated user.uid', () => {
  const ent = resolveEntitlements({
    configured: true,
    user: null,
    userDoc: { plan: 'pro' }
  });
  assert.equal(ent.status, 'guest');
  assert.equal(ent.plan, 'guest');
  assert.equal(ent.isAuthenticated, false);
  assert.equal(ent.capabilities.canAuthorSystems, true);
  assert.equal(ent.capabilities.canUseTurn, false);
  assert.equal(ent.capabilities.canStreamTableAudio, false);
  assert.equal(ent.capabilities.canUseWeather, false);
  assert.equal(ent.capabilities.canUseAfx, false);
  assert.equal(ent.capabilities.canUsePremiumCosmetics, false);
  assert.equal(ent.capabilities.canUseVoice, false);
  assert.equal(ent.capabilities.canUseCloudVault, false);
});

test('resolveEntitlements degrades safely to free when authenticated userDoc is missing or malformed', () => {
  const missingDoc = resolveEntitlements({
    configured: true,
    user: { uid: 'u1', email: 'gm@test.com', displayName: 'GM' },
    userDoc: null
  });
  assert.equal(missingDoc.status, 'authenticated');
  assert.equal(missingDoc.plan, 'free');
  assert.equal(missingDoc.isAuthenticated, true);
  assert.equal(missingDoc.capabilities.canPlayP2P, true);
  assert.equal(missingDoc.capabilities.canAuthorSystems, true);
  assert.equal(missingDoc.capabilities.canUseTurn, true);
  assert.equal(missingDoc.capabilities.canUseWeather, false);
  assert.equal(missingDoc.capabilities.canUseAfx, false);
  assert.equal(missingDoc.capabilities.canStreamTableAudio, false);
  assert.equal(missingDoc.capabilities.canUsePremiumCosmetics, false);
  assert.equal(missingDoc.capabilities.canUseVoice, false);
  assert.equal(missingDoc.capabilities.canUseCloudVault, false);

  assert.equal(normalizePlanTier('admin', true), 'free');
  assert.equal(normalizePlanTier('PRO', true), 'pro');
  assert.equal(normalizePlanTier('pro', false), 'guest');
});

test('resolveEntitlements separates pro (permanent fallback audiovisuals) from pro_sub (active annual Cloud)', () => {
  const proOnly = resolveEntitlements({
    configured: true,
    user: { uid: 'u1', email: 'gm@test.com', displayName: 'GM' },
    userDoc: { plan: 'pro' }
  });
  assert.equal(proOnly.status, 'authenticated');
  assert.equal(proOnly.plan, 'pro');
  assert.equal(proOnly.capabilities.canPlayP2P, true);
  assert.equal(proOnly.capabilities.canAuthorSystems, true);
  assert.equal(proOnly.capabilities.canUseTurn, true);
  assert.equal(proOnly.capabilities.canUseWeather, true);
  assert.equal(proOnly.capabilities.canUseAfx, true);
  assert.equal(proOnly.capabilities.canStreamTableAudio, true);
  assert.equal(proOnly.capabilities.canUsePremiumCosmetics, true);
  assert.equal(proOnly.capabilities.canUseVoice, false);
  assert.equal(proOnly.capabilities.canUseCloudVault, false);

  const proSub = resolveEntitlements({
    configured: true,
    user: { uid: 'u1', email: 'gm@test.com', displayName: 'GM' },
    userDoc: { plan: 'pro_sub' }
  });
  assert.equal(proSub.status, 'authenticated');
  assert.equal(proSub.plan, 'pro_sub');
  assert.equal(proSub.capabilities.canPlayP2P, true);
  assert.equal(proSub.capabilities.canAuthorSystems, true);
  assert.equal(proSub.capabilities.canUseTurn, true);
  assert.equal(proSub.capabilities.canUseWeather, true);
  assert.equal(proSub.capabilities.canUseAfx, true);
  assert.equal(proSub.capabilities.canStreamTableAudio, true);
  assert.equal(proSub.capabilities.canUsePremiumCosmetics, true);
  assert.equal(proSub.capabilities.canUseVoice, true);
  assert.equal(proSub.capabilities.canUseCloudVault, true);

  const proWithFlag = resolveEntitlements({
    configured: true,
    user: { uid: 'u1', email: 'gm@test.com', displayName: 'GM' },
    userDoc: { plan: 'pro', subscriptionActive: true }
  });
  assert.equal(proWithFlag.plan, 'pro_sub');
  assert.equal(proWithFlag.capabilities.canUseTurn, true);
  assert.equal(proWithFlag.capabilities.canUseVoice, true);
});

test('resolveEntitlements ignores simulatedPlan for non-admin users', () => {
  const nonAdmin = resolveEntitlements({
    configured: true,
    user: { uid: 'u2', email: 'user@test.com', displayName: 'User' },
    userDoc: { plan: 'free' },
    simulatedPlan: 'pro_sub'
  });
  assert.equal(nonAdmin.isAdmin, false);
  assert.equal(nonAdmin.plan, 'free');
  assert.equal(nonAdmin.capabilities.canUseTurn, true);
  assert.equal(nonAdmin.capabilities.canAuthorSystems, true);
  assert.equal(nonAdmin.capabilities.canUseWeather, false);
  assert.equal(nonAdmin.capabilities.canUseVoice, false);
});

test('resolveTableAudioAccess enforces Host-Pro table inheritance and local-dev bypass', () => {
  // Unconfigured (local dev / pre-Firebase beta) -> allowed
  assert.deepEqual(
    resolveTableAudioAccess({ accountState: { configured: false }, isHostGm: true, hostTableAudioUnlocked: false }),
    { allowed: true, reason: 'local-dev', unlockedByHost: false }
  );

  // Configured Host GM on Free plan -> locked
  assert.deepEqual(
    resolveTableAudioAccess({
      accountState: { configured: true, plan: 'free', capabilities: { canUseVoice: false } },
      isHostGm: true,
      hostTableAudioUnlocked: false
    }),
    { allowed: false, reason: 'requires-pro', unlockedByHost: false }
  );

  // Configured Host GM on Pro plan -> allowed
  assert.deepEqual(
    resolveTableAudioAccess({
      accountState: { configured: true, plan: 'pro', capabilities: { canUseVoice: true } },
      isHostGm: true,
      hostTableAudioUnlocked: false
    }),
    { allowed: true, reason: 'host-pro', unlockedByHost: false }
  );

  // Guest/Free player in a Pro GM's table -> inherits audio!
  assert.deepEqual(
    resolveTableAudioAccess({
      accountState: { configured: true, plan: 'guest', capabilities: { canUseVoice: false } },
      isHostGm: false,
      hostTableAudioUnlocked: true
    }),
    { allowed: true, reason: 'host-pro-table', unlockedByHost: true }
  );

  // Guest/Free player in a Free GM's table -> locked
  assert.deepEqual(
    resolveTableAudioAccess({
      accountState: { configured: true, plan: 'guest', capabilities: { canUseVoice: false } },
      isHostGm: false,
      hostTableAudioUnlocked: false
    }),
    { allowed: false, reason: 'host-requires-pro', unlockedByHost: false }
  );
});

test('resolveTableMusicAccess allows permanent Pro and active Pro Cloud Host GMs and blocks Free Host GMs', () => {
  assert.deepEqual(
    resolveTableMusicAccess({ accountState: { configured: false }, isHostGm: true, hostTableMusicUnlocked: false }),
    { allowed: true, reason: 'local-dev', unlockedByHost: false }
  );
  assert.deepEqual(
    resolveTableMusicAccess({
      accountState: { configured: true, plan: 'free', capabilities: { canStreamTableAudio: false } },
      isHostGm: true,
      hostTableMusicUnlocked: false
    }),
    { allowed: false, reason: 'requires-pro', unlockedByHost: false }
  );
  assert.deepEqual(
    resolveTableMusicAccess({
      accountState: { configured: true, plan: 'pro', capabilities: { canStreamTableAudio: true } },
      isHostGm: true,
      hostTableMusicUnlocked: false
    }),
    { allowed: true, reason: 'host-pro', unlockedByHost: false }
  );
  assert.deepEqual(
    resolveTableMusicAccess({
      accountState: { configured: true, plan: 'pro_sub', capabilities: { canStreamTableAudio: true } },
      isHostGm: true,
      hostTableMusicUnlocked: false
    }),
    { allowed: true, reason: 'host-pro', unlockedByHost: false }
  );
});

test('Selector.extractWorldForSeat propagates hostTableAudioUnlocked and Service gates voice/music when locked', async () => {
  AuthService._resetForTests();
  Service.listeners = [];
  Service.state = createInitialState();
  Service.state.role = 'gm';
  Service.state.isHostGm = true;
  Service.state.room.hostTableAudioUnlocked = true;

  const seatWorld = Selector.extractWorldForSeat(Service.state, 'inv-1');
  assert.equal(seatWorld.hostTableAudioUnlocked, true);

  // Simulate configured Free Host GM
  AuthService._setState(
    resolveEntitlements({
      configured: true,
      user: { uid: 'u-free', email: 'free@test.com' },
      userDoc: { plan: 'free' }
    })
  );
  Service.state.room.hostTableAudioUnlocked = false;
  assert.equal(Service.getTableAudioAccess().allowed, false);
  assert.equal(Service.getTableMusicAccess().allowed, false);

  const joined = await Service.joinVoice();
  assert.equal(joined, false);
  assert.match(Service.voiceState.error, /Pro Cloud/i);

  Service.musicTracks = [{ id: 't1', title: 'Test', kind: 'file', url: 'blob:test' }];
  const played = await Service.playMusicTrack('t1');
  assert.equal(played, false);
  assert.match(Service.musicState.error, /RattleVTT Pro/i);

  // Simulate Pro (permanent fallback) Host GM: Voice locked (needs Cloud), Music allowed (kept forever)
  AuthService._setState(
    resolveEntitlements({
      configured: true,
      user: { uid: 'u-pro', email: 'pro@test.com' },
      userDoc: { plan: 'pro', subscriptionActive: false }
    })
  );
  assert.equal(Service.getTableAudioAccess().allowed, false);
  assert.equal(Service.getTableMusicAccess().allowed, true);

  // Simulate guest player receiving hostTableAudioUnlocked: true from Pro GM
  Service.state.role = 'player';
  Service.state.isHostGm = false;
  AuthService._setState(resolveEntitlements({ configured: true, user: null }));
  Service.applyFullWorldState({ hostTableAudioUnlocked: true });
  assert.equal(Service.state.room.hostTableAudioUnlocked, true);
  assert.equal(Service.getTableAudioAccess().allowed, true);

  AuthService._resetForTests();
});

test('AuthService.init skips sdkLoader when authEnabled is false', async () => {
  AuthService._resetForTests();
  let called = false;
  const state = await AuthService.init(
    { authEnabled: false, firebase: null },
    {
      sdkLoader: async () => {
        called = true;
        return {};
      }
    }
  );
  assert.equal(called, false);
  assert.equal(state.configured, false);
  assert.equal(state.plan, 'guest');
});

test('AuthService.init authenticates, reads Firestore plan, degrades on error, and signs out cleanly', async () => {
  AuthService._resetForTests();
  let authStateCb = null;
  let docResult = { exists: () => true, data: () => ({ plan: 'pro_sub' }) };
  let shouldThrowDoc = false;
  let signedOutCalls = 0;

  const mockSdkLoader = async () => ({
    initializeApp: (cfg) => ({ cfg }),
    getApps: () => [],
    getAuth: () => ({ currentUser: null }),
    GoogleAuthProvider: class {},
    signInWithPopup: async () => ({ user: { uid: 'u1', email: 'gm@test.com' } }),
    signOut: async () => {
      signedOutCalls += 1;
      await authStateCb?.(null);
    },
    onAuthStateChanged: (_auth, cb) => {
      authStateCb = cb;
      return () => {};
    },
    getFirestore: () => ({}),
    doc: (_db, col, uid) => ({ col, uid }),
    getDoc: async () => {
      if (shouldThrowDoc) throw new Error('offline');
      return docResult;
    }
  });

  await AuthService.init(
    { authEnabled: true, firebase: { apiKey: 'k', authDomain: 'd', projectId: 'p' } },
    { sdkLoader: mockSdkLoader }
  );

  // Simulate user sign-in with pro_sub Firestore doc
  await authStateCb({ uid: 'u1', email: 'gm@test.com', displayName: 'Test GM' });
  assert.equal(AuthService.getAccountState().plan, 'pro_sub');
  assert.equal(AuthService.getAccountState().isAuthenticated, true);
  assert.equal(AuthService.getAccountState().capabilities.canUseVoice, true);
  assert.equal(AuthService.getAccountState().capabilities.canAuthorSystems, true);

  // Simulate Firestore offline/error -> degrades cleanly to free
  shouldThrowDoc = true;
  await authStateCb({ uid: 'u1', email: 'gm@test.com', displayName: 'Test GM' });
  assert.equal(AuthService.getAccountState().plan, 'free');
  assert.equal(AuthService.getAccountState().isAuthenticated, true);
  assert.equal(AuthService.getAccountState().capabilities.canUseVoice, false);

  // Sign out resets to guest
  await AuthService.signOut();
  assert.equal(signedOutCalls, 1);
  assert.equal(AuthService.getAccountState().plan, 'guest');
  assert.equal(AuthService.getAccountState().isAuthenticated, false);
});

test('firestore.rules enforces strict owner-only read and forbids client writes', () => {
  const rulesPath = path.join(ROOT_DIR, 'firestore.rules');
  assert.equal(fs.existsSync(rulesPath), true, 'firestore.rules must exist at repo root');
  const content = fs.readFileSync(rulesPath, 'utf8');
  assert.match(content, /match \/users\/\{uid\}/);
  assert.match(content, /allow read:\s*if request\.auth != null && request\.auth\.uid == uid;/);
  assert.match(content, /allow create, update, delete:\s*if false;/);
  assert.match(content, /allow read, write:\s*if false;/);
});

test('AuthService.init marks configured=true synchronously and waitUntilReady waits for first onAuthStateChanged + getDoc', async () => {
  AuthService._resetForTests();
  let releaseLoader;
  const loaderGate = new Promise((res) => {
    releaseLoader = res;
  });
  let authCb = null;

  const initPromise = AuthService.init(
    { authEnabled: true, firebase: { apiKey: 'k', authDomain: 'd', projectId: 'p' } },
    {
      sdkLoader: async () => {
        await loaderGate;
        return {
          initializeApp: (cfg) => ({ cfg }),
          getApps: () => [],
          getAuth: () => ({ currentUser: null }),
          GoogleAuthProvider: class {},
          signInWithPopup: async () => ({}),
          signOut: async () => {},
          onAuthStateChanged: (_auth, cb) => {
            authCb = cb;
            return () => {};
          },
          getFirestore: () => ({}),
          doc: (_db, col, uid) => ({ col, uid }),
          getDoc: async () => ({ exists: () => true, data: () => ({ plan: 'pro_sub' }) })
        };
      }
    }
  );

  assert.equal(AuthService.getAccountState().configured, true);
  assert.equal(AuthService.getAccountState().status, 'guest');

  const readyPromise = AuthService.waitUntilReady(1500);
  releaseLoader();
  await initPromise;
  await authCb({ uid: 'u-pro', email: 'pro@test.com', displayName: 'Pro GM' });

  const resolvedState = await readyPromise;
  assert.equal(resolvedState.plan, 'pro_sub');
  assert.equal(resolvedState.capabilities.canUseTurn, true);
});

test('AuthService.waitUntilReady resolves cleanly on timeout without hanging', async () => {
  AuthService._resetForTests();
  const initPromise = AuthService.init(
    { authEnabled: true, firebase: { apiKey: 'k', authDomain: 'd', projectId: 'p' } },
    {
      sdkLoader: async () => ({
        initializeApp: (cfg) => ({ cfg }),
        getApps: () => [],
        getAuth: () => ({ currentUser: null }),
        GoogleAuthProvider: class {},
        signInWithPopup: async () => ({}),
        signOut: async () => {},
        onAuthStateChanged: () => () => {},
        getFirestore: () => ({}),
        doc: () => ({}),
        getDoc: async () => null
      })
    }
  );
  await initPromise;
  const timedOut = await AuthService.waitUntilReady(50);
  assert.equal(timedOut.configured, true);
  assert.equal(timedOut.plan, 'guest');
});

test('js/main.js ICE server provider awaits waitUntilAccountReady and only gates Host GM (never deadlocks non-host guests)', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/main.js'), 'utf8');
  assert.match(mainSrc, /waitUntilAccountReady/);
  assert.match(mainSrc, /isHostNetwork/);
});

test('landing.js and portalLobbyView.js surface acct.error in UI', () => {
  const landingSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/landing.js'), 'utf8');
  assert.match(landingSrc, /acct\??\.error[\s\S]*showAuthNotice/);

  const lobbySrc = fs.readFileSync(path.join(ROOT_DIR, 'js/ui/portalLobbyView.js'), 'utf8');
  assert.match(lobbySrc, /acct\??\.error[\s\S]*escapeAccountHtml/);
});

test('Admin user can switch simulated plan across guest/free/pro/pro_sub while keeping isAdmin=true', async () => {
  AuthService._resetForTests();
  let authCb = null;
  await AuthService.init(
    { authEnabled: true, firebase: { apiKey: 'k', authDomain: 'd', projectId: 'p' } },
    {
      sdkLoader: async () => ({
        initializeApp: (cfg) => ({ cfg }),
        getApps: () => [],
        getAuth: () => ({ currentUser: null }),
        GoogleAuthProvider: class {},
        signInWithPopup: async () => ({}),
        signOut: async () => {},
        onAuthStateChanged: (_auth, cb) => {
          authCb = cb;
          return () => {};
        },
        getFirestore: () => ({}),
        doc: (_db, col, uid) => ({ col, uid }),
        getDoc: async () => ({ exists: () => true, data: () => ({ plan: 'pro_sub', role: 'admin' }) })
      })
    }
  );

  await authCb({ uid: 'admin-1', email: 'admin@test.com', displayName: 'Admin' });
  assert.equal(AuthService.getAccountState().isAdmin, true);
  assert.equal(AuthService.getAccountState().plan, 'pro_sub');

  const guestSim = AuthService.setSimulatedPlan('guest');
  assert.equal(guestSim.isAdmin, true);
  assert.equal(guestSim.realPlan, 'pro_sub');
  assert.equal(guestSim.plan, 'guest');
  assert.equal(guestSim.isAuthenticated, false);
  assert.equal(guestSim.user, null);
  assert.equal(guestSim.capabilities.canAuthorSystems, true);
  assert.equal(guestSim.capabilities.canUseTurn, false);
  assert.equal(guestSim.capabilities.canUseVoice, false);

  const freeSim = AuthService.setSimulatedPlan('free');
  assert.equal(freeSim.plan, 'free');
  assert.equal(freeSim.isAuthenticated, true);
  assert.equal(freeSim.capabilities.canAuthorSystems, true);
  assert.equal(freeSim.capabilities.canUseTurn, true);
  assert.equal(freeSim.capabilities.canUseVoice, false);

  const proSim = AuthService.setSimulatedPlan('pro');
  assert.equal(proSim.plan, 'pro');
  assert.equal(proSim.capabilities.canAuthorSystems, true);
  assert.equal(proSim.capabilities.canUseTurn, true);
  assert.equal(proSim.capabilities.canStreamTableAudio, true);
  assert.equal(proSim.capabilities.canUseWeather, true);
  assert.equal(proSim.capabilities.canUseVoice, false);

  const restored = AuthService.setSimulatedPlan('pro_sub');
  assert.equal(restored.plan, 'pro_sub');
  assert.equal(restored.isSimulating, false);
  assert.equal(restored.capabilities.canUseVoice, true);
});

test('landing.js and portalLobbyView.js expose admin plan switcher selector when acct.isAdmin is true', () => {
  const landingSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/landing.js'), 'utf8');
  assert.match(landingSrc, /data-landing-sim-plan/);

  const lobbySrc = fs.readFileSync(path.join(ROOT_DIR, 'js/ui/portalLobbyView.js'), 'utf8');
  assert.match(lobbySrc, /data-auth-sim-plan/);
});

test('js/main.js and js/ui/modalsView.js wire X-Room-Pass and &tp= invite parameter', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/main.js'), 'utf8');
  assert.match(mainSrc, /X-Room-Pass/);
  assert.match(mainSrc, /setRoomTurnPass/);
  assert.doesNotMatch(mainSrc, /const headers = idToken\s*\?\s*\{ Authorization:/);
  assert.match(mainSrc, /headers\.Authorization\s*=|headers\['Authorization'\]/);
  assert.match(mainSrc, /headers\['X-Room-Pass'\]\s*=/);

  const modalsSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/ui/modalsView.js'), 'utf8');
  assert.match(modalsSrc, /&tp=/);
});

test('AuthService ignores stale getDoc resolution after signOut()', async () => {
  AuthService._resetForTests();
  let authCb = null;
  let resolveDoc = null;

  await AuthService.init(
    {
      authEnabled: true,
      firebase: { apiKey: 'k', authDomain: 'a', projectId: 'p' }
    },
    {
      sdkLoader: async () => ({
        getApps: () => [],
        initializeApp: () => ({}),
        getAuth: () => ({ currentUser: null }),
        getFirestore: () => ({}),
        GoogleAuthProvider: class {},
        signInWithPopup: async () => {},
        signOut: async () => {},
        doc: (_db, col, id) => ({ col, id }),
        getDoc: () =>
          new Promise((resolve) => {
            resolveDoc = resolve;
          }),
        onAuthStateChanged: (_auth, cb) => {
          authCb = cb;
          return () => {};
        }
      })
    }
  );

  const pendingLogin = authCb({ uid: 'u-race', email: 'race@test.com', displayName: 'Race' });
  await AuthService.signOut();
  resolveDoc({ exists: () => true, data: () => ({ plan: 'pro_sub' }) });
  await pendingLogin;

  const acct = AuthService.getAccountState();
  assert.equal(acct.isAuthenticated, false);
  assert.equal(acct.plan, 'guest');
});
