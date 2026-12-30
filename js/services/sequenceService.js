/* ==========================================================================
   SEQUENCE SERVICE: SECUENCIAS DE ACCIONES, ÁREAS Y SOLICITUDES DE TIRADA
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { RealtimeBridge } from './realtimeBridge.js?v=20261227a1';
import { getSystemStepTags, normalizeTagList } from '../utils/rollAlertsModel.js?v=20261227a1';
import { parseBarPayloadFormula } from '../utils/sequenceSummaryModel.js?v=20261227a1';
import { formatArmedHandSummary } from '../utils/armedRollModel.js?v=20261227a1';
import {
  findCompatibleComposeCandidate,
  formatComposePreview
} from '../utils/sequenceComposeModel.js?v=20261227a1';
import { resolveInitialVariant } from '../utils/sequenceVariantsModel.js?v=20261227a1';

export const SequenceServiceMethods = {
  _resolveStepPhase(step, inferredPhase) {
    const sysStepTags = getSystemStepTags(this.state);
    if (!sysStepTags.includes(inferredPhase)) return '';
    const stepTags = normalizeTagList(step?.tags);
    if (stepTags.some((t) => sysStepTags.includes(t))) return '';
    return inferredPhase;
  },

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

  _buildVariantEvalContext(caster, invItem) {
    return {
      actor: caster,
      item: invItem,
      resolveStat: (key, actor) => {
        if (!actor) return undefined;
        const stats = Selector.getSheetStatsDef(this.state, actor);
        const st = stats.find((s) => s && (s.key === key || s.alias === key));
        if (!st) return undefined;
        const res = this.resolveNumericFormula?.(`@${st.alias || st.key}`, actor, { fallback: NaN, rollDice: false });
        return res && Number.isFinite(res.value) ? res.value : undefined;
      }
    };
  },

  startItemSequence(tokenId, invItem, opts = {}) {
    const normalized = Selector.normalizeItemSchema(invItem);
    const caster = (this.state.tokens || []).find((t) => t.id === tokenId) || null;
    const resolved = resolveInitialVariant(normalized, this._buildVariantEvalContext(caster, invItem), {
      preferredVariantId: opts.variantId || ''
    });
    const steps = resolved.activeVariant
      ? resolved.activeVariant.steps.map((s) => ({ ...s }))
      : (normalized.steps || []);
    const itemMessage = String(normalized.message || invItem.message || '').trim();
    if (steps.length === 0 && !itemMessage) return false;

    if (this.state.dice?.armedRoll?.source === 'sequence') {
      this.clearArmedRoll?.({ clearHand: true, silent: true });
    }
    this.state.pendingSequenceCompose = null;
    this.state.activeRollRequest = null;
    this.state.activeSequence = {
      id: `seq-${Date.now().toString(36)}`,
      tokenId,
      invUid: opts.invUid || invItem.uid || '',
      casterName: caster ? caster.name : '',
      itemName: invItem.name || 'Complemento',
      itemKind: invItem.kind || 'equipment',
      itemTags: Array.isArray(invItem.tags) ? [...invItem.tags] : [],
      itemIcon: String(invItem.icon || '').trim(),
      itemColor: String(invItem.color || '#8b5cf6').trim(),
      itemMessage,
      variantMode: resolved.mode,
      visibleVariants: resolved.visibleVariants,
      activeVariantId: resolved.activeVariant?.id || '',
      showVariantPicker: resolved.showPicker,
      steps,
      currentIndex: -1,
      mode: 'info',
      stepMessage: itemMessage,
      areaConfirmed: false,
      targetTokenIds: this.state.selectedTokenId && this.state.selectedTokenId !== tokenId
        ? [this.state.selectedTokenId]
        : [],
      stepResults: {},
      saveResults: {},
      selectedDamageStep: null,
      lastDamageTotal: 0,
      combinedItems: [],
      combinedConditions: [],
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

  selectActiveSequenceVariant(variantId) {
    const seq = this.state.activeSequence;
    if (!seq || !Array.isArray(seq.visibleVariants) || seq.visibleVariants.length === 0) return false;
    const target = seq.visibleVariants.find((v) => v.id === variantId);
    if (!target) return false;
    seq.activeVariantId = target.id;
    seq.steps = (target.steps || []).map((s) => ({ ...s }));
    seq.stepResults = {};
    seq.saveResults = {};
    if (seq.steps.length > 0) {
      this.executeSequenceStep(0, { force: true });
    } else {
      seq.currentIndex = -1;
      seq.mode = 'info';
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
    if (this.state.dice?.armedRoll?.source === 'sequence') {
      this.clearArmedRoll?.({ clearHand: true, silent: true });
    }
    if (Array.isArray(seq.combinedItems) && seq.combinedItems.length > 0) {
      seq.combinedItems = seq.combinedItems.filter((c) => !c.deferConsume || c.consumed);
    }
    this.state.pendingSequenceCompose = null;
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
        damageTotal: seq.lastDamageTotal || 0,
        requestTags: normalizeTagList([...(seq.itemTags || []), ...(step?.tags || [])])
      });
      return;
    }

    if (step.type === 'roll' && step.rollKind === 'opposed') {
      const casterFormula = String(step.formula || '').trim() || '1d20';
      const rollOpts = {
        resultMode: step.resultMode || 'inherit',
        successThreshold: Number(step.successThreshold) || 6
      };
      const payload = { stepIndex, rollKind: 'opposed', step };
      const resolvedTarget = rollOpts.resultMode === 'rollUnder'
        ? this.resolveNumericFormula(step.targetFormula || String(rollOpts.successThreshold || 10), caster, { fallback: 10, min: 1, max: 999, rollDice: false }).value
        : undefined;
      const res = this.armFormulaToHand(casterFormula, caster, {
        source: 'sequence',
        itemKind: seq.itemKind || '',
        itemTags: seq.itemTags || [],
        stepTags: step.tags || [],
        stepPhase: this._resolveStepPhase(step, 'attack'),
        label: `${casterPrefix}${step.label || seq.itemName}`,
        message: stepMsg,
        activeInvUid: seq.invUid || '',
        resultMode: rollOpts.resultMode,
        successThreshold: rollOpts.successThreshold,
        ...(resolvedTarget !== undefined ? { target: resolvedTarget } : {}),
        critThreshold: Number(step.critThreshold) || 0,
        fumbleThreshold: Number(step.fumbleThreshold) || 0,
        payload
      });
      if (res.armed) {
        seq.mode = 'roll_armed';
        this.notify({ skipVaultSave: true });
        return;
      }
      this._completeArmedSequenceRoll({ payload }, res.roll);
      return;
    }

    if (step.type === 'roll') {
      const payload = { stepIndex, rollKind: 'roll', step };
      const isDamageStep = Boolean(step.isDamage === true || step.allowHpAction === true);
      const effMode = step.resultMode || 'inherit';
      const resolvedTarget = effMode === 'rollUnder'
        ? this.resolveNumericFormula(step.targetFormula || String(Number(step.successThreshold) || 10), caster, { fallback: 10, min: 1, max: 999, rollDice: false }).value
        : undefined;
      const res = this.armFormulaToHand(step.formula || '1d20', caster, {
        source: 'sequence',
        itemKind: seq.itemKind || '',
        itemTags: seq.itemTags || [],
        stepTags: step.tags || [],
        stepPhase: this._resolveStepPhase(step, isDamageStep ? 'damage' : 'attack'),
        label: `${casterPrefix}${step.label || seq.itemName}`,
        message: stepMsg,
        activeInvUid: seq.invUid || '',
        resultMode: effMode,
        successThreshold: Number(step.successThreshold) || 6,
        ...(resolvedTarget !== undefined ? { target: resolvedTarget } : {}),
        critThreshold: Number(step.critThreshold) || 0,
        fumbleThreshold: Number(step.fumbleThreshold) || 0,
        resultTable: String(step.resultTable || '').trim(),
        payload
      });
      if (res.armed) {
        seq.mode = 'roll_armed';
        this.notify({ skipVaultSave: true });
        return;
      }
      this._completeArmedSequenceRoll({ payload }, res.roll);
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
        const preSel = this.state.selectedTokenId && this.state.selectedTokenId !== seq.tokenId
          && (this.state.tokens || []).some((t) => t.id === this.state.selectedTokenId)
          ? [this.state.selectedTokenId]
          : [];
        seq.targetTokenIds = preSel;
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
      seq.bonusApplied = false;
      seq.resolvedBarPayload = null;
      if (step.effectMode === 'bonus' && step.amountFormula) {
        const resolvedExpr = this.resolveFormulaExpression(step.amountFormula, caster);
        const payload = parseBarPayloadFormula(resolvedExpr, step.bonusOp === '-' ? -1 : 1);
        if (payload.hasDiceSyntax || payload.dice.length > 0) {
          this._consumePendingSequenceUse();
          seq.mode = 'modify';
          seq.resolvedBarPayload = { ...payload, formula: step.amountFormula };
          seq.resolvedModifyAmount = null;
          seq.resolvedModifyFormula = '';
          if (payload.dice.length > 0 || payload.modifier !== 0) {
            seq.bonusApplied = true;
            this.applySequenceBarPayload(payload);
            return;
          }
          this.notify({ skipVaultSave: true });
          return;
        }
      }
      if (step.effectMode !== 'bonus' && step.amountFormula) {
        const resolvedExpr = this.resolveFormulaExpression(step.amountFormula, caster);
        const hasDice = /\b\d*(?:d\d+|df|moneda|carta|baraja|card)\b/i.test(resolvedExpr);
        if (hasDice) {
          const payload = { stepIndex, rollKind: 'modify_amount', step };
          const res = this.armFormulaToHand(step.amountFormula, caster, {
            source: 'sequence',
            itemKind: seq.itemKind || '',
            itemTags: seq.itemTags || [],
            stepTags: step.tags || [],
            stepPhase: this._resolveStepPhase(step, step.effectMode === 'heal' ? 'heal' : 'damage'),
            label: `${casterPrefix}${step.label || seq.itemName}`,
            message: stepMsg,
            activeInvUid: seq.invUid || '',
            payload
          });
          if (res.armed) {
            seq.mode = 'roll_armed';
            this.notify({ skipVaultSave: true });
            return;
          }
          this._completeArmedSequenceRoll({ payload }, res.roll);
          return;
        }
      }
      this._consumePendingSequenceUse();
      seq.mode = 'modify';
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
      if (step.effectMode === 'bonus') {
        const fixedAmt = seq.resolvedModifyAmount != null ? Number(seq.resolvedModifyAmount) : (Number(step.amount) || 0);
        const amt = fixedAmt > 0 ? fixedAmt : Math.max(0, Number(seq.lastDamageTotal) || 0);
        if (amt > 0) {
          seq.bonusApplied = true;
          this.applySequenceBonusToBar(step.bonusOp === '-' ? -amt : amt);
          return;
        }
      }
      this.notify({ skipVaultSave: true });
      return;
    }
  },

  _completeArmedSequenceRoll(armed, roll) {
    const seq = this.state.activeSequence;
    const payload = armed?.payload;
    if (!seq || !payload) return;
    const { stepIndex, rollKind, step } = payload;
    this._consumePendingSequenceUse();

    const caster = (this.state.tokens || []).find((t) => t.id === seq.tokenId) || null;
    if (rollKind === 'modify_amount') {
      seq.mode = 'modify';
      seq.resolvedBarPayload = null;
      seq.resolvedModifyAmount = Math.max(0, Math.min(999, Math.round(Number(roll?.total) || 0)));
      seq.resolvedModifyFormula = String(step?.amountFormula || '');
      this.notify({ skipVaultSave: true });
      return;
    }
    if (rollKind === 'opposed') {
      const casterTotal = roll ? Number(roll.total) || 0 : 0;
      if (!seq.stepResults) seq.stepResults = {};
      seq.stepResults[stepIndex] = {
        stepIndex,
        label: step?.label || seq.itemName,
        total: casterTotal,
        opposed: true,
        feedsModify: false
      };

      const casterFormula = String(step?.formula || '').trim() || '1d20';
      const oppStatRaw = String(step?.opposedStatKey || '').trim();
      const oppFormulaRaw = String(step?.opposedFormula || '').trim();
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
        label: step?.label || 'Tirada enfrentada',
        statKey: targetStatKey,
        formula: targetFormula,
        dc: casterTotal,
        targetTokenIds: targetIds,
        damageTotal: seq.lastDamageTotal || 0,
        evalMode: 'opposed',
        opposed: true,
        casterTotal,
        casterName: caster ? caster.name : '',
        resultMode: step?.resultMode && step.resultMode !== 'inherit' ? step.resultMode : '',
        poolThreshold: Number(step?.successThreshold) || 0,
        requestTags: normalizeTagList([...(seq.itemTags || []), ...(step?.tags || [])])
      });
      return;
    }

    seq.mode = 'roll';
    if (roll) {
      const totalVal = Math.max(0, Number(roll.total) || 0);
      const feedsModify = step?.isDamage !== false && step?.allowHpAction !== false;
      if (!seq.stepResults) seq.stepResults = {};
      seq.stepResults[stepIndex] = {
        stepIndex,
        label: step?.label || seq.itemName,
        total: totalVal,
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
    if (this.state.dice?.armedRoll?.source === 'sequence') {
      this.clearArmedRoll?.({ clearHand: true, silent: true });
    }
    this.state.pendingSequenceCompose = null;
    this.state.activeSequence = null;
    this.state.areaSelectConfig = null;
    this.state.activeRollRequest = null;
    if (this.state.tool === 'areaSelect') {
      this.state.tool = 'select';
      this.state.ruler = null;
    }
    this.notify({ skipVaultSave: true });
  },

  tryOfferSequenceCompose(tokenId, invItem, opts = {}) {
    const seq = this.state.activeSequence;
    const hasDiceInHand = Array.isArray(this.state.dice?.hand) && this.state.dice.hand.length > 0;
    if (!seq && !hasDiceInHand) return false;

    const activeContext = {
      mode: seq ? seq.mode : '',
      currentStep: seq && seq.currentIndex >= 0 ? seq.steps?.[seq.currentIndex] || null : null,
      areaConfirmed: Boolean(seq?.areaConfirmed),
      areaConfig: this.state.areaSelectConfig || null,
      hasDiceInHand
    };
    const norm = Selector.normalizeItemSchema(invItem);
    const match = findCompatibleComposeCandidate(activeContext, invItem, norm);
    if (!match) {
      this.state.pendingSequenceCompose = null;
      return false;
    }

    const tok = (this.state.tokens || []).find((t) => t.id === tokenId) || null;
    let resolvedPreview = '';
    if (match.kind === 'roll' && match.formula) {
      const resolvedExpr = this.resolveFormulaExpression(match.formula, tok);
      const parsed = parseBarPayloadFormula(resolvedExpr, 1);
      if (parsed.dice.length > 0) {
        const hand = [];
        parsed.dice.forEach(({ sides, count }) => {
          for (let i = 0; i < count; i += 1) hand.push(sides);
        });
        resolvedPreview = formatArmedHandSummary(hand, parsed.modifier);
      } else {
        resolvedPreview = resolvedExpr;
      }
    } else if (match.kind === 'modify_condition' && match.conditionKey) {
      const st = Selector.getSystemStatuses(this.state).find((s) => s.key === match.conditionKey);
      resolvedPreview = st?.label || match.conditionKey;
    }

    this.state.pendingSequenceCompose = {
      tokenId,
      invUid: invItem.uid || '',
      itemName: invItem.name || 'Complemento',
      itemColor: String(invItem.color || '#8b5cf6').trim(),
      kind: match.kind,
      step: match.step,
      formula: match.formula || '',
      deltaFormula: match.deltaFormula || '',
      deltaValue: Number(match.deltaValue) || 0,
      amountFormula: match.amountFormula || '',
      amount: Number(match.amount) || 0,
      conditionKey: match.conditionKey || '',
      preview: formatComposePreview(match, resolvedPreview),
      usageMode: opts.usageMode || 'permanent',
      lightMeters: Boolean(opts.lightMeters)
    };
    this.notify({ skipVaultSave: true });
    return true;
  },

  dismissPendingSequenceCompose() {
    if (!this.state.pendingSequenceCompose) return false;
    this.state.pendingSequenceCompose = null;
    this.notify({ skipVaultSave: true });
    return true;
  },

  replaceWithPendingSequenceCompose() {
    const pending = this.state.pendingSequenceCompose;
    if (!pending) return false;
    this.state.pendingSequenceCompose = null;
    return this.useTokenInventoryItem(pending.tokenId, pending.invUid, { skipComposeCheck: true });
  },

  confirmPendingSequenceCompose() {
    const pending = this.state.pendingSequenceCompose;
    if (!pending) return false;
    this.state.pendingSequenceCompose = null;

    const tok = (this.state.tokens || []).find((t) => t.id === pending.tokenId) || null;
    const inv = tok && Array.isArray(tok.inventory)
      ? tok.inventory.find((i) => i.uid === pending.invUid)
      : null;
    const deferConsume = pending.usageMode !== 'permanent';
    const seq = this.state.activeSequence;

    if (pending.kind === 'roll') {
      this.addFormulaToArmedHand(pending.formula || '1d20', tok, {
        tokenId: pending.tokenId,
        invUid: pending.invUid,
        itemName: pending.itemName,
        preview: pending.preview,
        lightMeters: pending.lightMeters,
        deferConsume
      });
      return true;
    }

    const consumeNow = () => {
      if (!deferConsume || !tok || !inv) return;
      const res = this._consumeInventoryItemUse?.(tok, inv);
      if (res?.consumed) this.notify({ redrawFog: pending.lightMeters });
    };

    if (pending.kind === 'area_radius' && this.state.areaSelectConfig) {
      let delta = Number(pending.deltaValue) || 1;
      if (pending.deltaFormula) {
        delta = this.resolveNumericFormula(pending.deltaFormula, tok, {
          fallback: delta,
          min: 0.5,
          max: 20,
          rollDice: false
        }).value;
      }
      const nextRadius = Math.max(0.5, Math.min(20, (Number(this.state.areaSelectConfig.radiusCells) || 2) + delta));
      if (seq) {
        if (!Array.isArray(seq.combinedItems)) seq.combinedItems = [];
        seq.combinedItems.push({ itemName: pending.itemName, preview: pending.preview });
      }
      consumeNow();
      this.updateAreaSelectConfig({ radiusCells: nextRadius });
      return true;
    }

    if (pending.kind === 'targets_count' && this.state.areaSelectConfig) {
      let delta = Math.max(1, Math.round(Number(pending.deltaValue) || 1));
      if (pending.deltaFormula) {
        delta = Math.max(1, Math.round(this.resolveNumericFormula(pending.deltaFormula, tok, {
          fallback: delta,
          min: 1,
          max: 20,
          rollDice: false
        }).value));
      }
      const nextMax = Math.max(1, Math.min(20, (Number(this.state.areaSelectConfig.maxTargets) || 1) + delta));
      if (seq) {
        if (!Array.isArray(seq.combinedItems)) seq.combinedItems = [];
        seq.combinedItems.push({ itemName: pending.itemName, preview: pending.preview });
      }
      consumeNow();
      this.updateAreaSelectConfig({ maxTargets: nextMax });
      return true;
    }

    if (pending.kind === 'modify_amount' && seq) {
      let delta = Math.max(0, Number(pending.amount) || 0);
      if (pending.amountFormula) {
        delta = this.resolveNumericFormula(pending.amountFormula, tok, {
          fallback: delta,
          min: 0,
          max: 999,
          rollDice: true,
          label: `${tok ? tok.name + ' · ' : ''}${pending.itemName}`
        }).value;
      }
      const curStep = seq.currentIndex >= 0 ? seq.steps?.[seq.currentIndex] : null;
      const baseFixed = seq.resolvedModifyAmount != null
        ? Number(seq.resolvedModifyAmount)
        : (Number(curStep?.amount) || 0);
      if (baseFixed > 0) {
        seq.resolvedModifyAmount = Math.max(0, baseFixed + delta);
      } else {
        seq.lastDamageTotal = Math.max(0, (Number(seq.lastDamageTotal) || 0) + delta);
      }
      if (!Array.isArray(seq.combinedItems)) seq.combinedItems = [];
      seq.combinedItems.push({ itemName: pending.itemName, preview: pending.preview });
      consumeNow();
      this.notify({ skipVaultSave: true });
      return true;
    }

    if (pending.kind === 'modify_condition' && seq && pending.conditionKey) {
      if (!Array.isArray(seq.combinedConditions)) seq.combinedConditions = [];
      if (!seq.combinedConditions.includes(pending.conditionKey)) {
        seq.combinedConditions.push(pending.conditionKey);
      }
      if (!Array.isArray(seq.combinedItems)) seq.combinedItems = [];
      seq.combinedItems.push({ itemName: pending.itemName, preview: pending.preview });
      consumeNow();
      this.notify({ skipVaultSave: true });
      return true;
    }

    return false;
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
    requestTags = [],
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
      targets,
      ...(normalizeTagList(requestTags).length > 0 ? { requestTags: normalizeTagList(requestTags) } : {})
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
          successThreshold: Number(req.successThreshold) || 0,
          requestTags: Array.isArray(req.requestTags) ? [...req.requestTags] : []
        });
      }
    });
    this.state.pendingRollRequests = queue;
    this.notify({ skipVaultSave: true });
  },

  _completeArmedRollRequest(armed, roll) {
    const { requestId, tokenId, item } = armed?.payload || {};
    if (!requestId || !tokenId || !item) return;
    const queue = Array.isArray(this.state.pendingRollRequests) ? this.state.pendingRollRequests : [];
    this.state.pendingRollRequests = queue.filter((q) => !(q.requestId === requestId && q.tokenId === tokenId));

    const displayLabel = roll?.isDeckRoll ? roll.headline : '';
    const total = roll ? Number(roll.total) || 0 : 0;
    const firstDie = Array.isArray(roll?.dice) && roll.dice.length > 0 ? roll.dice[0] : roll;
    const resp = {
      requestId,
      isInitiative: Boolean(item.isInitiative),
      tokenId,
      tokenName: item.tokenName,
      total,
      displayLabel,
      isCrit: firstDie ? firstDie.chosen === firstDie.sides : false,
      isFumble: firstDie ? firstDie.chosen === 1 : false
    };
    if (item.isInitiative) {
      this.setTokenInitiative(item.tokenId, total, displayLabel, { skipBroadcast: this.state.role === 'player' });
    }
    RealtimeBridge.send({ kind: 'ROLL_RESPONSE', response: resp });
    this.receiveRollResponse(resp);
  },

  respondToRollRequest(requestId, tokenId, opts = {}) {
    const queue = Array.isArray(this.state.pendingRollRequests) ? this.state.pendingRollRequests : [];
    const idx = queue.findIndex((q) => q.requestId === requestId && q.tokenId === tokenId);
    if (idx < 0) return;
    const item = queue[idx];
    const tok = (this.state.tokens || []).find((t) => t.id === tokenId) || null;
    this.state.activeSequence = null;

    if (opts.silent || opts.immediate) {
      const roll = this.rollFormula(item.formula, tok, `${item.tokenName} · ${item.label}`, '', {
        silent: Boolean(opts.silent),
        resultMode: item.resultMode || 'inherit',
        successThreshold: item.successThreshold || undefined
      });
      this._completeArmedRollRequest({ payload: { requestId, tokenId, item } }, roll);
      return;
    }

    const res = this.armFormulaToHand(item.formula, tok, {
      source: 'request',
      label: `${item.tokenName} · ${item.label}`,
      statKey: item.statKey || '',
      stepTags: item.requestTags || [],
      isSave: true,
      resultMode: item.resultMode || 'inherit',
      successThreshold: item.successThreshold || undefined,
      payload: { requestId, tokenId, item }
    });
    if (!res.armed) {
      this._completeArmedRollRequest({ payload: { requestId, tokenId, item } }, res.roll);
    }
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
      this.respondToRollRequest(item.requestId, item.tokenId, { silent: idx < queue.length - 1, immediate: true });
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

  _applyConditionActionToSingleToken(tokenId, condKey, { action = 'apply', rounds = 0, stacks = 0, toggleIfPresent = false } = {}) {
    const tok = (this.state.tokens || []).find((t) => t.id === tokenId);
    if (!tok || !condKey) return;
    const has = Array.isArray(tok.conditions) && tok.conditions.includes(condKey);
    if (action === 'remove') {
      if (has) this.toggleTokenCondition(tokenId, condKey);
      return;
    }
    if (toggleIfPresent && has) {
      this.toggleTokenCondition(tokenId, condKey);
      return;
    }
    if (!has) this.toggleTokenCondition(tokenId, condKey);
    const r = Math.max(0, Math.round(Number(rounds) || 0));
    const s = Math.max(0, Math.round(Number(stacks) || 0));
    if (r > 0 || s > 0) {
      this.setTokenConditionMeta(tokenId, condKey, { rounds: r, stacks: s });
    }
  },

  applySequenceConditionToToken(tokenId, condKey, opts = {}) {
    if (!tokenId || !condKey) return;
    this._applyConditionActionToSingleToken(tokenId, condKey, {
      ...opts,
      toggleIfPresent: opts?.action !== 'remove'
    });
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

  applySequenceConditionToFailed(tokenIds, condKey, opts = {}) {
    if (!Array.isArray(tokenIds) || !condKey) return;
    const saveResults = this.state.activeSequence?.saveResults || {};
    tokenIds.forEach((tid) => {
      const sv = saveResults[tid];
      const passed = this._didTargetPassSave(sv);
      if (passed !== false) return;
      this._applyConditionActionToSingleToken(tid, condKey, opts);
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

  applySequenceConditionToAll(tokenIds, condKey, opts = {}) {
    if (!Array.isArray(tokenIds) || !condKey) return;
    const tokens = tokenIds
      .map((id) => (this.state.tokens || []).find((t) => t.id === id))
      .filter(Boolean);
    if (opts?.action === 'remove') {
      tokens.forEach((t) => this._applyConditionActionToSingleToken(t.id, condKey, { action: 'remove' }));
      return;
    }
    const hasMeta = Number(opts?.rounds) > 0 || Number(opts?.stacks) > 0;
    const allHave = !hasMeta && tokens.length > 0 && tokens.every((t) => Array.isArray(t.conditions) && t.conditions.includes(condKey));
    tokens.forEach((t) => {
      if (allHave) this.toggleTokenCondition(t.id, condKey);
      else this._applyConditionActionToSingleToken(t.id, condKey, opts);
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
