/* ==========================================================================
   ENTRYPOINT: INICIALIZACIÓN DE LA APLICACIÓN
   ========================================================================== */

import { resolveRuntimeConfig } from './config/runtimeConfig.js?v=20261224c2';
import { Service } from './core/service.js?v=20261224c2';
import { RealtimeBridge } from './services/realtimeBridge.js?v=20261224c2';
import { View } from './core/view.js?v=20261224c2';

const initialRuntimeConfig = resolveRuntimeConfig();
const initialTp =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('tp') || ''
    : '';
if (initialTp) Service.setRoomTurnPass?.(initialTp);

RealtimeBridge.setIceServerProvider(
  async () => {
    const isHost = Boolean(Service.isHostNetwork?.());
    const roomPass = Service.getRoomTurnPass?.() || '';
    if (!isHost && !roomPass) return null;

    let idToken = '';
    if (isHost) {
      await Service.waitUntilAccountReady?.(3500);
      const audioAccess = Service.getTableAudioAccess?.();
      if (audioAccess && !audioAccess.allowed) return null;
      idToken = (await Service.getAuthIdToken?.()) || '';
    }

    const { turnEndpoint } = resolveRuntimeConfig();
    if (!turnEndpoint || typeof fetch !== 'function') return null;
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

  let lastGlobalErrToastAt = 0;
  const reportUnexpectedError = (errLike) => {
    const msg = String(errLike?.message || errLike || '');
    if (!msg || msg === 'Script error.' || msg.includes('ResizeObserver')) return;
    const now = Date.now();
    if (now - lastGlobalErrToastAt < 8000) return;
    lastGlobalErrToastAt = now;
    View.showActionToast?.('Ocurrió un error inesperado. Si persiste, exporta tu respaldo .portal y recarga.');
  };
  window.addEventListener('error', (e) => reportUnexpectedError(e?.error || e?.message));
  window.addEventListener('unhandledrejection', (e) => reportUnexpectedError(e?.reason));
}

window.addEventListener('DOMContentLoaded', () => {
  View.init();
  if (Service.isHostNetwork?.() || !new URLSearchParams(window.location.search).has('room')) {
    Service.initAccount().catch(() => {});
  }
});
