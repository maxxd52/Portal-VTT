/* ==========================================================================
   CONFIGURACIÓN DE RUNTIME (PURA, SIN EFECTOS DE DOM)
   ========================================================================== */

export const DEFAULT_TURN_ENDPOINT = 'https://vtt-turn.matias-kindermann.workers.dev/';
export const DEFAULT_ICE_TIMEOUT_MS = 2500;
export const DEFAULT_FIREBASE_CONFIG = Object.freeze({
  apiKey: 'AIzaSyB5z3QOAdLLS9it6GwSdnNvsXsCTEvR-hA',
  authDomain: 'portal-vtt-mk.firebaseapp.com',
  projectId: 'portal-vtt-mk',
  storageBucket: 'portal-vtt-mk.firebasestorage.app',
  messagingSenderId: '891493184981',
  appId: '1:891493184981:web:ff159c31625c397cafb95c'
});

function trimNonEmpty(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function normalizeFirebaseConfig(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const apiKey = trimNonEmpty(raw.apiKey);
  const authDomain = trimNonEmpty(raw.authDomain);
  const projectId = trimNonEmpty(raw.projectId);
  if (!apiKey || !authDomain || !projectId) return null;

  const normalized = { apiKey, authDomain, projectId };
  for (const optKey of ['storageBucket', 'messagingSenderId', 'appId', 'measurementId']) {
    const val = trimNonEmpty(raw[optKey]);
    if (val) normalized[optKey] = val;
  }
  return normalized;
}

export function normalizePeerJsConfig(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const host = trimNonEmpty(raw.host);
  if (!host) return null;

  const normalized = { host };
  const parsedPort = Number(raw.port);
  if (Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535) {
    normalized.port = parsedPort;
  }
  const path = trimNonEmpty(raw.path);
  if (path) normalized.path = path;
  if (typeof raw.secure === 'boolean') normalized.secure = raw.secure;
  const key = trimNonEmpty(raw.key);
  if (key) normalized.key = key;
  return normalized;
}

function resolveEnvironment(envGlobal) {
  const hostname = trimNonEmpty(envGlobal?.location?.hostname).toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') {
    return 'local';
  }
  return 'production';
}

export function resolveRuntimeConfig(envGlobal = (typeof window !== 'undefined' ? window : globalThis)) {
  const overrides =
    envGlobal && typeof envGlobal.PORTAL_RUNTIME_CONFIG === 'object' && envGlobal.PORTAL_RUNTIME_CONFIG !== null
      ? envGlobal.PORTAL_RUNTIME_CONFIG
      : {};

  const legacyTurn = trimNonEmpty(envGlobal?.PORTAL_TURN_ENDPOINT);
  const overrideTurn = trimNonEmpty(overrides.turnEndpoint);
  const turnEndpoint = overrides.turnDisabled === true
    ? ''
    : overrideTurn || legacyTurn || DEFAULT_TURN_ENDPOINT;

  const parsedTimeout = Number(overrides.iceTimeoutMs);
  const iceTimeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : DEFAULT_ICE_TIMEOUT_MS;

  const firebaseDisabled = overrides.authDisabled === true || overrides.firebase === null;
  const firebase = firebaseDisabled
    ? null
    : normalizeFirebaseConfig(overrides.firebase ?? DEFAULT_FIREBASE_CONFIG);
  const peerJs = normalizePeerJsConfig(overrides.peerJs);

  return {
    turnEndpoint,
    iceTimeoutMs,
    firebase,
    authEnabled: firebase !== null,
    peerJs,
    environment: resolveEnvironment(envGlobal)
  };
}
