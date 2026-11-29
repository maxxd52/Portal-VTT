/* ==========================================================================
   ENTRYPOINT: INICIALIZACIÓN DE LA APLICACIÓN
   ========================================================================== */

import { RealtimeBridge } from './services/realtimeBridge.js?v=20261129a1';
import { View } from './core/view.js?v=20261129a1';

const DEFAULT_TURN_ENDPOINT = 'https://vtt-turn.matias-kindermann.workers.dev/';

RealtimeBridge.setIceServerProvider(
  async () => {
    const endpoint =
      (typeof window !== 'undefined' &&
        typeof window.PORTAL_TURN_ENDPOINT === 'string' &&
        window.PORTAL_TURN_ENDPOINT.trim()) ||
      DEFAULT_TURN_ENDPOINT;
    if (!endpoint || typeof fetch !== 'function') return null;
    const res = await fetch(endpoint, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store'
    });
    if (!res.ok) return null;
    return res.json();
  },
  { timeoutMs: 2500 }
);

window.addEventListener('DOMContentLoaded', () => View.init());
