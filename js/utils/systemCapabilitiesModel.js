/* ==========================================================================
   SYSTEM CAPABILITIES MODEL: PROGRESSIVE DISCLOSURE & 1-CLICK ARCHETYPES
   ========================================================================== */

export const DEFAULT_SYSTEM_CAPABILITIES = {
  rollUnder: true,
  successPools: true,
  diceRoles: true,
  resultTables: true,
  tagsAndAlerts: true,
  conditionMeta: true,
  sheetScoreAndSkill: true,
  sheetDieAndClock: true
};

export const CAPABILITY_DEFS = [
  { key: 'rollUnder', group: 'Dados', label: 'Roll-Under (≤ objetivo)', hint: 'Habilita tiradas bajo atributo/habilidad y fracciones ½ · ⅕' },
  { key: 'successPools', group: 'Dados', label: 'Pool de Éxitos (≥ N)', hint: 'Contar éxitos, doble éxito en máximo y pifia en 1' },
  { key: 'diceRoles', group: 'Dados', label: 'Dados con Rol / Color', hint: 'Dados duales (Esperanza/Miedo) o dado de estrés/riesgo' },
  { key: 'resultTables', group: 'Complementos', label: 'Tablas de resultados en Tirada', hint: 'Intérprete post-tirada por rangos (Dragonbane, 13th Age, PbtA)' },
  { key: 'tagsAndAlerts', group: 'Complementos', label: 'Etiquetas y Avisos condicionales', hint: 'Etiquetas mecánicas en complementos y avisos al armar tirada' },
  { key: 'conditionMeta', group: 'Complementos', label: 'Rondas y Cargas en Estados', hint: 'Duración automática en rondas y cargas al aplicar estados' },
  { key: 'sheetScoreAndSkill', group: 'Ficha', label: 'Base→Bono y Competencias', hint: 'Puntuaciones estilo D&D (16 → +3) y casillas de competencia' },
  { key: 'sheetDieAndClock', group: 'Ficha', label: 'Atributo=Dado y Relojes', hint: 'Bloques de dado (d4–d12) y contadores tipo Reloj' }
];

export const SYSTEM_ARCHETYPES = [
  {
    id: 'd20',
    label: 'd20 Táctico',
    hint: '1d20+@stat · Crítico/Pifia · Competencias',
    patch: {
      rollFormula: '1d20+@stat',
      resultMode: 'sum',
      successThreshold: 6,
      outcomeRule: 'high',
      showCrits: true,
      critMargin: 0,
      rollUnderFractions: false,
      doubleSuccessOnMax: false,
      botchOnOne: false,
      compareDiceRoles: false,
      diceRoles: []
    },
    capabilities: {
      rollUnder: false,
      successPools: false,
      diceRoles: false,
      resultTables: true,
      tagsAndAlerts: true,
      conditionMeta: true,
      sheetScoreAndSkill: true,
      sheetDieAndClock: false
    }
  },
  {
    id: 'd100',
    label: 'Investigación d100',
    hint: '1d100 ≤ habilidad · Difícil ½ · Extremo ⅕',
    patch: {
      rollFormula: '1d100',
      resultMode: 'rollUnder',
      successThreshold: 50,
      outcomeRule: 'low',
      showCrits: true,
      critMargin: 0,
      rollUnderFractions: true,
      doubleSuccessOnMax: false,
      botchOnOne: false,
      compareDiceRoles: false,
      diceRoles: []
    },
    capabilities: {
      rollUnder: true,
      successPools: false,
      diceRoles: false,
      resultTables: true,
      tagsAndAlerts: false,
      conditionMeta: true,
      sheetScoreAndSkill: false,
      sheetDieAndClock: false
    }
  },
  {
    id: 'pbta',
    label: 'Narrativo 2d6',
    hint: '2d6+@stat · 10+ Total · 7–9 Parcial · 6− Fallo',
    patch: {
      rollFormula: '2d6+@stat',
      resultMode: 'sum',
      outcomeRule: 'tiered',
      tieredHigh: 10,
      tieredMid: 7,
      showCrits: false,
      critMargin: 0,
      rollUnderFractions: false,
      doubleSuccessOnMax: false,
      botchOnOne: false,
      compareDiceRoles: false,
      diceRoles: []
    },
    capabilities: {
      rollUnder: false,
      successPools: false,
      diceRoles: false,
      resultTables: true,
      tagsAndAlerts: true,
      conditionMeta: false,
      sheetScoreAndSkill: false,
      sheetDieAndClock: true
    }
  },
  {
    id: 'dual',
    label: 'Dual 2d12',
    hint: '2d12 con Esperanza y Miedo + comparación',
    patch: {
      rollFormula: '1d12[esp]+1d12[miedo]+@stat',
      resultMode: 'sum',
      outcomeRule: 'high',
      showCrits: true,
      critMargin: 0,
      rollUnderFractions: false,
      doubleSuccessOnMax: false,
      botchOnOne: false,
      compareDiceRoles: true,
      diceRoles: [
        { key: 'esp', label: 'Esperanza', color: '#f59e0b', alertOn: 0 },
        { key: 'miedo', label: 'Miedo', color: '#8b5cf6', alertOn: 0 }
      ]
    },
    capabilities: {
      rollUnder: false,
      successPools: false,
      diceRoles: true,
      resultTables: false,
      tagsAndAlerts: true,
      conditionMeta: true,
      sheetScoreAndSkill: false,
      sheetDieAndClock: true
    }
  },
  {
    id: 'pool',
    label: 'Pool de Éxitos',
    hint: '@statd10 · Éxitos ≥ 6 · Crít/Pifia en pool',
    patch: {
      rollFormula: '@statd10',
      resultMode: 'success',
      successThreshold: 6,
      outcomeRule: 'none',
      showCrits: true,
      critMargin: 0,
      rollUnderFractions: false,
      doubleSuccessOnMax: false,
      botchOnOne: false,
      compareDiceRoles: false,
      diceRoles: []
    },
    capabilities: {
      rollUnder: false,
      successPools: true,
      diceRoles: true,
      resultTables: false,
      tagsAndAlerts: true,
      conditionMeta: true,
      sheetScoreAndSkill: false,
      sheetDieAndClock: true
    }
  }
];

export function resolveSystemCapabilities(state) {
  const raw = state?.systemConfig?.capabilities;
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SYSTEM_CAPABILITIES };
  }
  const out = { ...DEFAULT_SYSTEM_CAPABILITIES };
  for (const key of Object.keys(DEFAULT_SYSTEM_CAPABILITIES)) {
    if (raw[key] !== undefined) out[key] = Boolean(raw[key]);
  }
  return out;
}

const BASE_RESULT_MODE_OPTIONS = [
  ['sum', 'Total (Suma)'],
  ['max', 'Máx (Ventaja)'],
  ['min', 'Mín (Desventaja)'],
  ['each', 'c/u (Individual)'],
  ['success', 'Éxitos (≥ N)'],
  ['rollUnder', 'Éxito (≤ objetivo)']
];

export function getEnabledResultModeOptions(state, { includeInherit = false, inheritLabel = 'Modo: Según barra', currentMode = '' } = {}) {
  const caps = resolveSystemCapabilities(state);
  const cur = String(currentMode || '').trim();
  const out = [];
  if (includeInherit) out.push(['inherit', inheritLabel]);
  for (const [key, label] of BASE_RESULT_MODE_OPTIONS) {
    if (key === 'rollUnder' && !caps.rollUnder && cur !== 'rollUnder') continue;
    if (key === 'success' && !caps.successPools && cur !== 'success') continue;
    out.push([key, label]);
  }
  return out;
}
