/* ==========================================================================
   MODELO PURO DE CUENTAS Y ENTITLEMENTS (2-TIER: FREE vs PRO + CLOUD)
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

  const hasProFallback = plan === PLAN_TIERS.PRO || plan === PLAN_TIERS.PRO_SUB;
  const hasActiveCloud = plan === PLAN_TIERS.PRO_SUB;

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
      canAuthorSystems: true,
      canUseTurn: isAuthenticated,
      canUseWeather: hasProFallback,
      canUseAfx: hasProFallback,
      canStreamTableAudio: hasProFallback,
      canUsePremiumCosmetics: hasProFallback,
      canUseVoice: hasActiveCloud,
      canUseCloudVault: hasActiveCloud
    },
    error: typeof error === 'string' ? error : ''
  };
}

function resolveTableCapabilityAccess({
  accountState = null,
  isHostGm = false,
  hostUnlocked = false,
  capabilityKey = 'canUseVoice'
} = {}) {
  if (!accountState?.configured) {
    return { allowed: true, reason: 'local-dev', unlockedByHost: false };
  }
  if (isHostGm) {
    const allowed = Boolean(accountState?.capabilities?.[capabilityKey]);
    return {
      allowed,
      reason: allowed ? 'host-pro' : 'requires-pro',
      unlockedByHost: false
    };
  }
  if (hostUnlocked) {
    return { allowed: true, reason: 'host-pro-table', unlockedByHost: true };
  }
  return { allowed: false, reason: 'host-requires-pro', unlockedByHost: false };
}

export function resolveTableAudioAccess({
  accountState = null,
  isHostGm = false,
  hostTableAudioUnlocked = false
} = {}) {
  return resolveTableCapabilityAccess({
    accountState,
    isHostGm,
    hostUnlocked: hostTableAudioUnlocked,
    capabilityKey: 'canUseVoice'
  });
}

export function resolveTableMusicAccess({
  accountState = null,
  isHostGm = false,
  hostTableMusicUnlocked = false
} = {}) {
  return resolveTableCapabilityAccess({
    accountState,
    isHostGm,
    hostUnlocked: hostTableMusicUnlocked,
    capabilityKey: 'canStreamTableAudio'
  });
}
