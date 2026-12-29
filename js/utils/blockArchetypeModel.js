/* ==========================================================================
   BLOCK ARCHETYPE MODEL: NON-DESTRUCTIVE ROLEPLAY PRESETS & INFERENCE
   ========================================================================== */

export const BLOCK_ARCHETYPES = {
  number: [
    { id: 'attr', label: 'Atributo', hint: 'Valor editable que tira el dado base del sistema' },
    { id: 'score', label: 'Base→Bono', hint: 'Puntuación base (ej. 16) con bono automático (+3)' },
    { id: 'skill', label: 'Habilidad', hint: 'Valor editable con casilla de competencia (+bono)' },
    { id: 'stat', label: 'Defensa / Dato', hint: 'Número de referencia (CA, Movimiento, Nivel) sin tirada' },
    { id: 'die', label: 'Dado', hint: 'Selector de dado (d4–d20) que tira su propio dado' }
  ],
  resource: [
    { id: 'bar', label: 'Barra', hint: 'Recurso con tope fijo y barra de progreso (HP, Maná)' },
    { id: 'pips', label: 'Casillas', hint: 'Puntos o usos discretos (1–6 casillas)' },
    { id: 'free', label: 'Contador', hint: 'Contador libre sin tope máximo (Oro, Flechas, XP)' }
  ],
  text: [
    { id: 'field', label: 'Campo', hint: 'Texto libre editable en la ficha (Clase, Raza, Notas)' },
    { id: 'roll', label: 'Botón tirada', hint: 'Botón fijo que lanza una fórmula al hacer clic' },
    { id: 'select', label: 'Selector', hint: 'Lista desplegable de opciones predefinidas' },
    { id: 'tags', label: 'Etiquetas', hint: 'Lista dinámica de rasgos, aspectos o etiquetas' }
  ]
};

export function getBlockArchetypes(kind) {
  return Array.isArray(BLOCK_ARCHETYPES[kind]) ? BLOCK_ARCHETYPES[kind] : [];
}

export function inferBlockArchetype(rawBlk) {
  if (!rawBlk || typeof rawBlk !== 'object') return null;
  const kind = rawBlk.kind;
  if (kind === 'container') return null;

  if (kind === 'number') {
    const vm = rawBlk.valueMode || 'manual';
    const rm = rawBlk.rollMode || 'base';
    const hide = Boolean(rawBlk.hideValue);
    const hasCheck = Boolean(rawBlk.hasCheck);
    if (hide || vm === 'calc' || rm === 'custom' || rm === 'sequence') return 'custom';
    if (vm === 'score' && rm === 'base' && !hasCheck) return 'score';
    if (vm === 'die' && rm === 'base' && !hasCheck) return 'die';
    if (vm === 'manual' && rm === 'base' && hasCheck) return 'skill';
    if (vm === 'manual' && rm === 'base' && !hasCheck) return 'attr';
    if (vm === 'manual' && rm === 'none' && !hasCheck) return 'stat';
    return 'custom';
  }

  if (kind === 'resource') {
    const maxMode = rawBlk.maxMode || ((Number(rawBlk.max) || 0) === 0 ? 'free' : 'fixed');
    const rm = rawBlk.rollMode === 'custom' ? 'custom' : 'none';
    const rs = rawBlk.resStyle || 'auto';
    const maxVal = Number(rawBlk.max) || 0;
    if (maxMode === 'calc' || rm === 'custom') return 'custom';
    if (maxMode === 'free') return 'free';
    if (rs === 'bar' || (rs === 'auto' && (rawBlk.key === 'hp' || maxVal > 6))) return 'bar';
    if (rs === 'pips' || (rs === 'auto' && rawBlk.key !== 'hp' && maxVal > 0 && maxVal <= 6)) return 'pips';
    return 'custom';
  }

  if (kind === 'text') {
    const tm = rawBlk.textMode || 'input';
    const ca = rawBlk.clickAction || 'none';
    if (ca === 'announce' || ca === 'sequence') return 'custom';
    if (tm === 'input' && ca === 'none') return 'field';
    if (tm === 'fixed' && ca === 'roll') return 'roll';
    if (tm === 'select' && ca === 'none') return 'select';
    if (tm === 'tags' && ca === 'none') return 'tags';
    return 'custom';
  }

  return null;
}

export function buildArchetypePatch(rawBlk, archetypeId, fallbackRollFormula = '1d20') {
  if (!rawBlk || typeof rawBlk !== 'object') return {};
  const kind = rawBlk.kind;

  if (kind === 'number') {
    if (archetypeId === 'attr') {
      return { valueMode: 'manual', rollMode: 'base', hasCheck: false, showSign: true, hideValue: false };
    }
    if (archetypeId === 'score') {
      return {
        valueMode: 'score',
        rollMode: 'base',
        hasCheck: false,
        hideValue: false,
        showSign: true,
        calcFormula: String(rawBlk.calcFormula || '').trim() || 'floor((@valor-10)/2)'
      };
    }
    if (archetypeId === 'skill') {
      const existingFormula = String(rawBlk.checkFormula || '').trim();
      return {
        valueMode: 'manual',
        rollMode: 'base',
        hasCheck: true,
        checkBonus: existingFormula ? 0 : (Number(rawBlk.checkBonus) || 2),
        checkFormula: existingFormula,
        checkRanks: Number(rawBlk.checkRanks) === 2 ? 2 : 1,
        showSign: true,
        hideValue: false
      };
    }
    if (archetypeId === 'stat') {
      return { valueMode: 'manual', rollMode: 'none', hasCheck: false, showSign: false, hideValue: false };
    }
    if (archetypeId === 'die') {
      return { valueMode: 'die', rollMode: 'base', hasCheck: false, hideValue: false };
    }
    return {};
  }

  if (kind === 'resource') {
    const curMax = Number(rawBlk.max) || 0;
    if (archetypeId === 'bar') {
      return {
        maxMode: 'fixed',
        resStyle: 'bar',
        max: curMax > 0 ? curMax : 10,
        rollMode: 'none',
        consumeOnRoll: false
      };
    }
    if (archetypeId === 'pips') {
      return {
        maxMode: 'fixed',
        resStyle: 'pips',
        max: curMax >= 1 && curMax <= 6 ? curMax : 3,
        rollMode: 'none',
        consumeOnRoll: false
      };
    }
    if (archetypeId === 'free') {
      return {
        maxMode: 'free',
        resStyle: 'counter',
        rollMode: 'none',
        consumeOnRoll: false
      };
    }
    return {};
  }

  if (kind === 'text') {
    if (archetypeId === 'field') return { textMode: 'input', clickAction: 'none' };
    if (archetypeId === 'roll') {
      return {
        textMode: 'fixed',
        clickAction: 'roll',
        formula: String(rawBlk.formula || '').trim() || String(fallbackRollFormula || '1d20')
      };
    }
    if (archetypeId === 'select') return { textMode: 'select', clickAction: 'none' };
    if (archetypeId === 'tags') return { textMode: 'tags', clickAction: 'none' };
    return {};
  }

  return {};
}
