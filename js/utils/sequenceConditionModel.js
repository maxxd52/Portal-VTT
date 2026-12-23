/* ==========================================================================
   SEQUENCE CONDITION MODEL: PURE EVALUATOR FOR CONDITIONAL ACTION STEPS
   ========================================================================== */

export const STEP_CONDITION_MODES = [
  { key: 'always', label: 'Siempre', needsValue: false },
  { key: 'even', label: 'Dado par', needsValue: false },
  { key: 'odd', label: 'Dado impar', needsValue: false },
  { key: 'nat_gte', label: 'Dado ≥ N', needsValue: true },
  { key: 'nat_lte', label: 'Dado ≤ N', needsValue: true },
  { key: 'total_gte', label: 'Total ≥ N', needsValue: true },
  { key: 'crit', label: 'Crítico', needsValue: false },
  { key: 'fumble', label: 'Pifia', needsValue: false }
];

const VALID_MODES = new Set(STEP_CONDITION_MODES.map((m) => m.key));
const VALUE_MODES = new Set(['nat_gte', 'nat_lte', 'total_gte']);

/** Normalize a step condition object; returns null for 'always' or invalid input. */
export function normalizeStepCondition(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const mode = String(raw.mode || 'always').trim();
  if (!VALID_MODES.has(mode) || mode === 'always') return null;
  if (VALUE_MODES.has(mode)) {
    const val = Math.round(Number(raw.value));
    return { mode, value: Number.isFinite(val) ? Math.max(-99, Math.min(999, val)) : 10 };
  }
  return { mode };
}

/** Extract natural die, die sides, crit and fumble flags from a rollFormula/recordRoll result. */
export function extractRollMetaForSequence(roll, fallbackLastRoll = null) {
  if (!roll || typeof roll !== 'object') {
    return { naturalDie: null, dieSides: 0, isCrit: false, isFumble: false };
  }
  const dice = Array.isArray(roll.dice) ? roll.dice : [];
  const firstDie = dice.find((d) => d && Number(d.sides) > 0 && Number.isFinite(Number(d.chosen)));
  const naturalDie = firstDie ? Number(firstDie.chosen) : null;
  const dieSides = firstDie ? Number(firstDie.sides) : 0;
  const ref = fallbackLastRoll && typeof fallbackLastRoll === 'object' ? fallbackLastRoll : null;
  const isCrit = Boolean(
    roll.isCrit !== undefined
      ? roll.isCrit
      : (ref?.isCrit !== undefined ? ref.isCrit : (firstDie && naturalDie === dieSides))
  );
  const isFumble = Boolean(
    roll.isFumble !== undefined
      ? roll.isFumble
      : (ref?.isFumble !== undefined ? ref.isFumble : (firstDie && naturalDie === 1))
  );
  return { naturalDie, dieSides, isCrit, isFumble };
}

/** Find the most recent roll result before `beforeIndex` in `seq.stepResults`. */
export function getLatestRollMeta(stepResults, beforeIndex = Infinity) {
  if (!stepResults || typeof stepResults !== 'object') return null;
  let bestIdx = -1;
  let bestEntry = null;
  for (const [k, entry] of Object.entries(stepResults)) {
    const idx = Number(k);
    if (!Number.isFinite(idx) || idx >= beforeIndex || !entry) continue;
    if (idx > bestIdx) {
      bestIdx = idx;
      bestEntry = entry;
    }
  }
  return bestEntry;
}

/** Human-readable short label for a normalized step condition. */
export function formatStepConditionLabel(raw) {
  const cond = normalizeStepCondition(raw);
  if (!cond) return 'Siempre';
  switch (cond.mode) {
    case 'even': return 'Dado par';
    case 'odd': return 'Dado impar';
    case 'nat_gte': return `Dado ≥ ${cond.value}`;
    case 'nat_lte': return `Dado ≤ ${cond.value}`;
    case 'total_gte': return `Total ≥ ${cond.value}`;
    case 'crit': return 'Crítico';
    case 'fumble': return 'Pifia';
    default: return 'Siempre';
  }
}

