/* ==========================================================================
   AUTH & ENTITLEMENTS SERVICE (FIREBASE AUTH + FIRESTORE OPT-IN)
   ========================================================================== */

import { resolveRuntimeConfig } from '../config/runtimeConfig.js?v=20261201a1';
import {
  normalizeSimulatedPlan,
  resolveEntitlements
} from '../utils/entitlementModel.js?v=20261201a1';

const FIREBASE_CDN_BASE = 'https://www.gstatic.com/firebasejs/11.0.2';
const ADMIN_SIM_PLAN_KEY = 'portal_admin_sim_plan_v1';

function readStoredSimPlan() {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return normalizeSimulatedPlan(sessionStorage.getItem(ADMIN_SIM_PLAN_KEY));
  } catch (_) {
    return null;
  }
}

function writeStoredSimPlan(plan) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (plan) sessionStorage.setItem(ADMIN_SIM_PLAN_KEY, plan);
    else sessionStorage.removeItem(ADMIN_SIM_PLAN_KEY);
  } catch (_) {}
}

async function defaultSdkLoader() {
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${FIREBASE_CDN_BASE}/firebase-app.js`),
    import(`${FIREBASE_CDN_BASE}/firebase-auth.js`),
    import(`${FIREBASE_CDN_BASE}/firebase-firestore.js`)
  ]);
  return {
    initializeApp: appMod.initializeApp,
    getApps: appMod.getApps,
    getAuth: authMod.getAuth,
    GoogleAuthProvider: authMod.GoogleAuthProvider,
    signInWithPopup: authMod.signInWithPopup,
    signOut: authMod.signOut,
    onAuthStateChanged: authMod.onAuthStateChanged,
    getFirestore: fsMod.getFirestore,
    doc: fsMod.doc,
    getDoc: fsMod.getDoc
  };
}

export const AuthService = {
  _state: resolveEntitlements({ configured: false }),
  _listeners: new Set(),
  _sdk: null,
  _auth: null,
  _db: null,
  _unsubAuth: null,
  _initPromise: null,
  _readyPromise: null,
  _resolveReady: null,
  _lastUser: null,
  _lastUserDoc: null,
  _authSeq: 0,
  _simulatedPlan: readStoredSimPlan(),

  getAccountState() {
    return this._state;
  },

  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  },

  _emit() {
    for (const fn of this._listeners) {
      try {
        fn(this._state);
      } catch (_) {}
    }
  },

  _setState(next) {
    this._state = next;
    this._emit();
    return this._state;
  },

  async init(runtimeConfig = resolveRuntimeConfig(), { sdkLoader = defaultSdkLoader } = {}) {
    if (this._initPromise) return this._initPromise;
    if (!runtimeConfig?.authEnabled || !runtimeConfig?.firebase) {
      const localState = this._setState(resolveEntitlements({ configured: false }));
      this._readyPromise = Promise.resolve(localState);
      this._resolveReady = null;
      return localState;
    }

    this._setState(resolveEntitlements({ configured: true, user: null }));
    this._readyPromise = new Promise((resolve) => {
      this._resolveReady = resolve;
    });

    const settleReady = (state) => {
      if (typeof this._resolveReady === 'function') {
        const res = this._resolveReady;
        this._resolveReady = null;
        res(state);
      }
    };

    this._initPromise = (async () => {
      try {
        const sdk = await sdkLoader();
        const existingApps = typeof sdk.getApps === 'function' ? sdk.getApps() : [];
        const app = existingApps.length > 0 ? existingApps[0] : sdk.initializeApp(runtimeConfig.firebase);
        const auth = sdk.getAuth(app);
        const db = sdk.getFirestore(app);

        this._sdk = sdk;
        this._auth = auth;
        this._db = db;
        this._setState(resolveEntitlements({ configured: true, user: auth?.currentUser || null }));

        if (typeof sdk.onAuthStateChanged === 'function') {
          this._unsubAuth = sdk.onAuthStateChanged(auth, async (user) => {
            const seq = ++this._authSeq;
            if (!user) {
              this._lastUser = null;
              this._lastUserDoc = null;
              const guestState = this._setState(resolveEntitlements({ configured: true, user: null }));
              settleReady(guestState);
              return;
            }
            let userDoc = null;
            try {
              const snap = await sdk.getDoc(sdk.doc(db, 'users', user.uid));
              if (snap?.exists?.()) {
                userDoc = snap.data() || null;
              }
            } catch (_) {
              userDoc = null;
            }
            if (seq !== this._authSeq) return;
            this._lastUser = user;
            this._lastUserDoc = userDoc;
            const authedState = this._setState(
              resolveEntitlements({
                configured: true,
                user,
                userDoc,
                simulatedPlan: this._simulatedPlan
              })
            );
            settleReady(authedState);
          });
        } else {
          settleReady(this._state);
        }
        return this._state;
      } catch (err) {
        this._initPromise = null;
        const errState = this._setState(
          resolveEntitlements({
            configured: true,
            user: null,
            error: err?.message || 'Error al inicializar autenticación.'
          })
        );
        settleReady(errState);
        return errState;
      }
    })();

    return this._initPromise;
  },

  async waitUntilReady(timeoutMs = 1500) {
    if (!this._readyPromise) return this._state;
    const ms = Math.max(50, Number(timeoutMs) || 1500);
    let timer = null;
    try {
      return await Promise.race([
        this._readyPromise,
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(this._state), ms);
        })
      ]);
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  },

  async signInWithGoogle() {
    if (!this._sdk || !this._auth) return this._state;
    try {
      const provider = new this._sdk.GoogleAuthProvider();
      await this._sdk.signInWithPopup(this._auth, provider);
    } catch (err) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return this._state;
      }
      this._setState({
        ...this._state,
        error: err?.message || 'No se pudo iniciar sesión.'
      });
    }
    return this._state;
  },

  setSimulatedPlan(rawPlan) {
    if (!this._state?.isAdmin) return this._state;
    const normalized = normalizeSimulatedPlan(rawPlan);
    this._simulatedPlan = normalized && normalized !== this._state.realPlan ? normalized : null;
    writeStoredSimPlan(this._simulatedPlan);
    return this._setState(
      resolveEntitlements({
        configured: this._state.configured,
        user: this._lastUser,
        userDoc: this._lastUserDoc,
        simulatedPlan: this._simulatedPlan
      })
    );
  },

  async signOut() {
    this._authSeq += 1;
    this._lastUser = null;
    this._lastUserDoc = null;
    this._simulatedPlan = null;
    writeStoredSimPlan(null);
    if (!this._sdk || !this._auth) {
      return this._setState(resolveEntitlements({ configured: this._state.configured, user: null }));
    }
    try {
      await this._sdk.signOut(this._auth);
    } catch (_) {}
    return this._setState(resolveEntitlements({ configured: this._state.configured, user: null }));
  },

  async getIdToken(forceRefresh = false) {
    const user = this._auth?.currentUser;
    if (!user || typeof user.getIdToken !== 'function') return '';
    try {
      return await user.getIdToken(Boolean(forceRefresh));
    } catch (_) {
      return '';
    }
  },

  _resetForTests() {
    if (typeof this._unsubAuth === 'function') {
      try {
        this._unsubAuth();
      } catch (_) {}
    }
    this._state = resolveEntitlements({ configured: false });
    this._listeners.clear();
    this._sdk = null;
    this._auth = null;
    this._db = null;
    this._unsubAuth = null;
    this._initPromise = null;
    this._readyPromise = null;
    this._resolveReady = null;
    this._lastUser = null;
    this._lastUserDoc = null;
    this._authSeq = 0;
    this._simulatedPlan = null;
    writeStoredSimPlan(null);
  }
};
