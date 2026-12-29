/* ==========================================================================
   PORTAL-VTT LANDING PAGE SCRIPT (AUTH OPT-IN + JOIN POR CÓDIGO + TEMA)
   ========================================================================== */

import { resolveRuntimeConfig } from './config/runtimeConfig.js?v=20261227a1';
import { AuthService } from './services/authService.js?v=20261227a1';

const LANDING_THEME_KEY = 'portal_landing_theme_v1';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function parseInviteInput(raw) {
  const val = String(raw || '').trim();
  if (!val) return { room: '', tp: '' };
  try {
    if (/^https?:\/\//i.test(val) || val.includes('?room=') || val.includes('&room=')) {
      const u = new URL(val.startsWith('http') ? val : `https://portal.local/${val.replace(/^\/+/, '')}`);
      const room = String(u.searchParams.get('room') || '').trim().toUpperCase();
      const tp = String(u.searchParams.get('tp') || '').trim();
      if (room) return { room, tp };
    }
  } catch (_) {}
  return { room: val.toUpperCase(), tp: '' };
}

export function buildJoinAppUrl(raw) {
  const { room, tp } = parseInviteInput(raw);
  if (!room) return '';
  let url = `./app.html?room=${encodeURIComponent(room)}&role=player`;
  if (tp) url += `&tp=${encodeURIComponent(tp)}`;
  return url;
}

function applyLandingTheme(theme) {
  const next = theme === 'parchment' ? 'parchment' : 'slate';
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem(LANDING_THEME_KEY, next);
  } catch (_) {}
}

function showAuthNotice(message) {
  const box = document.getElementById('landingAuthNotice');
  const text = document.getElementById('landingAuthNoticeText');
  if (!box || !text) return;
  text.textContent = message;
  box.classList.remove('hidden');
}

function formatTierBadge(plan) {
  if (plan === 'pro_sub') return 'PRO CLOUD';
  if (plan === 'pro') return 'PRO';
  if (plan === 'guest') return 'INVITADO';
  return 'FREE';
}

function renderAdminSimSelect(acct) {
  if (!acct?.isAdmin) return '';
  const cur = acct.plan || 'pro_sub';
  const opts = [
    ['pro_sub', 'Admin: Pro + Cloud'],
    ['pro', 'Admin: Pro (Permanente)'],
    ['free', 'Admin: Free'],
    ['guest', 'Admin: Invitado']
  ];
  return `<select data-landing-sim-plan class="btn btn-sm" aria-label="Simular plan (Admin)">${opts
    .map(([val, lbl]) => `<option value="${val}"${cur === val ? ' selected' : ''}>${lbl}</option>`)
    .join('')}</select>`;
}

function renderLandingAccount(acct) {
  const navArea = document.getElementById('landingNavAccount');
  const heroAuthBtn = document.getElementById('landingHeroAuthBtn');
  if (acct?.error) showAuthNotice(acct.error);
  if (!navArea) return;

  if (!acct?.configured) {
    navArea.innerHTML =
      '<button type="button" data-landing-auth="signin" class="btn btn-sm">Acceder / Cuenta</button>';
    if (heroAuthBtn) heroAuthBtn.textContent = 'Crear cuenta / Acceder';
    return;
  }

  const adminSelect = renderAdminSimSelect(acct);

  if (!acct.isAuthenticated) {
    navArea.innerHTML = `
      ${adminSelect}
      <button type="button" data-landing-auth="signin" class="btn btn-sm">Entrar con Google</button>
    `;
    if (heroAuthBtn) heroAuthBtn.textContent = 'Crear cuenta con Google';
    return;
  }

  const label = escapeHtml(acct.user?.displayName || acct.user?.email || 'Cuenta');
  const tier = formatTierBadge(acct.plan);
  navArea.innerHTML = `
    <span class="pill-badge glass-sub" title="${label}">
      <span class="pill-dot"></span>
      <span>${label} · ${tier}</span>
    </span>
    ${adminSelect}
    <a href="./app.html" class="btn btn-primary btn-sm">Abrir Mesa</a>
    <button type="button" data-landing-auth="signout" class="btn btn-sm">Salir</button>
  `;
  if (heroAuthBtn) heroAuthBtn.textContent = `Sesión: ${tier}`;
}

function handleAuthAction(action) {
  const acct = AuthService.getAccountState();
  if (action === 'signout') {
    AuthService.signOut();
    return;
  }
  if (!acct.configured) {
    showAuthNotice(
      'Las cuentas de Google se activarán cuando conectes tu proyecto Firebase. Mientras tanto, puedes abrir una mesa gratis sin registro.'
    );
    return;
  }
  if (acct.isAuthenticated) {
    window.location.href = './app.html';
    return;
  }
  AuthService.signInWithGoogle();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    try {
      const savedTheme = localStorage.getItem(LANDING_THEME_KEY);
      if (savedTheme) applyLandingTheme(savedTheme);
    } catch (_) {}

    document.getElementById('btnLandingTheme')?.addEventListener('click', () => {
      const current = document.documentElement.dataset.theme;
      applyLandingTheme(current === 'parchment' ? 'slate' : 'parchment');
    });

    document.getElementById('btnCloseAuthNotice')?.addEventListener('click', () => {
      document.getElementById('landingAuthNotice')?.classList.add('hidden');
    });

    document.addEventListener('click', (e) => {
      const trigger = e.target?.closest?.('[data-landing-auth]');
      if (!trigger) return;
      handleAuthAction(trigger.dataset.landingAuth);
    });

    document.addEventListener('change', (e) => {
      const select = e.target?.closest?.('[data-landing-sim-plan]');
      if (!select) return;
      AuthService.setSimulatedPlan(select.value);
    });

    document.getElementById('landingJoinForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('inpLandingRoomCode');
      const nextUrl = buildJoinAppUrl(input?.value);
      if (!nextUrl) {
        input?.focus();
        return;
      }
      window.location.href = nextUrl;
    });

    AuthService.subscribe((acct) => renderLandingAccount(acct));
    AuthService.init(resolveRuntimeConfig()).then((acct) => renderLandingAccount(acct));
  });
}
