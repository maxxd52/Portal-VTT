/* ==========================================================================
   SEQUENCE COMPOSE MODEL: PURE STEP-COMPATIBLE LIVE COMPOSITION HELPERS
   ========================================================================== */

/**
 * Determine whether a candidate item can compose into the currently active step.
 * Returns null if incompatible.
 */
export function findCompatibleComposeCandidate(activeContext, candidateItem, normalizedCandidate) {
  if (!activeContext || typeof activeContext !== 'object') return null;
  const steps = Array.isArray(normalizedCandidate?.steps) ? normalizedCandidate.steps : [];
  if (steps.length === 0) return null;

  const mode = String(activeContext.mode || '').trim();
  const hasDiceInHand = Boolean(activeContext.hasDiceInHand);

  if (mode === 'roll_armed' || (!mode && hasDiceInHand)) {
    const step = steps.find((s) => (
      (s.type === 'roll' && s.rollKind !== 'request')
      || (s.type === 'modify' && s.effectMode === 'bonus' && (String(s.amountFormula || '').trim() || Number(s.amount) !== 0))
    ));
    if (!step) return null;
    const formula = step.type === 'roll'
      ? (String(step.formula || '').trim() || '1d20')
      : (String(step.amountFormula || '').trim() || String(Number(step.amount) || 0));
    return { kind: 'roll', step, formula };
  }

  if (mode === 'targets' && !activeContext.areaConfirmed && activeContext.areaConfig) {
    const curShape = String(activeContext.areaConfig.shape || '').trim();
    if (curShape === 'targets') {
      const step = steps.find((s) => s.type === 'targets' && s.shape === 'targets');
      if (!step) return null;
      const deltaFormula = String(step.targetFormula || '').trim();
      const deltaValue = Math.max(1, Math.round(Number(step.maxTargets ?? step.radiusCells) || 1));
      return { kind: 'targets_count', step, deltaFormula, deltaValue };
    }
    if (curShape && curShape !== 'self') {
      const step = steps.find((s) => s.type === 'targets' && s.shape !== 'targets' && s.shape !== 'self');
      if (!step) return null;
      const deltaFormula = String(step.radiusFormula || '').trim();
      const deltaValue = Math.max(0.5, Number(step.radiusCells) || 1);
      return { kind: 'area_radius', step, deltaFormula, deltaValue };
    }
    return null;
  }

  if (mode === 'modify') {
    const curEff = activeContext.currentStep?.effectMode || '';
    if (curEff === 'bonus' || curEff === 'passive') return null;
    const step = steps.find((s) => s.type === 'modify' && s.effectMode !== 'passive' && s.effectMode !== 'bonus');
    if (!step) return null;
    if (step.effectMode === 'condition') {
      return { kind: 'modify_condition', step, conditionKey: String(step.conditionKey || '').trim() };
    }
    return {
      kind: 'modify_amount',
      step,
      amountFormula: String(step.amountFormula || '').trim(),
      amount: Math.max(0, Number(step.amount) || 0)
    };
  }

  return null;
}

/**
 * Format a compact Spanish preview badge for the compose prompt.
 */
export function formatComposePreview(match, resolvedText = '') {
  if (!match || typeof match !== 'object') return '';
  if (resolvedText) {
    const clean = String(resolvedText).trim();
    return clean.startsWith('+') || clean.startsWith('−') || clean.startsWith('-') ? clean : `+${clean}`;
  }
  switch (match.kind) {
    case 'roll':
      return `+${String(match.formula || '').trim() || '1d20'}`;
    case 'area_radius':
      return `+${Number(match.deltaValue) || 1} cas`;
    case 'targets_count':
      return `+${Math.max(1, Math.round(Number(match.deltaValue) || 1))} obj`;
    case 'modify_amount':
      return `+${Math.max(0, Number(match.amount) || 0)}`;
    case 'modify_condition':
      return `+${String(match.conditionKey || 'Estado').trim()}`;
    default:
      return '';
  }
}
