/**
 * Pure helpers to parse resolved dice formulas into a physical dice hand + modifier
 * and format armed hand summaries without DOM or Service dependencies.
 */

const DICE_TOKEN_RE = /(\d*)(carta|baraja|card|moneda|df|d\d+(?:![0-9]*|kh\d*|kl\d*)*(?:\[[a-z0-9_áéíóúñ-]+\])?)(?![a-z0-9_])/gi;
const NEG_DICE_RE = /-\s*\d*(?:carta|baraja|card|moneda|df|d\d+(?:![0-9]*|kh\d*|kl\d*)*(?:\[[a-z0-9_áéíóúñ-]+\])?)(?![a-z0-9_])/i;
const PAREN_COUNT_RE = /\((\d+)\)\s*(d\d+(?:![0-9]*|kh\d*|kl\d*)*(?:\[[a-z0-9_áéíóúñ-]+\])?|df|moneda|carta|baraja|card)(?![a-z0-9_])/gi;

function evalArithmeticExpr(expr) {
  const tokens = String(expr || '').match(/\d+(?:\.\d+)?|[+\-*/()]/g);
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
    let val = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const rhs = parseFactor();
      val = op === '*' ? val * rhs : (rhs !== 0 ? val / rhs : 0);
    }
    return val;
  };

  const parseExpr = () => {
    let val = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  };

  const res = parseExpr();
  return Number.isFinite(res) ? res : 0;
}

export function parseFormulaToHand(resolvedFormula) {
  const normalized = String(resolvedFormula || '')
    .trim()
    .replace(PAREN_COUNT_RE, '$1$2');

  const hasNegativeDice = NEG_DICE_RE.test(normalized);
  const dieMarked = normalized.replace(DICE_TOKEN_RE, '__DIE__');
  const hasComplexDice =
    /[*/]\s*__DIE__|__DIE__\s*[*/]|\([^()]*__DIE__[^()]*\)\s*[*/]|[*/]\s*\([^()]*__DIE__[^()]*\)/.test(dieMarked);
  const hand = [];
  let physicalCount = 0;
  let hasDice = false;

  const stripped = normalized.replace(DICE_TOKEN_RE, (_, cntRaw, kindRaw) => {
    hasDice = true;
    const kind = String(kindRaw || '').toLowerCase();
    let dieVal;
    let cost = 1;
    let defaultCount = 1;

    if (kind === 'carta' || kind === 'baraja' || kind === 'card') {
      dieVal = 'card';
    } else if (kind === 'moneda') {
      dieVal = 2;
    } else if (kind === 'df') {
      dieVal = 'fudge';
      defaultCount = 4;
    } else {
      const sidesRaw = kind.match(/^d(\d+)/i)?.[1];
      const sides = Math.min(100, Math.max(2, Number(sidesRaw) || 20));
      dieVal = sides;
      cost = sides === 100 ? 2 : 1;
    }

    const requested = Math.max(1, Number(cntRaw) || defaultCount);
    const remainingSlots = Math.max(0, 20 - physicalCount);
    const allowed = Math.min(Math.floor(remainingSlots / cost), requested);
    for (let i = 0; i < allowed; i += 1) {
      hand.push(dieVal);
      physicalCount += cost;
    }
    return '0';
  });

  const modRaw = evalArithmeticExpr(stripped);
  const modifier = Math.trunc(modRaw) || 0;

  return {
    hand,
    modifier,
    hasDice,
    hasNegativeDice,
    hasComplexDice,
    constantTotal: modifier
  };
}

export function formatArmedHandSummary(hand, modifier = 0) {
  const list = Array.isArray(hand) ? hand : [];
  const counts = new Map();
  for (const s of list) counts.set(s, (counts.get(s) || 0) + 1);
  const dicePart = Array.from(counts.entries())
    .map(([sides, qty]) => {
      if (sides === 'fudge') return `${qty}dF`;
      if (sides === 'card') return `${qty} Carta${qty === 1 ? '' : 's'}`;
      if (Number(sides) === 2) return `${qty} Moneda${qty === 1 ? '' : 's'}`;
      return `${qty}d${sides}`;
    })
    .join(' + ');

  const mod = Math.trunc(Number(modifier) || 0);
  const modPart = mod === 0 ? '' : (mod > 0 ? `+${mod}` : `−${Math.abs(mod)}`);
  if (dicePart && modPart) return `${dicePart} ${modPart}`;
  return dicePart || modPart || '0';
}
