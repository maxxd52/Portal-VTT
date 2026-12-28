import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  location: { search: '', origin: 'http://localhost', pathname: '/' }
};

const { Service } = await import('../js/core/service.js?v=20261227a1');
const { CombatTrackerViewMethods } = await import('../js/ui/combatTrackerView.js?v=20261227a1');
const { SystemOptionsViewMethods } = await import('../js/ui/systemOptionsView.js?v=20261227a1');

function setupCombatTokens() {
  Service.resetBoard?.();
  Service.state.role = 'gm';
  Service.state.pendingRollRequests = [];
  const pc1 = { id: 'pc-1', name: 'Anya', kind: 'pc', isAlly: true, x: 1, y: 1, hp: 20, maxHp: 20, conditions: [] };
  const pc2 = { id: 'pc-2', name: 'Bram', kind: 'pc', isAlly: true, x: 2, y: 1, hp: 20, maxHp: 20, conditions: [] };
  const npc1 = { id: 'npc-1', name: 'Orco', kind: 'enemy', isAlly: false, x: 3, y: 1, hp: 15, maxHp: 15, conditions: [] };
  Service.state.tokens = [pc1, pc2, npc1];
  return { pc1, pc2, npc1 };
}

test('Cards initiative mode deals cards to all, redeals on round advance, and reshuffles after Joker', () => {
  setupCombatTokens();
  Service.state.systemConfig = { ...(Service.state.systemConfig || {}), initiativeMode: 'cards' };
  Service.state.deck = {
    cards: [
      { val: '2', suit: '♣', red: false, rank: 2, label: '2♣', isJoker: false },
      { val: '10', suit: '♥', red: true, rank: 10, label: '10♥', isJoker: false },
      { val: 'Joker', suit: '★', red: true, rank: 14, label: 'Joker ★', isJoker: true },
      { val: 'K', suit: '♠', red: false, rank: 13, label: 'K♠', isJoker: false },
      { val: '5', suit: '♦', red: true, rank: 5, label: '5♦', isJoker: false },
      { val: 'A', suit: '♠', red: false, rank: 1, label: 'A♠', isJoker: false }
    ],
    total: 54
  };

  Service.startCombat();
  assert.equal(Service.state.combat.mode, 'cards');
  assert.equal(Service.state.pendingRollRequests.length, 0);
  assert.equal(Service.state.combat.order.every((e) => !e.pending && Boolean(e.label)), true);
  // First in order should be Joker ★ (popped from end: A♠, 5♦, K♠ -> wait: A♠ rank 14.4, K♠ 13.4, 5♦ 5.2 -> next round draws Joker)
  // Step through all 3 turns to advance from Round 1 -> Round 2
  Service.nextCombatTurn();
  Service.nextCombatTurn();
  Service.nextCombatTurn();
  assert.equal(Service.state.combat.round, 2);
  assert.equal(Service.state.combat.turnIndex, 0);
  assert.equal(Service.state.combat.order.every((e) => Boolean(e.label)), true);

  // If Joker was dealt in Round 2, advancing to Round 3 reshuffles back to 54 - 3 = 51 cards
  const hadJoker = Service.state.combat.order.some((e) => String(e.label || '').includes('Joker'));
  assert.equal(hadJoker, true);
  Service.nextCombatTurn();
  Service.nextCombatTurn();
  Service.nextCombatTurn();
  assert.equal(Service.state.combat.round, 3);
  assert.equal(Service.state.deck.cards.length, 51);
});

