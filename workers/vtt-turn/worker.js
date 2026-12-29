const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:8080',
  'http://127.0.0.1:8080',
  'https://portal-vtt.pages.dev'
];

const DEFAULT_FIREBASE_PROJECT_ID = 'portal-vtt-mk';
const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let jwksCache = { keys: null, fetchedAtMs: 0 };

function resolveAllowedOrigins(env) {
  const extra = typeof env?.ALLOWED_ORIGINS === 'string'
    ? env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  return extra.length > 0 ? Array.from(new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra])) : DEFAULT_ALLOWED_ORIGINS;
}

function corsHeaders(origin, allowedOrigins) {
  const allow = allowedOrigins.includes(origin) ? origin : '';
  return {
    ...(allow ? { 'Access-Control-Allow-Origin': allow } : {}),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Room-Pass',
    'Vary': 'Origin'
  };
}

function jsonResponse(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...headers,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    }
  });
}

function base64UrlEncode(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecodeToBytes(str) {
  const padded = String(str || '').replace(/-/g, '+').replace(/_/g, '/') +
    '==='.slice((String(str || '').length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function base64UrlDecodeJson(str) {
  const bytes = base64UrlDecodeToBytes(str);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function importRoomPassKey(secret) {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(`portal-vtt-room-pass:${secret}`));
  return crypto.subtle.importKey(
    'raw',
    digest,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function createRoomPass(
  secret,
  { room = '', tier = 'pro', ttlSec = 21600, nowMs = Date.now() } = {}
) {
  if (!secret) return '';
  const payload = {
    r: String(room || ''),
    t: tier === 'pro' ? 'pro' : 'free',
    exp: Math.floor(nowMs / 1000) + Math.max(60, Number(ttlSec) || 21600)
  };
  const enc = new TextEncoder();
  const payloadB64 = base64UrlEncode(enc.encode(JSON.stringify(payload)));
  const key = await importRoomPassKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payloadB64));
  return `${payloadB64}.${base64UrlEncode(new Uint8Array(sig))}`;
}

async function verifyRoomPassPayload(secret, token, { nowMs = Date.now() } = {}) {
  if (!secret || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  try {
    const key = await importRoomPassKey(secret);
    const sigBytes = base64UrlDecodeToBytes(parts[1]);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      new TextEncoder().encode(parts[0])
    );
    if (!valid) return null;
    const payload = base64UrlDecodeJson(parts[0]);
    const nowSec = Math.floor(nowMs / 1000);
    if (!Number.isFinite(payload?.exp) || payload.exp <= nowSec) return null;
    return { tier: payload?.t === 'free' ? 'free' : 'pro' };
  } catch (_) {
    return null;
  }
}

export async function verifyRoomPass(secret, token, { nowMs = Date.now() } = {}) {
  return Boolean(await verifyRoomPassPayload(secret, token, { nowMs }));
}

async function getGoogleJwk(kid, { fetchImpl = fetch, nowMs = Date.now() } = {}) {
  if (!kid) return null;
  if (jwksCache.keys && nowMs - jwksCache.fetchedAtMs < 3600 * 1000) {
    const cached = jwksCache.keys.find((k) => k.kid === kid);
    if (cached) return cached;
  }
  const res = await fetchImpl(GOOGLE_JWKS_URL, { method: 'GET' });
  if (!res.ok) return null;
  const data = await res.json();
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  jwksCache = { keys, fetchedAtMs: nowMs };
  return keys.find((k) => k.kid === kid) || null;
}

export async function verifyFirebaseIdToken(
  idToken,
  { projectId = DEFAULT_FIREBASE_PROJECT_ID, fetchImpl = fetch, nowMs = Date.now() } = {}
) {
  if (typeof idToken !== 'string') return null;
  const parts = idToken.trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const header = base64UrlDecodeJson(parts[0]);
    const payload = base64UrlDecodeJson(parts[1]);
    if (header?.alg !== 'RS256' || !header?.kid) return null;

    const nowSec = Math.floor(nowMs / 1000);
    const expectedIss = `https://securetoken.google.com/${projectId}`;
    if (payload?.iss !== expectedIss || payload?.aud !== projectId) return null;
    if (typeof payload?.sub !== 'string' || !payload.sub.trim()) return null;
    if (!Number.isFinite(payload?.exp) || payload.exp <= nowSec) return null;
    if (!Number.isFinite(payload?.iat) || payload.iat > nowSec + 300) return null;

    const jwk = await getGoogleJwk(header.kid, { fetchImpl, nowMs });
    if (!jwk) return null;

    const pubKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = base64UrlDecodeToBytes(parts[2]);
    const signedBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pubKey, sigBytes, signedBytes);
    return ok ? { uid: payload.sub.trim() } : null;
  } catch (_) {
    return null;
  }
}

export async function hasMonthlyProPlan(
  idToken,
  uid,
  { projectId = DEFAULT_FIREBASE_PROJECT_ID, fetchImpl = fetch } = {}
) {
  if (!idToken || !uid) return false;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/users/${encodeURIComponent(uid)}`;
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` }
    });
    if (!res.ok) return false;
    const doc = await res.json();
    const plan = String(doc?.fields?.plan?.stringValue || '').trim().toLowerCase();
    const subActive = Boolean(doc?.fields?.subscriptionActive?.booleanValue);
    return plan === 'pro_sub' || (plan === 'pro' && subActive);
  } catch (_) {
    return false;
  }
}