/** Evaluate whether a step's `when` condition is satisfied by `lastRollMeta`. */
export function evaluateStepCondition(raw, lastRollMeta) {
  const cond = normalizeStepCondition(raw);
  if (!cond) return { passed: true, reason: '' };
  const label = formatStepConditionLabel(cond);
  if (!lastRollMeta || typeof lastRollMeta !== 'object') {
    return { passed: false, reason: `Sin tirada previa (${label})` };
  }
  const nat = lastRollMeta.naturalDie;
  const hasNat = nat !== null && nat !== undefined && Number.isFinite(Number(nat));
  const total = Number(lastRollMeta.total);
  switch (cond.mode) {
    case 'even':
      return { passed: hasNat && Number(nat) % 2 === 0, reason: label };
    case 'odd':
      return { passed: hasNat && Math.abs(Number(nat)) % 2 === 1, reason: label };
    case 'nat_gte':
      return { passed: hasNat && Number(nat) >= cond.value, reason: label };
    case 'nat_lte':
      return { passed: hasNat && Number(nat) <= cond.value, reason: label };
    case 'total_gte':
      return { passed: Number.isFinite(total) && total >= cond.value, reason: label };
    case 'crit':
      return { passed: Boolean(lastRollMeta.isCrit), reason: label };
    case 'fumble':
      return { passed: Boolean(lastRollMeta.isFumble), reason: label };
    default:
      return { passed: true, reason: '' };
  }
}

/** Normalize 2-4 choice options for a `choice` step. */
export function normalizeChoiceOptions(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const cleaned = [];
  const seen = new Set();
  for (let i = 0; i < list.length && cleaned.length < 4; i += 1) {
    const o = list[i];
    if (!o || typeof o !== 'object') continue;
    const id = String(o.id || String.fromCharCode(97 + i)).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    cleaned.push({ id, label: String(o.label || `Opción ${id.toUpperCase()}`).trim() });
  }
  if (cleaned.length < 2) {
    const defaults = [
      { id: 'a', label: 'Opción A' },
      { id: 'b', label: 'Opción B' }
    ];
    for (const d of defaults) {
      if (cleaned.length >= 2) break;
      if (!seen.has(d.id)) {
        seen.add(d.id);
        cleaned.push(d);
      }
    }
  }
  return cleaned;
}

/** Normalize an optional branch identifier on an action step. */
export function normalizeStepBranch(raw) {
  return typeof raw === 'string' ? raw.trim() : '';
}

/** Collect unique `{ id, label }` branch options declared by `choice` steps. */
export function collectDeclaredBranches(steps) {
  if (!Array.isArray(steps)) return [];
  const out = [];
  const seen = new Set();
  for (const s of steps) {
    if (!s || s.type !== 'choice') continue;
    for (const opt of normalizeChoiceOptions(s.options)) {
      if (!seen.has(opt.id)) {
        seen.add(opt.id);
        out.push(opt);
      }
    }
  }
  return out;
}

/** Evaluate both branch membership and `when` condition for a step. */
export function isStepEligible(step, stepIndex, stepResults, selectedBranch = '') {
  if (!step || typeof step !== 'object') return false;
  const branch = normalizeStepBranch(step.branch);
  if (branch && branch !== String(selectedBranch || '').trim()) return false;
  const meta = getLatestRollMeta(stepResults, stepIndex);
  return evaluateStepCondition(step.when, meta).passed;
}

/** Find the next step index >= `startIndex` whose branch + `when` condition pass (or -1). */
export function findNextEligibleStepIndex(steps, startIndex, stepResults, selectedBranch = '') {
  if (!Array.isArray(steps) || startIndex < 0) return -1;
  for (let i = startIndex; i < steps.length; i += 1) {
    if (isStepEligible(steps[i], i, stepResults, selectedBranch)) return i;
  }
  return -1;
}

