/* ==========================================================================
   FORMULA SELECTOR: PURE DICE FORMULAS, ARITHMETIC, RESOURCES & ROLL EVAL
   ========================================================================== */

import { getTokenPassiveBonusBreakdown } from './sheetSchemaSelector.js?v=20261227a1';
import { getEnabledResultModeOptions, resolveSystemCapabilities } from './systemCapabilitiesModel.js?v=20261227a1';

export const FormulaSelectorMethods = {
  appendDiceToFormula(formula, sides, op = '+') {
    const cur = String(formula || '').trim();
    const sign = op === '-' ? '-' : '+';
    const raw = String(sides || '').toLowerCase();
    const unit = raw === 'f' || raw === 'fudge' ? 'dF' : raw === 'card' || raw === 'carta' ? 'carta' : `d${Math.max(2, Math.trunc(Number(sides) || 20))}`;
    if (!cur) return sign === '-' ? `-1${unit}` : `1${unit}`;
    const tailRe = new RegExp(`([+-]?)(\\d*)${unit}$`, 'i');
    const match = cur.match(tailRe);
    if (match) {
      const termSign = match[1] || '+';
      if (termSign === sign) {
        const nextCount = Math.max(1, Number(match[2]) || 1) + 1;
        return cur.slice(0, match.index) + `${match[1]}${nextCount}${unit}`;
      }
    }
    return `${cur}${sign}1${unit}`;
  },

  decrementDiceInFormula(formula, sides) {
    const cur = String(formula || '').trim();
    if (!cur) return '';
    const raw = String(sides || '').toLowerCase();
    const unit = raw === 'f' || raw === 'fudge' ? 'dF' : raw === 'card' || raw === 'carta' ? 'carta' : `d${Math.max(2, Math.trunc(Number(sides) || 20))}`;
    const re = new RegExp(`(^|[+-])(\\d*)${unit}(?=$|[+-])`, 'ig');
    let last = null;
    for (const m of cur.matchAll(re)) last = m;
    if (!last) return cur;
    const prefix = last[1];
    const count = Math.max(1, Number(last[2]) || 1);
    const start = last.index;
    const end = start + last[0].length;
    if (count > 1) {
      return cur.slice(0, start) + `${prefix}${count - 1}${unit}` + cur.slice(end);
    }
    return (cur.slice(0, start) + cur.slice(end)).replace(/^\+/, '');
  },

  appendStatToFormula(formula, statKey, op = '+') {
    const cur = String(formula || '').trim();
    const sign = op === '-' ? '-' : '+';
    const key = String(statKey || '').trim();
    if (!key) return cur;
    if (!cur) return sign === '-' ? `-@${key}` : `@${key}`;
    return `${cur}${sign}@${key}`;
  },

  appendStepToFormula(formula, statKey = 'Nivel', op = '+') {
    const cur = String(formula || '').trim();
    const sign = op === '-' ? '-' : '+';
    const key = String(statKey || 'Nivel').trim() || 'Nivel';
    const expr = `step(@${key}, 1:1, 3:2, 7:4, 9:8)d6`;
    if (!cur) return sign === '-' ? `-${expr}` : expr;
    return `${cur}${sign}${expr}`;
  },

  appendTokenToFormula(formula, token) {
    const cur = String(formula || '').trim();
    const tok = String(token || '').trim();
    if (!tok) return cur;
    if (/^\[[a-z0-9_-]+\]$/i.test(tok)) {
      const diceRe = /(\d*)(d\d+)((?:![0-9]*|kh\d*|kl\d*)*)(?:\[([a-z0-9_áéíóúñ-]+)\])?(?![a-z0-9_])/gi;
      let lastMatch = null;
      let m;
      while ((m = diceRe.exec(cur)) !== null) lastMatch = m;
      if (lastMatch) {
        const replacement = `${lastMatch[1]}${lastMatch[2]}${lastMatch[3] || ''}${tok}`;
        return `${cur.slice(0, lastMatch.index)}${replacement}${cur.slice(lastMatch.index + lastMatch[0].length)}`;
      }
    }
    if (/^(?:kh\d*|kl\d*|!\d*)$/i.test(tok)) {
      const diceRe = /(\d*)(d\d+)((?:!\d*|kh\d*|kl\d*)*)(?![a-z0-9_])/gi;
      let lastMatch = null;
      let m;
      while ((m = diceRe.exec(cur)) !== null) lastMatch = m;
      if (lastMatch) {
        const isKeep = /^k[hl]\d*$/i.test(tok);
        const prevCh = lastMatch.index > 0 ? cur[lastMatch.index - 1] : '';
        let cnt = lastMatch[1];
        let mods = lastMatch[3] || '';
        if (isKeep) {
          if (prevCh !== ')' && (Number(cnt) || 1) < 2) cnt = '2';
          mods = mods.replace(/k[hl]\d*/gi, '');
        } else {
          mods = mods.replace(/!\d*/g, '');
        }
        const replacement = `${cnt}${lastMatch[2]}${mods}${tok}`;
        return `${cur.slice(0, lastMatch.index)}${replacement}${cur.slice(lastMatch.index + lastMatch[0].length)}`;
      }
    }
    if ((tok === '*' || tok === '/') && (!cur || /[+\-*/(]$/.test(cur))) return cur;
    return `${cur}${tok}`;
  },

  getSystemTrayTools(state) {
    const ALL_DICE = ['4', '6', '8', '10', '12', '20', '30', '100'];
    const cfg = state?.systemConfig;
    const saved = cfg?.trayTools;
    if (saved && typeof saved === 'object') {
      const diceSet = new Set(Array.isArray(saved.dice) ? saved.dice.map(String) : []);
      return {
        dice: ALL_DICE.filter((d) => diceSet.has(d)),
        coin: Boolean(saved.coin),
        fudge: Boolean(saved.fudge),
        deck: Boolean(saved.deck)
      };
    }
    return { dice: [...ALL_DICE], coin: false, fudge: false, deck: false };
  },

  getSystemResultModes(state) {
    const ALL_MODES = ['sum', 'each', 'max', 'min', 'success'];
    const cfg = state?.systemConfig;
    if (Array.isArray(cfg?.resultModes) && cfg.resultModes.length > 0) {
      const set = new Set(cfg.resultModes.map(String));
      const list = ALL_MODES.filter((m) => set.has(m));
      if (list.length > 0) return list;
    }
    return [...ALL_MODES];
  },

  getSystemCapabilities(state) {
    return resolveSystemCapabilities(state);
  },

  getEnabledResultModeOptions(state, opts = {}) {
    return getEnabledResultModeOptions(state, opts);
  },

  getSystemDiceRoles(state) {
    const raw = state?.systemConfig?.diceRoles;
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const r of raw) {
      if (!r || typeof r !== 'object') continue;
      const label = String(r.label || r.key || '').trim().slice(0, 20);
      const key = String(r.key || label)
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9_-]/g, '');
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const rawCol = String(r.color || '').trim();
      const color = /^#[0-9a-f]{6}$/i.test(rawCol) ? rawCol : '#a855f7';
      const alertOn = Math.max(0, Math.min(100, Math.trunc(Number(r.alertOn) || 0)));
      out.push({ key, label: label || key, color, alertOn });
      if (out.length >= 2) break;
    }
    return out;
  },

  getSystemOutcomeConfig(state) {
    const cfg = state?.systemConfig || {};
    const validRules = ['none', 'high', 'low', 'tiered'];
    const outcomeRule = validRules.includes(cfg.outcomeRule) ? cfg.outcomeRule : 'high';
    const showCrits = cfg.showCrits !== undefined
      ? Boolean(cfg.showCrits)
      : (outcomeRule === 'high' || outcomeRule === 'low');
    const tieredHigh = Number.isFinite(Number(cfg.tieredHigh)) ? Number(cfg.tieredHigh) : 10;
    const tieredMid = Number.isFinite(Number(cfg.tieredMid)) ? Number(cfg.tieredMid) : 7;
    const rawLabels = cfg.outcomeLabels || {};
    return {
      outcomeRule,
      showCrits,
      tieredHigh,
      tieredMid: Math.min(tieredHigh, tieredMid),
      critMargin: Math.max(0, Math.min(50, Math.trunc(Number(cfg.critMargin) || 0))),
      rollUnderFractions: Boolean(cfg.rollUnderFractions),
      doubleSuccessOnMax: Boolean(cfg.doubleSuccessOnMax),
      botchOnOne: Boolean(cfg.botchOnOne),
      compareDiceRoles: Boolean(cfg.compareDiceRoles),
      labels: {
        crit: String(rawLabels.crit ?? '').trim() || 'Crítico',
        fumble: String(rawLabels.fumble ?? '').trim() || 'Pifia',
        success: String(rawLabels.success ?? '').trim() || (outcomeRule === 'tiered' ? 'Éxito total' : 'Éxito'),
        partial: String(rawLabels.partial ?? '').trim() || 'Éxito parcial',
        fail: String(rawLabels.fail ?? '').trim() || 'Fallo'
      }
    };
  },

  /**
   * Resolves threshold progression calls `step(valExpr, t1:v1, t2:v2, ...)` (alias `escala(...)`).
   * Picks the highest threshold `<= valExpr` (returns '0' if below all thresholds).
   */
  resolveStepFunctions(expr) {
    const src = String(expr || '');
    if (!/(?:step|escala)\s*\(/i.test(src)) return src;
    let out = '';
    let i = 0;
    while (i < src.length) {
      const rest = src.slice(i);
      const match = rest.match(/^(?:step|escala)\s*\(/i);
      if (!match || (i > 0 && /[a-z0-9_@]/i.test(src[i - 1]))) {
        out += src[i];
        i += 1;
        continue;
      }
      const openIdx = i + match[0].length - 1;
      let depth = 1;
      let j = openIdx + 1;
      while (j < src.length && depth > 0) {
        if (src[j] === '(') depth += 1;
        else if (src[j] === ')') depth -= 1;
        j += 1;
      }
      if (depth !== 0) {
        out += src[i];
        i += 1;
        continue;
      }
      const inner = src.slice(openIdx + 1, j - 1);
      const args = [];
      let argStart = 0;
      let argDepth = 0;
      for (let k = 0; k < inner.length; k += 1) {
        const ch = inner[k];
        if (ch === '(') argDepth += 1;
        else if (ch === ')' && argDepth > 0) argDepth -= 1;
        else if (ch === ',' && argDepth === 0) {
          args.push(inner.slice(argStart, k).trim());
          argStart = k + 1;
        }
      }
      args.push(inner.slice(argStart).trim());

      const normText = (s) => String(s || '')
        .trim()
        .replace(/^["'(]+|["')]+$/g, '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      const steps = [];
      const textMap = new Map();
      let hasTextKeys = false;
      for (let s = 1; s < args.length; s += 1) {
        const part = args[s];
        const colonIdx = part.indexOf(':');
        if (colonIdx <= 0) continue;
        const rawKey = part.slice(0, colonIdx).trim();
        const output = part.slice(colonIdx + 1).trim();
        if (!output) continue;
        const threshold = Number(rawKey);
        if (Number.isFinite(threshold)) {
          steps.push({ threshold, output });
        } else {
          const keyNorm = normText(rawKey);
          if (keyNorm) {
            textMap.set(keyNorm, output);
            if (keyNorm !== '*' && keyNorm !== 'default') hasTextKeys = true;
          }
        }
      }
      let chosen = '0';
      if (hasTextKeys) {
        const lookup = normText(args[0] || '');
        if (lookup && textMap.has(lookup)) chosen = textMap.get(lookup);
        else if (textMap.has('*')) chosen = textMap.get('*');
        else if (textMap.has('default')) chosen = textMap.get('default');
      } else {
        const val = this.evaluateArithmeticExpr(args[0] || '0');
        steps.sort((a, b) => a.threshold - b.threshold);
        for (const st of steps) {
          if (val >= st.threshold) chosen = st.output;
          else break;
        }
      }
      out += chosen;
      i = j;
    }
    return out;
  },

  resolveMedianFunctions(expr) {
    const src = String(expr || '');
    const fnRe = /^(?:mediana|median)\s*\(/i;
    let out = '';
    let i = 0;
    while (i < src.length) {
      const slice = src.slice(i);
      const match = slice.match(fnRe);
      const prevCh = i > 0 ? src[i - 1] : '';
      if (!match || /[a-z0-9_]/i.test(prevCh)) {
        out += src[i];
        i += 1;
        continue;
      }
      const openIdx = i + match[0].length - 1;
      let depth = 1;
      let j = openIdx + 1;
      while (j < src.length && depth > 0) {
        if (src[j] === '(') depth += 1;
        else if (src[j] === ')') depth -= 1;
        j += 1;
      }
      if (depth !== 0) {
        out += src[i];
        i += 1;
        continue;
      }
      const inner = src.slice(openIdx + 1, j - 1);
      const args = [];
      let argStart = 0;
      let argDepth = 0;
      for (let k = 0; k < inner.length; k += 1) {
        const ch = inner[k];
        if (ch === '(') argDepth += 1;
        else if (ch === ')' && argDepth > 0) argDepth -= 1;
        else if (ch === ',' && argDepth === 0) {
          args.push(inner.slice(argStart, k).trim());
          argStart = k + 1;
        }
      }
      args.push(inner.slice(argStart).trim());
      const nums = args.filter(Boolean).map((a) => this.evaluateArithmeticExpr(a)).sort((a, b) => a - b);
      out += String(nums.length > 0 ? nums[Math.floor(nums.length / 2)] : 0);
      i = j;
    }
    return out;
  },

  evaluateArithmeticExpr(expr) {
    const pre = this.resolveMedianFunctions(this.resolveStepFunctions(expr));
    const tokens = String(pre || '').replace(/\s+/g, '').match(/(?:floor|ceil|round)|(?:\d+(?:\.\d+)?)|[+\-*/()]/gi) || [];
    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];
    const parseFactor = () => {
      const tok = peek();
      if (tok === '+' || tok === '-') {
        const sign = consume() === '-' ? -1 : 1;
        return sign * parseFactor();
      }
      if (tok === 'floor' || tok === 'ceil' || tok === 'round') {
        const fn = consume().toLowerCase();
        if (peek() === '(') consume();
        const val = parseExpr();
        if (peek() === ')') consume();
        if (fn === 'floor') return Math.floor(val);
        if (fn === 'ceil') return Math.ceil(val);
        return Math.round(val);
      }
      if (tok === '(') {
        consume();
        const val = parseExpr();
        if (peek() === ')') consume();
        return val;
      }
      const num = Number(consume());
      return Number.isFinite(num) ? num : 0;
    };
    const parseTerm = () => {
      let left = parseFactor();
      while (peek() === '*' || peek() === '/') {
        const op = consume();
        const right = parseFactor();
        left = op === '*' ? left * right : right !== 0 ? left / right : left;
      }
      return left;
    };
    const parseExpr = () => {
      let left = parseTerm();
      while (peek() === '+' || peek() === '-') {
        const op = consume();
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };
    const res = parseExpr();
    return Number.isFinite(res) ? Math.round(res) : 0;
  },

  resolveTokenBlockRawScore(tok, rawBlk) {
    const blk = this.normalizeSheetBlock(rawBlk);
    if (!tok || !blk) return 0;
    return blk.key === 'ac'
      ? (Number.isFinite(Number(tok.ac)) ? Number(tok.ac) : 10)
      : (Number(tok.stats?.[blk.key]) || 0);
  },

  evaluateTokenFormula(state, tok, formulaStr, selfKey = '', visited = new Set(), extraVars = null) {
    if (!tok) return 0;
    const key = String(selfKey || '');
    if (key && (visited.has(key) || visited.size > 6)) return 0;
    const nextVisited = new Set(visited);
    if (key) nextVisited.add(key);

    const allBlocks = this.getSystemSheetBlocks(state, tok);
    const numBlocks = allBlocks.filter((b) => b.kind === 'number');
    const byKey = new Map();
    numBlocks.forEach((b) => {
      if (b.key) byKey.set(b.key, b);
      const norm = this.normalizeStatKey(b.label);
      if (norm && !byKey.has(norm)) byKey.set(norm, b);
    });
    const resBlocksByKey = new Map();
    allBlocks
      .filter((b) => b.kind === 'resource' && b.key && b.key !== 'hp')
      .forEach((b) => resBlocksByKey.set(b.key, b));
    const textBlocksByKey = new Map();
    allBlocks
      .filter((b) => b.kind === 'text' && b.key)
      .forEach((b) => textBlocksByKey.set(String(b.key).toLowerCase(), b));

    const stats = tok.stats || {};
    const texts = tok.texts || {};
    const tableVars = typeof this.getTableCounterVars === 'function' ? this.getTableCounterVars(state) : {};
    const expr = String(formulaStr || '0')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/@([a-z0-9_]+)/gi, (_, rawKey) => {
        const k = String(rawKey || '').toLowerCase();
        if (extraVars && Object.prototype.hasOwnProperty.call(extraVars, k)) {
          return `(${Number(extraVars[k]) || 0})`;
        }
        if (k.endsWith('_base')) {
          const baseBlk = byKey.get(k.slice(0, -5));
          if (baseBlk) return `(${this.resolveTokenBlockRawScore(tok, baseBlk)})`;
        }
        const refBlk = byKey.get(k);
        if (refBlk) return `(${this.resolveTokenBlockValue(state, tok, refBlk, nextVisited)})`;
        if (k === 'hp') return `(${Number(tok.hp) || 0})`;
        if (k === 'maxhp') return `(${Number(tok.maxHp) || 0})`;
        if (k === 'ac' || k === 'ca') return `(${Number(tok.ac) || 0})`;
        if (Array.isArray(tok.resources)) {
          const rBlk = resBlocksByKey.get(k);
          const res = rBlk
            ? tok.resources.find((r) => r.id === rBlk.id || this.normalizeStatKey(r.name) === k)
            : tok.resources.find((r) => this.normalizeStatKey(r.name) === k);
          if (res) return `(${Number(res.cur) || 0})`;
        }
        const textBlk = textBlocksByKey.get(k);
        if (textBlk || typeof texts[k] === 'string') {
          const rawText = String(texts[textBlk?.key || k] || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[(),:]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
          return rawText || '0';
        }
        if (Object.prototype.hasOwnProperty.call(stats, k)) return `(${Number(stats[k]) || 0})`;
        if (Object.prototype.hasOwnProperty.call(tableVars, k)) return `(${Number(tableVars[k]) || 0})`;
        return '(0)';
      });
    return this.evaluateArithmeticExpr(expr);
  },

  getTokenBlockCheckRank(tok, rawBlk) {
    const blk = this.normalizeSheetBlock(rawBlk);
    if (!tok || !blk || !blk.hasCheck) return 0;
    const maxRanks = Number(blk.checkRanks) === 2 ? 2 : 1;
    const raw = tok.blockChecks?.[blk.key];
    if (raw === true) return 1;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return Math.max(0, Math.min(maxRanks, Math.trunc(raw)));
    }
    return 0;
  },

  resolveTokenBlockCheckBonus(state, tok, rawBlk) {
    const blk = this.normalizeSheetBlock(rawBlk);
    const rank = this.getTokenBlockCheckRank(tok, blk);
    if (!tok || !blk || rank <= 0) return 0;
    const expr = String(blk.checkFormula || '').trim();
    const unit = expr
      ? this.evaluateTokenFormula(state, tok, expr, blk.key || blk.id || '')
      : (Number(blk.checkBonus) || 0);
    return unit * rank;
  },

  resolveTokenBlockValue(state, tok, rawBlk, visited = new Set()) {
    const blk = this.normalizeSheetBlock(rawBlk);
    if (!tok || !blk) return 0;
    if (blk.valueMode === 'die') {
      const validDice = [4, 6, 8, 10, 12, 20];
      const raw = Number(tok.stats?.[blk.key]);
      return validDice.includes(raw) ? raw : 6;
    }
    if (blk.valueMode === 'score') {
      const rawScore = this.resolveTokenBlockRawScore(tok, blk);
      const selfKey = String(blk.key || blk.id || '');
      return this.evaluateTokenFormula(
        state,
        tok,
        blk.calcFormula || 'floor((@valor-10)/2)',
        selfKey,
        visited,
        { valor: rawScore, val: rawScore, base: rawScore, self: rawScore }
      );
    }
    if (blk.valueMode !== 'calc') {
      return this.resolveTokenBlockRawScore(tok, blk);
    }
    const selfKey = String(blk.key || blk.id || '');
    return this.evaluateTokenFormula(state, tok, blk.calcFormula || '0', selfKey, visited);
  },

  resolveContainerMaxSlots(state, tok, rawBlk) {
    const blk = this.normalizeSheetBlock(rawBlk);
    if (!blk || blk.kind !== 'container') return 0;
    const expr = String(blk.maxSlotsFormula || '').trim();
    if (expr && tok) {
      return Math.max(0, Math.min(999, Math.trunc(this.evaluateTokenFormula(state, tok, expr, `slots:${blk.id || blk.key || ''}`))));
    }
    return Math.max(0, Math.min(999, Math.trunc(Number(blk.maxSlots) || 0)));
  },

  resolveResourceMax(state, tok, rawBlk, resObj = null) {
    const blk = this.normalizeSheetBlock(rawBlk);
    if (!blk) return Math.max(0, Number(resObj?.max) || 0);
    if (blk.maxMode === 'free') return 0;
    let baseMax = 1;
    if (blk.maxMode === 'calc') {
      const val = this.evaluateTokenFormula(state, tok, blk.maxFormula || '1', `res:${blk.key || blk.id || ''}`);
      baseMax = Math.max(1, Math.min(999, val));
    } else if (blk.key === 'hp') {
      let appliedMaxHp = 0;
      if (Array.isArray(tok?.inventory)) {
        for (const inv of tok.inventory) {
          if (!inv || inv.active === false || !Array.isArray(inv._appliedPassives)) continue;
          for (const ap of inv._appliedPassives) {
            if (ap && ap.target === 'maxHp') appliedMaxHp += Number(ap.value) || 0;
          }
        }
      }
      baseMax = Math.max(1, (Number(tok?.maxHp) || Number(blk.max) || 18) - appliedMaxHp);
    } else if (blk.editableMax && Number(resObj?.max) > 0) {
      baseMax = Math.max(1, Number(resObj.max));
    } else {
      baseMax = Math.max(1, Number(blk.max) || 1);
    }
    const extraVars = { base: baseMax };
    let passiveBonus = 0;
    if (blk.key === 'hp') {
      passiveBonus =
        this.getTokenPassiveBonusBreakdown(state, tok, 'hp', extraVars).total +
        this.getTokenPassiveBonusBreakdown(state, tok, 'maxHp', extraVars).total;
    } else if (blk.key) {
      passiveBonus = this.getTokenPassiveBonusBreakdown(state, tok, blk.key, extraVars).total;
    }
    return Math.max(1, Math.min(999, baseMax + passiveBonus));
  },

  evaluateRollAgainstRequest(req, resp, token = null, state = null) {
    if (!req || !resp) return { status: 'none', badge: '', detail: '' };
    const outcome = state
      ? this.getSystemOutcomeConfig(state)
      : {
          outcomeRule: 'high',
          tieredHigh: 10,
          tieredMid: 7,
          critMargin: 0,
          rollUnderFractions: false,
          doubleSuccessOnMax: false,
          botchOnOne: false,
          labels: { crit: 'Crítico', fumble: 'Pifia', success: 'Éxito', partial: 'Éxito parcial', fail: 'Fallo' }
        };
    const total = Number(resp.total) || 0;
    const mode = req.evalMode
      || (req.resultMode === 'success' || state?.systemConfig?.resultMode === 'success'
        ? 'pool'
        : outcome.outcomeRule);

    if (mode === 'none') {
      return { status: 'none', badge: '', detail: '' };
    }
    if (mode === 'opposed' || req.opposed) {
      const refVal = Number(req.casterTotal ?? req.dc) || 0;
      if (total > refVal) {
        return { status: 'pass', badge: '✓', detail: `Gana objetivo (vs ${refVal})` };
      }
      if (total === refVal) {
        return { status: 'partial', badge: '=', detail: `Empate (vs ${refVal})` };
      }
      return { status: 'fail', badge: '✗', detail: `Gana atacante (vs ${refVal})` };
    }
    if (mode === 'pool') {
      const reqHits = Number(req.requiredSuccesses) || Number(req.dc) || 0;
      if (reqHits <= 0) return { status: 'none', badge: '', detail: '' };
      const ok = total >= reqHits;
      return {
        status: ok ? 'pass' : 'fail',
        badge: ok ? '✓' : '✗',
        detail: `${total}/${reqHits}`
      };
    }
    if (mode === 'low') {
      let target = Number(req.dc) > 0 ? Number(req.dc) : 0;
      if (target <= 0 && token && req.statKey) {
        const base = Number(token.stats?.[req.statKey]) || 0;
        const scale = [1, 2, 5].includes(Number(req.lowScale)) ? Number(req.lowScale) : 1;
        const mod = Number(req.difficultyMod) || 0;
        if (base > 0) target = Math.max(1, Math.floor(base / scale) + mod);
      }
      if (target <= 0) return { status: 'none', badge: '', detail: '' };
      const ok = total <= target;
      return {
        status: ok ? 'pass' : 'fail',
        badge: ok ? '✓' : '✗',
        detail: `≤ ${target}`
      };
    }
    if (mode === 'tiered') {
      const high = Number.isFinite(Number(req.tieredHigh)) ? Number(req.tieredHigh) : outcome.tieredHigh;
      const mid = Number.isFinite(Number(req.tieredMid)) ? Number(req.tieredMid) : outcome.tieredMid;
      if (total >= high) return { status: 'pass', badge: '✓', detail: outcome.labels.success };
      if (total >= mid) return { status: 'partial', badge: '◐', detail: outcome.labels.partial };
      return { status: 'fail', badge: '✗', detail: outcome.labels.fail };
    }
    const dc = Number(req.dc) || 0;
    if (dc <= 0) return { status: 'none', badge: '', detail: '' };
    if (outcome.critMargin > 0) {
      if (total >= dc + outcome.critMargin) {
        return { status: 'pass', badge: '★', detail: `${outcome.labels.crit} (+${total - dc} vs CD ${dc})` };
      }
      if (total <= dc - outcome.critMargin) {
        return { status: 'fail', badge: '✕', detail: `${outcome.labels.fumble} (${total - dc} vs CD ${dc})` };
      }
    }
    const ok = total >= dc;
    return { status: ok ? 'pass' : 'fail', badge: ok ? '✓' : '✗', detail: `CD ${dc}` };
  },

  buildWireRollRequest(fullReq) {
    if (!fullReq || typeof fullReq !== 'object') return null;
    const wire = {
      requestId: fullReq.requestId,
      senderId: fullReq.senderId,
      label: fullReq.label,
      statKey: fullReq.statKey,
      formula: fullReq.formula,
      damageTotal: Number(fullReq.damageTotal) || 0,
      targets: Array.isArray(fullReq.targets) ? fullReq.targets.map((t) => ({ id: t.id, name: t.name })) : [],
      secretDc: Boolean(fullReq.secretDc)
    };
    if (fullReq.isInitiative) wire.isInitiative = true;
    if (fullReq.resultMode) wire.resultMode = fullReq.resultMode;
    if (Number(fullReq.successThreshold) > 0) wire.successThreshold = Number(fullReq.successThreshold);
    if (fullReq.opposed) {
      wire.opposed = true;
      wire.casterName = String(fullReq.casterName || '');
    }
    if (wire.secretDc) {
      wire.dc = 0;
      return wire;
    }
    wire.dc = Number(fullReq.dc) || 0;
    if (fullReq.opposed) {
      wire.casterTotal = Number(fullReq.casterTotal ?? fullReq.dc) || 0;
    }
    if (fullReq.evalMode) wire.evalMode = fullReq.evalMode;
    if (fullReq.lowScale) wire.lowScale = fullReq.lowScale;
    if (Number.isFinite(Number(fullReq.difficultyMod)) && Number(fullReq.difficultyMod) !== 0) {
      wire.difficultyMod = Number(fullReq.difficultyMod);
    }
    if (Number(fullReq.requiredSuccesses) > 0) wire.requiredSuccesses = Number(fullReq.requiredSuccesses);
    if (Number.isFinite(Number(fullReq.tieredHigh))) wire.tieredHigh = Number(fullReq.tieredHigh);
    if (Number.isFinite(Number(fullReq.tieredMid))) wire.tieredMid = Number(fullReq.tieredMid);
    if (Array.isArray(fullReq.requestTags) && fullReq.requestTags.length > 0) {
      wire.requestTags = [...fullReq.requestTags];
    }
    return wire;
  },

  getTokenPassiveBonusBreakdown(state, tok, targetKey, extraVars = null) {
    return getTokenPassiveBonusBreakdown(tok, targetKey, (expr) =>
      this.evaluateTokenFormula(state, tok, expr, String(targetKey || ''), new Set(), extraVars)
    );
  }
};
