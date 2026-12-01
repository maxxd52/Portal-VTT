/* ==========================================================================
   ENTRYPOINT: INICIALIZACIÓN DE LA APLICACIÓN
   ========================================================================== */

import { resolveRuntimeConfig } from './config/runtimeConfig.js?v=20261130a3';
import { Service } from './core/service.js?v=20261130a3';
import { RealtimeBridge } from './services/realtimeBridge.js?v=20261130a3';
import { View } from './core/view.js?v=20261130a3';

const initialRuntimeConfig = resolveRuntimeConfig();
const initialTp =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('tp') || ''
    : '';
if (initialTp) Service.setRoomTurnPass?.(initialTp);

RealtimeBridge.setIceServerProvider(
  async () => {
    await Service.waitUntilAccountReady?.(3500);
    if (Service.isHostNetwork?.()) {
      const audioAccess = Service.getTableAudioAccess?.();
      if (audioAccess && !audioAccess.allowed) return null;
    }
    const { turnEndpoint } = resolveRuntimeConfig();
    if (!turnEndpoint || typeof fetch !== 'function') return null;
    const idToken = await Service.getAuthIdToken?.();
    const roomPass = Service.getRoomTurnPass?.();
    if (!idToken && !roomPass) return null;
    const headers = {};
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    if (roomPass) headers['X-Room-Pass'] = roomPass;
    const res = await fetch(turnEndpoint, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      headers
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (typeof data?.roomPass === 'string' && data.roomPass) {
      Service.setRoomTurnPass?.(data.roomPass);
    }
    return data;
  },
  { timeoutMs: initialRuntimeConfig.iceTimeoutMs }
);

if (typeof window !== 'undefined') {
  window.__portalNetStats = () => Service.getFullNetworkTelemetry();
}

window.addEventListener('DOMContentLoaded', () => {
  View.init();
  Service.initAccount().catch(() => {});
});
