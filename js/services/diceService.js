import { Dice3DEngine } from './dice3dEngine.js?v=20261227a1';
import { DiceFormulaServiceMethods } from './diceFormulaService.js?v=20261227a1';
import { RealtimeBridge } from './realtimeBridge.js?v=20261227a1';
import { DEFAULT_DICE_STYLE } from '../core/model.js?v=20261227a1';
import { Selector } from '../core/selector.js?v=20261227a1';
import { formatArmedHandSummary, parseFormulaToHand } from '../utils/armedRollModel.js?v=20261227a1';
import { evaluateDiceTerm, extractFormulaDiceTerms } from '../utils/diceTermModel.js?v=20261227a1';
import { collectRollAlerts } from '../utils/rollAlertsModel.js?v=20261227a1';
import { resolveRollTableOutcome } from '../utils/rollTableModel.js?v=20261227a1';

/**
 * Dice hand, style, rolling & private/public visibility methods mixed into Service.
 */
export const DiceServiceMethods = {
  ...DiceFormulaServiceMethods,

  loadDiceStyle() {
    try {
      const raw = localStorage.getItem('portal_dice_style');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        this.state.dice.style = { ...DEFAULT_DICE_STYLE, ...parsed };
      }
    } catch (_) {}
  },

  updateDiceStyle(patch) {
    if (!patch || typeof patch !== 'object') return;
    this.state.dice.style = { ...DEFAULT_DICE_STYLE, ...this.state.dice.style, ...patch };
    try {
      localStorage.setItem('portal_dice_style', JSON.stringify(this.state.dice.style));
    } catch (_) {}
    Dice3DEngine.clearTextureCache();
    this.notify({ skipVaultSave: true });
  },

  resetDiceStyle() {
    this.state.dice.style = { ...DEFAULT_DICE_STYLE };
    try {
      localStorage.removeItem('portal_dice_style');
    } catch (_) {}
    Dice3DEngine.clearTextureCache();
    this.notify({ skipVaultSave: true });
  },

  rollSingleHandDie(rawSides, style = DEFAULT_DICE_STYLE, rng = Math.random) {
    if (rawSides === 'fudge') {
      return { kind: 'fudge', sides: 3, chosen: Math.floor(rng() * 3) - 1, colorHex: style.bodyColor };
    }
    if (rawSides === 'card') {
      const drawn = this.drawCardFromDeck();
      return {
        kind: 'card',
        sides: 54,
        chosen: drawn.card.rank,
        card: drawn.card,
        deckAutoShuffled: drawn.autoShuffled,
        colorHex: style.bodyColor
      };
    }
    if (Number(rawSides) === 2) {
      return { kind: 'coin', sides: 2, chosen: Math.floor(rng() * 2) + 1, colorHex: style.bodyColor };
    }
    const sides = Math.min(100, Math.max(2, Number(rawSides) || 20));
    return { sides, chosen: Math.floor(rng() * sides) + 1, colorHex: style.bodyColor };
  },

  getHandPhysicalCount(hand) {
    if (!Array.isArray(hand)) return 0;
    return hand.reduce((sum, s) => sum + (Number(s) === 100 ? 2 : 1), 0);
  },

  addDieToHand(sides = 20) {
    if (!Array.isArray(this.state.dice.hand)) this.state.dice.hand = [];
    const cost = Number(sides) === 100 ? 2 : 1;
    if (this.getHandPhysicalCount(this.state.dice.hand) + cost > 20) return false;
    this.state.dice.hand.push(sides);
    Dice3DEngine.playPickup(this.state.dice.hand.length);
    this.notify();
    return true;
  },

  removeDieFromHand(sides) {
    if (!Array.isArray(this.state.dice.hand) || this.state.dice.hand.length === 0) return false;
    const idx = this.state.dice.hand.lastIndexOf(sides);
    if (idx === -1) return false;
    this.state.dice.hand.splice(idx, 1);
    this.notify();
    return true;
  },

  clearDiceHand() {
    const hasHand = Array.isArray(this.state.dice.hand) && this.state.dice.hand.length > 0;
    const hasArmed = Boolean(this.state.dice.armedRoll);
    if (!hasHand && !hasArmed) return false;
    this.state.dice.hand = [];
    this.state.dice.pendingCombinedUses = [];
    this.state.pendingSequenceCompose = null;
    if (hasArmed) {
      this._restoreArmedRollSnapshot(this.state.dice.armedRoll);
      this.state.dice.armedRoll = null;
    }
    this.notify();
    return true;
  },

  _restoreArmedRollSnapshot(armed) {
    if (!armed || !this.state.dice) return;
    if (armed.prevTrayModifier !== undefined) {
      this.state.dice.modifier = armed.prevTrayModifier;
    }
    if (armed.prevResultMode !== undefined) {
      this.state.dice.resultMode = armed.prevResultMode;
    }
    if (armed.prevSuccessThreshold !== undefined) {
      this.state.dice.successThreshold = armed.prevSuccessThreshold;
    }
  },

  clearArmedRoll({ clearHand = false, silent = false } = {}) {
    const armed = this.state.dice?.armedRoll || null;
    if (!armed && !clearHand) return false;
    if (armed) {
      this._restoreArmedRollSnapshot(armed);
      this.state.dice.armedRoll = null;
    }
    if (clearHand) {
      this.state.dice.hand = [];
    }
    if (!silent) this.notify({ skipVaultSave: true });
    return true;
  },

  armFormulaToHand(formulaStr, tok = null, meta = {}) {
    if (!this.state.dice) return { armed: false, roll: null };
    const resolved = this.resolveFormulaExpression(formulaStr, tok);
    const parsed = parseFormulaToHand(resolved);

    if (!parsed.hasDice || parsed.hasNegativeDice || parsed.hasComplexDice) {
      const roll = this.rollFormula(formulaStr, tok, meta.label || '', meta.message || '', {
        resultMode: meta.resultMode || 'inherit',
        successThreshold: meta.successThreshold,
        target: meta.target,
        critThreshold: meta.critThreshold,
        fumbleThreshold: meta.fumbleThreshold,
        resultTable: meta.resultTable
      });
      return { armed: false, roll };
    }

    if (!Array.isArray(this.state.dice.hand)) this.state.dice.hand = [];
    const curArmed = this.state.dice.armedRoll;
    if (curArmed) {
      const prevBase = Array.isArray(curArmed.baseHand) ? curArmed.baseHand : [];
      for (const side of prevBase) {
        const idx = this.state.dice.hand.lastIndexOf(side);
        if (idx !== -1) this.state.dice.hand.splice(idx, 1);
      }
      this._restoreArmedRollSnapshot(curArmed);
      this.state.dice.armedRoll = null;
    }

    const prevTrayModifier = Number(this.state.dice.modifier) || 0;
    const prevResultMode = this.state.dice.resultMode || 'sum';
    const prevSuccessThreshold = Number(this.state.dice.successThreshold) || 6;

    let curPhysical = this.getHandPhysicalCount(this.state.dice.hand);
    for (const side of parsed.hand) {
      const cost = Number(side) === 100 ? 2 : 1;
      if (curPhysical + cost > 20) break;
      this.state.dice.hand.push(side);
      curPhysical += cost;
    }

    this.state.dice.modifier = prevTrayModifier + parsed.modifier;
    if (meta.resultMode && meta.resultMode !== 'inherit') {
      this.state.dice.resultMode = meta.resultMode;
    }
    if (Number(meta.successThreshold) > 0) {
      this.state.dice.successThreshold = Math.max(1, Math.min(100, Math.round(Number(meta.successThreshold))));
    }

    const alertContext = {
      source: meta.source || 'generic',
      itemKind: meta.itemKind || '',
      itemTags: meta.itemTags || [],
      stepTags: meta.stepTags || [],
      stepPhase: meta.stepPhase || '',
      statKey: meta.statKey || '',
      isSave: Boolean(meta.isSave),
      formula: meta.rawFormula || formulaStr,
      label: meta.label || '',
      activeInvUid: meta.activeInvUid || meta.payload?.invUid || ''
    };
    const alertDeps = tok
      ? {
          tok,
          statusDefs: Selector.getSystemStatuses(this.state),
          normalizeItem: (it) => Selector.normalizeItemSchema(it),
          resolveFormula: (f) => this.resolveFormulaExpression(f, tok),
          formatHandSummary: formatArmedHandSummary,
          parseFormula: parseFormulaToHand
        }
      : null;
    const alerts = alertDeps ? collectRollAlerts(alertDeps, { ...alertContext, timing: 'before' }) : [];
    const afterAlerts = alertDeps ? collectRollAlerts(alertDeps, { ...alertContext, timing: 'after' }) : [];

    const extracted = extractFormulaDiceTerms(resolved);
    const armedRoll = {
      id: `arm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      source: meta.source || 'generic',
      tokenId: tok?.id || '',
      label: String(meta.label || formulaStr || 'Tirada'),
      message: String(meta.message || '').trim(),
      formula: String(formulaStr || ''),
      resolvedFormula: resolved,
      baseHand: [...parsed.hand],
      advancedTerms: extracted.hasAdvanced ? extracted.terms : null,
      baseModifier: parsed.modifier,
      prevTrayModifier,
      prevResultMode,
      prevSuccessThreshold,
      resultMode: meta.resultMode || 'inherit',
      successThreshold: Number(meta.successThreshold) || 0,
      target: meta.target,
      critThreshold: Number(meta.critThreshold) > 0 ? Math.round(Number(meta.critThreshold)) : 0,
      fumbleThreshold: Number(meta.fumbleThreshold) > 0 ? Math.round(Number(meta.fumbleThreshold)) : 0,
      resultTable: String(meta.resultTable || '').trim(),
      alerts,
      afterAlerts,
      payload: meta.payload || null
    };
    this.state.dice.armedRoll = armedRoll;
    Dice3DEngine.playPickup?.(this.state.dice.hand.length);
    this.notify({ skipVaultSave: true });
    return { armed: true, armedRoll };
  },

  addFormulaToArmedHand(formulaStr, tok = null, meta = {}) {
    if (!this.state.dice) return { added: false };
    const resolved = this.resolveFormulaExpression(formulaStr, tok);
    const parsed = parseFormulaToHand(resolved);

    if (!Array.isArray(this.state.dice.hand)) this.state.dice.hand = [];
    let curPhysical = this.getHandPhysicalCount(this.state.dice.hand);
    const addedDice = [];
    for (const side of parsed.hand) {
      const cost = Number(side) === 100 ? 2 : 1;
      if (curPhysical + cost > 20) break;
      this.state.dice.hand.push(side);
      addedDice.push(side);
      curPhysical += cost;
    }
    const addedModifier = Number(parsed.modifier) || 0;
    this.state.dice.modifier = (Number(this.state.dice.modifier) || 0) + addedModifier;

    const extracted = extractFormulaDiceTerms(resolved);
    const entry = {
      tokenId: meta.tokenId || tok?.id || '',
      invUid: meta.invUid || '',
      alertIdx: Number.isInteger(meta.alertIdx) ? meta.alertIdx : -1,
      composeKey: String(
        meta.composeKey ||
          (Number.isInteger(meta.alertIdx) && meta.alertIdx >= 0
            ? `${meta.invUid || ''}:${meta.alertIdx}`
            : (meta.invUid || ''))
      ),
      itemName: String(meta.itemName || 'Complemento'),
      preview: String(meta.preview || ''),
      addedDice,
      advancedTerms: extracted.hasAdvanced ? extracted.terms : null,
      addedModifier,
      lightMeters: Boolean(meta.lightMeters),
      deferConsume: Boolean(meta.deferConsume),
      consumed: false
    };

    if (this.state.dice.armedRoll) {
      if (!Array.isArray(this.state.dice.armedRoll.combinedItems)) {
        this.state.dice.armedRoll.combinedItems = [];
      }
      this.state.dice.armedRoll.combinedItems.push(entry);
    } else {
      if (!Array.isArray(this.state.dice.pendingCombinedUses)) {
        this.state.dice.pendingCombinedUses = [];
      }
      this.state.dice.pendingCombinedUses.push(entry);
    }

    if (this.state.activeSequence) {
      if (!Array.isArray(this.state.activeSequence.combinedItems)) {
        this.state.activeSequence.combinedItems = [];
      }
      this.state.activeSequence.combinedItems.push(entry);
    }

    Dice3DEngine.playPickup?.(this.state.dice.hand.length);
    this.notify({ skipVaultSave: true });
    return { added: true, parsed, resolved };
  },

  _matchesCombinedEntry(entry, invUid, alertIdx = -1) {
    if (!entry || entry.invUid !== invUid) return false;
    if (Number.isInteger(alertIdx) && alertIdx >= 0) {
      if (Number.isInteger(entry.alertIdx) && entry.alertIdx >= 0) {
        return entry.alertIdx === alertIdx;
      }
      return entry.composeKey === `${invUid}:${alertIdx}` || !entry.composeKey;
    }
    return true;
  },

  applyRollAlertCompose(tokenId, invUid, alertIdx = -1) {
    const armed = this.state.dice?.armedRoll;
    if (!armed || !invUid) return false;
    const alerts = Array.isArray(armed.alerts) ? armed.alerts : [];
    const byIdx = Number.isInteger(alertIdx) && alertIdx >= 0 ? alerts[alertIdx] : null;
    const alert = (byIdx && byIdx.kind === 'passive' && byIdx.compose && byIdx.compose.invUid === invUid)
      ? byIdx
      : alerts.find((a) => a && a.kind === 'passive' && a.compose && a.compose.invUid === invUid);
    if (!alert) return false;
    const resolvedIdx = byIdx === alert ? alertIdx : alerts.indexOf(alert);

    const alreadyInArmed = Array.isArray(armed.combinedItems)
      && armed.combinedItems.some((c) => this._matchesCombinedEntry(c, invUid, resolvedIdx));
    const alreadyInSeq = Array.isArray(this.state.activeSequence?.combinedItems)
      && this.state.activeSequence.combinedItems.some((c) => this._matchesCombinedEntry(c, invUid, resolvedIdx));
    if (alreadyInArmed || alreadyInSeq) return false;

    const targetTokId = tokenId || alert.compose.tokenId || armed.tokenId;
    const tok = (this.state.tokens || []).find((t) => t.id === targetTokId);
    const inv = tok && Array.isArray(tok.inventory) ? tok.inventory.find((i) => i.uid === invUid) : null;
    if (!tok || !inv || inv.active === false) return false;
    if (alert.compose.usageMode !== 'permanent' && (Number(inv.uses) || 0) <= 0) return false;

    const res = this.addFormulaToArmedHand(alert.compose.formula, tok, {
      tokenId: tok.id,
      invUid: inv.uid,
      alertIdx: resolvedIdx,
      composeKey: `${inv.uid}:${resolvedIdx}`,
      itemName: inv.name,
      preview: alert.compose.preview,
      lightMeters: Boolean(inv.lightMeters),
      deferConsume: alert.compose.usageMode !== 'permanent'
    });
    return Boolean(res?.added);
  },

  removeRollAlertCompose(tokenId, invUid, alertIdx = -1) {
    const armed = this.state.dice?.armedRoll;
    if (!armed || !invUid) return false;
    const armedList = Array.isArray(armed.combinedItems) ? armed.combinedItems : [];
    const seqList = Array.isArray(this.state.activeSequence?.combinedItems)
      ? this.state.activeSequence.combinedItems
      : [];
    const entry = armedList.find((c) => this._matchesCombinedEntry(c, invUid, alertIdx) && !c.consumed)
      || seqList.find((c) => this._matchesCombinedEntry(c, invUid, alertIdx) && !c.consumed);
    if (!entry) return false;

    if (Array.isArray(this.state.dice.hand)) {
      for (const side of [...(entry.addedDice || [])].reverse()) {
        const idx = this.state.dice.hand.lastIndexOf(side);
        if (idx >= 0) this.state.dice.hand.splice(idx, 1);
      }
    }
    this.state.dice.modifier = (Number(this.state.dice.modifier) || 0) - (Number(entry.addedModifier) || 0);

    if (Array.isArray(armed.combinedItems)) {
      armed.combinedItems = armed.combinedItems.filter((c) => !this._matchesCombinedEntry(c, invUid, alertIdx));
    }
    if (Array.isArray(this.state.activeSequence?.combinedItems)) {
      this.state.activeSequence.combinedItems = this.state.activeSequence.combinedItems.filter(
        (c) => !this._matchesCombinedEntry(c, invUid, alertIdx)
      );
    }

    this.notify({ skipVaultSave: true });
    return true;
  },

  toggleRollAlertCompose(tokenId, invUid, alertIdx = -1) {
    const armed = this.state.dice?.armedRoll;
    if (!armed || !invUid) return { applied: false, removed: false };
    const alreadyInArmed = Array.isArray(armed.combinedItems)
      && armed.combinedItems.some((c) => this._matchesCombinedEntry(c, invUid, alertIdx));
    const alreadyInSeq = Array.isArray(this.state.activeSequence?.combinedItems)
      && this.state.activeSequence.combinedItems.some((c) => this._matchesCombinedEntry(c, invUid, alertIdx));
    if (alreadyInArmed || alreadyInSeq) {
      const removed = this.removeRollAlertCompose(tokenId, invUid, alertIdx);
      return { applied: false, removed };
    }
    const applied = this.applyRollAlertCompose(tokenId, invUid, alertIdx);
    return { applied, removed: false };
  },

  _consumeCombinedEntries(entries) {
    if (!Array.isArray(entries) || entries.length === 0) return false;
    let anyRedrawFog = false;
    let anyConsumed = false;
    const consumedKeys = new Set();
    for (const entry of entries) {
      if (!entry || !entry.deferConsume || entry.consumed || !entry.tokenId || !entry.invUid) continue;
      entry.consumed = true;
      const itemKey = `${entry.tokenId}:${entry.invUid}`;
      if (consumedKeys.has(itemKey)) continue;
      consumedKeys.add(itemKey);
      const tok = (this.state.tokens || []).find((t) => t.id === entry.tokenId);
      const inv = tok && Array.isArray(tok.inventory) ? tok.inventory.find((i) => i.uid === entry.invUid) : null;
      if (!tok || !inv) continue;
      const res = this._consumeInventoryItemUse?.(tok, inv);
      if (res?.consumed) {
        anyConsumed = true;
        if (entry.lightMeters) anyRedrawFog = true;
      }
    }
    if (anyRedrawFog) this.notify({ redrawFog: true });
    return anyConsumed;
  },

  setDiceResultMode(mode) {
    const valid = ['sum', 'each', 'max', 'min', 'success', 'rollUnder'];
    if (!valid.includes(mode)) return;
    this.state.dice.resultMode = mode;
    const last = this.state.dice.lastRoll;
    if (last) {
      last.resultMode = mode;
      const thr = last.successThreshold || this.state.dice.successThreshold || 6;
      const diceList = Array.isArray(last.dice) && last.dice.length > 0
        ? last.dice
        : [{ sides: last.sides, chosen: last.chosen }];
      const summary = this.computeRollSummary(diceList, last.mod, mode, thr, {
        target: last.target,
        critThreshold: last.critThreshold,
        fumbleThreshold: last.fumbleThreshold
      });
      last.total = summary.total;
      last.headline = summary.headline;
      last.isCrit = summary.isCrit;
      last.isFumble = summary.isFumble;
      const seq = this.state.activeSequence;
      if (seq && seq.mode === 'roll' && seq.currentIndex >= 0 && seq.stepResults?.[seq.currentIndex]) {
        seq.stepResults[seq.currentIndex].total = Math.max(0, Number(summary.total) || 0);
        if (seq.selectedDamageStep === seq.currentIndex) {
          seq.lastDamageTotal = Math.max(0, Number(summary.total) || 0);
        }
      }
    }
    this.notify();
  },

  setDiceSuccessThreshold(val) {
    const thr = Math.max(1, Math.min(100, Math.round(Number(val) || 6)));
    this.state.dice.successThreshold = thr;
    const last = this.state.dice.lastRoll;
    if (last) {
      last.successThreshold = thr;
      if ((last.resultMode || this.state.dice.resultMode) === 'success') {
        const diceList = Array.isArray(last.dice) && last.dice.length > 0
          ? last.dice
          : [{ sides: last.sides, chosen: last.chosen }];
        const summary = this.computeRollSummary(diceList, last.mod, 'success', thr);
        last.total = summary.total;
        last.headline = summary.headline;
      }
    }
    this.notify();
  },

  throwDiceHand(targetX = null, targetY = null, opts = {}) {
    const hand = Array.isArray(this.state.dice.hand) ? this.state.dice.hand : [];
    if (hand.length === 0) return null;
    const armed = this.state.dice.armedRoll || null;
    const pendingCombined = Array.isArray(this.state.dice.pendingCombinedUses)
      ? [...this.state.dice.pendingCombinedUses]
      : [];
    this.state.dice.armedRoll = null;
    this.state.dice.pendingCombinedUses = [];
    this.state.pendingSequenceCompose = null;

    if (!armed || armed.source !== 'sequence') {
      this.state.activeSequence = null;
    }
    if (!armed || (armed.source !== 'sequence' && armed.source !== 'request')) {
      this.state.activeRollRequest = null;
    }

    const resultMode = this.state.dice.resultMode || 'sum';
    const successThreshold = Number(this.state.dice.successThreshold) || 6;
    const mod = this.state.dice.modifier;
    const style = { ...DEFAULT_DICE_STYLE, ...this.state.dice.style };
    const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

    const consumeSidesFromPool = (pool, sidesList) => {
      if (!Array.isArray(sidesList) || sidesList.length === 0) return false;
      const copy = [...pool];
      for (const s of sidesList) {
        const idx = copy.indexOf(s);
        if (idx === -1) return false;
        copy.splice(idx, 1);
      }
      pool.length = 0;
      pool.push(...copy);
      return true;
    };

    const roleMap = new Map(Selector.getSystemDiceRoles(this.state).map((r) => [r.key, r]));
    const evalTerms = (terms, pool, stateObj) => {
      for (const term of terms) {
        if (stateObj.physicalUsed >= 20) break;
        if (term.kind === 'die') {
          const evalRes = evaluateDiceTerm(term, {
            remainingSlots: Math.max(0, 20 - stateObj.physicalUsed),
            colorHex: style.bodyColor,
            rng,
            roleMap
          });
          stateObj.results.push(...evalRes.dice);
          stateObj.physicalUsed += evalRes.physicalUsed;
        } else {
          const rawSide = term.kind === 'card' ? 'card' : term.kind === 'fudge' ? 'fudge' : 2;
          for (let i = 0; i < term.count && stateObj.physicalUsed < 20; i += 1) {
            stateObj.results.push(this.rollSingleHandDie(rawSide, style, rng));
            stateObj.physicalUsed += 1;
          }
        }
      }
    };

    const activeCombined = [];
    const seenEntries = new Set();
    for (const c of [
      ...(Array.isArray(armed?.combinedItems) ? armed.combinedItems : []),
      ...pendingCombined,
      ...(Array.isArray(this.state.activeSequence?.combinedItems) ? this.state.activeSequence.combinedItems : [])
    ]) {
      if (c && !seenEntries.has(c)) {
        seenEntries.add(c);
        activeCombined.push(c);
      }
    }

    const hasAnyAdvanced =
      Boolean(armed?.advancedTerms?.length) ||
      activeCombined.some((c) => Array.isArray(c.advancedTerms) && c.advancedTerms.length > 0);

    let results;
    if (hasAnyAdvanced) {
      const remainingPool = [...hand];
      const rollState = { results: [], physicalUsed: 0 };
      if (armed?.advancedTerms?.length && consumeSidesFromPool(remainingPool, armed.baseHand)) {
        evalTerms(armed.advancedTerms, remainingPool, rollState);
      }
      for (const entry of activeCombined) {
        if (entry.advancedTerms?.length && consumeSidesFromPool(remainingPool, entry.addedDice)) {
          evalTerms(entry.advancedTerms, remainingPool, rollState);
        }
      }
      for (const side of remainingPool) {
        const cost = Number(side) === 100 ? 2 : 1;
        if (rollState.physicalUsed + cost > 20) break;
        rollState.results.push(this.rollSingleHandDie(side, style, rng));
        rollState.physicalUsed += cost;
      }
      results = rollState.results;
    } else {
      results = hand.map((sides) => this.rollSingleHandDie(sides, style, rng));
    }
    const isDeckRoll = results.some((r) => r.kind === 'card');

    const summary = this.computeRollSummary(results, mod, resultMode, successThreshold, {
      target: armed?.target,
      critThreshold: armed?.critThreshold,
      fumbleThreshold: armed?.fumbleThreshold
    });
    const label = armed?.label || this.formatHandFormula(hand);
    const message = armed?.message
      || (isDeckRoll && results.some((r) => r.deckAutoShuffled) ? 'Baraja vacía: mezclada automáticamente' : '');
    const tableOutcome = armed?.resultTable
      ? resolveRollTableOutcome(armed.resultTable, { rollTotal: summary.total })
      : null;

    const roll = this.recordRoll({
      sides: results[0].sides,
      chosen: results.reduce((acc, r) => acc + (r.dropped ? 0 : r.chosen), 0),
      mod,
      total: summary.total,
      resultMode,
      successThreshold,
      target: armed?.target,
      ...(armed?.critThreshold > 0 ? { critThreshold: armed.critThreshold } : {}),
      ...(armed?.fumbleThreshold > 0 ? { fumbleThreshold: armed.fumbleThreshold } : {}),
      ...(armed?.resultTable ? { resultTable: armed.resultTable } : {}),
      ...(tableOutcome ? { tableOutcome } : {}),
      isCrit: summary.isCrit,
      isFumble: summary.isFumble,
      label,
      message,
      dice: results,
      headline: summary.headline,
      isDeckRoll,
      ...(armed?.tokenId ? { tokenId: armed.tokenId } : {}),
      ...(Array.isArray(armed?.afterAlerts) && armed.afterAlerts.length ? { afterAlerts: armed.afterAlerts } : {}),
      deckRemaining: isDeckRoll ? (this.state.deck?.cards?.length ?? 54) : undefined
    });
    this.state.dice.hand = [];
    if (armed) {
      this._restoreArmedRollSnapshot(armed);
    }

    const can3D = typeof Dice3DEngine.canRoll3D === 'function' && Dice3DEngine.canRoll3D();
    if (can3D) {
      this.markRollFlying(roll.rollId);
      Dice3DEngine.prepareFlight();
    }
    this.broadcastRoll(roll);
    const tableEventSuffix = tableOutcome?.text ? ` — ${tableOutcome.text}` : '';
    this.recordEvent('TIRADA_DADO', `${label}: ${summary.headline}${tableEventSuffix}`, { broadcast: roll.visibility !== 'private' });

    if (armed?.source === 'sequence') {
      this._completeArmedSequenceRoll?.(armed, roll);
    } else if (armed?.source === 'request') {
      this._completeArmedRollRequest?.(armed, roll);
    } else if (armed?.source === 'item') {
      this._completeArmedItemRoll?.(armed, roll);
    } else if (armed?.source === 'initiative') {
      this._completeArmedInitiativeRoll?.(armed, roll);
    }

    if (armed?.combinedItems) this._consumeCombinedEntries(armed.combinedItems);
    if (pendingCombined.length > 0) this._consumeCombinedEntries(pendingCombined);
    if (this.state.activeSequence?.combinedItems) {
      this._consumeCombinedEntries(this.state.activeSequence.combinedItems);
    }

    this.notify();
    if (can3D) {
      this.playSeatDiceFlight(
        roll,
        results.map((r) => ({ kind: r.kind, sides: r.sides, colorHex: r.colorHex, value: r.chosen, card: r.card })),
        { targetX, targetY, style }
      );
    }
    return roll;
  },

  setDiceVisibility(mode) {
    if (!this.state.dice) return;
    this.state.dice.visibility = mode === 'private' ? 'private' : 'public';
    this.notify();
  },

  resolveSeatKeyForRoll(roll) {
    if (!roll) return '';
    if (roll.rollerSeatKey) return roll.rollerSeatKey;
    if (roll.rollerRole === 'gm') return 'gm';
    if (roll.rollerInviteId) return roll.rollerInviteId;
    return roll.rollerClientId ? `peer:${roll.rollerClientId}` : 'gm';
  },

  getSeatOriginX(seatKey) {
    if (typeof document === 'undefined' || !seatKey) return null;
    const seatEl = document.querySelector(`[data-seat-key="${CSS.escape(seatKey)}"]`);
    if (!seatEl) return null;
    const rect = seatEl.getBoundingClientRect();
    return rect.width > 0 ? rect.left + rect.width / 2 : null;
  },

  playSeatDiceFlight(roll, diceItems, opts = {}) {
    if (typeof Dice3DEngine.canRoll3D !== 'function' || !Dice3DEngine.canRoll3D()) return;
    if (!Array.isArray(diceItems) || diceItems.length === 0) return;
    const isRemote = Boolean(roll?.remote);
    const seatKey = this.resolveSeatKeyForRoll(roll);
    const originX = isRemote ? this.getSeatOriginX(seatKey) : null;
    if (roll?.rollId) this.markRollFlying(roll.rollId);
    Dice3DEngine.rollHand(diceItems, {
      ...opts,
      mode: isRemote ? 'remote' : 'local',
      originX,
      onComplete: () => {
        this.clearRollFlying(roll?.rollId);
        this.notify({ skipVaultSave: true });
      }
    });
  },

  dismissSeatRoll(seatKey, rollId = '', { broadcast = true } = {}) {
    if (!(this.seatRolls instanceof Map) || !seatKey) return;
    const cur = this.seatRolls.get(seatKey);
    if (!cur) return;
    if (rollId && cur.rollId && cur.rollId !== rollId) return;
    this.clearSeatRollAutoHide?.(seatKey);
    this.seatRolls.delete(seatKey);
    if (this.expandedSeatRollKey === seatKey) {
      this.expandedSeatRollKey = '';
    }
    if (broadcast) {
      RealtimeBridge.send({
        kind: 'ROLL_DISMISS',
        seatKey,
        rollId: cur.rollId || rollId,
        senderClientId: this.clientId
      });
    }
    this.notify({ skipVaultSave: true });
  },

  canModifyRoll(roll) {
    return Boolean(
      roll &&
      !roll.isDeckRoll &&
      (this.state.role === 'gm' || roll.rollerClientId === this.clientId)
    );
  },

  rerollLastDice(dieIndex = -1) {
    const roll = this.state.dice?.lastRoll;
    if (!this.canModifyRoll(roll)) return null;
    const style = { ...DEFAULT_DICE_STYLE, ...(roll.diceStyle || this.state.dice?.style || {}) };
    const prevDice = Array.isArray(roll.dice) && roll.dice.length > 0
      ? roll.dice
      : [{ sides: roll.sides || 20, chosen: roll.chosen || 1 }];
    const rerolledDice = [];
    const nextDice = prevDice.map((d, idx) => {
      if (d?.dropped) return { ...d };
      if (dieIndex >= 0 && idx !== dieIndex) return { ...d };
      const fresh = this.rollSingleHandDie(d?.sides || 20, style);
      const updated = { ...d, chosen: fresh.chosen, rerolled: true };
      rerolledDice.push(updated);
      return updated;
    });
    const mod = Number(roll.mod) || 0;
    const resultMode = roll.resultMode || 'sum';
    const thr = Number(roll.successThreshold) || 6;
    const summary = this.computeRollSummary(nextDice, mod, resultMode, thr, {
      target: roll.target,
      critThreshold: roll.critThreshold,
      fumbleThreshold: roll.fumbleThreshold
    });
    const tableOutcome = roll.tableOutcome && roll.resultTable
      ? resolveRollTableOutcome(roll.resultTable, { rollTotal: summary.total })
      : roll.tableOutcome;
    const stored = this.recordRoll({
      ...roll,
      rollId: undefined,
      dice: nextDice,
      chosen: nextDice.reduce((acc, r) => acc + (r.dropped ? 0 : r.chosen), 0),
      total: summary.total,
      headline: summary.headline,
      isCrit: summary.isCrit,
      isFumble: summary.isFumble,
      rerolled: true,
      ...(tableOutcome ? { tableOutcome } : {})
    });
    const can3D = typeof Dice3DEngine.canRoll3D === 'function' && Dice3DEngine.canRoll3D();
    if (can3D && rerolledDice.length > 0) {
      this.markRollFlying(stored.rollId);
      Dice3DEngine.prepareFlight();
    }
    this.broadcastRoll(stored);
    this.recordEvent('TIRADA_DADO', `${stored.label || 'Tirada'} (repetida): ${summary.headline}`, {
      broadcast: stored.visibility !== 'private'
    });
    this.notify({ skipVaultSave: true });
    if (rerolledDice.length > 0) {
      this.playSeatDiceFlight(stored, rerolledDice);
    }
    return stored;
  },

  addBonusToLastRoll(bonusExpr, bonusLabel = '', opts = {}) {
    const roll = this.state.dice?.lastRoll;
    if (!this.canModifyRoll(roll)) return null;
    const alertIdx = Number.isInteger(opts?.alertIdx) && opts.alertIdx >= 0 ? opts.alertIdx : -1;
    const targetAlert = alertIdx >= 0 && Array.isArray(roll.afterAlerts) ? roll.afterAlerts[alertIdx] : null;
    if (alertIdx >= 0 && (!targetAlert || targetAlert.applied)) return null;
    const rawExpr = String(bonusExpr ?? '').trim();
    if (!rawExpr) return null;
    const tok = (this.state.tokens || []).find((t) => t && t.id === (roll.tokenId || this.state.selectedTokenId)) || null;
    const resolved = this.resolveFormulaExpression(rawExpr, tok);
    const parsed = parseFormulaToHand(resolved);
    const style = { ...DEFAULT_DICE_STYLE, ...(roll.diceStyle || this.state.dice?.style || {}) };
    const prevDice = Array.isArray(roll.dice) && roll.dice.length > 0
      ? roll.dice.map((d) => ({ ...d }))
      : [{ sides: roll.sides || 20, chosen: roll.chosen || 1 }];
    const addedDice = (parsed.hand || []).map((sides) => ({
      ...this.rollSingleHandDie(sides, style),
      isBonus: true
    }));
    const deltaMod = parsed.hasDice
      ? (Number(parsed.modifier) || 0)
      : Math.trunc(Number(resolved) || 0);
    if (addedDice.length === 0 && deltaMod === 0) return null;

    const resultMode = roll.resultMode || 'sum';
    const foldBonusDiceIntoMod = resultMode === 'max' || resultMode === 'min' || resultMode === 'each';
    const bonusDiceSum = foldBonusDiceIntoMod
      ? addedDice.reduce((acc, d) => acc + (Number(d.chosen) || 0), 0)
      : 0;
    const nextDice = foldBonusDiceIntoMod ? prevDice : [...prevDice, ...addedDice];
    const nextMod = (Number(roll.mod) || 0) + deltaMod + bonusDiceSum;
    const thr = Number(roll.successThreshold) || 6;
    const summary = this.computeRollSummary(nextDice, nextMod, resultMode, thr, {
      target: roll.target,
      critThreshold: roll.critThreshold,
      fumbleThreshold: roll.fumbleThreshold
    });
    const tableOutcome = roll.resultTable
      ? resolveRollTableOutcome(roll.resultTable, { rollTotal: summary.total })
      : roll.tableOutcome;
    const nextAfterAlerts = alertIdx >= 0 && Array.isArray(roll.afterAlerts)
      ? roll.afterAlerts.map((a, idx) => (idx === alertIdx ? { ...a, applied: true } : a))
      : roll.afterAlerts;
    const stored = this.recordRoll({
      ...roll,
      rollId: undefined,
      dice: nextDice,
      mod: nextMod,
      chosen: nextDice.reduce((acc, r) => acc + (r.dropped ? 0 : r.chosen), 0),
      total: summary.total,
      headline: summary.headline,
      isCrit: summary.isCrit,
      isFumble: summary.isFumble,
      bonusApplied: bonusLabel || rawExpr,
      ...(Array.isArray(nextAfterAlerts) ? { afterAlerts: nextAfterAlerts } : {}),
      ...(tableOutcome ? { tableOutcome } : {})
    });
    if (
      targetAlert?.compose?.tokenId &&
      targetAlert?.compose?.invUid &&
      targetAlert?.compose?.usageMode &&
      targetAlert.compose.usageMode !== 'permanent'
    ) {
      this.adjustTokenItemUses?.(targetAlert.compose.tokenId, targetAlert.compose.invUid, -1);
    }
    const can3D = typeof Dice3DEngine.canRoll3D === 'function' && Dice3DEngine.canRoll3D();
    if (can3D && addedDice.length > 0) {
      this.markRollFlying(stored.rollId);
      Dice3DEngine.prepareFlight();
    }
    this.broadcastRoll(stored);
    this.recordEvent('TIRADA_DADO', `${stored.label || 'Tirada'} (${bonusLabel || rawExpr}): ${summary.headline}`, {
      broadcast: stored.visibility !== 'private'
    });
    this.notify({ skipVaultSave: true });
    if (addedDice.length > 0) {
      this.playSeatDiceFlight(stored, addedDice);
    }
    return stored;
  },

  hasSeenRollId(rollId) {
    if (!rollId) return false;
    if (this._seenRollIds instanceof Set && this._seenRollIds.has(rollId)) return true;
    const history = this.state?.dice?.history;
    return Array.isArray(history) && history.some((h) => h && h.rollId === rollId);
  },

  markSeenRollId(rollId) {
    if (!rollId) return;
    if (!(this._seenRollIds instanceof Set)) this._seenRollIds = new Set();
    this._seenRollIds.add(rollId);
    if (this._seenRollIds.size > 150) {
      const oldest = this._seenRollIds.values().next().value;
      if (oldest) this._seenRollIds.delete(oldest);
    }
  },

  recordRoll(roll) {
    if (!this.state.dice) return roll;
    const visibility = roll.visibility || this.state.dice.visibility || 'public';
    const rollerRole = roll.rollerRole || this.state.role || 'gm';
    const rollerClientId = roll.rollerClientId || this.clientId;
    const rollerInviteId = roll.rollerInviteId !== undefined ? roll.rollerInviteId : (this.state.activeInviteId || '');
    const rollerSeatKey = roll.rollerSeatKey || this.getSelfSeatKey();
    const rollerName = roll.rollerName || this.getActiveSpeakerInfo().name;
    const rollId = roll.rollId || `roll-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    this.markSeenRollId(rollId);
    const time = roll.time || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const diceStyle = roll.diceStyle && typeof roll.diceStyle === 'object'
      ? { ...DEFAULT_DICE_STYLE, ...roll.diceStyle }
      : { ...DEFAULT_DICE_STYLE, ...(this.state.dice?.style || {}) };
    const stored = {
      ...roll,
      rollId,
      visibility,
      rollerRole,
      rollerClientId,
      rollerInviteId,
      rollerSeatKey,
      rollerName,
      diceStyle,
      time
    };
    this.state.dice.lastRoll = stored;
    const history = Array.isArray(this.state.dice.history) ? this.state.dice.history : [];
    this.state.dice.history = [stored, ...history].slice(0, 25);
    if (!(this.seatRolls instanceof Map)) this.seatRolls = new Map();
    stored.autoHidden = false;
    this.seatRolls.set(rollerSeatKey, stored);
    this.scheduleSeatRollAutoHide?.(rollerSeatKey, rollId);
    if (this.expandedSeatRollKey === rollerSeatKey) this.expandedSeatRollKey = '';
    return stored;
  },

  broadcastRoll(roll) {
    if (!roll) return;
    const { afterAlerts, ...wireRoll } = roll;
    // GM private rolls stay strictly local; player private rolls go to Host GM only.
    if (roll.visibility === 'private') {
      if (this.isHostNetwork?.()) return;
      RealtimeBridge.sendToHost({ kind: 'DICE_ROLL', roll: wireRoll });
      return;
    }
    RealtimeBridge.send({ kind: 'DICE_ROLL', roll: wireRoll });
  },

  receiveRemoteRoll(roll) {
    if (!roll || !this.state.dice) return;
    if (roll.rollerClientId && roll.rollerClientId === this.clientId) return;
    if (roll.rollId && this.hasSeenRollId(roll.rollId)) return;
    if (roll.rollId) this.markSeenRollId(roll.rollId);
    if (roll.visibility === 'private' && !this.isHostNetwork?.()) return;
    const seatKey = this.resolveSeatKeyForRoll(roll);
    const entry = { ...roll, rollerSeatKey: seatKey, remote: true, autoHidden: false };
    const history = Array.isArray(this.state.dice.history) ? this.state.dice.history : [];
    this.state.dice.history = [entry, ...history].slice(0, 25);
    if (!(this.seatRolls instanceof Map)) this.seatRolls = new Map();
    this.seatRolls.set(seatKey, entry);
    this.scheduleSeatRollAutoHide?.(seatKey, entry.rollId);
    if (this.expandedSeatRollKey === seatKey) this.expandedSeatRollKey = '';

    const diceList = Array.isArray(entry.dice) ? entry.dice : [];
    const can3D = diceList.length > 0 && typeof Dice3DEngine.canRoll3D === 'function' && Dice3DEngine.canRoll3D();
    if (can3D) {
      this.markRollFlying(entry.rollId);
      Dice3DEngine.prepareFlight();
    }
    this.notify({ skipVaultSave: true });
    if (can3D) {
      const remoteStyle = entry.diceStyle && typeof entry.diceStyle === 'object'
        ? { ...DEFAULT_DICE_STYLE, ...entry.diceStyle }
        : {
            ...DEFAULT_DICE_STYLE,
            bodyColor: diceList[0]?.colorHex || DEFAULT_DICE_STYLE.bodyColor
          };
      this.playSeatDiceFlight(
        entry,
        diceList.map((d) => ({ kind: d.kind, sides: d.sides, colorHex: d.colorHex, value: d.chosen, card: d.card })),
        { style: remoteStyle }
      );
    }
  },

  clearDiceHistory() {
    if (!this.state.dice) return;
    this.state.dice.history = [];
    this.notify();
  },

  rollDice(sides = 20, label = '', message = '', extraMod = 0) {
    this.state.activeSequence = null;
    this.state.activeRollRequest = null;
    const chosen = Math.floor(Math.random() * sides) + 1;
    const resultMode = this.state.dice.resultMode || 'sum';
    const effThr = Number(this.state.dice.successThreshold) || 6;
    const mod = (Number(this.state.dice.modifier) || 0) + (Number(extraMod) || 0);
    const style = { ...DEFAULT_DICE_STYLE, ...this.state.dice.style };
    const results = [{ sides, chosen, colorHex: style.bodyColor }];
    const extra = this.consumeHandExtraDice(Number(sides) === 100 ? 2 : 1, style);
    results.push(...extra.results);
    const summary = this.computeRollSummary(results, mod, resultMode, effThr);
    const extraLabel = extra.usedSides.length > 0 ? ` + ${this.formatHandFormula(extra.usedSides)}` : '';
    const fullLabel = label ? `${label}${extraLabel}` : (extra.usedSides.length > 0 ? `1d${sides}${extraLabel}` : '');

    const roll = this.recordRoll({
      sides,
      chosen,
      mod,
      total: summary.total,
      resultMode,
      successThreshold: effThr,
      isCrit: summary.isCrit,
      isFumble: summary.isFumble,
      label: fullLabel,
      message: String(message || '').trim(),
      dice: results,
      headline: summary.headline
    });

    const can3D = typeof Dice3DEngine.canRoll3D === 'function' && Dice3DEngine.canRoll3D();
    if (can3D) {
      this.markRollFlying(roll.rollId);
      Dice3DEngine.prepareFlight();
    }
    this.broadcastRoll(roll);
    this.recordEvent('TIRADA_DADO', `${fullLabel || '1d' + sides}: ${summary.headline} (nat ${chosen})`, {
      broadcast: roll.visibility !== 'private'
    });
    this.notify();
    if (can3D) {
      this.playSeatDiceFlight(
        roll,
        results.map((r) => ({ sides: r.sides, colorHex: r.colorHex, value: r.chosen })),
        { style }
      );
    }
    return roll;
  },

  rollCoin() {
    this.state.activeSequence = null;
    this.state.activeRollRequest = null;
    const val = Math.floor(Math.random() * 2) + 1;
    const isHeads = val === 2;
    const face = isHeads ? '★ Cara' : '✕ Cruz';
    const style = { ...DEFAULT_DICE_STYLE, ...this.state.dice.style };
    const roll = this.recordRoll({
      sides: 2,
      chosen: val,
      mod: 0,
      total: val,
      resultMode: 'sum',
      label: '1 Moneda (d2)',
      headline: `${face} · ${val}`,
      dice: [{ kind: 'coin', sides: 2, chosen: val, colorHex: style.bodyColor }]
    });
    const can3D = typeof Dice3DEngine.canRoll3D === 'function' && Dice3DEngine.canRoll3D();
    if (can3D) {
      this.markRollFlying(roll.rollId);
      Dice3DEngine.prepareFlight();
    }
    this.broadcastRoll(roll);
    this.recordEvent('TIRADA_DADO', `🪙 Moneda: ${val} · ${face}`, { broadcast: roll.visibility !== 'private' });
    this.notify();
    if (can3D) {
      this.playSeatDiceFlight(
        roll,
        [{ kind: 'coin', sides: 2, colorHex: style.bodyColor || '#f59e0b', value: val }],
        { style }
      );
    }
    return roll;
  },

  rollFudge(count = 4) {
    this.state.activeSequence = null;
    this.state.activeRollRequest = null;
    const n = Math.min(12, Math.max(1, Math.trunc(Number(count) || 4)));
    const mod = Number(this.state.dice?.modifier) || 0;
    const style = { ...DEFAULT_DICE_STYLE, ...this.state.dice.style };
    const faces = [];
    const rawVals = [];
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      const v = Math.floor(Math.random() * 3) - 1;
      sum += v;
      rawVals.push(v);
      faces.push(v === 1 ? '+' : v === -1 ? '−' : '◯');
    }
    const total = sum + mod;
    const headline = total > 0 ? `+${total}` : String(total);
    const modTxt = mod !== 0 ? ` ${mod > 0 ? '+' : ''}${mod}` : '';
    const label = `${n}dF [${faces.join(' ')}]${modTxt}`;
    const roll = this.recordRoll({
      sides: 3,
      chosen: sum,
      mod,
      total,
      resultMode: 'sum',
      label,
      headline,
      dice: []
    });
    const can3D = typeof Dice3DEngine.canRoll3D === 'function' && Dice3DEngine.canRoll3D();
    if (can3D) Dice3DEngine.prepareFlight();
    this.broadcastRoll(roll);
    this.recordEvent('TIRADA_DADO', `🎲 ${label} → ${headline}`, { broadcast: roll.visibility !== 'private' });
    this.notify();
    if (can3D) {
      Dice3DEngine.rollHand(
        rawVals.map((v) => ({ kind: 'fudge', sides: 3, colorHex: style.bodyColor, value: v })),
        { style }
      );
    }
    return roll;
  }
};
