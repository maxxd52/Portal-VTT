/* ==========================================================================
   TOKEN SHEET SERVICE: INVENTORY, PASSIVE BONUSES & SHEET RESOURCES
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { sanitizeItemPassives } from '../utils/sheetSchemaSelector.js?v=20261227a1';
import { normalizeTagList } from '../utils/rollAlertsModel.js?v=20261227a1';
import { normalizeItemUsage } from '../utils/tokenTemplateSync.js?v=20261227a1';
import {
  normalizeItemVariants,
  normalizeVariantMode,
  evaluateVariantRequirement
} from '../utils/sequenceVariantsModel.js?v=20261227a1';

export const TokenSheetServiceMethods = {
  _resolveItemMaxUses(tok, item) {
    const { usageMode, maxUses, maxUsesFormula } = normalizeItemUsage(item);
    if (usageMode === 'permanent') return { usageMode, maxUses: 0, maxUsesFormula: '' };
    const resolved = maxUsesFormula
      ? this.resolveNumericFormula(maxUsesFormula, tok, { fallback: maxUses, min: 1, max: 999, rollDice: false }).value
      : maxUses;
    return { usageMode, maxUses: resolved, maxUsesFormula: maxUsesFormula || '' };
  },

  applyTokenPassiveBonus(tok, item, sign = 1) {
    if (!tok || !item) return;
    const { passives } = Selector.normalizeItemSchema(item);
    const resKeys = new Set(
      Selector.getSystemSheetBlocks(this.state, tok)
        .filter((b) => b && b.kind === 'resource' && b.key)
        .map((b) => b.key)
    );
    const entries = sign < 0 && Array.isArray(item._appliedPassives) ? item._appliedPassives : passives;
    const applied = [];
    entries.forEach((entry) => {
      if (!entry || entry.mode === 'alert') return;
      const { target, value, formula } = entry;
      if (!target || target === 'hp' || resKeys.has(target)) return;
      if (target === 'maxHp' && formula && /@base\b/i.test(formula)) return;
      const baseVal = sign > 0 && formula
        ? this.resolveNumericFormula(formula, tok, { fallback: Number(value) || 0, min: -99, max: 99, rollDice: false }).value
        : (Number(value) || 0);
      const delta = baseVal * sign;
      if (sign > 0 && baseVal !== 0) applied.push({ target, value: baseVal });
      if (delta === 0) return;
      if (target === 'ac') {
        tok.ac = Math.max(8, (Number(tok.ac) || 12) + delta);
      } else if (target === 'maxHp') {
        tok.maxHp = Math.max(1, (Number(tok.maxHp) || 10) + delta);
        if (sign > 0 && delta > 0) tok.hp = Math.min(tok.maxHp, (Number(tok.hp) || 0) + delta);
        else tok.hp = Math.min(tok.maxHp, Number(tok.hp) || 0);
      } else {
        if (!tok.stats || typeof tok.stats !== 'object') {
          tok.stats = {};
        }
        tok.stats[target] = (Number(tok.stats[target]) || 0) + delta;
      }
    });
    if (sign > 0) {
      if (applied.length > 0) item._appliedPassives = applied;
    } else {
      delete item._appliedPassives;
    }
  },

  equipItemToToken(tokenId, itemTpl) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok || !itemTpl) return null;
    if (!Array.isArray(tok.inventory)) tok.inventory = [];
    const { usageMode, maxUses, maxUsesFormula } = this._resolveItemMaxUses(tok, itemTpl);
    const consumeResourceKey = String(itemTpl.consumeResourceKey || '').trim();
    const tags = normalizeTagList(itemTpl.tags);
    const variants = normalizeItemVariants(itemTpl.variants);
    const variantMode = normalizeVariantMode(itemTpl.variantMode);
    const activeVariantId = String(itemTpl.activeVariantId || '').trim() || (variants[0]?.id || '');
    const invEntry = {
      uid: `inv-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 99)}`,
      key: itemTpl.key || 'custom_item',
      active: itemTpl.active !== false,
      name: itemTpl.name,
      kind: itemTpl.kind || 'weapon',
      usageMode,
      maxUses,
      ...(usageMode !== 'permanent' && maxUsesFormula ? { maxUsesFormula } : {}),
      ...(usageMode !== 'permanent' ? { uses: maxUses } : {}),
      ...(consumeResourceKey ? { consumeResourceKey } : {}),
      badge: itemTpl.badge || itemTpl.formula || 'ATQ +2',
      message: String(itemTpl.message || '').trim(),
      formula: String(itemTpl.formula || '').trim(),
      bonusMod: Number(itemTpl.bonusMod) || 0,
      die: itemTpl.die !== undefined ? Number(itemTpl.die) || 0 : 0,
      statTarget: itemTpl.statTarget || (itemTpl.acBonus ? 'ac' : 'ac'),
      statBonus: itemTpl.statBonus !== undefined ? Number(itemTpl.statBonus) || 0 : Number(itemTpl.acBonus) || 0,
      acBonus: Number(itemTpl.acBonus) || 0,
      heal: Number(itemTpl.heal) || 0,
      lightMeters: Number(itemTpl.lightMeters) || 0,
      lightRadius: Number(itemTpl.lightRadius) || 0,
      passives: Array.isArray(itemTpl.passives) ? JSON.parse(JSON.stringify(itemTpl.passives)) : undefined,
      steps: Array.isArray(itemTpl.steps) ? JSON.parse(JSON.stringify(itemTpl.steps)) : undefined,
      ...(tags.length > 0 ? { tags } : {}),
      ...(variants.length > 0
        ? { variants, variantMode, ...(variantMode === 'select' && activeVariantId ? { activeVariantId } : {}) }
        : {}),
      icon: String(itemTpl.icon || '').trim(),
      color: itemTpl.color || '#8b5cf6'
    };
    tok.inventory.push(invEntry);
    if (invEntry.active !== false) {
      this.applyTokenPassiveBonus(tok, invEntry, 1);
    }
    this.state.selectedTokenId = tok.id;
    this.state.sheetOpen = true;
    this.state.gmScreenOpen = false;
    this.recordEvent('EQUIPAR_OBJETO', `${invEntry.name} -> ${tok.name}`);
    this.notify({ redrawFog: true });
    return { token: tok, item: invEntry };
  },

  _resolveItemResourceCost(tok, inv) {
    const resKey = String(inv?.consumeResourceKey || '').trim();
    if (!resKey || !tok) return null;
    const resBlk = Selector.getSystemSheetBlocks(this.state, tok).find(
      (b) => b && b.kind === 'resource' && b.key === resKey
    );
    if (!resBlk) return null;
    if (resBlk.key === 'hp') {
      return {
        blk: resBlk,
        isHp: true,
        cur: Math.max(0, Number(tok.hp) || 0),
        max: Selector.resolveResourceMax(this.state, tok, resBlk),
        label: resBlk.label || 'Salud'
      };
    }
    const resObj = Array.isArray(tok.resources)
      ? tok.resources.find((r) => r.id === resBlk.id || Selector.normalizeStatKey(r.name) === resBlk.key)
      : null;
    const max = Selector.resolveResourceMax(this.state, tok, resBlk, resObj);
    const cur = resObj ? Math.max(0, Number(resObj.cur) || 0) : max;
    return { blk: resBlk, resObj, isHp: false, cur, max, label: resBlk.label || resKey };
  },

  _deductItemResourceCost(tok, inv) {
    const cost = this._resolveItemResourceCost(tok, inv);
    if (!cost || cost.cur <= 0) return false;
    if (cost.isHp) {
      tok.hp = Math.max(0, (Number(tok.hp) || 0) - 1);
      return true;
    }
    if (!Array.isArray(tok.resources)) tok.resources = [];
    let resObj = cost.resObj;
    if (!resObj) {
      resObj = {
        id: cost.blk.id,
        name: cost.blk.label,
        cur: cost.max,
        max: cost.max,
        color: cost.blk.color || '#8b5cf6',
        kind: cost.blk.resStyle === 'pips' || cost.blk.resStyle === 'bar' ? cost.blk.resStyle : cost.max > 0 && cost.max <= 6 ? 'pips' : 'bar'
      };
      tok.resources.push(resObj);
    }
    resObj.cur = Math.max(0, (Number(resObj.cur) || 0) - 1);
    return true;
  },

  _consumeInventoryItemUse(tok, inv) {
    if (!tok || !inv) return { consumed: false, removed: false, uses: 0 };
    const resDeducted = this._deductItemResourceCost(tok, inv);
    const { usageMode, maxUses } = this._resolveItemMaxUses(tok, inv);
    if (usageMode === 'permanent') return { consumed: resDeducted, removed: false, uses: 0 };
    const curUses = inv.uses !== undefined ? Math.max(0, Math.trunc(Number(inv.uses) || 0)) : maxUses;
    const nextUses = Math.max(0, curUses - 1);
    inv.usageMode = usageMode;
    inv.maxUses = maxUses;
    if (usageMode === 'consumable' && nextUses <= 0) {
      tok.inventory = (tok.inventory || []).filter((i) => i.uid !== inv.uid);
      this.applyTokenPassiveBonus(tok, inv, -1);
      return { consumed: true, removed: true, uses: 0 };
    }
    inv.uses = nextUses;
    return { consumed: true, removed: false, uses: nextUses };
  },

  adjustTokenItemUses(tokenId, invUid, delta) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok || !Array.isArray(tok.inventory)) return null;
    const inv = tok.inventory.find((i) => i.uid === invUid);
    if (!inv) return null;
    const { usageMode, maxUses } = this._resolveItemMaxUses(tok, inv);
    if (usageMode === 'permanent') return null;
    const curUses = inv.uses !== undefined ? Math.max(0, Math.trunc(Number(inv.uses) || 0)) : maxUses;
    const nextUses = Math.max(0, Math.min(maxUses, curUses + Math.trunc(Number(delta) || 0)));
    inv.usageMode = usageMode;
    inv.maxUses = maxUses;
    if (usageMode === 'consumable' && nextUses <= 0) {
      tok.inventory = tok.inventory.filter((i) => i.uid !== invUid);
      this.applyTokenPassiveBonus(tok, inv, -1);
      this.notify({ redrawFog: Boolean(inv.lightMeters) });
      return { removed: true, uses: 0 };
    }
    inv.uses = nextUses;
    this.notify();
    return { removed: false, uses: nextUses };
  },

  rechargeTokenItem(tokenId, invUid) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok || !Array.isArray(tok.inventory)) return null;
    const inv = tok.inventory.find((i) => i.uid === invUid);
    if (!inv) return null;
    const { usageMode, maxUses } = this._resolveItemMaxUses(tok, inv);
    if (usageMode === 'permanent') return null;
    inv.usageMode = usageMode;
    inv.maxUses = maxUses;
    inv.uses = maxUses;
    this.recordEvent('RECARGAR_OBJETO', `${tok.name} · ${inv.name} (${maxUses}/${maxUses})`);
    this.notify();
    return inv;
  },

  rechargeTokenContainerItems(tokenId, containerId) {
    const tok = (this.state.tokens || []).find((t) => t.id === tokenId);
    if (!tok || !Array.isArray(tok.inventory)) return 0;
    let count = 0;
    for (const inv of tok.inventory) {
      if (!inv || Selector.resolveItemTabId(this.state, inv.kind, tok) !== containerId) continue;
      const { usageMode, maxUses } = this._resolveItemMaxUses(tok, inv);
      const curUses = inv.uses !== undefined ? Math.max(0, Math.trunc(Number(inv.uses) || 0)) : maxUses;
      if (usageMode === 'charges' && maxUses > 0 && curUses < maxUses) {
        inv.usageMode = 'charges';
        inv.maxUses = maxUses;
        inv.uses = maxUses;
        count += 1;
      }
    }
    if (count > 0) {
      this.recordEvent('RECARGAR_CONTENEDOR', `${tok.name} · ${count} recargado(s)`);
      this.notify();
    }
    return count;
  },

  _completeArmedItemRoll(armed, roll) {
    const payload = armed?.payload;
    if (!payload || (payload.usageMode === 'permanent' && !payload.consumeResourceKey)) return;
    const tok = (this.state.tokens || []).find((t) => t.id === payload.tokenId);
    const inv = tok && Array.isArray(tok.inventory) ? tok.inventory.find((i) => i.uid === payload.invUid) : null;
    if (!tok || !inv) return;
    if (payload.kind === 'consumable' || payload.heal > 0) {
      const healAmt = payload.heal > 0 ? payload.heal : Math.max(0, roll ? roll.total : 0);
      if (healAmt > 0) {
        tok.hp = Math.min(tok.maxHp, tok.hp + healAmt);
      }
    }
    this._consumeInventoryItemUse(tok, inv);
    this.notify({ redrawFog: Boolean(payload.lightMeters) });
  },

  useTokenInventoryItem(tokenId, invUid, opts = {}) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok || !Array.isArray(tok.inventory)) return '';
    const inv = tok.inventory.find((i) => i.uid === invUid);
    if (!inv) return '';
    if (inv.active === false) {
      return `${inv.name} está inactivo.`;
    }

    const { usageMode, maxUses } = this._resolveItemMaxUses(tok, inv);
    const curUses = inv.uses !== undefined ? Math.max(0, Math.trunc(Number(inv.uses) || 0)) : maxUses;
    if (usageMode === 'charges' && curUses <= 0) {
      return `${inv.name} sin cargas (0/${maxUses}).`;
    }
    const resCost = this._resolveItemResourceCost(tok, inv);
    if (resCost && resCost.cur <= 0) {
      return `${inv.name}: sin ${resCost.label} (0/${resCost.max}).`;
    }
    const hasCost = usageMode !== 'permanent' || Boolean(resCost);

    if (!opts.skipComposeCheck && this.tryOfferSequenceCompose?.(tokenId, inv, {
      usageMode,
      lightMeters: Boolean(inv.lightMeters)
    })) {
      return '';
    }

    const noteSuffix = inv.message ? ` — ${inv.message}` : '';

    if (Array.isArray(inv.steps) && inv.steps.length > 0) {
      this.startItemSequence(tokenId, inv, {
        deferConsume: hasCost,
        invUid: inv.uid,
        lightMeters: Boolean(inv.lightMeters)
      });
      return '';
    }
    if (inv.message && !hasCost && !inv.formula && !(inv.die > 0)) {
      this.startItemSequence(tokenId, inv);
      return '';
    }

    if (inv.formula) {
      const payload = {
        tokenId: tok.id,
        invUid: inv.uid,
        usageMode,
        consumeResourceKey: inv.consumeResourceKey || '',
        heal: inv.heal,
        kind: inv.kind,
        lightMeters: Boolean(inv.lightMeters)
      };
      const res = this.armFormulaToHand(inv.formula, tok, {
        source: 'item',
        itemKind: inv.kind || '',
        label: `${tok.name} · ${inv.name}`,
        message: inv.message,
        activeInvUid: inv.uid || '',
        payload
      });
      if (!res.armed) {
        this._completeArmedItemRoll({ payload }, res.roll);
      }
      return '';
    }

    if (inv.heal > 0) {
      const prevHp = tok.hp;
      tok.hp = Math.min(tok.maxHp, tok.hp + inv.heal);
      this._consumeInventoryItemUse(tok, inv);
      const healed = tok.hp - prevHp;
      if (inv.die > 0) {
        this.rollDice(inv.die, `${tok.name} · ${inv.name}`, inv.message, inv.bonusMod || 0);
      }
      this.recordEvent('USAR_OBJETO', `${tok.name} usa ${inv.name}${noteSuffix} (+${healed} HP)`);
      this.notify({ redrawFog: Boolean(inv.lightMeters) });
      return `${tok.name} usa ${inv.name}${noteSuffix} (+${healed} HP).`;
    }

    if (inv.die > 0) {
      this.rollDice(inv.die, `${tok.name} · ${inv.name}`, inv.message, inv.bonusMod || 0);
      if (hasCost) {
        this._consumeInventoryItemUse(tok, inv);
        this.notify({ redrawFog: Boolean(inv.lightMeters) });
      }
      return '';
    }

    if (inv.message) {
      this.recordEvent('USAR_OBJETO', `${tok.name} · ${inv.name}: ${inv.message}`);
      if (hasCost) {
        this._consumeInventoryItemUse(tok, inv);
      }
      this.notify({ redrawFog: Boolean(inv.lightMeters) });
      return `${tok.name} usa ${inv.name}: ${inv.message}`;
    }

    if (hasCost) {
      const res = this._consumeInventoryItemUse(tok, inv);
      this.recordEvent('USAR_OBJETO', `${tok.name} usa ${inv.name}`);
      this.notify({ redrawFog: Boolean(inv.lightMeters) });
      return res.removed ? `${tok.name} consume ${inv.name}.` : `${tok.name} usa ${inv.name}.`;
    }

    return `${inv.name} equipado en ${tok.name}.`;
  },

  removeTokenInventoryItem(tokenId, invUid) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok || !Array.isArray(tok.inventory)) return;
    const target = tok.inventory.find((i) => i.uid === invUid);
    if (!target) return;
    if (target.active !== false) {
      this.applyTokenPassiveBonus(tok, target, -1);
    }
    tok.inventory = tok.inventory.filter((i) => i.uid !== invUid);
    this.recordEvent('RETIRAR_OBJETO', `${target.name} de ${tok.name}`);
    this.notify({ redrawFog: true });
  },

  toggleTokenInventoryItemActive(tokenId, invUid, forceActive = null) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok || !Array.isArray(tok.inventory)) return null;
    const inv = tok.inventory.find((i) => i.uid === invUid);
    if (!inv) return null;
    const wasActive = inv.active !== false;
    const nextActive = forceActive === null ? !wasActive : Boolean(forceActive);
    if (wasActive === nextActive) return inv;
    if (wasActive && !nextActive) {
      this.applyTokenPassiveBonus(tok, inv, -1);
    }
    inv.active = nextActive;
    if (!wasActive && nextActive) {
      this.applyTokenPassiveBonus(tok, inv, 1);
    }
    this.recordEvent('COMPLEMENTO', `${tok.name} · ${inv.name} (${nextActive ? 'activo' : 'inactivo'})`);
    this.notify({ redrawFog: Boolean(inv.lightMeters || inv.lightRadius) });
    return inv;
  },

  selectTokenItemVariant(tokenId, invUid, variantId) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok || !Array.isArray(tok.inventory)) return null;
    const inv = tok.inventory.find((i) => i.uid === invUid);
    if (!inv) return null;
    const variants = Selector.normalizeItemSchema(inv).variants || [];
    const target = variants.find((v) => v.id === variantId);
    if (!target) return null;
    const ctx = this._buildVariantEvalContext ? this._buildVariantEvalContext(tok, inv) : { actor: tok, item: inv };
    if (!evaluateVariantRequirement(target, ctx).met) return null;
    inv.activeVariantId = target.id;
    if (this.state.activeSequence?.tokenId === tokenId && this.state.activeSequence?.invUid === invUid) {
      if (this.state.activeSequence.variantMode === 'select') {
        this.state.activeSequence.visibleVariants = [target];
      }
      this.selectActiveSequenceVariant?.(target.id);
    }
    this.notify();
    return inv;
  },

  _resolveStatTargetLabel(targetKey) {
    const k = String(targetKey || '').trim();
    if (!k) return '';
    if (k === 'maxHp') return 'HP';
    if (k === 'ac') {
      const acBlock = Selector.getSystemSheetBlocks(this.state).find((b) => b && b.key === 'ac');
      return acBlock?.label || 'CA';
    }
    const stat = Selector.getSheetStatsDef(this.state).find((s) => s && (s.key === k || s.alias === k));
    if (stat) return stat.label || stat.alias || k.toUpperCase();
    const res = Selector.getSystemSheetBlocks(this.state).find((b) => b && b.kind === 'resource' && b.key === k);
    if (res) return res.label || k.toUpperCase();
    return k.toUpperCase();
  },

  _deriveInventoryItemBadge(tpl, { kind, passives, steps, statTarget, statBonus, heal, lightMeters }) {
    const explicit = String(tpl?.badge || '').trim();
    if (explicit) return explicit;
    if (steps.length > 1) return `${steps.length} pasos`;
    if (steps.length === 1 && steps[0].type === 'roll' && steps[0].rollKind !== 'request' && steps[0].formula) {
      return steps[0].formula;
    }
    if (tpl?.formula) return String(tpl.formula).trim();
    if (passives.length > 0) {
      const p = passives[0];
      if (p.mode === 'alert') {
        return p.bonusFormula ? `Aviso +${p.bonusFormula.replace(/^\+/, '')}` : 'Aviso';
      }
      const lbl = this._resolveStatTargetLabel(p.target);
      if (p.formula) return `${p.formula} ${lbl}`;
      return `${p.value >= 0 ? '+' : ''}${p.value} ${lbl}`;
    }
    if ((kind === 'armor' || kind === 'equipment') && statBonus !== 0) {
      return `${statBonus >= 0 ? '+' : ''}${statBonus} ${this._resolveStatTargetLabel(statTarget || 'ac')}`;
    }
    if (kind === 'consumable' && heal > 0) return `Cura +${heal} HP`;
    if (kind === 'light') return `Luz ${lightMeters} m`;
    return Selector.getItemTypeDef(this.state, kind)?.label || 'Complemento';
  },

  updateTokenInventoryItem(tokenId, invUid, patch = {}) {
    if (this.state.role !== 'gm') return null;
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok || !Array.isArray(tok.inventory)) return null;
    const inv = tok.inventory.find((i) => i.uid === invUid);
    if (!inv) return null;

    const wasActive = inv.active !== false;
    if (wasActive) {
      this.applyTokenPassiveBonus(tok, inv, -1);
    }

    const kind = patch.kind !== undefined ? (patch.kind || 'equipment') : (inv.kind || 'equipment');
    const name = patch.name !== undefined ? (String(patch.name || '').trim() || inv.name || 'Complemento') : (inv.name || 'Complemento');
    const rawPassives = patch.passives !== undefined ? patch.passives : inv.passives;
    const passives = sanitizeItemPassives(rawPassives);
    const steps = patch.steps !== undefined
      ? (Array.isArray(patch.steps) ? JSON.parse(JSON.stringify(patch.steps)) : [])
      : (Array.isArray(inv.steps) ? JSON.parse(JSON.stringify(inv.steps)) : []);

    const lightMeters = patch.lightMeters !== undefined
      ? Math.max(0, Math.min(60, Number(patch.lightMeters) || 0))
      : (kind === 'light' ? (Number(inv.lightMeters) || (Number(inv.lightRadius) >= 300 ? 12 : 6)) : (Number(inv.lightMeters) || 0));

    const candidateUsage = {
      kind,
      usageMode: patch.usageMode !== undefined ? patch.usageMode : inv.usageMode,
      maxUses: patch.maxUses !== undefined ? patch.maxUses : inv.maxUses,
      maxUsesFormula: patch.maxUsesFormula !== undefined ? patch.maxUsesFormula : inv.maxUsesFormula
    };
    const { usageMode, maxUses, maxUsesFormula } = this._resolveItemMaxUses(tok, candidateUsage);

    const hasPassivesPatch = patch.passives !== undefined;
    const firstStatPassive = passives.find((p) => p.mode !== 'alert') || null;
    const acBonus = patch.acBonus !== undefined
      ? (Number(patch.acBonus) || 0)
      : (hasPassivesPatch && !firstStatPassive ? 0 : (Number(inv.acBonus) || 0));
    const statTarget = firstStatPassive ? firstStatPassive.target : String(patch.statTarget || inv.statTarget || 'ac');
    const statBonus = firstStatPassive
      ? firstStatPassive.value
      : (hasPassivesPatch ? 0 : (Number(patch.statBonus !== undefined ? patch.statBonus : (inv.statBonus ?? acBonus)) || 0));
    const heal = patch.heal !== undefined ? (Number(patch.heal) || 0) : (Number(inv.heal) || 0);
    const formula = patch.formula !== undefined ? String(patch.formula || '').trim() : String(inv.formula || '').trim();
    const message = patch.message !== undefined ? String(patch.message || '').trim() : String(inv.message || '').trim();

    inv.name = name;
    inv.kind = kind;
    inv.active = wasActive;
    inv.usageMode = usageMode;
    inv.maxUses = maxUses;
    if (usageMode !== 'permanent' && maxUsesFormula) {
      inv.maxUsesFormula = maxUsesFormula;
    } else {
      delete inv.maxUsesFormula;
    }
    if (usageMode === 'permanent') {
      delete inv.uses;
    } else {
      const curUses = inv.uses !== undefined ? Math.max(0, Math.trunc(Number(inv.uses) || 0)) : maxUses;
      inv.uses = Math.max(0, Math.min(maxUses, curUses));
    }
    if (patch.consumeResourceKey !== undefined) {
      const nextResKey = String(patch.consumeResourceKey || '').trim();
      if (nextResKey) inv.consumeResourceKey = nextResKey;
      else delete inv.consumeResourceKey;
    }

    inv.formula = formula;
    inv.message = message;
    inv.lightMeters = lightMeters;
    inv.lightRadius = 0;
    inv.acBonus = acBonus;
    inv.statTarget = statTarget;
    inv.statBonus = statBonus;
    inv.heal = heal;
    if (passives.length > 0 || hasPassivesPatch) inv.passives = passives;
    else delete inv.passives;
    if (steps.length > 0) inv.steps = steps;
    else delete inv.steps;
    if (patch.tags !== undefined) {
      const nextTags = normalizeTagList(patch.tags);
      if (nextTags.length > 0) inv.tags = nextTags;
      else delete inv.tags;
    }
    if (patch.variants !== undefined) {
      const nextVars = normalizeItemVariants(patch.variants);
      if (nextVars.length > 0) {
        inv.variants = nextVars;
        inv.variantMode = normalizeVariantMode(patch.variantMode !== undefined ? patch.variantMode : inv.variantMode);
      } else {
        delete inv.variants;
        delete inv.variantMode;
        delete inv.activeVariantId;
      }
    } else if (patch.variantMode !== undefined && Array.isArray(inv.variants) && inv.variants.length > 0) {
      inv.variantMode = normalizeVariantMode(patch.variantMode);
    }
    if (patch.activeVariantId !== undefined) {
      const vid = String(patch.activeVariantId || '').trim();
      if (vid) inv.activeVariantId = vid;
      else delete inv.activeVariantId;
    }
    if (patch.icon !== undefined) inv.icon = String(patch.icon || '').trim();
    if (patch.color !== undefined) inv.color = patch.color || '#8b5cf6';

    inv.badge = this._deriveInventoryItemBadge(
      { badge: patch.badge !== undefined ? patch.badge : '', formula },
      { kind, passives, steps, statTarget, statBonus, heal, lightMeters }
    );

    if (wasActive) {
      this.applyTokenPassiveBonus(tok, inv, 1);
    }

    this.recordEvent('EDITAR_OBJETO', `${tok.name} · ${inv.name}`);
    this.notify({ redrawFog: true });
    return inv;
  },

  reorderTokenInventoryItem(tokenId, sourceUid, targetUid, placeAfter = false) {
    if (!sourceUid || !targetUid || sourceUid === targetUid) return;
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok || !Array.isArray(tok.inventory)) return;
    const fromIdx = tok.inventory.findIndex((i) => i.uid === sourceUid);
    if (fromIdx === -1) return;
    const [moved] = tok.inventory.splice(fromIdx, 1);
    let toIdx = tok.inventory.findIndex((i) => i.uid === targetUid);
    if (toIdx === -1) {
      tok.inventory.splice(fromIdx, 0, moved);
      return;
    }
    if (placeAfter) toIdx += 1;
    tok.inventory.splice(toIdx, 0, moved);
    this.notify();
  },

  addTokenResource(tokenId, { name = '', cur = null, max = 4, color = '#8b5cf6', kind = 'auto' } = {}) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    const cleanName = String(name || '').trim();
    if (!tok || !cleanName) return null;
    if (!Array.isArray(tok.resources)) tok.resources = [];
    const maxVal = Math.max(0, Math.min(999, Math.trunc(Number(max) || 0)));
    const initCur = cur !== null && cur !== undefined
      ? Math.max(0, Math.min(maxVal > 0 ? maxVal : 999, Math.trunc(Number(cur) || 0)))
      : maxVal;
    const res = {
      id: `res-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name: cleanName,
      cur: initCur,
      max: maxVal,
      color: String(color || '#8b5cf6'),
      kind: kind === 'bar' || kind === 'pips' ? kind : maxVal > 0 && maxVal <= 6 ? 'pips' : 'bar'
    };
    tok.resources.push(res);
    this.notify();
    return res;
  },

  adjustTokenResource(tokenId, resId, delta) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    const res = tok?.resources?.find((r) => r.id === resId);
    if (!res) return 0;
    const d = Math.trunc(Number(delta) || 0);
    const resBlk = Selector.getSystemSheetBlocks(this.state).find(
      (b) => b.kind === 'resource' && (b.id === resId || b.key === Selector.normalizeStatKey(res.name))
    );
    const effMax = resBlk ? Selector.resolveResourceMax(this.state, tok, resBlk, res) : (Number(res.max) || 0);
    const maxLim = effMax > 0 ? effMax : 999;
    if (d < 0 && (Number(res.temp) || 0) > 0) {
      const dmg = Math.abs(d);
      const curTemp = Math.max(0, Math.trunc(Number(res.temp) || 0));
      const absorbed = Math.min(curTemp, dmg);
      res.temp = curTemp - absorbed;
      const rem = dmg - absorbed;
      res.cur = Math.max(0, Math.min(maxLim, (Number(res.cur) || 0) - rem));
    } else {
      res.cur = Math.max(0, Math.min(maxLim, (Number(res.cur) || 0) + d));
    }
    this.notify();
    return res.cur;
  },

  adjustTokenResourceByKey(tokenId, keyOrId, delta) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok) return 0;
    const cleanKey = Selector.normalizeStatKey(keyOrId);
    if (!cleanKey || cleanKey === 'hp') {
      this.adjustTokenHp(tokenId, delta);
      return tok.hp;
    }
    if (!Array.isArray(tok.resources)) tok.resources = [];
    const blk = Selector.getSystemSheetBlocks(this.state).find(
      (b) => b.kind === 'resource' && (b.id === keyOrId || b.key === cleanKey)
    );
    let res = tok.resources.find(
      (r) => r.id === keyOrId || (blk && r.id === blk.id) || Selector.normalizeStatKey(r.name) === cleanKey
    );
    if (!res && blk) {
      const effMax = Selector.resolveResourceMax(this.state, tok, blk);
      res = {
        id: blk.id,
        name: blk.label,
        cur: blk.startEmpty ? 0 : (effMax > 0 ? effMax : 0),
        max: effMax,
        color: blk.color || '#8b5cf6',
        kind: blk.resStyle === 'pips' || blk.resStyle === 'bar' ? blk.resStyle : effMax > 0 && effMax <= 6 ? 'pips' : 'bar'
      };
      tok.resources.push(res);
    }
    if (!res) return 0;
    return this.adjustTokenResource(tokenId, res.id, delta);
  },

  setTokenResourceValue(tokenId, resId, val) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    const res = tok?.resources?.find((r) => r.id === resId);
    if (!res) return;
    const resBlk = Selector.getSystemSheetBlocks(this.state).find(
      (b) => b.kind === 'resource' && (b.id === resId || b.key === Selector.normalizeStatKey(res.name))
    );
    const effMax = resBlk ? Selector.resolveResourceMax(this.state, tok, resBlk, res) : (Number(res.max) || 0);
    const maxLim = effMax > 0 ? effMax : 999;
    res.cur = Math.max(0, Math.min(maxLim, Math.trunc(Number(val) || 0)));
    this.notify();
  },

  setTokenResourceTemp(tokenId, resIdOrHp, val) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok) return 0;
    const clamped = Math.max(0, Math.min(999, Math.trunc(Number(val) || 0)));
    if (resIdOrHp === 'hp') {
      tok.tempHp = clamped;
      this.notify();
      return clamped;
    }
    if (!Array.isArray(tok.resources)) tok.resources = [];
    let res = tok.resources.find((r) => r.id === resIdOrHp);
    if (!res) {
      const blk = Selector.getSystemSheetBlocks(this.state, tok).find((b) => b.kind === 'resource' && b.id === resIdOrHp);
      if (!blk) return 0;
      const effMax = Selector.resolveResourceMax(this.state, tok, blk);
      res = {
        id: blk.id,
        name: blk.label,
        cur: blk.startEmpty ? 0 : (effMax > 0 ? effMax : 0),
        max: effMax,
        color: blk.color || '#8b5cf6',
        kind: blk.resStyle === 'pips' || blk.resStyle === 'bar' ? blk.resStyle : effMax > 0 && effMax <= 6 ? 'pips' : 'bar'
      };
      tok.resources.push(res);
    }
    res.temp = clamped;
    this.notify();
    return clamped;
  },

  cycleTokenResourcePip(tokenId, resId, pipIdx, maxStates = 1, maxPips = 0) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok) return;
    const states = [1, 2, 3].includes(Number(maxStates)) ? Number(maxStates) : 1;
    const idx = Math.max(0, Math.trunc(Number(pipIdx) || 0));
    const blk = Selector.getSystemSheetBlocks(this.state).find(
      (b) => b.kind === 'resource' && (b.id === resId || b.key === resId)
    );
    const nextPipArray = (existing, len, prevCur) => {
      const arr = Array.from({ length: len }, (_, i) => {
        if (Array.isArray(existing) && i < existing.length) {
          return Math.max(0, Math.min(states, Number(existing[i]) || 0));
        }
        return !Array.isArray(existing) && i < prevCur ? states : 0;
      });
      arr[idx] = ((arr[idx] || 0) + 1) % (states + 1);
      return arr;
    };

    if (blk?.key === 'hp' || resId === 'blk_hp') {
      const effMax = blk ? Selector.resolveResourceMax(this.state, tok, blk) : Math.max(1, Number(tok.maxHp) || 18);
      if (states <= 1) {
        const targetVal = idx + 1;
        const curVal = Number(tok.hp) || 0;
        const nextVal = targetVal === curVal ? targetVal - 1 : targetVal;
        tok.hp = Math.max(0, Math.min(effMax || 999, nextVal));
      } else {
        const len = Math.max(idx + 1, effMax || Number(maxPips) || 1);
        tok.hpPips = nextPipArray(tok.hpPips, len, Math.max(0, Number(tok.hp) || 0));
        tok.hp = tok.hpPips.filter((v) => v > 0).length;
      }
      this.notify();
      return;
    }

    const res = tok.resources?.find((r) => r.id === resId);
    if (!res) return;
    const effMax = blk ? Selector.resolveResourceMax(this.state, tok, blk, res) : (Number(res.max) || 0);
    if (states <= 1) {
      const targetVal = idx + 1;
      const curVal = Number(res.cur) || 0;
      return this.setTokenResourceValue(tokenId, resId, targetVal === curVal ? targetVal - 1 : targetVal);
    }
    const len = Math.max(idx + 1, effMax || Number(maxPips) || 1);
    res.pips = nextPipArray(res.pips, len, Math.max(0, Number(res.cur) || 0));
    res.cur = res.pips.filter((v) => v > 0).length;
    this.notify();
  },

  setTokenResourceMax(tokenId, resId, maxVal) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    const res = tok?.resources?.find((r) => r.id === resId);
    if (!res) return;
    const nextMax = Math.max(0, Math.min(999, Math.trunc(Number(maxVal) || 0)));
    res.max = nextMax;
    if (Array.isArray(res.pips) && nextMax > 0) {
      res.pips = res.pips.slice(0, nextMax);
      res.cur = res.pips.filter((v) => v > 0).length;
    } else if (nextMax > 0) {
      res.cur = Math.min(res.cur, nextMax);
    }
    this.notify();
  },

  removeTokenResource(tokenId, resId) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok || !Array.isArray(tok.resources)) return;
    tok.resources = tok.resources.filter((r) => r.id !== resId);
    this.notify();
  }
};
