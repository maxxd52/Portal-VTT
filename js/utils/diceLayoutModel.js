/* ==========================================================================
   DICE LAYOUT MODEL: ADAPTIVE LOCAL 3D DICE LANDING ZONE
   ========================================================================== */

/**
 * Compute adaptive `{ placement, zoneCx, zoneCy, cellPx, cellStepX, cellStepY, zoneW, zoneH }`
 * for local 3D dice relative to `#dice3dOverlay` and `#diceTrayBar`.
 */
export function resolveLocalDiceLandingZone({
  vw,
  vh,
  headerBottom = 64,
  cardRect = null,
  trayRect = null,
  totalDice = 1,
  cols = 1,
  rows = 1,
  sizeScale = 1,
  gapPx = 14
}) {
  const safeVw = Math.max(240, Number(vw) || 390);
  const safeVh = Math.max(240, Number(vh) || 640);
  const safeCols = Math.max(1, Number(cols) || 1);
  const safeRows = Math.max(1, Number(rows) || 1);
  const topSafe = Math.max(48, Math.round(Number(headerBottom) || 64) + 12);
  const bottomSafe = Math.max(topSafe + 80, safeVh - 16);

  const groupScale = totalDice === 1 ? sizeScale : Math.min(sizeScale, 1.18);
  const baseCellPx = totalDice === 1 ? 96 * sizeScale : 84 * groupScale;

  const hasCard = Boolean(cardRect && cardRect.height > 0 && cardRect.width > 0);
  const hasTray = Boolean(trayRect && trayRect.height > 0 && trayRect.top > 0);

  const cardCx = hasCard ? (cardRect.left + cardRect.right) * 0.5 : safeVw * 0.5;
  const cardCy = hasCard
    ? (cardRect.top + cardRect.bottom) * 0.5
    : (hasTray ? trayRect.top - 72 : safeVh - 140);
  const anchorTop = hasCard ? cardRect.top : (hasTray ? trayRect.top - 132 : safeVh - 180);
  const availAbove = anchorTop - topSafe - gapPx;

  const fitCells = (maxW, maxH) => {
    const cellPx = Math.max(
      36,
      Math.min(baseCellPx, Math.max(36, maxW) / (safeCols * 1.14), Math.max(36, maxH) / (safeRows * 1.06))
    );
    const cellStepX = cellPx * 1.14;
    const cellStepY = cellPx * 1.06;
    return {
      cellPx,
      cellStepX,
      cellStepY,
      zoneW: safeCols * cellStepX,
      zoneH: safeRows * cellStepY
    };
  };

  if (availAbove >= 72) {
    const maxW = Math.min(safeVw * 0.72, 460 * Math.max(1, groupScale), safeVw - 24);
    const maxH = Math.min(safeVh * 0.36, 290 * Math.max(1, groupScale), availAbove);
    const fitted = fitCells(maxW, maxH);
    const zoneCx = Math.max(
      fitted.zoneW * 0.5 + 12,
      Math.min(safeVw - fitted.zoneW * 0.5 - 12, cardCx)
    );
    const zoneCy = Math.max(topSafe + fitted.zoneH * 0.5, anchorTop - gapPx - fitted.zoneH * 0.5);
    return { placement: 'above', zoneCx, zoneCy, ...fitted };
  }

  if (hasCard) {
    const availRight = safeVw - cardRect.right - gapPx - 12;
    const availLeft = cardRect.left - gapPx - 12;
    const useRight = availRight >= availLeft;
    const sideAvail = useRight ? availRight : availLeft;
    if (sideAvail >= 88) {
      const maxW = Math.min(sideAvail, 360 * Math.max(1, groupScale));
      const maxH = Math.min(bottomSafe - topSafe, 260 * Math.max(1, groupScale));
      const fitted = fitCells(maxW, maxH);
      const zoneCx = useRight
        ? cardRect.right + gapPx + fitted.zoneW * 0.5
        : cardRect.left - gapPx - fitted.zoneW * 0.5;
      const zoneCy = Math.max(
        topSafe + fitted.zoneH * 0.5,
        Math.min(bottomSafe - fitted.zoneH * 0.5, cardCy)
      );
      return { placement: useRight ? 'right' : 'left', zoneCx, zoneCy, ...fitted };
    }
  }

  const compactAvail = Math.max(44, anchorTop - topSafe - 8);
  const maxW = Math.min(safeVw - 24, 420 * Math.max(1, groupScale));
  const fitted = fitCells(maxW, compactAvail);
  const zoneCx = Math.max(
    fitted.zoneW * 0.5 + 12,
    Math.min(safeVw - fitted.zoneW * 0.5 - 12, cardCx)
  );
  const zoneCy = Math.max(topSafe + fitted.zoneH * 0.5, anchorTop - 8 - fitted.zoneH * 0.5);
  return { placement: 'above', zoneCx, zoneCy, ...fitted };
}