test('Popcorn initiative mode tracks acted, passes turn freely, and advances round + ticks conditions', () => {
  const { pc1 } = setupCombatTokens();
  Service.state.systemConfig = { ...(Service.state.systemConfig || {}), initiativeMode: 'popcorn' };
  Service.setTokenConditionMeta(pc1.id, 'stunned', { rounds: 1 });

  Service.startCombat();
  assert.equal(Service.state.combat.mode, 'popcorn');
  assert.equal(Service.state.pendingRollRequests.length, 0);
  assert.equal(Service.state.combat.order.every((e) => !e.pending && e.acted === false), true);

  // Pass turn to npc-1 via setCombatTurn -> pc-1 becomes acted: true
  Service.setCombatTurn('npc-1');
  const pc1Entry = Service.state.combat.order.find((e) => e.tokenId === 'pc-1');
  const npc1Entry = Service.state.combat.order.find((e) => e.tokenId === 'npc-1');
  assert.equal(pc1Entry.acted, true);
  assert.equal(npc1Entry.acted, false);

  // Next turn -> npc-1 acted, moves to pc-2 (still Round 1)
  Service.nextCombatTurn();
  assert.equal(Service.state.combat.round, 1);
  assert.equal(npc1Entry.acted, true);

  // Next turn -> pc-2 acted -> all acted => Round 2, acted reset, stunned(1r) expires!
  Service.nextCombatTurn();
  assert.equal(Service.state.combat.round, 2);
  assert.equal(Service.state.combat.order.every((e) => e.acted === false), true);
  assert.equal(pc1.conditions.includes('stunned'), false);
});

test('CombatTrackerViewMethods and SystemOptionsViewMethods support popcorn & initiativeMode', () => {
  const rowHtml = CombatTrackerViewMethods.renderCombatOrderRowHtml.call(
    {
      ...CombatTrackerViewMethods,
      escapeHtml: (v) => String(v ?? '')
    },
    {
      entry: { id: 'pc-1', tokenId: 'pc-1', acted: true, pending: false },
      tokens: [{ id: 'pc-1', name: 'Anya', hp: 20, maxHp: 20, color: '#8b5cf6', conditions: [] }],
      label: 'Anya',
      isGroup: false,
      initBadge: '✓',
      pending: false,
      isTurn: false
    },
    { role: 'gm', combat: { active: true, mode: 'popcorn' }, systemConfig: {} }
  );
  assert.match(rowHtml, /opacity-60/);
  assert.match(rowHtml, />✓</);
  assert.doesNotMatch(rowHtml, /data-combat-init-entry/);

  // SystemOptionsViewMethods renders 3-way initiativeMode selector
  let renderedHtml = '';
  const bodyEl = {
    set innerHTML(v) { renderedHtml = v; },
    get innerHTML() { return renderedHtml; },
    querySelectorAll: () => [],
    querySelector: () => null
  };
  SystemOptionsViewMethods.renderSystemModal.call(
    {
      ...SystemOptionsViewMethods,
      sysModalSection: 'initiative',
      escapeHtml: (v) => String(v ?? ''),
      renderStatusSymbolSvg: () => '',
      els: { systemModalBody: bodyEl }
    },
    { role: 'gm', systemConfig: { preset: 'free', initiativeMode: 'cards' }, tokens: [] }
  );
  assert.match(renderedHtml, /data-sys-init-mode="numeric"/);
  assert.match(renderedHtml, /data-sys-init-mode="cards"/);
  assert.match(renderedHtml, /data-sys-init-mode="popcorn"/);
});

test('Revision fixes: addTokenToCombat in popcorn skips roll/sort and applyFullWorldState resets initiativeMode', () => {
  setupCombatTokens();
  Service.state.systemConfig = { ...(Service.state.systemConfig || {}), initiativeMode: 'popcorn' };
  Service.startCombat();
  const extra = { id: 'npc-2', name: 'Trasgo', kind: 'enemy', isAlly: false, x: 4, y: 1, hp: 10, maxHp: 10, conditions: [] };
  Service.state.tokens.push(extra);

  const added = Service.addTokenToCombat('npc-2', { roll: true, silent: true });
  assert.equal(added.init, 0);
  assert.equal(added.pending, false);
  assert.equal(added.acted, false);
  assert.equal(Service.state.combat.order[Service.state.combat.order.length - 1].tokenId, 'npc-2');

  Service.applyFullWorldState({ systemConfig: { preset: 'free' }, tokens: [], scenes: [] }, true);
  assert.equal(Service.state.systemConfig.initiativeMode, 'numeric');
});
