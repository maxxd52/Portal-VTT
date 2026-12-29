import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const WORKER_PATH = path.join(ROOT_DIR, 'workers', 'vtt-turn', 'worker.js');

const ENV = {
  TURN_TOKEN_ID: 'turn-id-1',
  TURN_API_TOKEN: 'turn-secret-token',
  FIREBASE_PROJECT_ID: 'portal-vtt-mk'
};

function b64url(input) {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : Buffer.from(input);
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function makeTestKeyPair() {
  return crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256'
    },
    true,
    ['sign', 'verify']
  );
}

async function signTestJwt(privateKey, payload, kid = 'test-kid-1') {
  const headerB64 = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const payloadB64 = b64url(JSON.stringify(payload));
  const data = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, data);
  return `${headerB64}.${payloadB64}.${b64url(sig)}`;
}

test('vtt-turn worker enforces Firebase pro_sub verification and HMAC roomPass', async () => {
  assert.equal(fs.existsSync(WORKER_PATH), true, 'workers/vtt-turn/worker.js must exist');
  const mod = await import('../workers/vtt-turn/worker.js');
  const { handleTurnRequest } = mod;

  const { publicKey, privateKey } = await makeTestKeyPair();
  const pubJwk = await crypto.subtle.exportKey('jwk', publicKey);
  pubJwk.kid = 'test-kid-1';
  pubJwk.use = 'sig';
  pubJwk.alg = 'RS256';

  const nowMs = 1_700_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  let firestorePlan = 'pro_sub';
  let firestoreSubActive = false;
  let turnCalls = 0;

  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('googleapis.com/service_accounts/v1/jwk/')) {
      return new Response(JSON.stringify({ keys: [pubJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (u.includes('firestore.googleapis.com/v1/projects/portal-vtt-mk/')) {
      return new Response(
        JSON.stringify({
          fields: {
            plan: { stringValue: firestorePlan },
            subscriptionActive: { booleanValue: firestoreSubActive }
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (u.includes('rtc.live.cloudflare.com/v1/turn/keys/')) {
      turnCalls += 1;
      return new Response(JSON.stringify({ iceServers: [{ urls: 'turn:relay.test:3478' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return new Response('not found', { status: 404 });
  };

  // 1. Missing Authorization and X-Room-Pass -> 403
  const unauthRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', { headers: { Origin: 'https://portal-vtt.pages.dev' } }),
    ENV,
    { fetchImpl: mockFetch, nowMs }
  );
  assert.equal(unauthRes.status, 403);
  assert.match(unauthRes.headers.get('Access-Control-Allow-Headers') || '', /X-Room-Pass/);
  assert.equal(turnCalls, 0);

  // 2. Invalid X-Room-Pass -> 403
  const badPassRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', 'X-Room-Pass': 'tampered.token' }
    }),
    ENV,
    { fetchImpl: mockFetch, nowMs }
  );
  assert.equal(badPassRes.status, 403);

  // 3. Valid JWT with Firestore plan 'free' or 'pro' (without subscription) -> 200 with tier 'free' + roomPass
  const validJwt = await signTestJwt(privateKey, {
    iss: 'https://securetoken.google.com/portal-vtt-mk',
    aud: 'portal-vtt-mk',
    sub: 'uid-1',
    iat: nowSec - 10,
    exp: nowSec + 3600
  });

  firestorePlan = 'free';
  const freeRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', Authorization: `Bearer ${validJwt}` }
    }),
    ENV,
    { fetchImpl: mockFetch, nowMs }
  );
  assert.equal(freeRes.status, 200);
  const freeBody = await freeRes.json();
  assert.equal(Array.isArray(freeBody.iceServers), true);
  assert.equal(freeBody.tier, 'free');
  assert.equal(typeof freeBody.roomPass, 'string');
  assert.ok(freeBody.roomPass.includes('.'));
  assert.equal(turnCalls, 1);

  firestorePlan = 'pro';
  firestoreSubActive = false;
  const proNoSubRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', Authorization: `Bearer ${validJwt}` }
    }),
    ENV,
    { fetchImpl: mockFetch, nowMs }
  );
  assert.equal(proNoSubRes.status, 200);
  const proNoSubBody = await proNoSubRes.json();
  assert.equal(proNoSubBody.tier, 'free');
  assert.equal(typeof proNoSubBody.roomPass, 'string');
  assert.equal(turnCalls, 2);

  // 3b. Guest with Free X-Room-Pass (no Authorization) -> 200 with tier 'free', no roomPass minted
  const freeGuestRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', 'X-Room-Pass': freeBody.roomPass }
    }),
    ENV,
    { fetchImpl: mockFetch, nowMs }
  );
  assert.equal(freeGuestRes.status, 200);
  const freeGuestBody = await freeGuestRes.json();
  assert.equal(Array.isArray(freeGuestBody.iceServers), true);
  assert.equal(freeGuestBody.tier, 'free');
  assert.equal(freeGuestBody.roomPass, undefined);
  assert.equal(turnCalls, 3);

  // 4. Valid JWT + Firestore plan 'pro_sub' -> 200 with iceServers, tier 'pro', + roomPass
  firestorePlan = 'pro_sub';
  const proSubRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', Authorization: `Bearer ${validJwt}` }
    }),
    ENV,
    { fetchImpl: mockFetch, nowMs }
  );
  assert.equal(proSubRes.status, 200);
  const proBody = await proSubRes.json();
  assert.equal(Array.isArray(proBody.iceServers), true);
  assert.equal(proBody.tier, 'pro');
  assert.equal(typeof proBody.roomPass, 'string');
  assert.ok(proBody.roomPass.includes('.'));
  assert.equal(turnCalls, 4);

  // 5. Guest with valid Pro X-Room-Pass (no Authorization) -> 200 with tier 'pro'
  const guestRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', 'X-Room-Pass': proBody.roomPass }
    }),
    ENV,
    { fetchImpl: mockFetch, nowMs }
  );
  assert.equal(guestRes.status, 200);
  const guestBody = await guestRes.json();
  assert.equal(Array.isArray(guestBody.iceServers), true);
  assert.equal(guestBody.tier, 'pro');
  assert.equal(guestBody.roomPass, undefined);
  assert.equal(turnCalls, 5);

  // 6. Expired X-Room-Pass -> 403
  const expiredGuestRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', 'X-Room-Pass': proBody.roomPass }
    }),
    ENV,
    { fetchImpl: mockFetch, nowMs: nowMs + 7 * 3600 * 1000 }
  );
  assert.equal(expiredGuestRes.status, 403);

  // 7. Disallowed Origin -> 403
  const badOriginRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://evil.example', 'X-Room-Pass': proBody.roomPass }
    }),
    ENV,
    { fetchImpl: mockFetch, nowMs }
  );
  assert.equal(badOriginRes.status, 403);

  // 8. Signed-in free player with valid Pro X-Room-Pass -> 200 with tier 'pro' (no roomPass minted)
  firestorePlan = 'free';
  const freeWithPassRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: {
        Origin: 'https://portal-vtt.pages.dev',
        Authorization: `Bearer ${validJwt}`,
        'X-Room-Pass': proBody.roomPass
      }
    }),
    ENV,
    { fetchImpl: mockFetch, nowMs }
  );
  assert.equal(freeWithPassRes.status, 200);
  const freeWithPassBody = await freeWithPassRes.json();
  assert.equal(Array.isArray(freeWithPassBody.iceServers), true);
  assert.equal(freeWithPassBody.tier, 'pro');
  assert.equal(freeWithPassBody.roomPass, undefined);

  // 9. Query param ?tp=<validPass> without X-Room-Pass header -> 403
  const queryTpRes = await handleTurnRequest(
    new Request(`https://vtt-turn.test/?tp=${encodeURIComponent(proBody.roomPass)}`, {
      headers: { Origin: 'https://portal-vtt.pages.dev' }
    }),
    ENV,
    { fetchImpl: mockFetch, nowMs }
  );
  assert.equal(queryTpRes.status, 403);

  // 10. Upstream TURN failure or missing TURN_API_TOKEN -> 502 with CORS headers
  const missingSecretRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', 'X-Room-Pass': proBody.roomPass }
    }),
    { TURN_TOKEN_ID: 'turn-id-1', ROOM_PASS_SECRET: ENV.TURN_API_TOKEN },
    { fetchImpl: mockFetch, nowMs }
  );
  assert.equal(missingSecretRes.status, 502);
  assert.equal(missingSecretRes.headers.get('Access-Control-Allow-Origin'), 'https://portal-vtt.pages.dev');

  const failingTurnFetch = async (url) => {
    if (String(url).includes('rtc.live.cloudflare.com')) {
      throw new Error('upstream network failure');
    }
    return mockFetch(url);
  };
  const upstreamErrRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', 'X-Room-Pass': proBody.roomPass }
    }),
    ENV,
    { fetchImpl: failingTurnFetch, nowMs }
  );
  assert.equal(upstreamErrRes.status, 502);
  assert.equal(upstreamErrRes.headers.get('Access-Control-Allow-Origin'), 'https://portal-vtt.pages.dev');

  // 11. Split TURN planes: FREE_TURN_* used for free host/guest, TURN_* used for pro host
  const turnRequests = [];
  const splitFetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('rtc.live.cloudflare.com/v1/turn/keys/')) {
      turnRequests.push({ url: u, auth: opts?.headers?.Authorization || '' });
      return new Response(JSON.stringify({ iceServers: [{ urls: 'turn:relay.test:3478' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return mockFetch(url, opts);
  };
  const splitEnv = {
    ...ENV,
    FREE_TURN_TOKEN_ID: 'free-turn-id',
    FREE_TURN_API_TOKEN: 'free-turn-secret'
  };

  firestorePlan = 'free';
  const splitFreeHostRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', Authorization: `Bearer ${validJwt}` }
    }),
    splitEnv,
    { fetchImpl: splitFetch, nowMs }
  );
  assert.equal(splitFreeHostRes.status, 200);
  const splitFreeBody = await splitFreeHostRes.json();

  const splitFreeGuestRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', 'X-Room-Pass': splitFreeBody.roomPass }
    }),
    splitEnv,
    { fetchImpl: splitFetch, nowMs }
  );
  assert.equal(splitFreeGuestRes.status, 200);

  firestorePlan = 'pro_sub';
  const splitProHostRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', Authorization: `Bearer ${validJwt}` }
    }),
    splitEnv,
    { fetchImpl: splitFetch, nowMs }
  );
  assert.equal(splitProHostRes.status, 200);

  assert.equal(turnRequests.length, 3);
  assert.match(turnRequests[0].url, /\/keys\/free-turn-id\//);
  assert.equal(turnRequests[0].auth, 'Bearer free-turn-secret');
  assert.match(turnRequests[1].url, /\/keys\/free-turn-id\//);
  assert.equal(turnRequests[1].auth, 'Bearer free-turn-secret');
  assert.match(turnRequests[2].url, /\/keys\/turn-id-1\//);
  assert.equal(turnRequests[2].auth, 'Bearer turn-secret-token');

  // 12. Free-only env (FREE_TURN_* without TURN_API_TOKEN or ROOM_PASS_SECRET) mints & verifies roomPass
  const freeOnlyEnv = {
    FREE_TURN_TOKEN_ID: 'free-turn-id',
    FREE_TURN_API_TOKEN: 'free-turn-secret',
    FIREBASE_PROJECT_ID: 'portal-vtt-mk'
  };
  firestorePlan = 'free';
  const freeOnlyHostRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', Authorization: `Bearer ${validJwt}` }
    }),
    freeOnlyEnv,
    { fetchImpl: splitFetch, nowMs }
  );
  assert.equal(freeOnlyHostRes.status, 200);
  const freeOnlyHostBody = await freeOnlyHostRes.json();
  assert.equal(typeof freeOnlyHostBody.roomPass, 'string');
  assert.ok(freeOnlyHostBody.roomPass.includes('.'));

  const freeOnlyGuestRes = await handleTurnRequest(
    new Request('https://vtt-turn.test/', {
      headers: { Origin: 'https://portal-vtt.pages.dev', 'X-Room-Pass': freeOnlyHostBody.roomPass }
    }),
    freeOnlyEnv,
    { fetchImpl: splitFetch, nowMs }
  );
  assert.equal(freeOnlyGuestRes.status, 200);
  const freeOnlyGuestBody = await freeOnlyGuestRes.json();
  assert.equal(freeOnlyGuestBody.tier, 'free');
});
