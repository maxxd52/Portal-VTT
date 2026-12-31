import { Dice3DEngine } from './dice3dEngine.js?v=20261227a1';
import { DEFAULT_DICE_STYLE } from '../core/model.js?v=20261227a1';
import { Selector } from '../core/selector.js?v=20261227a1';
import { DICE_TERM_RE, evaluateDiceTerm, parseDiceTerm } from '../utils/diceTermModel.js?v=20261227a1';
import { resolveRollTableOutcome } from '../utils/rollTableModel.js?v=20261227a1';

/**
 * Deck management, arithmetic & formula evaluation, and roll summary methods mixed into DiceServiceMethods.
 */
export const DiceFormulaServiceMethods = {
  formatHandFormula(hand) {
    const counts = new Map();
    for (const s of hand) counts.set(s, (counts.get(s) || 0) + 1);
    return Array.from(counts.entries())
      .map(([sides, qty]) => {
        if (sides === 'fudge') return `${qty}dF`;
        if (sides === 'card') return `${qty} Carta${qty === 1 ? '' : 's'}`;
        if (Number(sides) === 2) return `${qty} Moneda${qty === 1 ? '' : 's'} (d2)`;
        return `${qty}d${sides}`;
      })
      .join(' + ');
  },

  createShuffledDeck() {
    const suits = [
      { suit: '♠', red: false },
      { suit: '♥', red: true },
      { suit: '♦', red: true },
      { suit: '♣', red: false }
    ];
    const values = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const cards = [];
    for (const s of suits) {
      values.forEach((val, idx) => {
        cards.push({ val, suit: s.suit, red: s.red, rank: idx + 1, label: `${val}${s.suit}`, isJoker: false });
      });
    }
    cards.push({ val: 'Joker', suit: '★', red: true, rank: 14, label: 'Joker ★', isJoker: true });
    cards.push({ val: 'Joker', suit: '☆', red: false, rank: 14, label: 'Joker ☆', isJoker: true });
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  },

  ensureDeckState() {
    if (!this.state.deck || !Array.isArray(this.state.deck.cards)) {
      this.state.deck = { cards: this.createShuffledDeck(), total: 54 };
    }
    return this.state.deck;
  },

  drawCardFromDeck() {
    const deck = this.ensureDeckState();
    let autoShuffled = false;
    if (deck.cards.length === 0) {
      deck.cards = this.createShuffledDeck();
      autoShuffled = true;
    }
    const card = deck.cards.pop();
    return { card, remaining: deck.cards.length, autoShuffled };
  },

  shuffleDeck() {
    this.state.deck = { cards: this.createShuffledDeck(), total: 54 };
    if (this.state.dice?.lastRoll?.isDeckRoll) {
      this.state.dice.lastRoll = { ...this.state.dice.lastRoll, deckRemaining: 54, deckAutoShuffled: true };
    }
    this.recordEvent('BARAJA_MEZCLADA', '🔀 Baraja mezclada (54/54)', { broadcast: true });
    this.notify();
    return this.state.deck;
  },

  computeRollSummary(diceList, mod = 0, resultMode = 'sum', successThreshold = 6, opts = {}) {
    const list = Array.isArray(diceList) && diceList.length > 0 ? diceList : [];
    const outcome = opts.outcome || Selector.getSystemOutcomeConfig(this.state);
    if (list.length === 0) {
      return { headline: '0', detail: '', total: 0, isCrit: false, isFumble: false, outcomeTag: '', outcomeTone: '' };
    }
    const keptList = list.filter((d) => !d.dropped);
    const activeList = keptList.length > 0 ? keptList : list;
    const single = activeList.length === 1 ? activeList[0] : null;
    const diceRolesList = Array.isArray(opts.diceRoles) ? opts.diceRoles : Selector.getSystemDiceRoles(this.state);
    const roleMap = new Map(diceRolesList.map((r) => [r.key, r]));
    const applyRoleInsights = (res) => {
      if (!res || typeof res !== 'object') return res;
      if (outcome.compareDiceRoles) {
        const orderedRoles = [];
        for (const d of activeList) {
          if (d.roleKey && !orderedRoles.includes(d.roleKey)) orderedRoles.push(d.roleKey);
        }
        if (orderedRoles.length >= 2) {
          const [rA, rB] = orderedRoles;
          const valA = activeList.filter((d) => d.roleKey === rA).reduce((acc, d) => acc + d.chosen, 0);
          const valB = activeList.filter((d) => d.roleKey === rB).reduce((acc, d) => acc + d.chosen, 0);
          const labelA = roleMap.get(rA)?.label || rA;
          const labelB = roleMap.get(rB)?.label || rB;
          if (valA === valB) {
            res.isCrit = true;
            res.outcomeTag = outcome.labels.crit;
            res.outcomeTone = 'success';
            res.detail = `${res.detail} · Empate ${labelA}/${labelB}`;
          } else if (valA > valB) {
            res.outcomeTag = `Con ${labelA}`;
            res.outcomeTone = 'success';
            res.detail = `${res.detail} · ${labelA} ${valA} vs ${labelB} ${valB}`;
          } else {
            res.outcomeTag = `Con ${labelB}`;
            res.outcomeTone = 'partial';
            res.detail = `${res.detail} · ${labelA} ${valA} vs ${labelB} ${valB}`;
          }
        }
      }
      for (const role of roleMap.values()) {
        if (!role.alertOn) continue;
        const hits = activeList.filter((d) => d.roleKey === role.key && d.chosen === role.alertOn).length;
        if (hits > 0) {
          res.detail = `${res.detail} · ⚠️ ${role.label}${hits > 1 ? ` ×${hits}` : ''}`;
          if (!res.outcomeTag) {
            res.outcomeTag = `¡${role.label}!`;
            res.outcomeTone = 'fail';
          }
        }
      }
      return res;
    };
    const classifyRollUnder = (total, tgt) => {
      if (outcome.rollUnderFractions) {
        const extreme = Math.floor(tgt / 5);
        const hard = Math.floor(tgt / 2);
        if (extreme >= 1 && total <= extreme) return { tag: 'Extremo', tone: 'success' };
        if (hard >= 1 && total <= hard) return { tag: 'Difícil', tone: 'success' };
      }
      const ok = total <= tgt;
      return { tag: ok ? outcome.labels.success : outcome.labels.fail, tone: ok ? 'success' : 'fail' };
    };
    const applyOutcome = (base, refDie = null) => {
      const rule = outcome.outcomeRule;
      const hasTarget = Number.isFinite(Number(opts.target));
      const tgt = hasTarget ? Number(opts.target) : null;
      const critThr = Number(opts.critThreshold) > 0 ? Math.round(Number(opts.critThreshold)) : 0;
      const fumbleThr = Number(opts.fumbleThreshold) > 0 ? Math.round(Number(opts.fumbleThreshold)) : 0;
      let isCrit = false;
      let isFumble = false;
      let outcomeTag = '';
      let outcomeTone = '';
      let detail = base.detail;

      if (rule === 'high') {
        if (outcome.showCrits) {
          isCrit = Boolean(base.rawCrit !== undefined ? base.rawCrit : (refDie && refDie.chosen >= (critThr || refDie.sides)));
          isFumble = !isCrit && Boolean(base.rawFumble !== undefined ? base.rawFumble : (refDie && refDie.chosen <= (fumbleThr || 1)));
        }
        if (hasTarget && outcome.critMargin > 0) {
          if (base.total >= tgt + outcome.critMargin) {
            isCrit = true;
            isFumble = false;
            outcomeTag = outcome.labels.crit;
            outcomeTone = 'success';
          } else if (base.total <= tgt - outcome.critMargin) {
            isFumble = true;
            isCrit = false;
            outcomeTag = outcome.labels.fumble;
            outcomeTone = 'fail';
          } else {
            const ok = base.total >= tgt;
            outcomeTag = ok ? outcome.labels.success : outcome.labels.fail;
            outcomeTone = ok ? 'success' : 'fail';
          }
          detail = `${detail} · vs ${tgt}`;
        }
      } else if (rule === 'low') {
        if (outcome.showCrits && refDie) {
          isCrit = refDie.chosen <= (critThr || 1);
          isFumble = !isCrit && refDie.chosen >= (fumbleThr || refDie.sides);
        }
        if (hasTarget) {
          const classified = classifyRollUnder(base.total, tgt);
          outcomeTag = classified.tag;
          outcomeTone = classified.tone;
          detail = `${detail} · ${base.total <= tgt ? '≤' : '>'} ${tgt}`;
        }
      } else if (rule === 'tiered') {
        const hitHigh = base.total >= outcome.tieredHigh;
        const hitMid = !hitHigh && base.total >= outcome.tieredMid;
        outcomeTag = hitHigh ? outcome.labels.success : hitMid ? outcome.labels.partial : outcome.labels.fail;
        outcomeTone = hitHigh ? 'success' : hitMid ? 'partial' : 'fail';
        if (outcome.showCrits && refDie) {
          isCrit = refDie.chosen >= (critThr || refDie.sides);
          isFumble = !isCrit && refDie.chosen <= (fumbleThr || 1);
        }
      }

      return applyRoleInsights({
        headline: base.headline,
        detail,
        total: base.total,
        isCrit,
        isFumble,
        outcomeTag,
        outcomeTone,
        critLabel: outcome.labels.crit,
        fumbleLabel: outcome.labels.fumble
      });
    };

    if (resultMode === 'success') {
      const thr = Math.max(1, Number(successThreshold) || 6);
      const isLowPool = outcome.outcomeRule === 'low';
      const hitDice = activeList.filter((d) => (isLowPool ? d.chosen <= thr : d.chosen >= thr));
      const baseHits = hitDice.length;
      const extraDoubles = outcome.doubleSuccessOnMax
        ? hitDice.filter((d) => d.chosen === (isLowPool ? 1 : d.sides)).length
        : 0;
      const botches = outcome.botchOnOne
        ? activeList.filter((d) => d.chosen === (isLowPool ? d.sides : 1)).length
        : 0;
      const netHits = Math.max(0, baseHits + extraDoubles - botches);
      const total = Math.max(0, netHits + mod);
      const modTxt = mod !== 0 ? (mod > 0 ? ` + ${mod}` : ` − ${Math.abs(mod)}`) : '';
      const extraNote = `${extraDoubles > 0 ? ` · +${extraDoubles} doble` : ''}${botches > 0 ? ` · −${botches} pifia` : ''}`;
      const unitLbl = outcome.labels.success.toLowerCase();
      return applyRoleInsights({
        headline: String(total),
        detail: `${baseHits} ${unitLbl} (${isLowPool ? '≤' : '≥'} ${thr})${modTxt}${extraNote}`,
        total,
        isCrit: outcome.showCrits && baseHits > 0 && baseHits === activeList.length && botches === 0,
        isFumble: outcome.showCrits && netHits === 0 && (botches > 0 || activeList.some((d) => d.chosen === (isLowPool ? d.sides : 1))),
        outcomeTag: '',
        outcomeTone: '',
        critLabel: outcome.labels.crit,
        fumbleLabel: outcome.labels.fumble
      });
    }

    if (resultMode === 'rollUnder') {
      const sum = activeList.reduce((acc, r) => acc + r.chosen, 0);
      const total = sum + mod;
      const hasTarget = opts.target !== undefined && opts.target !== null && Number.isFinite(Number(opts.target));
      const tgt = hasTarget ? Number(opts.target) : Math.max(1, Number(successThreshold) || 10);
      const ok = total <= tgt;
      const classified = classifyRollUnder(total, tgt);
      const baseDetail = single ? `Natural: ${single.chosen}` : `${activeList.map((d) => d.chosen).join(' + ')}`;
      const modTxt = mod !== 0 ? (mod > 0 ? ` + ${mod}` : ` − ${Math.abs(mod)}`) : '';
      const critThr = Number(opts.critThreshold) > 0 ? Math.round(Number(opts.critThreshold)) : 0;
      const fumbleThr = Number(opts.fumbleThreshold) > 0 ? Math.round(Number(opts.fumbleThreshold)) : 0;
      const isCrit = Boolean(outcome.showCrits && single && single.chosen <= (critThr || 1));
      const isFumble = Boolean(!isCrit && outcome.showCrits && single && single.chosen >= (fumbleThr || single.sides));
      return applyRoleInsights({
        headline: String(total),
        detail: `${baseDetail}${modTxt} · ${ok ? '≤' : '>'} ${tgt}`,
        total,
        isCrit,
        isFumble,
        outcomeTag: classified.tag,
        outcomeTone: classified.tone,
        critLabel: outcome.labels.crit,
        fumbleLabel: outcome.labels.fumble
      });
    }

    if (resultMode === 'each') {
      const perDie = activeList.map((d) => d.chosen + mod);
      const headline = perDie.join(' · ');
      const detail = mod !== 0
        ? `Base: ${activeList.map((d) => d.chosen).join(', ')}`
        : single
          ? `Natural: ${single.chosen}`
          : `${activeList.length} dados individuales`;
      return applyOutcome({ headline, detail, total: perDie[0] }, single);
    }

    if (resultMode === 'max') {
      const best = activeList.reduce((a, b) => (b.chosen >= a.chosen ? b : a), activeList[0]);
      const total = best.chosen + mod;
      const detail = activeList.length > 1
        ? `Mayor de ${activeList.map((d) => d.chosen).join(', ')} → ${best.chosen}`
        : `Natural: ${best.chosen}`;
      return applyOutcome({ headline: String(total), detail, total }, best);
    }

    if (resultMode === 'min') {
      const worst = activeList.reduce((a, b) => (b.chosen <= a.chosen ? b : a), activeList[0]);
      const total = worst.chosen + mod;
      const detail = activeList.length > 1
        ? `Menor de ${activeList.map((d) => d.chosen).join(', ')} → ${worst.chosen}`
        : `Natural: ${worst.chosen}`;
      return applyOutcome({ headline: String(total), detail, total }, worst);
    }

    // 'sum' (default)
    const sum = activeList.reduce((acc, r) => acc + r.chosen, 0);
    const total = sum + mod;
    const allFudge = activeList.every((d) => d.kind === 'fudge');
    if (allFudge) {
      const faces = activeList.map((d) => (d.chosen === 1 ? '+' : d.chosen === -1 ? '−' : '◯')).join(' ');
      return {
        headline: total > 0 ? `+${total}` : String(total),
        detail: `${activeList.length}dF [${faces}]`,
        total,
        isCrit: false,
        isFumble: false
      };
    }
    const allCoins = activeList.every((d) => d.kind === 'coin' || d.sides === 2);
    if (allCoins) {
      const isHeadsVal = (v) => Number(v) === 2;
      const coinLbl = (v) => (isHeadsVal(v) ? '★ Cara (2)' : '✕ Cruz (1)');
      const headsCount = activeList.filter((d) => isHeadsVal(d.chosen)).length;
      const tailsCount = activeList.length - headsCount;
      return {
        headline: single
          ? `${isHeadsVal(single.chosen) ? '★ Cara' : '✕ Cruz'} · ${total}`
          : `${headsCount}★ · ${tailsCount}✕${mod !== 0 ? ` · ${total}` : ''}`,
        detail: activeList.length > 1 ? activeList.map((d) => coinLbl(d.chosen)).join(' + ') : coinLbl(activeList[0].chosen),
        total,
        isCrit: false,
        isFumble: false
      };
    }
    const allCards = activeList.every((d) => d.kind === 'card' && d.card);
    if (allCards) {
      const bestCardScore = activeList.reduce((best, d) => Math.max(best, Number(d.chosen) || 0), 0);
      return {
        headline: activeList.map((d) => d.card.label).join(' · '),
        detail: activeList.length > 1 ? `Cartas: ${activeList.map((d) => d.card.label).join(', ')}` : `Carta: ${activeList[0].card.label}`,
        total: bestCardScore,
        isCrit: activeList.some((d) => d.card.isJoker),
        isFumble: false
      };
    }
    const sumDetail = activeList.length > 1
      ? `Dados: ${activeList.map((d) => d.chosen).join(' + ')}`
      : `Natural: ${activeList[0].chosen}`;
    return applyOutcome({ headline: String(total), detail: sumDetail, total }, single);
  },

  evaluateArithmetic(expr) {
    const tokens = expr.match(/\d+(?:\.\d+)?|[+\-*/()]/g);
    if (!tokens) return 0;
    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];
    const parseFactor = () => {
      if (peek() === '+' || peek() === '-') {
        const sign = consume() === '-' ? -1 : 1;
        return sign * parseFactor();
      }
      if (peek() === '(') {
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
    return Math.round(parseExpr());
  },

  consumeHandExtraDice(startPhysicalCount = 0, style = DEFAULT_DICE_STYLE) {
    const trayHand = Array.isArray(this.state.dice?.hand) ? [...this.state.dice.hand] : [];
    const results = [];
    const usedSides = [];
    let sum = 0;
    let physical = startPhysicalCount;
    for (const rawSides of trayHand) {
      const cost = Number(rawSides) === 100 ? 2 : 1;
      if (physical + cost > 20) break;
      const rolled = this.rollSingleHandDie(rawSides, style);
      sum += rolled.chosen;
      physical += cost;
      usedSides.push(rawSides);
      results.push(rolled);
    }
    if (usedSides.length > 0 && Array.isArray(this.state.dice?.hand)) {
      this.state.dice.hand = [];
    }
    return { results, usedSides, sum };
  },

  resolveFormulaExpression(formulaStr, tok = null) {
    const stats = tok?.stats || {};
    const vars = {
      fue: Number(stats.str) || 0,
      str: Number(stats.str) || 0,
      des: Number(stats.dex) || 0,
      dex: Number(stats.dex) || 0,
      con: Number(stats.con) || 0,
      int: Number(stats.int) || 0,
      sab: Number(stats.wis) || 0,
      wis: Number(stats.wis) || 0,
      car: Number(stats.cha) || 0,
      cha: Number(stats.cha) || 0,
      pb: this.getProficiencyBonus(tok),
      bc: this.getProficiencyBonus(tok),
      nivel: Math.max(1, Number(tok?.level) || 1),
      level: Math.max(1, Number(tok?.level) || 1),
      hp: Number(tok?.hp) || 0,
      ac: Number(tok?.ac) || 0,
      ca: Number(tok?.ac) || 0
    };
    const allBlocks = Selector.getSystemSheetBlocks(this.state, tok);
    const numBlocks = allBlocks.filter((b) => b.kind === 'number');
    const dieVars = {};
    const defs = Selector.getSheetStatsDef(this.state, tok);
    defs.forEach((def) => {
      const blk = numBlocks.find((b) => b.key === def.key);
      if (blk && blk.valueMode === 'die') {
        const sides = Selector.resolveTokenBlockValue(this.state, tok, blk);
        const dieExpr = `1d${sides}`;
        if (def.key) dieVars[def.key] = dieExpr;
        if (def.alias) dieVars[def.alias] = dieExpr;
        const normLabel = Selector.normalizeStatKey(def.label);
        if (normLabel) dieVars[normLabel] = dieExpr;
        return;
      }
      const baseVal = blk && (blk.valueMode === 'calc' || blk.valueMode === 'score')
        ? Selector.resolveTokenBlockValue(this.state, tok, blk)
        : (Number(stats[def.key]) || 0);
      const checkBonus = blk ? Selector.resolveTokenBlockCheckBonus(this.state, tok, blk) : 0;
      const val = baseVal + checkBonus;
      if (def.key) vars[def.key] = val;
      if (def.alias) vars[def.alias] = val;
      const normLabel = Selector.normalizeStatKey(def.label);
      if (normLabel) vars[normLabel] = val;
    });
    if (Array.isArray(tok?.resources)) {
      const resBlocks = allBlocks.filter((b) => b.kind === 'resource' && b.key && b.key !== 'hp');
      tok.resources.forEach((res) => {
        const val = Number(res.cur) || 0;
        const key = Selector.normalizeStatKey(res.name);
        if (key) vars[key] = val;
        const matchBlk = resBlocks.find((b) => b.id === res.id || b.key === key);
        if (matchBlk?.key) vars[matchBlk.key] = val;
      });
    }
    const textVars = {};
    const texts = tok?.texts || {};
    const normalizeTextVar = (raw) =>
      String(raw || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[(),:]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    allBlocks
      .filter((b) => b.kind === 'text' && b.key)
      .forEach((b) => {
        const k = String(b.key).toLowerCase();
        const normVal = normalizeTextVar(texts[b.key]);
        if (normVal) textVars[k] = normVal;
      });
    Object.keys(texts).forEach((rawKey) => {
      const k = String(rawKey).toLowerCase();
      if (textVars[k] !== undefined) return;
      const normVal = normalizeTextVar(texts[rawKey]);
      if (normVal) textVars[k] = normVal;
    });
    const tableVars = Selector.getTableCounterVars(this.state);
    Object.keys(tableVars).forEach((k) => {
      if (vars[k] === undefined) vars[k] = tableVars[k];
    });
    return Selector.resolveMedianFunctions(
      Selector.resolveStepFunctions(
        String(formulaStr || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/@([a-z0-9_]+)/gi, (_, k) => dieVars[k] ?? (vars[k] !== undefined ? String(vars[k]) : (textVars[k] || '0')))
      )
    ).replace(/\(([\d+\-*/.\s]+)\)\s*(d\d+(?:![0-9]*|kh\d*|kl\d*)*(?:\[[a-z0-9_áéíóúñ-]+\])?|df|moneda|carta|baraja|card)(?![a-z0-9_])/gi, (_, expr, die) => {
      const n = Math.max(0, Math.floor(this.evaluateArithmetic(expr)));
      return `${n}${die}`;
    });
  },

  rollFormula(formulaStr, tok = null, label = '', message = '', opts = {}) {
    const resolved = this.resolveFormulaExpression(formulaStr, tok);

    const style = { ...DEFAULT_DICE_STYLE, ...this.state.dice.style };
    const trayMod = Number(this.state.dice?.modifier) || 0;
    const diceResults = [];
    let physicalDiceCount = 0;
    const suitOrder = { '♠': 0.4, '♥': 0.3, '♦': 0.2, '♣': 0.1, '★': 0.5, '☆': 0.45 };
    const withCards = resolved.replace(/(\d*)(?:carta|baraja|card)\b/gi, (_, cntRaw) => {
      const remainingSlots = Math.max(0, 20 - physicalDiceCount);
      const count = Math.min(remainingSlots, Math.max(1, Number(cntRaw) || 1));
      let bestScore = 0;
      for (let i = 0; i < count; i += 1) {
        const drawn = this.drawCardFromDeck();
        const card = drawn.card;
        const pokerRank = card.isJoker ? 15 : (card.rank === 1 ? 14 : card.rank);
        const initScore = Number((pokerRank + (suitOrder[card.suit] || 0)).toFixed(2));
        bestScore = Math.max(bestScore, initScore);
        physicalDiceCount += 1;
        diceResults.push({
          kind: 'card',
          sides: 54,
          chosen: initScore,
          card,
          deckAutoShuffled: drawn.autoShuffled,
          colorHex: style.bodyColor
        });
      }
      return `(${Math.round(bestScore)})`;
    });
    const withCoins = withCards.replace(/(\d*)moneda\b/gi, (_, cntRaw) => {
      const remainingSlots = Math.max(0, 20 - physicalDiceCount);
      const count = Math.min(remainingSlots, Math.max(1, Number(cntRaw) || 1));
      let subtotal = 0;
      for (let i = 0; i < count; i += 1) {
        const chosen = Math.floor(Math.random() * 2) + 1;
        subtotal += chosen;
        physicalDiceCount += 1;
        diceResults.push({ kind: 'coin', sides: 2, chosen, colorHex: style.bodyColor });
      }
      return `(${subtotal})`;
    });
    const withFudgeDice = withCoins.replace(/(\d*)df\b/gi, (_, cntRaw) => {
      const remainingSlots = Math.max(0, 20 - physicalDiceCount);
      const count = Math.min(remainingSlots, Math.max(1, Number(cntRaw) || 4));
      let subtotal = 0;
      for (let i = 0; i < count; i += 1) {
        const chosen = Math.floor(Math.random() * 3) - 1;
        subtotal += chosen;
        physicalDiceCount += 1;
        diceResults.push({ kind: 'fudge', sides: 3, chosen, colorHex: style.bodyColor });
      }
      return `(${subtotal})`;
    });
    const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
    const roleMap = new Map(Selector.getSystemDiceRoles(this.state).map((r) => [r.key, r]));
    const withRolledDice = withFudgeDice.replace(DICE_TERM_RE, (_, cntRaw, sidesRaw, modStr, roleRaw) => {
      const term = parseDiceTerm(cntRaw, sidesRaw, modStr, roleRaw);
      const remainingSlots = Math.max(0, 20 - physicalDiceCount);
      const evalRes = evaluateDiceTerm(term, { remainingSlots, colorHex: style.bodyColor, rng, roleMap });
      diceResults.push(...evalRes.dice);
      physicalDiceCount += evalRes.physicalUsed;
      return String(evalRes.subtotal);
    });

    const effMode = opts.resultMode && opts.resultMode !== 'inherit'
      ? opts.resultMode
      : (this.state.dice?.resultMode || 'sum');
    const effThr = Math.max(1, Number(opts.successThreshold) || Number(this.state.dice?.successThreshold) || 6);
    const ignoreTray = Boolean(opts.silent || opts.ignoreTray);
    const activeTrayMod = ignoreTray ? 0 : trayMod;

    const extra = ignoreTray ? { results: [], usedSides: [], sum: 0 } : this.consumeHandExtraDice(physicalDiceCount, style);
    diceResults.push(...extra.results);

    let total = this.evaluateArithmetic(withRolledDice) + extra.sum + activeTrayMod;
    if (diceResults.length > 0) {
      const allCards = diceResults.every((d) => d.kind === 'card');
      const isDeckRoll = diceResults.some((d) => d.kind === 'card');
      const diceSum = diceResults.reduce((acc, d) => acc + (d.dropped ? 0 : d.chosen), 0);
      const flatMod = allCards
        ? activeTrayMod
        : effMode === 'sum'
          ? total - diceSum
          : this.evaluateArithmetic(
              resolved.replace(/(\d*)(?:carta|baraja|card|moneda|df|d\d+(?:![0-9]*|kh\d*|kl\d*)*(?:\[[a-z0-9_áéíóúñ-]+\])?)(?![a-z0-9_])/gi, '0')
            ) + activeTrayMod;
      const critThr = Number(opts.critThreshold) > 0 ? Math.round(Number(opts.critThreshold)) : 0;
      const fumbleThr = Number(opts.fumbleThreshold) > 0 ? Math.round(Number(opts.fumbleThreshold)) : 0;
      const summary = this.computeRollSummary(diceResults, flatMod, effMode, effThr, {
        target: opts.target,
        critThreshold: critThr,
        fumbleThreshold: fumbleThr
      });
      total = summary.total;
      if (opts.silent) {
        return { total, headline: summary.headline, isDeckRoll, dice: diceResults };
      }
      const extraLabel = extra.usedSides.length > 0 ? ` + ${this.formatHandFormula(extra.usedSides)}` : '';
      const firstKeptDie = diceResults.find((d) => !d.dropped) || diceResults[0];
      const rawTable = String(opts.resultTable || '').trim();
      const tableOutcome = rawTable ? resolveRollTableOutcome(rawTable, { rollTotal: summary.total }) : null;
      const roll = this.recordRoll({
        sides: firstKeptDie.sides,
        chosen: firstKeptDie.chosen,
        mod: flatMod,
        total: summary.total,
        resultMode: effMode,
        successThreshold: effThr,
        target: opts.target,
        ...(critThr > 0 ? { critThreshold: critThr } : {}),
        ...(fumbleThr > 0 ? { fumbleThreshold: fumbleThr } : {}),
        ...(tableOutcome ? { tableOutcome } : {}),
        isCrit: summary.isCrit,
        isFumble: summary.isFumble,
        label: `${label || formulaStr}${extraLabel}`,
        message: String(message || '').trim(),
        dice: diceResults,
        headline: summary.headline,
        isDeckRoll,
        deckRemaining: isDeckRoll ? (this.state.deck?.cards?.length ?? 54) : undefined
      });
      const can3D = typeof Dice3DEngine.canRoll3D === 'function' && Dice3DEngine.canRoll3D();
      if (can3D) {
        this.markRollFlying(roll.rollId);
        Dice3DEngine.prepareFlight();
      }
      this.broadcastRoll(roll);
      const isPrivate = (this.state.dice?.visibility || 'public') === 'private';
      const tableEventSuffix = tableOutcome?.text ? ` — ${tableOutcome.text}` : '';
      this.recordEvent('TIRADA_FORMULA', `${label || formulaStr}: ${summary.headline || total}${tableEventSuffix}`, { broadcast: !isPrivate });
      this.notify();
      if (can3D) {
        this.playSeatDiceFlight(
          roll,
          diceResults.map((d) => ({ kind: d.kind, sides: d.sides, colorHex: d.colorHex, value: d.chosen, card: d.card })),
          { style }
        );
      }
      return { total, headline: summary.headline, isDeckRoll, dice: diceResults, ...(tableOutcome ? { tableOutcome } : {}) };
    }
    if (opts.silent) {
      return { total, headline: String(total), isDeckRoll: false, dice: [] };
    }
    const isPrivate = (this.state.dice?.visibility || 'public') === 'private';
    this.recordEvent('TIRADA_FORMULA', `${label || formulaStr}: ${total}`, { broadcast: !isPrivate });
    this.notify();
    return { total, dice: diceResults };
  },

  resolveNumericFormula(formulaStr, tok = null, { fallback = 0, min = -999, max = 999, rollDice = false, label = '', message = '' } = {}) {
    const raw = String(formulaStr || '').trim();
    if (!raw) return { value: Math.max(min, Math.min(max, Number(fallback) || 0)), formula: '', rolled: false };
    if (/^-?\d+$/.test(raw)) {
      return { value: Math.max(min, Math.min(max, Number(raw))), formula: '', rolled: false };
    }
    const hasDice = /\b\d*(?:d\d+(?:![0-9]*|kh\d*|kl\d*)*|df|moneda|carta|baraja|card)(?![a-z0-9_])/i.test(raw);
    const res = this.rollFormula(raw, tok, label, message, {
      resultMode: 'sum',
      ignoreTray: true,
      silent: !(rollDice && hasDice)
    });
    const num = Math.max(min, Math.min(max, Math.round(Number(res?.total) || 0)));
    return { value: num, formula: raw, rolled: Boolean(rollDice && hasDice) };
  }
};