function resolveTurnCredentials(env, tier) {
  if (tier === 'free' && env?.FREE_TURN_TOKEN_ID && env?.FREE_TURN_API_TOKEN) {
    return { tokenId: env.FREE_TURN_TOKEN_ID, apiToken: env.FREE_TURN_API_TOKEN };
  }
  return { tokenId: env?.TURN_TOKEN_ID || '', apiToken: env?.TURN_API_TOKEN || '' };
}

async function fetchTurnIceServers(tokenId, apiToken, fetchImpl) {
  return fetchImpl(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${tokenId}/credentials/generate-ice-servers`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ ttl: 14400 })
    }
  );
}

export async function handleTurnRequest(request, env, { fetchImpl = fetch, nowMs = Date.now() } = {}) {
  const origin = request.headers.get('Origin') || '';
  const allowedOrigins = resolveAllowedOrigins(env);
  const headers = corsHeaders(origin, allowedOrigins);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }
  if (origin && !allowedOrigins.includes(origin)) {
    return jsonResponse({ error: 'Origin not allowed' }, 403, headers);
  }

  const projectId = env?.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID;
  const passSecret = env?.ROOM_PASS_SECRET || env?.TURN_API_TOKEN || env?.FREE_TURN_API_TOKEN || '';

  const authHeader = request.headers.get('Authorization') || '';
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = bearerMatch ? bearerMatch[1].trim() : '';
  const roomPass = (request.headers.get('X-Room-Pass') || '').trim();

  let verified = null;
  let isPro = false;
  if (idToken) {
    verified = await verifyFirebaseIdToken(idToken, { projectId, fetchImpl, nowMs });
    if (verified?.uid) {
      isPro = await hasMonthlyProPlan(idToken, verified.uid, { projectId, fetchImpl });
    }
  }
  const verifiedPass = roomPass ? await verifyRoomPassPayload(passSecret, roomPass, { nowMs }) : null;

  let authorizedAsHost = false;
  let authorizedByPass = false;
  let resolvedTier = 'free';

  if (verified?.uid && isPro) {
    authorizedAsHost = true;
    resolvedTier = 'pro';
  } else if (verifiedPass) {
    authorizedByPass = true;
    resolvedTier = verifiedPass.tier;
  } else if (verified?.uid) {
    authorizedAsHost = true;
    resolvedTier = 'free';
  }

  if (!authorizedAsHost && !authorizedByPass) {
    return jsonResponse(
      { error: 'Unauthorized: authenticated host or valid room pass required' },
      403,
      headers
    );
  }

  const { tokenId, apiToken } = resolveTurnCredentials(env, resolvedTier);
  if (!tokenId || !apiToken) {
    return jsonResponse({ error: 'TURN configuration error' }, 502, headers);
  }

  let data = null;
  try {
    const cfRes = await fetchTurnIceServers(tokenId, apiToken, fetchImpl);
    if (!cfRes.ok) {
      return jsonResponse({ error: 'TURN credential error' }, 502, headers);
    }
    data = await cfRes.json();
  } catch (_) {
    return jsonResponse({ error: 'TURN credential error' }, 502, headers);
  }
  if (!data || typeof data !== 'object') {
    return jsonResponse({ error: 'TURN credential error' }, 502, headers);
  }

  data.tier = resolvedTier;
  if (authorizedAsHost) {
    const mintedPass = await createRoomPass(passSecret, { tier: resolvedTier, nowMs });
    if (mintedPass) data.roomPass = mintedPass;
  }

  return jsonResponse(data, 200, headers);
}

export default {
  fetch(request, env) {
    return handleTurnRequest(request, env);
  }
};
