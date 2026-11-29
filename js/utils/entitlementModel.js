/* ==========================================================================
   MODELO PURO DE CUENTAS Y ENTITLEMENTS (GUEST / FREE / PRO)
   ========================================================================== */

export const PLAN_TIERS = Object.freeze({
  GUEST: 'guest',
  FREE: 'free',
  PRO: 'pro'
});

export function normalizePlanTier(rawPlan, isAuthenticated = false) {
  if (!isAuthenticated) return PLAN_TIERS.GUEST;
  const normalized = typeof rawPlan === 'string' ? rawPlan.trim().toLowerCase() : '';
  if (normalized === PLAN_TIERS.PRO) return PLAN_TIERS.PRO;
  return PLAN_TIERS.FREE;
}

export function resolveEntitlements({
  configured = false,
  user = null,
  userDoc = null,
  error = ''
} = {}) {
  const isConfigured = Boolean(configured);
  const uid = typeof user?.uid === 'string' ? user.uid.trim() : '';
  const isAuthenticated = isConfigured && uid.length > 0;
  const plan = isAuthenticated ? normalizePlanTier(userDoc?.plan, true) : PLAN_TIERS.GUEST;

  let status = 'local';
  if (isConfigured) {
    status = isAuthenticated ? 'authenticated' : 'guest';
  }

  const isPro = plan === PLAN_TIERS.PRO;

  return {
    configured: isConfigured,
    status,
    isAuthenticated,
    plan,
    user: isAuthenticated
      ? {
          uid,
          email: typeof user?.email === 'string' ? user.email.trim() : '',
          displayName: typeof user?.displayName === 'string' ? user.displayName.trim() : ''
        }
      : null,
    capabilities: {
      canPlayP2P: true,
      canUseVoice: isPro,
      canStreamTableAudio: isPro,
      canUseTurn: isPro,
      canAuthorSystems: isPro,
      canUseCloudVault: isPro
    },
    error: typeof error === 'string' ? error : ''
  };
}

export function resolveTableAudioAccess({
  accountState = null,
  isHostGm = false,
  hostTableAudioUnlocked = false
} = {}) {
  if (!accountState?.configured) {
    return { allowed: true, reason: 'local-dev', unlockedByHost: false };
  }
  if (isHostGm) {
    const allowed = Boolean(accountState?.capabilities?.canUseVoice);
    return {
      allowed,
      reason: allowed ? 'host-pro' : 'requires-pro',
      unlockedByHost: false
    };
  }
  if (hostTableAudioUnlocked) {
    return { allowed: true, reason: 'host-pro-table', unlockedByHost: true };
  }
  return { allowed: false, reason: 'host-requires-pro', unlockedByHost: false };
}
