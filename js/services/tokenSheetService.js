/* ==========================================================================
   TOKEN SHEET SERVICE: INVENTORY, PASSIVE BONUSES & SHEET RESOURCES
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261220a1';
import { normalizeItemUsage } from '../utils/tokenTemplateSync.js?v=20261220a1';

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
    const entries = sign < 0 && Array.isArray(item._appliedPassives) ? item._appliedPassives : passives;
    const applied = [];
    entries.forEach(({ target, value, formula }) => {
      const baseVal = sign > 0 && formula
        ? this.resolveNumericFormula(formula, tok, { fallback: Number(value) || 0, min: -99, max: 99, rollDice: false }).value
        : (Number(value) || 0);
      const delta = baseVal * sign;
      if (sign > 0 && target && baseVal !== 0) applied.push({ target, value: baseVal });
      if (delta === 0 || !target) return;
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
    const invEntry = {
      uid: `inv-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 99)}`,
      key: itemTpl.key || 'custom_item',
      name: itemTpl.name,
      kind: itemTpl.kind || 'weapon',
      usageMode,
      maxUses,
      ...(usageMode !== 'permanent' && maxUsesFormula ? { maxUsesFormula } : {}),
      ...(usageMode !== 'permanent' ? { uses: maxUses } : {}),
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
      icon: String(itemTpl.icon || '').trim(),
      color: itemTpl.color || '#8b5cf6'
    };
    tok.inventory.push(invEntry);
    this.applyTokenPassiveBonus(tok, invEntry, 1);
    this.state.selectedTokenId = tok.id;
    this.state.sheetOpen = true;
    this.state.gmScreenOpen = false;
    this.recordEvent('EQUIPAR_OBJETO', `${invEntry.name} -> ${tok.name}`);
    this.notify({ redrawFog: true });
    return { token: tok, item: invEntry };
  },

  _consumeInventoryItemUse(tok, inv) {
    if (!tok || !inv) return { consumed: false, removed: false, uses: 0 };
    const { usageMode, maxUses } = this._resolveItemMaxUses(tok, inv);
    if (usageMode === 'permanent') return { consumed: false, removed: false, uses: 0 };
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

  useTokenInventoryItem(tokenId, invUid) {
    const tok = this.state.tokens.find((t) => t.id === tokenId);
    if (!tok || !Array.isArray(tok.inventory)) return '';
    const inv = tok.inventory.find((i) => i.uid === invUid);
    if (!inv) return '';

    const { usageMode, maxUses } = this._resolveItemMaxUses(tok, inv);
    const curUses = inv.uses !== undefined ? Math.max(0, Math.trunc(Number(inv.uses) || 0)) : maxUses;
    if (usageMode === 'charges' && curUses <= 0) {
      return `${inv.name} sin cargas (0/${maxUses}).`;
    }

    const noteSuffix = inv.message ? ` — ${inv.message}` : '';

    if (Array.isArray(inv.steps) && inv.steps.length > 0) {
      this.startItemSequence(tokenId, inv, {
        deferConsume: usageMode !== 'permanent',
        invUid: inv.uid,
        lightMeters: Boolean(inv.lightMeters)
      });
      return '';
    }
    if (inv.message && usageMode === 'permanent' && !inv.formula && !(inv.die > 0)) {
      this.startItemSequence(tokenId, inv);
      return '';
    }

    if (inv.formula) {
      const roll = this.rollFormula(inv.formula, tok, `${tok.name} · ${inv.name}`, inv.message);
      if (usageMode !== 'permanent') {
        if (inv.kind === 'consumable' || inv.heal > 0) {
          const healAmt = inv.heal > 0 ? inv.heal : Math.max(0, roll ? roll.total : 0);
          if (healAmt > 0) {
            const prevHp = tok.hp;
            tok.hp = Math.min(tok.maxHp, tok.hp + healAmt);
            this._consumeInventoryItemUse(tok, inv);
            this.notify({ redrawFog: Boolean(inv.lightMeters) });
            return `${tok.name} usa ${inv.name} (+${tok.hp - prevHp} HP).`;
          }
        }
        this._consumeInventoryItemUse(tok, inv);
        this.notify({ redrawFog: Boolean(inv.lightMeters) });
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
      if (usageMode !== 'permanent') {
        this._consumeInventoryItemUse(tok, inv);
        this.notify({ redrawFog: Boolean(inv.lightMeters) });
      }
      return '';
    }

    if (inv.message) {
      this.recordEvent('USAR_OBJETO', `${tok.name} · ${inv.name}: ${inv.message}`);
      if (usageMode !== 'permanent') {
        this._consumeInventoryItemUse(tok, inv);
      }
      this.notify({ redrawFog: Boolean(inv.lightMeters) });
      return `${tok.name} usa ${inv.name}: ${inv.message}`;
    }

    if (usageMode !== 'permanent') {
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
    this.applyTokenPassiveBonus(tok, target, -1);
    tok.inventory = tok.inventory.filter((i) => i.uid !== invUid);
    this.recordEvent('RETIRAR_OBJETO', `${target.name} de ${tok.name}`);
    this.notify({ redrawFog: true });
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
    res.cur = Math.max(0, Math.min(maxLim, (Number(res.cur) || 0) + d));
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
        cur: effMax > 0 ? effMax : 0,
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
