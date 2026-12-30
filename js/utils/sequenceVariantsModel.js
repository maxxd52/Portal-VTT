/* ==========================================================================
   SEQUENCE VARIANTS MODEL: BRANCHING SEQUENCE VARIANTS WITH OPTIONAL GATING
   Zero DOM access, zero side effects — safe for Node unit tests.
   ========================================================================== */

function slugifyVariantId(raw, fallback) {
  const slug = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || fallback;
}

/**
 * Normalize an item's variant selection mode ('choose' at launch vs 'select' on sheet).
 * @param {string} raw
 * @returns {'choose'|'select'}
 */
export function normalizeVariantMode(raw) {
  return raw === 'select' ? 'select' : 'choose';
}

/**
 * Normalize an optional variant visibility requirement ({ key, min }).
 * Returns null if key is empty or min is not a positive finite number.
 * @param {object|null|undefined} raw
 * @returns {{ key: string, min: number }|null}
 */
export function normalizeVariantRequires(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const key = String(raw.key || '').trim();
  if (!key) return null;
  const num = Number(raw.min);
  if (!Number.isFinite(num) || num <= 0) return null;
  const min = Math.max(1, Math.round(num));
  return { key, min };
}

/**
 * Normalize an array of sequence variants.
 * @param {Array<object>} rawVariants
 * @param {{ normalizeSteps?: (steps: Array<object>) => Array<object> }} [opts]
 * @returns {Array<object>}
 */
export function normalizeItemVariants(rawVariants, { normalizeSteps } = {}) {
  if (!Array.isArray(rawVariants) || rawVariants.length === 0) return [];
  const out = [];
  const seenIds = new Set();

  rawVariants.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const label = String(raw.label || '').trim() || (idx === 0 ? 'Base' : `Variante ${idx + 1}`);
    const fallbackId = idx === 0 ? 'base' : `var-${idx + 1}`;
    const baseId = String(raw.id || '').trim() || slugifyVariantId(label, fallbackId);
    let id = baseId;
    let suffix = 2;
    while (seenIds.has(id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }
    seenIds.add(id);

    const steps = typeof normalizeSteps === 'function'
      ? normalizeSteps(raw.steps)
      : (Array.isArray(raw.steps)
          ? raw.steps.filter((s) => s && typeof s === 'object').map((s) => ({ ...s }))
          : []);
    const requires = normalizeVariantRequires(raw.requires);

    out.push({
      id,
      label,
      steps,
      ...(requires ? { requires } : {})
    });
  });

  return out;
}

/**
 * Resolve the current numeric value for a requirement key from actor/item context.
 * @param {string} reqKey
 * @param {{ actor?: object|null, item?: object|null, resolveStat?: (key: string, actor: object|null) => number }} [ctx]
 * @returns {number}
 */
export function resolveActorRequirementValue(reqKey, { actor = null, item = null, resolveStat = null } = {}) {
  const key = String(reqKey || '').trim();
  if (!key) return Infinity;

  if (key === '__uses__') {
    if (!item || (item.usageMode !== 'charges' && item.usageMode !== 'consumable' && item.uses === undefined)) {
      return Infinity;
    }
    return Math.max(0, Number(item.uses) || 0);
  }

  if (typeof resolveStat === 'function') {
    const val = resolveStat(key, actor);
    if (val !== null && val !== undefined && val !== '' && Number.isFinite(Number(val))) {
      return Number(val);
    }
  }

  if (key === 'hp') return Number(actor?.hp) || 0;
  if (actor?.resources && Object.prototype.hasOwnProperty.call(actor.resources, key)) {
    const res = actor.resources[key];
    if (res && typeof res === 'object') return Number(res.val ?? res.value) || 0;
    return Number(res) || 0;
  }
  if (actor?.stats && Object.prototype.hasOwnProperty.call(actor.stats, key)) {
    return Number(actor.stats[key]) || 0;
  }
  if (actor && Object.prototype.hasOwnProperty.call(actor, key) && typeof actor[key] !== 'object') {
    return Number(actor[key]) || 0;
  }
  return 0;
}

