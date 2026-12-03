/* ==========================================================================
   MOBILE SHELL MODEL: PURE TAB RESOLUTION FOR PLAYER-FIRST MOBILE DOCK
   ========================================================================== */

/**
 * Resolve which mobile bottom-nav tab is currently active.
 */
export function resolveMobileActiveTab(state, { diceOpen = false } = {}) {
  if (state?.sheetOpen) return 'sheet';
  if (state?.gmScreenOpen) return 'gmScreen';
  if (state?.journalOpen) return 'journal';
  if (state?.drawerOpen) return 'vault';
  if (diceOpen || (Array.isArray(state?.dice?.hand) && state.dice.hand.length > 0)) return 'dice';
  return null;
}

/**
 * Compute updated camera `{ x, y, zoom }` from a two-finger pinch/pan gesture.
 */
export function computePinchCameraStep({
  prevA,
  prevB,
  nextA,
  nextB,
  camera,
  minZoom = 0.25,
  maxZoom = 3.0
}) {
  if (!prevA || !prevB || !nextA || !nextB) return null;
  const prevDist = Math.hypot(prevB.x - prevA.x, prevB.y - prevA.y);
  const nextDist = Math.hypot(nextB.x - nextA.x, nextB.y - nextA.y);
  if (prevDist < 4 || nextDist < 4) return null;

  const prevMid = { x: (prevA.x + prevB.x) / 2, y: (prevA.y + prevB.y) / 2 };
  const nextMid = { x: (nextA.x + nextB.x) / 2, y: (nextA.y + nextB.y) / 2 };
  const baseZoom = Math.max(0.01, Number(camera?.zoom) || 1);
  const nextZoom = Math.min(maxZoom, Math.max(minZoom, baseZoom * (nextDist / prevDist)));
  const worldX = (prevMid.x - (Number(camera?.x) || 0)) / baseZoom;
  const worldY = (prevMid.y - (Number(camera?.y) || 0)) / baseZoom;

  return {
    x: nextMid.x - worldX * nextZoom,
    y: nextMid.y - worldY * nextZoom,
    zoom: nextZoom
  };
}

/**
 * Return true when a touch pointer qualifies for opening the long-press context menu.
 */
export function isLongPressEligible({
  pointerType,
  movedDistance = 0,
  activeTouchCount = 0,
  maxMovePx = 10
}) {
  return pointerType === 'touch' && activeTouchCount === 1 && movedDistance <= maxMovePx;
}

/**
 * Return true when a new local non-silent roll on mobile should auto-close
 * any open drawer and switch the bottom dock to the Dice tab.
 */
export function shouldAutoSwitchToMobileDice({
  isMobile = false,
  roll = null,
  lastHandledRollId = '',
  localSeatId = '',
  hasOpenDrawer = false
} = {}) {
  if (!isMobile || !hasOpenDrawer || !roll || typeof roll !== 'object') return false;
  if (roll.isRemote === true || roll.remote === true || roll.silent === true) return false;
  const rollId = String(roll.rollId || '').trim();
  if (!rollId || rollId === String(lastHandledRollId || '').trim()) return false;
  const rollSeat = String(roll.rollerSeatKey || roll.seatId || '').trim();
  const selfSeat = String(localSeatId || '').trim();
  if (rollSeat && selfSeat && rollSeat !== selfSeat) return false;
  return true;
}
