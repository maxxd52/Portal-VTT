# Hybrid Deployment Runbook — Portal-VTT (Cloudflare + Google)

## Architecture Overview (\$0/mo Beta & Core)
- **Cloudflare Pages:** Static HTTPS hosting with unlimited bandwidth, automatic deploys from `main`, and cache/permission headers via [`_headers`](../_headers).
  - `/` (`index.html`): Lightweight product landing page (Google Auth opt-in, Core vs. Pro overview, quick room join, automatic `?room=` redirect).
  - `/app.html`: Full VTT client application.
- **Cloudflare Worker (`vtt-turn`) + TURN:** Ephemeral ICE/TURN credentials (1 TB/month free) with strict `ALLOWED_ORIGINS` CORS, wired via [`js/config/runtimeConfig.js`](../js/config/runtimeConfig.js).
- **Google Firebase Auth + Firestore (Spark \$0, Opt-in):** Optional GM account & plan entitlements (`guest | free | pro`) protected by [`firestore.rules`](../firestore.rules). Invited players always join by room link without an account.
- **Future Pro Tier:** Cloudflare R2 (zero-egress) with Worker-signed URLs for cloud-hosted `.portal` worlds.

---

## Step 1 — Deploy to Cloudflare Pages (`*.pages.dev`)
1. In the Cloudflare dashboard, go to **Workers & Pages → Create → Pages → Connect to Git**.
2. Select this repository and branch `main`.
3. Build settings:
   - **Framework preset:** `None`
   - **Build command:** *(leave empty)*
   - **Build output directory:** `.` (repository root)
4. Deploy and verify `_headers` is active:
   - `/` and `/index.html` return `Cache-Control: no-cache, must-revalidate`.
   - `/js/*` and `/css/*` return `Cache-Control: public, max-age=31536000, immutable`.

---

## Step 2 — Harden `vtt-turn` Cloudflare Worker CORS & Plan Verification
1. Open the `vtt-turn` Worker settings/vars in Cloudflare.
2. Add your deployed origin `https://<project>.pages.dev` to `ALLOWED_ORIGINS` (keep `http://localhost:8080` only while testing locally).
3. **Plan Gating (Voice + Shared Music + TURN = Monthly Pro GM):**
   - Free/Guest tables run on free STUN-only P2P + free local tabletop SFX (zero TURN bandwidth cost).
   - When a **Pro GM** hosts a room, `hostTableAudioUnlocked: true` is synced to invited players so they inherit table voice and shared music for free during the session.
   - Once Firebase Auth is activated, update `vtt-turn` to verify `Authorization: Bearer <Firebase ID Token>` + `plan === 'pro'` (or a host-signed room audio pass for invited players) before issuing Cloudflare TURN credentials.
4. Verify from the deployed site (or curl with `Origin: https://<project>.pages.dev`):
   - `GET https://vtt-turn.matias-kindermann.workers.dev/` returns **HTTP 200** with a matching `Access-Control-Allow-Origin` header.

---

## Step 3 — Activate Optional Firebase Auth + Firestore (When Ready)
1. Create a Firebase project on the **Spark (\$0)** plan.
2. Enable **Authentication → Sign-in method → Google**.
3. Add `https://<project>.pages.dev` (and later your custom domain) under **Authentication → Settings → Authorized domains**.
4. Create a **Firestore** database and deploy [`firestore.rules`](../firestore.rules) (`users/{uid}` is owner-read only; all client writes are forbidden).
5. Inject the public Firebase web config via `window.PORTAL_RUNTIME_CONFIG` (or set it in `runtimeConfig.js`):
   ```js
   window.PORTAL_RUNTIME_CONFIG = {
     firebase: {
       apiKey: '...',
       authDomain: '...',
       projectId: '...',
       appId: '...'
     }
   };
   ```
   - When `firebase` is omitted, the app stays in `P2P · Local Vault` mode with zero Firebase SDK network requests.

---

## Step 4 — Future Custom Domain Migration (Zero Data Loss)
When you purchase your final domain:
1. Attach the custom domain in **Cloudflare Pages → Custom domains**.
2. Add `https://<your-domain>` to `vtt-turn` `ALLOWED_ORIGINS` and Firebase Auth **Authorized domains**.
3. Update visible brand strings (`<title>` and lobby header in `index.html`) if desired.
4. **CRITICAL:** Never rename the IndexedDB database or `localStorage` keys (`portal_vtt_*`) without a migration path. Note that browser storage is origin-scoped: instruct beta users to export `.portal` cartridges before moving from `*.pages.dev` to your custom domain.

---

## Step 5 — Real-World NAT Verification Checklist
Test over HTTPS (`https://<project>.pages.dev`), never plain `http://192.168.x.x` (Chrome disables mic & clipboard on insecure LAN origins):
- [ ] **Host (PC on Wi-Fi):** Create a portal, copy invite link, enable mic/voice.
- [ ] **Guest (Mobile on 4G/5G cellular, Wi-Fi off):** Open invite link without logging in.
- [ ] **Sync & Media:** Verify `TOKEN_MOVE`, 3D dice roll, P2P voice (Opus DTX over TURN relay), and 0 console/CORS errors.
