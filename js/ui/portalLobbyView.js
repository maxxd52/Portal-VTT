import { BrowserVault } from '../services/browserVault.js?v=20261227a1';
import { CartridgePacker } from '../services/cartridgePacker.js?v=20261227a1';
import { GmHostLock } from '../services/gmHostLock.js?v=20261227a1';
import { RealtimeBridge } from '../services/realtimeBridge.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';

function escapeAccountHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatLobbyTierBadge(plan) {
  if (plan === 'pro_sub') return 'PRO CLOUD';
  if (plan === 'pro') return 'PRO';
  if (plan === 'guest') return 'INVITADO';
  return 'FREE';
}

function renderLobbyAdminSimSelect(acct) {
  if (!acct?.isAdmin) return '';
  const cur = acct.plan || 'pro_sub';
  const opts = [
    ['pro_sub', 'Admin: Pro + Cloud'],
    ['pro', 'Admin: Pro (Permanente)'],
    ['free', 'Admin: Free'],
    ['guest', 'Admin: Invitado']
  ];
  return `<select data-auth-sim-plan class="portal-btn portal-subpanel px-2 py-1 rounded-full text-[10px] font-mono-tech" aria-label="Simular plan (Admin)">${opts
    .map(([val, lbl]) => `<option value="${val}"${cur === val ? ' selected' : ''}>${lbl}</option>`)
    .join('')}</select>`;
}

/**
 * Portal-VTT entry lobby: create a portal with ruleset/options, join by code/URL, or resume recent portals.
 */