/**
 * Evaluate whether a single variant's requirement is met.
 * @param {object} variant
 * @param {object} [ctx]
 * @returns {{ met: boolean, current: number, required: number, key: string }}
 */
export function evaluateVariantRequirement(variant, ctx = {}) {
  const req = variant?.requires;
  if (!req || !req.key) {
    return { met: true, current: 0, required: 0, key: '' };
  }
  const current = resolveActorRequirementValue(req.key, ctx);
  return {
    met: current >= req.min,
    current,
    required: req.min,
    key: req.key
  };
}

/**
 * Filter variants to those whose requirement is met, falling back to [variants[0]] if none match.
 * @param {Array<object>} variants
 * @param {object} [ctx]
 * @returns {Array<object>}
 */
export function resolveVisibleVariants(variants, ctx = {}) {
  if (!Array.isArray(variants) || variants.length === 0) return [];
  const met = variants.filter((v) => evaluateVariantRequirement(v, ctx).met);
  return met.length > 0 ? met : [variants[0]];
}

/**
 * Return the effective variants list for an item (explicit variants, or implicit single Base from steps).
 * @param {object} item
 * @returns {Array<object>}
 */
export function resolveEffectiveItemVariants(item) {
  if (Array.isArray(item?.variants) && item.variants.length > 0) {
    return item.variants;
  }
  if (Array.isArray(item?.steps) && item.steps.length > 0) {
    return [{ id: 'base', label: 'Base', steps: item.steps }];
  }
  return [];
}

/**
 * Resolve the initial variant selection & picker visibility when launching an item.
 * @param {object} item
 * @param {object} [ctx]
 * @param {{ preferredVariantId?: string }} [opts]
 * @returns {{ mode: 'choose'|'select', allVariants: Array<object>, visibleVariants: Array<object>, activeVariant: object|null, showPicker: boolean }}
 */
export function resolveInitialVariant(item, ctx = {}, { preferredVariantId = '' } = {}) {
  const allVariants = resolveEffectiveItemVariants(item);
  const mode = normalizeVariantMode(item?.variantMode);
  if (allVariants.length === 0) {
    return { mode, allVariants: [], visibleVariants: [], activeVariant: null, showPicker: false };
  }

  const visibleVariants = resolveVisibleVariants(allVariants, ctx);
  if (mode === 'select') {
    const wantId = String(preferredVariantId || item?.activeVariantId || '').trim();
    const chosen = visibleVariants.find((v) => v.id === wantId) || visibleVariants[0] || allVariants[0];
    return {
      mode: 'select',
      allVariants,
      visibleVariants: [chosen],
      activeVariant: chosen,
      showPicker: false
    };
  }

  const wantId = String(preferredVariantId || '').trim();
  const chosen = visibleVariants.find((v) => v.id === wantId) || visibleVariants[0] || allVariants[0];
  return {
    mode: 'choose',
    allVariants,
    visibleVariants,
    activeVariant: chosen,
    showPicker: visibleVariants.length > 1
  };
}

/**
 * Format a variant requirement as a compact human-readable label (e.g. "Nivel ≥ 3", "Cargas ≥ 3").
 * @param {{ key: string, min: number }|null|undefined} requires
 * @param {{ stats?: Array<object>, resources?: Array<object> }} [opts]
 * @returns {string}
 */
export function formatVariantRequirement(requires, { stats = [], resources = [] } = {}) {
  if (!requires || !requires.key) return '';
  if (requires.key === '__uses__') return `Cargas ≥ ${requires.min}`;
  if (requires.key === 'hp') return `HP ≥ ${requires.min}`;

  const statMatch = (Array.isArray(stats) ? stats : []).find((s) => s && (s.key === requires.key || s.alias === requires.key));
  if (statMatch) return `${statMatch.label || statMatch.key} ≥ ${requires.min}`;

  const resMatch = (Array.isArray(resources) ? resources : []).find((r) => r && r.key === requires.key);
  if (resMatch) return `${resMatch.label || resMatch.key} ≥ ${requires.min}`;

  return `${requires.key} ≥ ${requires.min}`;
}
