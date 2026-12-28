/* ==========================================================================
   SEQUENCE SUMMARY MODEL: RESUMEN LEGIBLE EN VIVO DE PASOS Y PASIVOS
   ========================================================================== */

import { normalizeTagList } from './rollAlertsModel.js?v=20261227a1';

const SHAPE_LABELS = {
  circle: 'Círculo',
  cube: 'Cubo',
  cone: 'Cono',
  line: 'Línea'
};

function resolveResourceShortLabel(resources, key) {
  const cleanKey = String(key || 'hp').trim() || 'hp';
  if (cleanKey === 'hp') return 'HP';
  const found = (Array.isArray(resources) ? resources : []).find((r) => r.key === cleanKey);
  if (found && found.label) return String(found.label).trim();
  return cleanKey;
}

function resolveStatusLabel(statuses, key) {
  const cleanKey = String(key || '').trim();
  if (!cleanKey) return 'Estado';
  const found = (Array.isArray(statuses) ? statuses : []).find((s) => s.key === cleanKey);
  return found && found.label ? String(found.label).trim() : cleanKey;
}

function resolvePassiveTargetLabel(stats, target) {
  const key = String(target || 'ac').trim() || 'ac';
  if (key === 'ac') return 'CA';
  if (key === 'maxHp') return 'HP Máx';
  const found = (Array.isArray(stats) ? stats : []).find((s) => s.key === key || s.alias === key);
  return found && found.label ? String(found.label).trim() : key.toUpperCase();
}

export function buildSequenceFlowSummary(blocks, opts = {}) {
  const list = Array.isArray(blocks) ? blocks : [];
  const stats = Array.isArray(opts.stats) ? opts.stats : [];
  const resources = Array.isArray(opts.resources) ? opts.resources : [];
  const statuses = Array.isArray(opts.statuses) ? opts.statuses : [];

  const passives = [];
  const steps = [];

  for (const b of list) {
    if (!b || typeof b !== 'object') continue;

    if (b.type === 'modify' && b.effectMode === 'passive') {
      if (b.passiveMode === 'alert') {
        const note = String(b.passiveNote || '').trim();
        const bonus = String(b.passiveBonusFormula || '').trim();
        const reqTags = normalizeTagList(b.passiveRequireTags ?? b.requireTags);
        const tagSuffix = reqTags.length > 0 ? ` [${reqTags.map((t) => `#${t}`).join(' ')}]` : '';
        if (note) passives.push((bonus ? `Aviso: ${note} (+${bonus.replace(/^\+/, '')})` : `Aviso: ${note}`) + tagSuffix);
        continue;
      }
      const formula = String(b.passiveFormula || '').trim();
      const numVal = Number(b.passiveValue) || 0;
      const valTxt = formula || (numVal > 0 ? `+${numVal}` : String(numVal));
      const targetLbl = resolvePassiveTargetLabel(stats, b.passiveTarget);
      passives.push(`${valTxt} ${targetLbl}`.trim());
      continue;
    }

    if (b.type === 'targets' || b.type === 'area') {
      const shape = b.shape || 'targets';
      if (shape === 'self') {
        steps.push('Yo');
      } else if (shape === 'targets') {
        const tgt = String(b.targetFormula || '').trim() || String(Math.max(1, Math.round(Number(b.maxTargets ?? b.radiusCells) || 1)));
        steps.push(`Obj (${tgt})`);
      } else {
        const shapeLbl = SHAPE_LABELS[shape] || 'Área';
        const rad = String(b.radiusFormula || '').trim() || String(Number(b.radiusCells) || 2);
        steps.push(`${shapeLbl} ${rad}c`);
      }
      continue;
    }

    if (b.type === 'roll') {
      const kind = b.rollKind === 'request' ? 'request' : b.rollKind === 'opposed' ? 'opposed' : 'self';
      if (kind === 'request') {
        const lbl = String(b.label || '').trim() || 'Salvación';
        const dcTxt = String(b.dcFormula || '').trim() || String(Number(b.dc) || 0);
        steps.push(`${lbl} (CD ${dcTxt})`);
      } else if (kind === 'opposed') {
        const lbl = String(b.label || '').trim() || 'Enfrentada';
        const fTxt = String(b.formula || '').trim() || '1d20';
        steps.push(`${lbl} (${fTxt})`);
      } else {
        const lbl = String(b.label || '').trim() || 'Tirada';
        const fTxt = String(b.formula || '').trim() || '1d20';
        steps.push(`${lbl} (${fTxt})`);
      }
      continue;
    }

    if (b.type === 'modify' || b.type === 'apply_hp') {
      const eff = b.effectMode || (b.isHeal ? 'heal' : 'damage');
      const scopeTxt = b.targetScope === 'self' ? ' (Yo)' : '';
      if (eff === 'condition') {
        const condLbl = resolveStatusLabel(statuses, b.conditionKey);
        steps.push(`+ ${condLbl}${scopeTxt}`);
      } else if (eff === 'bonus') {
        const sign = b.bonusOp === '-' ? '−' : '+';
        const amtTxt = String(b.amountFormula || '').trim() || (Number(b.amount) > 0 ? String(Number(b.amount)) : 'Tirada');
        steps.push(`${sign} ${amtTxt} Barra`);
      } else {
        const sign = eff === 'heal' ? '+' : '−';
        const amtTxt = String(b.amountFormula || '').trim() || (Number(b.amount) > 0 ? String(Number(b.amount)) : 'Tirada');
        const resLbl = resolveResourceShortLabel(resources, b.resourceKey);
        steps.push(`${sign} ${amtTxt} ${resLbl}${scopeTxt}`);
      }
    }
  }

  return { passives, steps };
}