export const PortalLobbyViewMethods = {
  renderLobbyAccountState() {
    const area = this.els.lobbyAccountArea;
    if (!area) return;
    const acct = Service.getAccountState?.() || { configured: false, isAuthenticated: false, plan: 'guest' };
    if (!acct.configured) {
      area.innerHTML =
        '<span class="font-mono-tech text-[10px] px-2.5 py-1 rounded-full portal-subpanel opacity-80">P2P · Local Vault</span>';
      return;
    }
    const adminSelect = renderLobbyAdminSimSelect(acct);
    if (!acct.isAuthenticated) {
      const errHtml = acct.error
        ? `<span class="text-[10px] text-rose-400 truncate max-w-[180px]" title="${escapeAccountHtml(acct.error)}">${escapeAccountHtml(acct.error)}</span>`
        : '';
      area.innerHTML = `
        ${errHtml}
        ${adminSelect}
        <span class="font-mono-tech text-[10px] px-2.5 py-1 rounded-full portal-subpanel opacity-80">P2P · Invitado</span>
        <button type="button" data-auth-action="signin" class="portal-btn portal-subpanel px-2.5 py-1 rounded-full text-[11px] font-medium">Entrar (Google)</button>
      `;
      return;
    }
    const label = escapeAccountHtml(acct.user?.displayName || acct.user?.email || 'Cuenta');
    const tierBadge = formatLobbyTierBadge(acct.plan);
    area.innerHTML = `
      <span class="text-[11px] font-medium truncate max-w-[140px]" title="${label}">${label}</span>
      <span class="font-mono-tech text-[9px] px-2 py-0.5 rounded-full portal-subpanel font-semibold">${tierBadge}</span>
      ${adminSelect}
      <button type="button" data-auth-action="signout" class="portal-btn portal-subpanel px-2 py-1 rounded-full text-[10px] opacity-80 hover:opacity-100">Salir</button>
    `;
  },
  parsePortalInput(raw) {
    const val = String(raw || '').trim();
    if (!val) return '';
    try {
      if (/^https?:\/\//i.test(val) || val.includes('?room=')) {
        const u = new URL(val.startsWith('http') ? val : `https://portal.local/${val.replace(/^\/+/, '')}`);
        const room = u.searchParams.get('room');
        if (room) return room.trim().toUpperCase();
      }
    } catch (_) {}
    return val.toUpperCase();
  },

  syncUrlWithPortal(code, role) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('room', code);
      url.searchParams.set('role', role);
      window.history.replaceState(null, '', url.toString());
    } catch (_) {}
  },

  async showPortalLobby() {
    if (!this.els.portalLobby) return;
    GmHostLock.release();
    if (this._presenceTimer) {
      clearInterval(this._presenceTimer);
      this._presenceTimer = null;
    }
    RealtimeBridge.disconnect();
    Service.state.sheetOpen = false;
    Service.state.drawerOpen = false;
    Service.state.gmScreenOpen = false;
    Service.notify({ skipVaultSave: true, skipSceneTransition: true });
    this.els.sceneTransitionCurtain?.classList.remove('is-backdrop-instant', 'is-backdrop-visible', 'is-title-in', 'is-title-out');
    try {
      window.history.replaceState(null, '', window.location.pathname);
    } catch (_) {}
    this.els.portalLobby.classList.remove('hidden');
    this.els.portalLobby.classList.add('flex');
    this.renderLobbyAccountState();
    await this.renderRecentPortals();
  },

  hidePortalLobby() {
    if (!this.els.portalLobby) return;
    this.els.portalLobby.classList.add('hidden');
    this.els.portalLobby.classList.remove('flex');
  },

  async renderRecentPortals() {
    const box = this.els.recentPortalsList;
    if (!box) return;
    const rooms = await BrowserVault.listRooms();
    if (!rooms.length) {
      box.innerHTML = `<div class="text-[11px] opacity-55 text-center py-3">Todavía no hay portales guardados en este navegador.</div>`;
      return;
    }

    box.innerHTML = rooms
      .slice(0, 6)
      .map(
        (r) => `
        <div class="portal-subpanel rounded-xl px-3 py-2 flex items-center justify-between gap-2 group">
          <button type="button" data-open-portal="${r.code}" class="flex-1 min-w-0 text-left">
            <div class="flex items-center gap-2">
              <span class="font-semibold text-xs truncate">${r.title}</span>
              <span class="text-[9px] px-1.5 py-0.5 rounded-full font-mono-tech bg-white/10 opacity-80">Genérico</span>
            </div>
            <div class="text-[10px] opacity-60 font-mono-tech truncate">${r.code} · ${r.tokenCount} fichas</div>
          </button>
          <button type="button" data-del-portal="${r.code}" class="portal-btn w-6 h-6 p-0 rounded-full flex items-center justify-center opacity-50 hover:opacity-100 text-rose-400" title="Eliminar portal guardado">✕</button>
        </div>
      `
      )
      .join('');

    box.querySelectorAll('[data-open-portal]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const code = btn.dataset.openPortal;
        const locked = await GmHostLock.acquire(code);
        if (!locked) {
          this.showActionToast(
            `El portal ${code} ya está abierto como GM en otra pestaña. Ciérrala o únete como Jugador/Espectador.`
          );
          return;
        }
        this.armInitialSceneCurtain?.();
        await Service.openPortal(code, 'gm');
        RealtimeBridge.connect(code, (msg) => this.handleRealtimeMessage(msg), () => (Service.isHostNetwork() ? 'gm' : 'player'));
        this.startPresenceHeartbeat();
        this.syncUrlWithPortal(code, 'gm');
        this.hidePortalLobby();
        this.showActionToast(`Portal ${code} abierto.`);
      });
    });

    box.querySelectorAll('[data-del-portal]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await BrowserVault.clearRoom(btn.dataset.delPortal);
        await this.renderRecentPortals();
      });
    });
  },

  bindPortalLobbyEvents() {
    if (this.els.lobbyAccountArea && !this._lobbyAccountBound) {
      this._lobbyAccountBound = true;
      this.els.lobbyAccountArea.addEventListener('click', (e) => {
        const btn = e.target?.closest?.('[data-auth-action]');
        if (!btn) return;
        const action = btn.dataset.authAction;
        if (action === 'signin') Service.signInWithGoogle?.();
        else if (action === 'signout') Service.signOutAccount?.();
      });
      this.els.lobbyAccountArea.addEventListener('change', (e) => {
        const select = e.target?.closest?.('[data-auth-sim-plan]');
        if (!select) return;
        Service.setSimulatedAccountPlan?.(select.value);
      });
      Service.subscribeAccount?.(() => this.renderLobbyAccountState());
    }
    this.renderLobbyAccountState();

    if (this.els.btnBrandLobby) {
      this.els.btnBrandLobby.addEventListener('click', () => {
        this.showPortalLobby();
      });
    }

    if (this.els.createPortalForm) {
      this.els.createPortalForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const title = this.els.inpPortalName?.value.trim() || '';
        const ruleset = 'free';
        const mapId = 'empty';
        const dynamicLighting = Boolean(this.els.chkPortalDynLight?.checked);
        const showGrid = Boolean(this.els.chkPortalGrid?.checked);

        this.armInitialSceneCurtain?.();
        const code = await Service.createPortal({
          title,
          ruleset,
          mapId,
          dynamicLighting,
          showGrid
        });
        await GmHostLock.acquire(code);
        RealtimeBridge.connect(code, (msg) => this.handleRealtimeMessage(msg), () => (Service.isHostNetwork() ? 'gm' : 'player'));
        this.startPresenceHeartbeat();
        this.syncUrlWithPortal(code, 'gm');
        this.hidePortalLobby();
        this.showActionToast(`Portal ${code} creado.`);
      });
    }

    if (this.els.joinPortalForm) {
      this.els.joinPortalForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const code = this.parsePortalInput(this.els.inpJoinPortalCode?.value);
        if (!code) return;
        const role = this.els.selJoinPortalRole?.value === 'gm' ? 'gm' : 'player';
        if (role === 'gm') {
          const locked = await GmHostLock.acquire(code);
          if (!locked) {
            this.showActionToast(
              `El portal ${code} ya está abierto como GM en otra pestaña. Ciérrala o únete como Jugador/Espectador.`
            );
            return;
          }
        }
        this.armInitialSceneCurtain?.();
        await Service.openPortal(code, role);
        RealtimeBridge.connect(code, (msg) => this.handleRealtimeMessage(msg), () => (Service.isHostNetwork() ? 'gm' : 'player'));
        this.startPresenceHeartbeat();
        this.syncUrlWithPortal(code, role);
        this.hidePortalLobby();
        this.showActionToast(`Conectado al portal ${code}.`);
      });
    }

    if (this.els.inpLobbyCartridgeFile) {
      this.els.inpLobbyCartridgeFile.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const buffer = await file.arrayBuffer();
          const parsed = await CartridgePacker.parseCartridgeBuffer(buffer);
          this.armInitialSceneCurtain?.();
          const code = await Service.createPortal({
            title: parsed.world?.moduleTitle || file.name.replace(/\.[^.]+$/, ''),
            ruleset: 'free'
          });
          await GmHostLock.acquire(code);
          await Service.loadModulePackage(parsed);
          RealtimeBridge.connect(code, (msg) => this.handleRealtimeMessage(msg), () => (Service.isHostNetwork() ? 'gm' : 'player'));
          this.startPresenceHeartbeat();
          this.syncUrlWithPortal(code, 'gm');
          this.hidePortalLobby();
          this.showActionToast(`Cartucho "${Service.state.room.moduleTitle}" desplegado.`);
        } catch (err) {
          this.showActionToast(err.message || 'Error al importar cartucho.');
        }
        e.target.value = '';
      });
    }
  }
};
