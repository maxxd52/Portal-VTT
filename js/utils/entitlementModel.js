/* ==========================================================================
   MODELO PURO DE CUENTAS Y ENTITLEMENTS (GUEST / FREE / PRO / PRO_SUB)
   ========================================================================== */

export const PLAN_TIERS = Object.freeze({
  GUEST: 'guest',
  FREE: 'free',
  PRO: 'pro',
  PRO_SUB: 'pro_sub'
});

export function normalizePlanTier(rawPlan, isAuthenticated = false, subscriptionActive = false) {
  if (!isAuthenticated) return PLAN_TIERS.GUEST;
  const normalized = typeof rawPlan === 'string' ? rawPlan.trim().toLowerCase() : '';
  if (normalized === PLAN_TIERS.PRO_SUB) return PLAN_TIERS.PRO_SUB;
  if (normalized === PLAN_TIERS.PRO) {
    return subscriptionActive ? PLAN_TIERS.PRO_SUB : PLAN_TIERS.PRO;
  }
  return PLAN_TIERS.FREE;
}

export function normalizeSimulatedPlan(rawPlan) {
  const normalized = typeof rawPlan === 'string' ? rawPlan.trim().toLowerCase() : '';
  if (
    normalized === PLAN_TIERS.GUEST ||
    normalized === PLAN_TIERS.FREE ||
    normalized === PLAN_TIERS.PRO ||
    normalized === PLAN_TIERS.PRO_SUB
  ) {
    return normalized;
  }
  return null;
}

export function resolveEntitlements({
  configured = false,
  user = null,
  userDoc = null,
  error = '',
  simulatedPlan = null
} = {}) {
  const isConfigured = Boolean(configured);
  const uid = typeof user?.uid === 'string' ? user.uid.trim() : '';
  const realAuthenticated = isConfigured && uid.length > 0;
  const isAdmin =
    realAuthenticated && String(userDoc?.role || '').trim().toLowerCase() === 'admin';
  const realPlan = realAuthenticated
    ? normalizePlanTier(userDoc?.plan, true, Boolean(userDoc?.subscriptionActive))
    : PLAN_TIERS.GUEST;

  const activeSim = isAdmin ? normalizeSimulatedPlan(simulatedPlan) : null;
  const plan = activeSim || realPlan;
  const isAuthenticated =
    isConfigured && (activeSim === PLAN_TIERS.GUEST ? false : realAuthenticated);

  let status = 'local';
  if (isConfigured) {
    status = isAuthenticated ? 'authenticated' : 'guest';
  }

  const hasPro = plan === PLAN_TIERS.PRO || plan === PLAN_TIERS.PRO_SUB;
  const hasMonthlySub = plan === PLAN_TIERS.PRO_SUB;

  return {
    configured: isConfigured,
    status,
    isAuthenticated,
    plan,
    realPlan,
    isAdmin,
    simulatedPlan: activeSim,
    isSimulating: Boolean(activeSim && activeSim !== realPlan),
    user: isAuthenticated
      ? {
          uid,
          email: typeof user?.email === 'string' ? user.email.trim() : '',
          displayName: typeof user?.displayName === 'string' ? user.displayName.trim() : ''
        }
      : null,
    capabilities: {
      canPlayP2P: true,
      canUseVoice: hasMonthlySub,
      canStreamTableAudio: hasMonthlySub,
      canUseTurn: hasMonthlySub,
      canAuthorSystems: hasPro,
      canUseCloudVault: hasMonthlySub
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