function evalSafeArithmetic(expr) {
  const clean = String(expr || '').trim();
  if (!clean || !/^[\d+\-*/().\s]+$/.test(clean)) return null;
  try {
    const val = Function(`"use strict"; return (${clean});`)();
    return Number.isFinite(val) ? val : null;
  } catch {
    return null;
  }
}

export function parseBarPayloadFormula(resolvedStr, sign = 1) {
  const dir = Number(sign) < 0 ? -1 : 1;
  let expr = String(resolvedStr || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '');
  if (!expr) return { dice: [], modifier: 0 };

  // Collapse parenthesized count expressions directly before 'd' or card/coin aliases, e.g. (3+2)d10 -> 5d10
  expr = expr.replace(/\(([^()]+)\)(?=(?:d(?:\d+|f)\b|moneda|carta|baraja|card))/gi, (_, inner) => {
    const val = evalSafeArithmetic(inner);
    return val === null ? `(${inner})` : String(Math.max(0, Math.round(val)));
  });

  const rawEntries = [];
  let remainder = expr;
  let hasDiceSyntax = false;

  const pushDie = (sides, count) => {
    if (!count) return;
    const prev = rawEntries.find((e) => e.sides === sides);
    if (prev) prev.count += count;
    else rawEntries.push({ sides, count });
  };

  remainder = remainder.replace(/([+-]?)(\d*)d(\d+|f)\b/gi, (_, op, cntStr, sidesStr) => {
    hasDiceSyntax = true;
    const termSign = op === '-' ? -1 : 1;
    const count = cntStr ? Math.max(0, Math.trunc(Number(cntStr) || 0)) : 1;
    const sides = sidesStr === 'f' ? 'fudge' : Math.max(2, Math.min(100, Math.trunc(Number(sidesStr) || 6)));
    pushDie(sides, termSign * dir * count);
    return '';
  });

  remainder = remainder.replace(/([+-]?)(\d*)(moneda|carta|baraja|card)\b/gi, (_, op, cntStr, kind) => {
    hasDiceSyntax = true;
    const termSign = op === '-' ? -1 : 1;
    const count = cntStr ? Math.max(0, Math.trunc(Number(cntStr) || 0)) : 1;
    const sides = kind === 'moneda' ? 2 : 'card';
    pushDie(sides, termSign * dir * count);
    return '';
  });

  let modifier = 0;
  const cleanRem = remainder.replace(/^\+/, '');
  if (cleanRem) {
    const remVal = evalSafeArithmetic(cleanRem);
    if (remVal !== null) modifier = Math.trunc(remVal) * dir;
  }

  return {
    dice: rawEntries.filter((e) => e.count !== 0),
    modifier,
    hasDiceSyntax
  };
}
