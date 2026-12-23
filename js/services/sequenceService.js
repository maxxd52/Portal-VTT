/* ==========================================================================
   SEQUENCE SERVICE: SECUENCIAS DE ACCIONES, ÁREAS Y SOLICITUDES DE TIRADA
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261223a3';
import { RealtimeBridge } from './realtimeBridge.js?v=20261223a3';
import { parseBarPayloadFormula } from '../utils/sequenceSummaryModel.js?v=20261223a3';
import {
  canPushSequenceCall,
  evaluateStepCondition,
  extractRollMetaForSequence,
  findNextEligibleStepIndex,
  getLatestRollMeta,
  isStepEligible,
  resolveCallableItem
} from '../utils/sequenceConditionModel.js?v=20261223a3';

export const SequenceServiceMethods = {
  _resolveRequestFormula(rawStatKey, explicitFormula, actor = null) {
    const statKey = rawStatKey ? Selector.normalizeStatKey(rawStatKey) : '';
    const statDef = statKey
      ? Selector.getSheetStatsDef(this.state, actor).find((s) => s.key === statKey || s.alias === statKey)
      : null;
    const statLabel = statDef ? statDef.label : (statKey ? statKey.toUpperCase() : '');
    let formula = String(explicitFormula || '').trim();
    if (!formula) {
      const sysBase = String(this.state.systemConfig?.rollFormula || '1d20+@stat').trim();
      if (statDef || statKey) {
        const ref = statDef ? statDef.alias : statKey;
        formula = sysBase.includes('@stat') ? sysBase.replace(/@stat\b/gi, `@${ref}`) : `${sysBase}+@${ref}`;
      } else {
        formula = sysBase.replace(/\+\s*@stat\b|@stat\b/gi, '').trim() || '1d20';
      }
    }
    return { statKey, statLabel, formula };
  },

  startItemSequence(tokenId, invItem, opts = {}) {
    const normalized = Selector.normalizeItemSchema(invItem);
    const steps = normalized.steps || [];
    const itemMessage = String(normalized.message || invItem.message || '').trim();
    if (steps.length === 0 && !itemMessage) return false;

    const caster = (this.state.tokens || []).find((t) => t.id === tokenId) || null;
    this.state.activeRollRequest = null;
    this.state.activeSequence = {
      id: `seq-${Date.now().toString(36)}`,
      tokenId,
      casterName: caster ? caster.name : '',
      itemName: invItem.name || 'Complemento',
      itemKind: invItem.kind || 'equipment',
      itemIcon: String(invItem.icon || '').trim(),
      itemColor: String(invItem.color || '#8b5cf6').trim(),
      itemMessage,
      steps,
      currentIndex: -1,
      mode: 'info',
      stepMessage: itemMessage,
      areaConfirmed: false,
      targetTokenIds: this.state.selectedTokenId && this.state.selectedTokenId !== tokenId
        ? [this.state.selectedTokenId]
        : [],
      stepResults: {},
      skippedSteps: {},
      selectedBranch: '',
      callStack: [],
      saveResults: {},
      selectedDamageStep: null,
      lastDamageTotal: 0,
      pendingUse: opts.deferConsume
        ? { tokenId, invUid: opts.invUid || invItem.uid || '', lightMeters: Boolean(opts.lightMeters) }
        : null
    };

    if (itemMessage) {
      this.recordEvent('USAR_OBJETO', `${caster ? caster.name + ' · ' : ''}${invItem.name}: ${itemMessage}`);
      this.notify({ skipVaultSave: true });
      return true;
    }

    if (steps.length > 0) {
      this.executeSequenceStep(0);
    }
    return true;
  },

  chooseSequenceBranch(branchId) {
    const seq = this.state.activeSequence;
    if (!seq) return false;
    seq.selectedBranch = String(branchId || '').trim();
    const startIdx = seq.currentIndex + 1;
    const nextIdx = findNextEligibleStepIndex(seq.steps, startIdx, seq.stepResults, seq.selectedBranch);
    const endSkip = nextIdx >= 0 ? nextIdx : seq.steps.length;
    if (!seq.skippedSteps) seq.skippedSteps = {};
    for (let i = startIdx; i < endSkip; i += 1) {
      const st = seq.steps[i];
      if (!st) continue;
      seq.skippedSteps[i] = st.branch && st.branch !== seq.selectedBranch ? `Rama ${st.branch}` : 'Omitido';
    }
    if (nextIdx >= 0) {
      this.executeSequenceStep(nextIdx);
    } else {
      this.notify({ skipVaultSave: true });
    }
    return true;
  },

  returnFromSequenceCall() {
    const seq = this.state.activeSequence;
    if (!seq || !Array.isArray(seq.callStack) || seq.callStack.length === 0) return false;
    const parent = seq.callStack.pop();
    Object.assign(seq, {
      itemName: parent.itemName,
      itemKind: parent.itemKind,
      itemIcon: parent.itemIcon,
      itemColor: parent.itemColor,
      itemMessage: parent.itemMessage,
      steps: parent.steps,
      currentIndex: parent.currentIndex,
      stepResults: parent.stepResults || {},
      skippedSteps: parent.skippedSteps || {},
      selectedBranch: parent.selectedBranch || '',
      targetTokenIds: parent.targetTokenIds || [],
      areaConfirmed: Boolean(parent.areaConfirmed),
      selectedDamageStep: parent.selectedDamageStep ?? null,
      lastDamageTotal: parent.lastDamageTotal || 0,
      pendingUse: parent.pendingUse ?? null,
      mode: 'info',
      stepMessage: parent.itemMessage || ''
    });
    const nextIdx = findNextEligibleStepIndex(seq.steps, parent.currentIndex + 1, seq.stepResults, seq.selectedBranch);
    if (nextIdx >= 0) {
      this.executeSequenceStep(nextIdx);
    } else {
      this.notify({ skipVaultSave: true });
    }
    return true;
  },

  _consumePendingSequenceUse() {
    const seq = this.state.activeSequence;
    if (!seq || !seq.pendingUse) return false;
    const { tokenId, invUid, lightMeters } = seq.pendingUse;
    seq.pendingUse = null;
    const tok = (this.state.tokens || []).find((t) => t.id === tokenId);
    const inv = tok && Array.isArray(tok.inventory) ? tok.inventory.find((i) => i.uid === invUid) : null;
    if (!tok || !inv) return false;
    const res = this._consumeInventoryItemUse(tok, inv);
    if (res?.consumed) this.notify({ redrawFog: Boolean(lightMeters) });
    return true;
  },

  executeSequenceStep(stepIndex, opts = {}) {
    const seq = this.state.activeSequence;
    if (!seq || !Array.isArray(seq.steps)) return;
    if (stepIndex === -1 && seq.itemMessage) {
      if (this.state.tool === 'areaSelect') {
        this.state.tool = 'select';
        this.state.areaSelectConfig = null;
        this.state.ruler = null;
      }
      seq.currentIndex = -1;
      seq.mode = 'info';
      seq.stepMessage = seq.itemMessage;
      this.notify({ skipVaultSave: true });
      return;
    }
    if (!seq.steps[stepIndex]) return;
    const step = seq.steps[stepIndex];
    if (!opts.force && (step.when || step.branch)) {
      if (!isStepEligible(step, stepIndex, seq.stepResults, seq.selectedBranch)) {
        if (!seq.skippedSteps) seq.skippedSteps = {};
        const meta = getLatestRollMeta(seq.stepResults, stepIndex);
        const evalRes = evaluateStepCondition(step.when, meta);
        seq.skippedSteps[stepIndex] = step.branch && step.branch !== seq.selectedBranch
          ? `Rama ${step.branch}`
          : (evalRes.reason || 'Condición no cumplida');
        const nextIdx = findNextEligibleStepIndex(seq.steps, stepIndex + 1, seq.stepResults, seq.selectedBranch);
        if (nextIdx >= 0) {
          this.executeSequenceStep(nextIdx, opts);
          return;
        }
        this.notify({ skipVaultSave: true });
        return;
      }
    }
    if (seq.skippedSteps) delete seq.skippedSteps[stepIndex];
    seq.currentIndex = stepIndex;
    if (this.state.tool === 'areaSelect' && step.type !== 'area' && step.type !== 'targets') {
      this.state.tool = 'select';
      this.state.areaSelectConfig = null;
      this.state.ruler = null;
    }
    const caster = (this.state.tokens || []).find((t) => t.id === seq.tokenId) || null;
    const casterPrefix = caster ? `${caster.name} · ` : '';
    const stepMsg = String(step.message || '').trim();
    seq.stepMessage = stepMsg;
    seq.mode = step.type;

    if (step.type === 'choice') {
      this.notify({ skipVaultSave: true });
      return;
    }

    if (step.type === 'call') {
      const target = resolveCallableItem(this.state, seq.tokenId, step.callItemName);
      const gate = canPushSequenceCall(seq, target?.name || step.callItemName);
      const childNorm = target ? Selector.normalizeItemSchema(target) : null;
      const hasChildContent = Boolean(childNorm && (childNorm.steps.length > 0 || childNorm.message));
      if (!target || !gate.allowed || !hasChildContent) {
        if (!seq.skippedSteps) seq.skippedSteps = {};
        seq.skippedSteps[stepIndex] = gate.reason || 'Complemento no encontrado';
        const nextIdx = findNextEligibleStepIndex(seq.steps, stepIndex + 1, seq.stepResults, seq.selectedBranch);
        if (nextIdx >= 0) {
          this.executeSequenceStep(nextIdx, opts);
          return;
        }
        this.notify({ skipVaultSave: true });
        return;
      }
      if (!Array.isArray(seq.callStack)) seq.callStack = [];
      seq.callStack.push({
        itemName: seq.itemName,
        itemKind: seq.itemKind,
        itemIcon: seq.itemIcon,
        itemColor: seq.itemColor,
        itemMessage: seq.itemMessage,
        steps: seq.steps,
        currentIndex: stepIndex,
        stepResults: seq.stepResults,
        skippedSteps: seq.skippedSteps,
        selectedBranch: seq.selectedBranch,
        targetTokenIds: seq.targetTokenIds,
        areaConfirmed: seq.areaConfirmed,
        selectedDamageStep: seq.selectedDamageStep,
        lastDamageTotal: seq.lastDamageTotal,
        pendingUse: seq.pendingUse
      });
      seq.itemName = target.name || step.callItemName;
      seq.itemKind = target.kind || 'ability';
      seq.itemIcon = String(target.icon || '').trim();
      seq.itemColor = String(target.color || seq.itemColor || '#8b5cf6').trim();
      seq.itemMessage = String(childNorm.message || target.message || '').trim();
      seq.steps = childNorm.steps || [];
      seq.currentIndex = -1;
      seq.mode = 'info';
      seq.stepMessage = seq.itemMessage;
      seq.stepResults = {};
      seq.skippedSteps = {};
      seq.selectedBranch = '';
      seq.pendingUse = null;
      if (seq.itemMessage) {
        this.notify({ skipVaultSave: true });
        return;
      }
      if (seq.steps.length > 0) {
        this.executeSequenceStep(0);
      }
      return;
    }

    if (step.type === 'save_request' || (step.type === 'roll' && step.rollKind === 'request')) {
      this._consumePendingSequenceUse();
      const fallbackTargets = this.state.selectedTokenId ? [this.state.selectedTokenId] : [];
      const targetIds = seq.targetTokenIds.length > 0 ? seq.targetTokenIds : fallbackTargets;
      const { statKey, statLabel, formula } = this._resolveRequestFormula(
        String(step.statKey || '').trim(),
        step.formula,
        caster
      );
      seq.mode = 'roll_request';
      const resolvedDc = this.resolveNumericFormula(step.dcFormula || '', caster, {
        fallback: Number(step.dc) || 0,
        min: 0,
        max: 99,
        rollDice: true,
        label: `${casterPrefix}CD · ${step.label || seq.itemName}`
      }).value;
      this.sendRollRequest({
        label: step.label || (statLabel ? `Salvación de ${statLabel}` : 'Tirada solicitada'),
        statKey,
        formula,
        dc: resolvedDc,
        targetTokenIds: targetIds,
        damageTotal: seq.lastDamageTotal || 0
      });
      return;
    }

    if (step.type === 'roll' && step.rollKind === 'opposed') {
      this._consumePendingSequenceUse();
      const casterFormula = String(step.formula || '').trim() || '1d20';
      const rollOpts = {
        resultMode: step.resultMode || 'inherit',
        successThreshold: Number(step.successThreshold) || 6
      };
      const roll = this.rollFormula(
        casterFormula,
        caster,
        `${casterPrefix}${step.label || seq.itemName}`,
        stepMsg,
        rollOpts
      );
      const casterTotal = roll ? Number(roll.total) || 0 : 0;
      const casterMeta = extractRollMetaForSequence(roll, this.state.dice?.lastRoll);
      if (!seq.stepResults) seq.stepResults = {};
      seq.stepResults[stepIndex] = {
        stepIndex,
        label: step.label || seq.itemName,
        total: casterTotal,
        ...casterMeta,
        opposed: true,
        feedsModify: false
      };

      const oppStatRaw = String(step.opposedStatKey || '').trim();
      const oppFormulaRaw = String(step.opposedFormula || '').trim();
      let targetStatKey = '';
      let targetFormula = casterFormula;
      if (oppFormulaRaw || oppStatRaw) {
        const resolved = this._resolveRequestFormula(oppStatRaw, oppFormulaRaw, caster);
        targetStatKey = resolved.statKey;
        targetFormula = resolved.formula;
      }

      const fallbackTargets =
        this.state.selectedTokenId && this.state.selectedTokenId !== seq.tokenId
          ? [this.state.selectedTokenId]
          : [];
      const targetIds = seq.targetTokenIds.length > 0 ? seq.targetTokenIds : fallbackTargets;
      seq.mode = 'roll_request';
      this.sendRollRequest({
        label: step.label || 'Tirada enfrentada',
        statKey: targetStatKey,
        formula: targetFormula,
        dc: casterTotal,
        targetTokenIds: targetIds,
        damageTotal: seq.lastDamageTotal || 0,
        evalMode: 'opposed',
        opposed: true,
        casterTotal,
        casterName: caster ? caster.name : '',
        resultMode: step.resultMode && step.resultMode !== 'inherit' ? step.resultMode : '',
        poolThreshold: Number(step.successThreshold) || 0
      });
      return;
    }

    if (step.type === 'roll') {
      this._consumePendingSequenceUse();
      const roll = this.rollFormula(
        step.formula || '1d20',
        caster,
        `${casterPrefix}${step.label || seq.itemName}`,
        stepMsg,
        {
          resultMode: step.resultMode || 'inherit',
          successThreshold: Number(step.successThreshold) || 6
        }
      );
      if (roll) {
        const totalVal = Math.max(0, Number(roll.total) || 0);
        const rollMeta = extractRollMetaForSequence(roll, this.state.dice?.lastRoll);
        const feedsModify = step.isDamage !== false && step.allowHpAction !== false;
        if (!seq.stepResults) seq.stepResults = {};
        seq.stepResults[stepIndex] = {
          stepIndex,
          label: step.label || seq.itemName,
          total: totalVal,
          ...rollMeta,
          feedsModify
        };
        if (feedsModify) {
          seq.selectedDamageStep = stepIndex;
          seq.lastDamageTotal = totalVal;
          if (this.state.activeRollRequest) {
            this.state.activeRollRequest.damageTotal = totalVal;
          }
        }
      }
      this.notify({ skipVaultSave: true });
      return;
    }

    if (step.type === 'targets' || step.type === 'area') {
      const cs = this.state.grid?.cellSize || 80;
      const shape = step.shape || 'circle';
      seq.mode = 'targets';
      if (shape === 'self') {
        this._consumePendingSequenceUse();
        seq.targetTokenIds = seq.tokenId ? [seq.tokenId] : [];
        seq.areaConfirmed = true;
        this.notify({ skipVaultSave: true });
        return;
      }
      seq.areaConfirmed = false;
      this.state.tool = 'areaSelect';
      this.state.rulerShape = shape;

      if (shape === 'targets') {
        const rawFormula = String(step.targetFormula || '').trim();
        let maxTargets;
        let resolvedFormula = '';
        if (!rawFormula || /^\d+$/.test(rawFormula)) {
          maxTargets = Math.max(1, Math.min(20, Math.round(Number(rawFormula || step.maxTargets || step.radiusCells) || 3)));
        } else {
          const hasDice = /\b\d*(?:d\d+|df|moneda|carta|baraja|card)\b/i.test(rawFormula);
          const roll = this.rollFormula(
            rawFormula,
            caster,
            `${casterPrefix}${step.label || 'Objetivos'}`,
            stepMsg,
            { resultMode: 'sum', ignoreTray: true, silent: !hasDice }
          );
          maxTargets = Math.max(1, Math.min(20, Math.round(Number(roll?.total) || 1)));
          resolvedFormula = rawFormula;
        }
        seq.targetTokenIds = [];
        this.state.ruler = null;
        this.state.areaSelectConfig = {
          shape: 'targets',
          maxTargets,
          targetFormula: resolvedFormula,
          radiusCells: maxTargets,
          radiusPx: 0,
          angle: 0,
          label: step.label || 'Objetivos',
          stepIndex
        };
        this.notify({ skipVaultSave: true });
        return;
      }

      const rawRadFormula = String(step.radiusFormula || '').trim();
      let radiusCells = Math.max(0.5, Number(step.radiusCells) || 2);
      let resolvedRadFormula = '';
      if (rawRadFormula && !/^\d+(?:\.\d+)?$/.test(rawRadFormula)) {
        radiusCells = this.resolveNumericFormula(rawRadFormula, caster, {
          fallback: radiusCells,
          min: 0.5,
          max: 20,
          rollDice: true,
          label: `${casterPrefix}${step.label || 'Área'}`,
          message: stepMsg
        }).value;
        radiusCells = Math.max(0.5, Math.min(20, radiusCells));
        resolvedRadFormula = rawRadFormula;
      }
      const radiusPx = radiusCells * cs;
      const angle = 0;
      this.state.areaSelectConfig = {
        shape,
        radiusCells,
        radiusFormula: resolvedRadFormula,
        radiusPx,
        angle,
        label: step.label || 'Área',
        stepIndex
      };
      const originX = caster
        ? caster.x
        : ((typeof window !== 'undefined' ? window.innerWidth / 2 : 500) - (this.state.camera?.x || 0)) / (this.state.camera?.zoom || 1);
      const originY = caster
        ? caster.y
        : ((typeof window !== 'undefined' ? window.innerHeight / 2 : 400) - (this.state.camera?.y || 0)) / (this.state.camera?.zoom || 1);
      this.state.ruler = {
        x1: originX,
        y1: originY,
        x2: originX + Math.cos(angle) * radiusPx,
        y2: originY + Math.sin(angle) * radiusPx
      };
      this.notify({ skipVaultSave: true });
      return;
    }

    if (step.type === 'modify' || step.type === 'apply_hp') {
      this._consumePendingSequenceUse();
      seq.mode = 'modify';
      seq.resolvedBarPayload = null;
      if (step.effectMode === 'bonus' && step.amountFormula) {
        const resolvedExpr = this.resolveFormulaExpression(step.amountFormula, caster);
        const payload = parseBarPayloadFormula(resolvedExpr, step.bonusOp === '-' ? -1 : 1);
        if (payload.hasDiceSyntax || payload.dice.length > 0) {
          seq.resolvedBarPayload = { ...payload, formula: step.amountFormula };
          seq.resolvedModifyAmount = null;
          seq.resolvedModifyFormula = '';
          this.notify({ skipVaultSave: true });
          return;
        }
      }
      if (step.amountFormula) {
        const resolved = this.resolveNumericFormula(step.amountFormula, caster, {
          fallback: Number(step.amount) || 0,
          min: 0,
          max: 999,
          rollDice: true,
          label: `${casterPrefix}${step.label || seq.itemName}`,
          message: stepMsg
        });
        seq.resolvedModifyAmount = resolved.value;
        seq.resolvedModifyFormula = resolved.formula;
      } else {
        seq.resolvedModifyAmount = null;
        seq.resolvedModifyFormula = '';
      }
      this.notify({ skipVaultSave: true });
      return;
    }
  },

  updateAreaSelectConfig(patch = {}) {
    const cfg = this.state.areaSelectConfig;
    if (!cfg) return;
    const cs = this.state.grid?.cellSize || 80;
    if (patch.shape) {
      cfg.shape = patch.shape;
      this.state.rulerShape = patch.shape;
    }
    if (patch.maxTargets !== undefined) {
      cfg.maxTargets = Math.max(1, Math.min(20, Math.round(Number(patch.maxTargets) || 1)));
      cfg.radiusCells = cfg.maxTargets;
    }
    if (patch.radiusCells !== undefined && cfg.shape !== 'targets') {
      cfg.radiusCells = Math.max(0.5, Math.min(20, Number(patch.radiusCells) || 2));
      cfg.radiusPx = cfg.radiusCells * cs;
    }
    if (patch.angle !== undefined) {
      cfg.angle = Number(patch.angle) || 0;
    }
    if (this.state.ruler) {
      const ang = cfg.angle || 0;
      this.state.ruler.x2 = this.state.ruler.x1 + Math.cos(ang) * cfg.radiusPx;
      this.state.ruler.y2 = this.state.ruler.y1 + Math.sin(ang) * cfg.radiusPx;
    }
    this.notify({ skipVaultSave: true });
  },

  confirmAreaSelection(areaSpecOrX, wy, radiusPx) {
    const cfg = this.state.areaSelectConfig;
    const spec = typeof areaSpecOrX === 'object' && areaSpecOrX !== null
      ? areaSpecOrX
      : {
          shape: cfg?.shape || 'circle',
          x1: areaSpecOrX,
          y1: wy,
          x2: areaSpecOrX + Math.cos(cfg?.angle || 0) * (radiusPx || cfg?.radiusPx || 160),
          y2: wy + Math.sin(cfg?.angle || 0) * (radiusPx || cfg?.radiusPx || 160),
          radiusPx: radiusPx || cfg?.radiusPx || 160
        };
    const hits = Selector.getTokensInArea(this.state, spec);

    if (this.state.activeSequence) {
      this._consumePendingSequenceUse();
      this.state.activeSequence.targetTokenIds = hits.map((t) => t.id);
      this.state.activeSequence.areaConfirmed = true;
      this.state.activeSequence.mode = 'targets';
    }
    this.state.tool = 'select';
    this.state.areaSelectConfig = null;
    this.state.ruler = null;
    this.notify({ skipVaultSave: true });
  },

  toggleTargetPick(tokenId) {
    const seq = this.state.activeSequence;
    const cfg = this.state.areaSelectConfig;
    if (!seq || !tokenId) return;
    const idx = seq.targetTokenIds.indexOf(tokenId);
    if (idx >= 0) {
      seq.targetTokenIds.splice(idx, 1);
      this.notify({ skipVaultSave: true });
      return;
    }
    const max = cfg?.maxTargets || 20;
    if (seq.targetTokenIds.length >= max) return;
    seq.targetTokenIds.push(tokenId);
    if (seq.targetTokenIds.length >= max) {
      this.finishTargetSelection();
    } else {
      this.notify({ skipVaultSave: true });
    }
  },

  finishTargetSelection() {
    if (this.state.activeSequence) {
      this._consumePendingSequenceUse();
      this.state.activeSequence.areaConfirmed = true;
      this.state.activeSequence.mode = 'targets';
    }
    this.state.tool = 'select';
    this.state.areaSelectConfig = null;
    this.state.ruler = null;
    this.notify({ skipVaultSave: true });
  },

  toggleSequenceTarget(tokenId) {
    const seq = this.state.activeSequence;
    if (!seq || !tokenId) return;
    const idx = seq.targetTokenIds.indexOf(tokenId);
    if (idx >= 0) seq.targetTokenIds.splice(idx, 1);
    else seq.targetTokenIds.push(tokenId);
    this.notify({ skipVaultSave: true });
  },

  selectSequenceDamageStep(stepIndex) {
    const seq = this.state.activeSequence;
    const entry = seq?.stepResults?.[stepIndex];
    if (!seq || !entry) return;
    seq.selectedDamageStep = stepIndex;
    seq.lastDamageTotal = entry.total;
    if (this.state.activeRollRequest) {
      this.state.activeRollRequest.damageTotal = entry.total;
    }
    this.notify({ skipVaultSave: true });
  },

  clearActiveSequence() {
    this.state.activeSequence = null;
    this.state.areaSelectConfig = null;
    this.state.activeRollRequest = null;
    if (this.state.tool === 'areaSelect') {
      this.state.tool = 'select';
      this.state.ruler = null;
    }
    this.notify({ skipVaultSave: true });
  },

  sendRollRequest({
    label,
    statKey,
    formula,
    dc = 0,
    targetTokenIds = [],
    damageTotal = 0,
    evalMode = '',
    secretDc = false,
    lowScale = 1,
    difficultyMod = 0,
    poolThreshold = 0,
    requiredSuccesses = 0,
    resultMode = '',
    opposed = false,
    casterTotal = 0,
    casterName = ''
  }) {
    const targets = targetTokenIds
      .map((id) => (this.state.tokens || []).find((t) => t.id === id))
      .filter(Boolean)
      .map((t) => ({ id: t.id, name: t.name }));

    const req = {
      requestId: `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: this.clientId,
      label: String(label || 'Tirada solicitada'),
      statKey: String(statKey || ''),
      formula: String(formula || '1d20'),
      dc: Number(dc) || 0,
      damageTotal: Number(damageTotal) || 0,
      evalMode: String(evalMode || ''),
      secretDc: Boolean(secretDc),
      lowScale: [1, 2, 5].includes(Number(lowScale)) ? Number(lowScale) : 1,
      difficultyMod: Number(difficultyMod) || 0,
      successThreshold: Number(poolThreshold) || 0,
      requiredSuccesses: Number(requiredSuccesses) || 0,
      resultMode: String(resultMode || ''),
      opposed: Boolean(opposed),
      casterTotal: Number(casterTotal) || 0,
      casterName: String(casterName || ''),
      targets
    };

    this.state.activeRollRequest = {
      ...req,
      responses: {}
    };

    const wireReq = Selector.buildWireRollRequest(req);
    RealtimeBridge.send({ kind: 'ROLL_REQUEST', request: wireReq });
    const logDc = req.secretDc
      ? ' (Secreta)'
      : req.opposed
        ? ` (vs ${req.casterName || 'Atacante'}: ${req.casterTotal})`
        : req.dc
          ? ` (CD ${req.dc})`
          : '';
    this.recordEvent('SOLICITUD_TIRADA', `${req.label}${logDc} → ${targets.map((t) => t.name).join(', ') || 'Mesa'}`);
    this.notify({ skipVaultSave: true });
    return this.state.activeRollRequest;
  },

  receiveRollRequest(req) {
    if (!req || !req.requestId) return;
    if (req.senderId === this.clientId) return;
    const allTokens = this.state.tokens || [];
    const controllableTargets = (req.targets || []).filter((tgt) => {
      const tok = allTokens.find((t) => t.id === tgt.id);
      return tok && this.canControlToken(tok);
    });
    if (controllableTargets.length === 0) return;

    let queue = Array.isArray(this.state.pendingRollRequests) ? [...this.state.pendingRollRequests] : [];
    if (req.isInitiative) {
      queue = queue.filter((q) => !q.isInitiative);
    }
    controllableTargets.forEach((tgt) => {
      if (!queue.some((q) => q.requestId === req.requestId && q.tokenId === tgt.id)) {
        queue.push({
          requestId: req.requestId,
          isInitiative: Boolean(req.isInitiative),
          tokenId: tgt.id,
          tokenName: tgt.name,
          label: req.label,
          formula: req.formula,
          dc: req.secretDc ? 0 : (req.dc || 0),
          secretDc: Boolean(req.secretDc),
          opposed: Boolean(req.opposed),
          casterTotal: req.secretDc ? 0 : (Number(req.casterTotal ?? req.dc) || 0),
          casterName: String(req.casterName || ''),
          resultMode: req.resultMode || '',
          successThreshold: Number(req.successThreshold) || 0
        });
      }
    });
    this.state.pendingRollRequests = queue;
    this.notify({ skipVaultSave: true });
  },

  respondToRollRequest(requestId, tokenId, opts = {}) {
    const queue = Array.isArray(this.state.pendingRollRequests) ? this.state.pendingRollRequests : [];
    const idx = queue.findIndex((q) => q.requestId === requestId && q.tokenId === tokenId);
    if (idx < 0) return;
    const item = queue[idx];
    const tok = (this.state.tokens || []).find((t) => t.id === tokenId) || null;
    this.state.activeSequence = null;
    const roll = this.rollFormula(item.formula, tok, `${item.tokenName} · ${item.label}`, '', {
      silent: Boolean(opts.silent),
      resultMode: item.resultMode || 'inherit',
      successThreshold: item.successThreshold || undefined
    });
    this.state.pendingRollRequests = queue.filter((_, i) => i !== idx);

    const displayLabel = roll?.isDeckRoll ? roll.headline : '';
    const total = roll ? Number(roll.total) || 0 : 0;
    const resp = {
      requestId,
      isInitiative: Boolean(item.isInitiative),
      tokenId,
      tokenName: item.tokenName,
      total,
      displayLabel,
      isCrit: roll ? roll.chosen === roll.sides : false,
      isFumble: roll ? roll.chosen === 1 : false
    };
    if (item.isInitiative) {
      this.setTokenInitiative(item.tokenId, total, displayLabel, { skipBroadcast: this.state.role === 'player' });
    }
    RealtimeBridge.send({ kind: 'ROLL_RESPONSE', response: resp });
    this.receiveRollResponse(resp);
  },

  resolveRollRequestTargetForGm(tokenId) {
    const active = this.state.activeRollRequest;
    if (!active || this.state.role !== 'gm') return null;
    const tok = (this.state.tokens || []).find((t) => t.id === tokenId);
    if (!tok) return null;
    const roll = this.rollFormula(active.formula, tok, `${tok.name} · ${active.label}`, '', {
      silent: true,
      resultMode: active.resultMode || 'inherit',
      successThreshold: active.successThreshold || undefined
    });
    const resp = {
      requestId: active.requestId,
      isInitiative: Boolean(active.isInitiative),
      tokenId: tok.id,
      tokenName: tok.name,
      total: roll ? Number(roll.total) || 0 : 0,
      displayLabel: roll?.isDeckRoll ? roll.headline : '',
      isCrit: false,
      isFumble: false
    };
    this.receiveRollResponse(resp);
    return resp;
  },

  respondToAllRollRequests() {
    const queue = Array.isArray(this.state.pendingRollRequests) ? [...this.state.pendingRollRequests] : [];
    if (queue.length === 0) return;
    queue.forEach((item, idx) => {
      this.respondToRollRequest(item.requestId, item.tokenId, { silent: idx < queue.length - 1 });
    });
  },

  dismissRollRequest(requestId, tokenId) {
    this.state.pendingRollRequests = (this.state.pendingRollRequests || []).filter(
      (q) => !(q.requestId === requestId && q.tokenId === tokenId)
    );
    this.notify({ skipVaultSave: true });
  },

  clearActiveRollRequest() {
    this.state.activeRollRequest = null;
    this.notify({ skipVaultSave: true });
  },

  receiveRollResponse(resp) {
    if (!resp || !resp.requestId) return;
    if (resp.isInitiative) {
      if (this.state.role === 'gm') {
        this.setTokenInitiative(resp.tokenId, resp.total, resp.displayLabel || '');
      }
      return;
    }
    const active = this.state.activeRollRequest;
    if (!active || active.requestId !== resp.requestId) return;
    active.responses = { ...(active.responses || {}), [resp.tokenId]: resp };
    if (this.state.activeSequence) {
      if (!this.state.activeSequence.saveResults) this.state.activeSequence.saveResults = {};
      this.state.activeSequence.saveResults[resp.tokenId] = {
        ...resp,
        dc: active.dc || 0,
        opposed: Boolean(active.opposed),
        casterTotal: active.opposed ? (Number(active.casterTotal ?? active.dc) || 0) : undefined
      };
    }
    this.notify({ skipVaultSave: true });
  },

  applySequenceConditionToToken(tokenId, condKey) {
    if (!tokenId || !condKey) return;
    this.toggleTokenCondition(tokenId, condKey);
  },

  applySequenceHpToAll(tokenIds, amount, mode = 'full') {
    if (!Array.isArray(tokenIds)) return;
    tokenIds.forEach((tid) => this.applySequenceHpToToken(tid, amount, mode));
  },

  applySequenceResourceToAll(tokenIds, resourceKey = 'hp', amount, mode = 'full') {
    if (!Array.isArray(tokenIds)) return;
    tokenIds.forEach((tid) => this.applySequenceResourceToToken(tid, resourceKey, amount, mode));
  },

  _didTargetPassSave(saveEntry) {
    if (!saveEntry) return null;
    if (saveEntry.opposed) {
      const ref = Number(saveEntry.casterTotal ?? saveEntry.dc) || 0;
      return saveEntry.total >= ref;
    }
    if (Number(saveEntry.dc) > 0) {
      return saveEntry.total >= Number(saveEntry.dc);
    }
    return null;
  },

  applySequenceBySave(tokenIds, resourceKey = 'hp', amount = 0, passMode = 'half') {
    if (!Array.isArray(tokenIds)) return;
    const saveResults = this.state.activeSequence?.saveResults || {};
    tokenIds.forEach((tid) => {
      const sv = saveResults[tid];
      const passed = this._didTargetPassSave(sv);
      if (passed === null) return;
      if (!passed) {
        this.applySequenceResourceToToken(tid, resourceKey, amount, 'full');
      } else if (passMode === 'half') {
        this.applySequenceResourceToToken(tid, resourceKey, amount, 'half');
      }
    });
  },

  applySequenceConditionToFailed(tokenIds, condKey) {
    if (!Array.isArray(tokenIds) || !condKey) return;
    const saveResults = this.state.activeSequence?.saveResults || {};
    tokenIds.forEach((tid) => {
      const sv = saveResults[tid];
      const passed = this._didTargetPassSave(sv);
      if (passed !== false) return;
      const tok = (this.state.tokens || []).find((t) => t.id === tid);
      if (!tok) return;
      const has = Array.isArray(tok.conditions) && tok.conditions.includes(condKey);
      if (!has) this.toggleTokenCondition(tid, condKey);
    });
  },

  applySequenceResourceToToken(tokenId, resourceKey = 'hp', amount, mode = 'full') {
    if (!resourceKey || resourceKey === 'hp') {
      this.applySequenceHpToToken(tokenId, amount, mode);
      return;
    }
    const raw = Math.abs(Number(amount) || 0);
    if (raw <= 0 || !tokenId) return;
    let delta = -raw;
    if (mode === 'half') delta = -Math.floor(raw / 2);
    else if (mode === 'heal') delta = raw;
    if (delta !== 0) {
      this.adjustTokenResourceByKey(tokenId, resourceKey, delta);
    }
  },

  applySequenceConditionToAll(tokenIds, condKey) {
    if (!Array.isArray(tokenIds) || !condKey) return;
    const tokens = tokenIds
      .map((id) => (this.state.tokens || []).find((t) => t.id === id))
      .filter(Boolean);
    const allHave = tokens.length > 0 && tokens.every((t) => Array.isArray(t.conditions) && t.conditions.includes(condKey));
    tokens.forEach((t) => {
      const has = Array.isArray(t.conditions) && t.conditions.includes(condKey);
      if (allHave || !has) this.toggleTokenCondition(t.id, condKey);
    });
  },

  applySequenceBonusToBar(amount) {
    const delta = Number(amount) || 0;
    if (delta === 0) return;
    if (!this.state.dice) return;
    this.state.dice.modifier = (Number(this.state.dice.modifier) || 0) + delta;
    this.recordEvent('BONO_BARRA', `Bono aplicado a la barra: ${delta >= 0 ? '+' : ''}${delta}`);
    this.notify({ skipVaultSave: true });
  },

  applySequenceBarPayload(payload) {
    if (!payload || typeof payload !== 'object' || !this.state.dice) return;
    const diceList = Array.isArray(payload.dice) ? payload.dice : [];
    const parts = [];
    diceList.forEach(({ sides, count }) => {
      const n = Math.trunc(Number(count) || 0);
      if (n > 0) {
        const cap = Math.min(20, n);
        for (let i = 0; i < cap; i += 1) this.addDieToHand(sides);
        const lbl = sides === 'fudge' ? 'dF' : sides === 'card' ? 'carta' : `d${sides}`;
        parts.push(`+${cap}${lbl}`);
      } else if (n < 0) {
        const cap = Math.min(20, Math.abs(n));
        for (let i = 0; i < cap; i += 1) this.removeDieFromHand(sides);
        const lbl = sides === 'fudge' ? 'dF' : sides === 'card' ? 'carta' : `d${sides}`;
        parts.push(`−${cap}${lbl}`);
      }
    });
    const mod = Math.trunc(Number(payload.modifier) || 0);
    if (mod !== 0) {
      this.state.dice.modifier = (Number(this.state.dice.modifier) || 0) + mod;
      parts.push(mod > 0 ? `+${mod}` : `−${Math.abs(mod)}`);
    }
    if (parts.length > 0) {
      this.recordEvent('BONO_BARRA', `Cargado a la mano: ${parts.join(' ')}`);
      this.notify({ skipVaultSave: true });
    }
  },

  applySequenceHpToToken(tokenId, amount, mode = 'full') {
    const raw = Math.abs(Number(amount) || 0);
    if (raw <= 0 || !tokenId) return;
    let delta = -raw;
    if (mode === 'half') delta = -Math.floor(raw / 2);
    else if (mode === 'heal') delta = raw;
    if (delta !== 0) {
      this.adjustTokenHp(tokenId, delta);
    }
  }
};
