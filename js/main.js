/* ==========================================================================
   ENTRYPOINT: INICIALIZACIÓN DE LA APLICACIÓN
   ========================================================================== */

import { resolveRuntimeConfig } from './config/runtimeConfig.js?v=20261129a5';
import { Service } from './core/service.js?v=20261129a5';
import { RealtimeBridge } from './services/realtimeBridge.js?v=20261129a5';
import { View } from './core/view.js?v=20261129a5';

const initialRuntimeConfig = resolveRuntimeConfig();

RealtimeBridge.setIceServerProvider(
  async () => {
    await Service.waitUntilAccountReady?.(1500);
    if (Service.isHostNetwork?.()) {
      const audioAccess = Service.getTableAudioAccess?.();
      if (audioAccess && !audioAccess.allowed) return null;
    }
    const { turnEndpoint } = resolveRuntimeConfig();
    if (!turnEndpoint || typeof fetch !== 'function') return null;
    const idToken = await Service.getAuthIdToken?.();
    const res = await fetch(turnEndpoint, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined
    });
    if (!res.ok) return null;
    return res.json();
  },
  { timeoutMs: initialRuntimeConfig.iceTimeoutMs }
);

window.addEventListener('DOMContentLoaded', () => {
  View.init();
  Service.initAccount().catch(() => {});
});