const escHtml = (v) => String(v ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

/** Return the first unused option ID in ['a', 'b', 'c', 'd']. */
export function nextChoiceOptionId(options) {
  const used = new Set((Array.isArray(options) ? options : []).map((o) => String(o?.id || '').trim()));
  for (const id of ['a', 'b', 'c', 'd']) {
    if (!used.has(id)) return id;
  }
  return '';
}

/** Render compact HTML controls for a step's optional `when` condition and `branch` tag. */
export function renderStepConditionFieldsHtml(idx, step, declaredBranches = []) {
  const cur = normalizeStepCondition(step?.when);
  const mode = cur?.mode || 'always';
  const def = STEP_CONDITION_MODES.find((m) => m.key === mode) || STEP_CONDITION_MODES[0];
  const opts = STEP_CONDITION_MODES
    .map((m) => `<option value="${m.key}" ${mode === m.key ? 'selected' : ''}>${m.label}</option>`)
    .join('');
  const valInput = def.needsValue
    ? `<input type="number" data-b-when-val="${idx}" value="${Number(cur?.value ?? 10)}" min="-99" max="999" class="portal-num-input w-12 py-0.5 text-center text-[10px] font-semibold" title="Valor N" />`
    : '';
  const whenRow = `<div class="flex items-center gap-1.5"><span class="text-[9.5px] opacity-65 shrink-0">Solo si</span><select data-b-when-mode="${idx}" class="portal-input px-1.5 py-0.5 text-[10px] font-semibold flex-1 min-w-0 cursor-pointer">${opts}</select>${valInput}</div>`;
  if (!Array.isArray(declaredBranches) || declaredBranches.length === 0 || step?.type === 'choice') {
    return whenRow;
  }
  const curBranch = normalizeStepBranch(step?.branch);
  const branchOpts = [
    `<option value="" ${!curBranch ? 'selected' : ''}>Todas (común)</option>`,
    ...declaredBranches.map((b) => `<option value="${escHtml(b.id)}" ${curBranch === b.id ? 'selected' : ''}>${escHtml(b.label)}</option>`)
  ].join('');
  return `${whenRow}<div class="flex items-center gap-1.5"><span class="text-[9.5px] opacity-65 shrink-0">Rama</span><select data-b-branch="${idx}" class="portal-input px-1.5 py-0.5 text-[10px] font-semibold flex-1 min-w-0 cursor-pointer">${branchOpts}</select></div>`;
}

/** Render option inputs for a `choice` ("Camino") card in the item creator. */
export function renderChoiceCardBodyHtml(idx, step, esc) {
  const opts = normalizeChoiceOptions(step?.options);
  const rows = opts
    .map((o, oi) => {
      const delBtn = opts.length > 2
        ? `<button type="button" data-b-choice-del="${idx}:${oi}" class="portal-btn w-5 h-5 p-0 rounded hover:bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0" title="Quitar opción">×</button>`
        : '';
      return `<div class="flex items-center gap-1"><span class="text-[9.5px] opacity-60 w-3 text-center shrink-0">${oi + 1}</span><input type="text" data-b-choice-opt="${idx}:${oi}" value="${esc(o.label)}" placeholder="Opción ${oi + 1}" class="portal-input px-2 py-0.5 text-[10.5px] flex-1 min-w-0" />${delBtn}</div>`;
    })
    .join('');
  const addBtn = opts.length < 4
    ? `<button type="button" data-b-choice-add="${idx}" class="portal-btn portal-subpanel px-2 py-0.5 rounded text-[9.5px] font-semibold self-start">+ Opción</button>`
    : '';
  return `<div class="flex flex-col gap-1">${rows}${addBtn}</div>`;
}

export const MAX_SEQUENCE_CALL_DEPTH = 3;

/** Normalize a callable item name for a `call` step. */
export function normalizeCallItemName(raw) {
  return String(raw || '').trim();
}

/** Resolve a callable item by name (case-insensitive), preferring caster inventory over compendium. */
export function resolveCallableItem(state, tokenId, callItemName) {
  const target = normalizeCallItemName(callItemName).toLowerCase();
  if (!target || !state || typeof state !== 'object') return null;
  const tok = (state.tokens || []).find((t) => t.id === tokenId);
  const inv = Array.isArray(tok?.inventory) ? tok.inventory : [];
  const fromInv = inv.find((i) => String(i?.name || '').trim().toLowerCase() === target);
  if (fromInv) return fromInv;
  const comp = Array.isArray(state.customItems)
    ? state.customItems
    : (Array.isArray(state.compendiumItems) ? state.compendiumItems : []);
  return comp.find((i) => String(i?.name || '').trim().toLowerCase() === target) || null;
}

/** Guard against recursion cycles and excessive callStack depth. */
export function canPushSequenceCall(seq, targetItemName) {
  const name = normalizeCallItemName(targetItemName).toLowerCase();
  if (!name) return { allowed: false, reason: 'Sin complemento' };
  const stack = Array.isArray(seq?.callStack) ? seq.callStack : [];
  if (stack.length >= MAX_SEQUENCE_CALL_DEPTH) {
    return { allowed: false, reason: `Límite de ${MAX_SEQUENCE_CALL_DEPTH} llamadas` };
  }
  const activeName = normalizeCallItemName(seq?.itemName).toLowerCase();
  if (activeName === name || stack.some((f) => normalizeCallItemName(f?.itemName).toLowerCase() === name)) {
    return { allowed: false, reason: 'Ciclo detectado' };
  }
  return { allowed: true, reason: '' };
}

/** Render compact input for a `call` ("Llamar") card in the item creator. */
export function renderCallCardBodyHtml(idx, step, esc) {
  const val = normalizeCallItemName(step?.callItemName);
  return `<input type="text" list="creatorCallableItemsList" data-b-call-item="${idx}" value="${esc(val)}" placeholder="Nombre del complemento (ej. Embate flexible)..." class="portal-input px-2 py-1 text-[10.5px] w-full" />`;
}
