import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

globalThis.window = {
  location: { search: '' },
  innerWidth: 1280,
  innerHeight: 720
};
globalThis.localStorage = {
  _store: new Map(),
  getItem(k) {
    return this._store.has(k) ? this._store.get(k) : null;
  },
  setItem(k, v) {
    this._store.set(k, String(v));
  },
  removeItem(k) {
    this._store.delete(k);
  }
};

const { Service } = await import('../js/core/service.js?v=20261203a1');

function makeToken(id, x, y, overrides = {}) {
  return {
    id,
    name: `Token ${id}`,
    isAlly: true,
    size: 1,
    x,
    y,
    hp: 10,
    maxHp: 10,
    ownerSeatId: 'seat-1',
    hidden: false,
    ...overrides
  };
}

function setupWorld(tokens, { role = 'gm', walls = [] } = {}) {
  Service.state.role = role;
  Service.state.localSeatId = 'seat-1';
  Service.state.grid = { type: 'square', cellSize: 80, offsetX: 0, offsetY: 0, snap: true, visible: true };
  Service.state.walls = walls;
  Service.state.tokens = tokens;
  Service.state.selectedTokenId = tokens[0]?.id || null;
  Service.state.selectedTokenIds = tokens.map((t) => t.id);
}

test('nudgeSelectedTokens moves single selected token by 1 grid cell and redraws fog', () => {
  const prevState = JSON.stringify({
    role: Service.state.role,
    grid: Service.state.grid,
    walls: Service.state.walls,
    tokens: Service.state.tokens,
    selectedTokenId: Service.state.selectedTokenId,
    selectedTokenIds: Service.state.selectedTokenIds
  });
  const notifyCalls = [];
  const origNotify = Service.notify.bind(Service);
  Service.notify = (opts = {}) => {
    notifyCalls.push(opts);
    return origNotify({ ...opts, skipVaultSave: true, skipPeerSync: true });
  };

  try {
    const tok = makeToken('tok-a', 120, 120);
    setupWorld([tok]);
    const movedRight = Service.nudgeSelectedTokens(1, 0);
    assert.equal(movedRight, 1);
    assert.equal(tok.x, 200);
    assert.equal(tok.y, 120);
    assert.ok(notifyCalls.some((c) => c.redrawFog === true), 'Must notify with redrawFog: true');

    notifyCalls.length = 0;
    const movedUp = Service.nudgeSelectedTokens(0, -1);
    assert.equal(movedUp, 1);
    assert.equal(tok.x, 200);
    assert.equal(tok.y, 40);
    assert.ok(notifyCalls.some((c) => c.redrawFog === true), 'Must notify with redrawFog: true');
  } finally {
    Service.notify = origNotify;
    Object.assign(Service.state, JSON.parse(prevState));
  }
});

test('nudgeSelectedTokens moves multiple selected controllable tokens together', () => {
  const prevState = JSON.stringify({
    role: Service.state.role,
    grid: Service.state.grid,
    walls: Service.state.walls,
    tokens: Service.state.tokens,
    selectedTokenId: Service.state.selectedTokenId,
    selectedTokenIds: Service.state.selectedTokenIds
  });

  try {
    const t1 = makeToken('tok-1', 120, 120);
    const t2 = makeToken('tok-2', 200, 120);
    setupWorld([t1, t2]);
    const moved = Service.nudgeSelectedTokens(0, 1);
    assert.equal(moved, 2);
    assert.equal(t1.x, 120);
    assert.equal(t1.y, 200);
    assert.equal(t2.x, 200);
    assert.equal(t2.y, 200);
  } finally {
    Object.assign(Service.state, JSON.parse(prevState));
  }
});

test('nudgeSelectedTokens respects player control permissions and closed wall collision', () => {
  const prevState = JSON.stringify({
    role: Service.state.role,
    localSeatId: Service.state.localSeatId,
    grid: Service.state.grid,
    walls: Service.state.walls,
    tokens: Service.state.tokens,
    selectedTokenId: Service.state.selectedTokenId,
    selectedTokenIds: Service.state.selectedTokenIds
  });

  try {
    const enemy = makeToken('tok-enemy', 120, 120, { isAlly: false, ownerSeatId: null });
    setupWorld([enemy], { role: 'player' });
    assert.equal(Service.nudgeSelectedTokens(1, 0), 0);
    assert.equal(enemy.x, 120);

    const ally = makeToken('tok-ally', 120, 120);
    const wall = { id: 'w1', x1: 160, y1: 40, x2: 160, y2: 240, material: 'stone', isDoor: false };
    setupWorld([ally], { role: 'player', walls: [wall] });
    Service.nudgeSelectedTokens(1, 0);
    assert.ok(ally.x < 160, `Expected player token to be blocked before wall x=160, got ${ally.x}`);
  } finally {
    Object.assign(Service.state, JSON.parse(prevState));
  }
});

test('boardInputView wires arrow keys with modal/select/narrative/wall guards and 120ms repeat throttle', () => {
  const src = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'js', 'ui', 'boardInputView.js'), 'utf8');
  assert.match(src, /ArrowUp[\s\S]*?\[0,\s*-1\]/);
  assert.match(src, /ArrowDown[\s\S]*?\[0,\s*1\]/);
  assert.match(src, /ArrowLeft[\s\S]*?\[-1,\s*0\]/);
  assert.match(src, /ArrowRight[\s\S]*?\[1,\s*0\]/);
  assert.match(src, /!e\.ctrlKey && !e\.metaKey && !e\.altKey/);
  assert.match(src, /\.portal-select-popover\.is-open/);
  assert.match(src, /_getModalClosers/);
  assert.match(src, /isNarrativeScene/);
  assert.match(src, /tool === 'wall'/);
  assert.match(src, /getSelectedControllableTokens\(\)/);
  assert.match(src, /_lastArrowMoveAt[\s\S]*?120/);
  assert.match(src, /hideContextMenu\?\.\(\)/);
  assert.match(src, /Service\.nudgeSelectedTokens\(dx,\s*dy\)/);
});

test('nudgeSelectedTokens skips move/notify/P2P when token is pinned at map boundary or wall', () => {
  const prevState = JSON.stringify({
    role: Service.state.role,
    grid: Service.state.grid,
    walls: Service.state.walls,
    tokens: Service.state.tokens,
    selectedTokenId: Service.state.selectedTokenId,
    selectedTokenIds: Service.state.selectedTokenIds
  });
  let notifyCount = 0;
  const origNotify = Service.notify.bind(Service);
  Service.notify = (opts = {}) => {
    notifyCount += 1;
    return origNotify({ ...opts, skipVaultSave: true, skipPeerSync: true });
  };

  try {
    const pinned = makeToken('tok-edge', 40, 120);
    setupWorld([pinned]);
    const moved = Service.nudgeSelectedTokens(-1, 0);
    assert.equal(moved, 0);
    assert.equal(pinned.x, 40);
    assert.equal(notifyCount, 0, 'Must not notify/save/broadcast when position does not change');
  } finally {
    Service.notify = origNotify;
    Object.assign(Service.state, JSON.parse(prevState));
  }
});
