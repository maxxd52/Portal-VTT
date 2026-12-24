/* ==========================================================================
   TOOLTIP MODEL: PURE TOOLTIP PARSING & VIEWPORT PLACEMENT HELPERS
   ========================================================================== */

const TRAILING_SHORTCUT_RE = /\s*\[([^\]]{1,12})\]\s*$/;

/**
 * Parse a tooltip string like "Personajes y Fichas [C]" into `{ label, shortcut }`.
 */
export function parseTooltipSpec(rawText, explicitShortcut = '') {
  const trimmed = String(rawText ?? '').trim();
  if (!trimmed) return { label: '', shortcut: '' };

  const match = trimmed.match(TRAILING_SHORTCUT_RE);
  const parsedShortcut = match ? match[1].trim() : '';
  const overrideShortcut = String(explicitShortcut ?? '').trim();
  const label = match ? trimmed.slice(0, match.index).trim() : trimmed;

  return {
    label,
    shortcut: overrideShortcut || parsedShortcut
  };
}

/**
 * Compute clamped viewport coordinates and placement for a floating tooltip.
 */
export function computeTooltipPosition({
  anchorRect,
  tooltipWidth = 140,
  tooltipHeight = 28,
  viewportWidth = 1280,
  viewportHeight = 720,
  margin = 8,
  offset = 8
}) {
  const rect = anchorRect || { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
  const w = Math.max(0, Number(tooltipWidth) || 0);
  const h = Math.max(0, Number(tooltipHeight) || 0);
  const vw = Math.max(margin * 2 + w, Number(viewportWidth) || 0);
  const vh = Math.max(margin * 2 + h, Number(viewportHeight) || 0);

  let placement = 'top';
  let left = 0;
  let top = 0;

  if (rect.left <= 24 && rect.width <= 52) {
    placement = 'right';
    left = rect.right + offset;
    top = rect.top + (rect.height - h) / 2;
  } else if (vw - rect.right <= 24 && rect.width <= 52) {
    placement = 'left';
    left = rect.left - w - offset;
    top = rect.top + (rect.height - h) / 2;
  } else if (rect.top < 88 || rect.top < h + offset + margin) {
    placement = 'bottom';
    left = rect.left + (rect.width - w) / 2;
    top = rect.bottom + offset;
  } else {
    placement = 'top';
    left = rect.left + (rect.width - w) / 2;
    top = rect.top - h - offset;
  }

  const maxLeft = Math.max(margin, vw - w - margin);
  const maxTop = Math.max(margin, vh - h - margin);
  return {
    left: Math.round(Math.min(maxLeft, Math.max(margin, left))),
    top: Math.round(Math.min(maxTop, Math.max(margin, top))),
    placement
  };
}

/**
 * Resolve a non-intrusive contextual micro-hint for active tactical tools or dice in hand.
 */
export function resolveContextualHint(state) {
  if (!state || state.role === 'spectator' || state.isSpectator) return null;

  if (Array.isArray(state.dice?.hand) && state.dice.hand.length > 0) {
    return { text: 'Clic en la mesa para lanzar · Clic derecho o Esc para vaciar', shortcut: 'Esc' };
  }
  if (state.activeSequence?.mode === 'roll_armed') {
    return { text: 'Re-carga los dados del paso o Esc para cancelar', shortcut: 'Esc' };
  }
  if (state.tool === 'areaSelect') {
    if (state.areaSelectConfig?.shape === 'targets') {
      return { text: 'Toca los tokens en el mapa · Esc cancela', shortcut: 'Esc' };
    }
    return { text: 'Clic para fijar área · Q/E o Shift+Rueda rota · Esc cancela', shortcut: 'Esc' };
  }
  if (state.tool === 'ruler') {
    return { text: 'Arrastra sobre la mesa para medir · Esc o V vuelve a Seleccionar', shortcut: 'Esc' };
  }
  if (state.tool === 'draw' && state.role !== 'player') {
    return { text: 'Arrastra para dibujar trazos · Esc o V vuelve a Seleccionar', shortcut: 'Esc' };
  }
  if (state.tool === 'ping') {
    return { text: 'Clic en el mapa para señalar a la mesa · Esc o V vuelve a Seleccionar', shortcut: 'Esc' };
  }
  if (state.tool === 'wall' && state.role !== 'player') {
    if (state.stageLayer === 'lights') {
      return { text: 'Clic coloca luz · Clic derecho edita · Esc vuelve a Seleccionar', shortcut: 'Esc' };
    }
    if (state.stageLayer === 'zones') {
      return { text: 'Arrastra o haz clic para trazar zona · Doble clic cierra · Esc sale', shortcut: 'Esc' };
    }
    if (state.stageLayer === 'select') {
      return { text: 'Arrastra para seleccionar · Supr borra · Esc vuelve a Seleccionar', shortcut: 'Esc' };
    }
    if (state.wallMode === 'door') {
      return { text: 'Clic en un muro coloca puerta · Arrastra para ancho · Esc sale', shortcut: 'Esc' };
    }
    return { text: 'Clic traza muros · Alt libre · Clic derecho corta · Esc sale', shortcut: 'Esc' };
  }
  return null;
}
