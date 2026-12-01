/* ==========================================================================
   ZONE FX ENGINE: TONE-DRIVEN CLIPPED 2D ANIMATIONS WITH ZERO-GC INTEGER HASH
   ========================================================================== */

import {
  MAP_ZONE_TONE_META,
  getMapZoneBounds,
  normalizeZoneFx
} from './mapZoneModel.js?v=20261130a3';

const ZONE_FX_BUDGETS = {
  high: { minFrameMs: 33, densityScale: 1 },
  balanced: { minFrameMs: 50, densityScale: 0.65 },
  low: { minFrameMs: 85, densityScale: 0.35 }
};

export function resolveZoneFxFrameBudget(tier = 'high') {
  return ZONE_FX_BUDGETS[tier] || ZONE_FX_BUDGETS.high;
}

function mix32(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function hashInt(str) {
  const s = String(str || 'z');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return mix32(h);
}

// Pure integer coordinate hash: 0 string allocations per frame
function hashCoordsInt(seedInt, r, c, cyc = 0, salt = 0) {
  let h = seedInt ^ Math.imul((r | 0) + 1, 374761393);
  h ^= Math.imul((c | 0) + 1, 668265263);
  h ^= Math.imul((cyc | 0) + 1, 2147483647);
  h ^= Math.imul((salt | 0) + 1, 1274126177);
  return mix32(h);
}

function hashCoords(seedInt, r, c, cyc = 0, salt = 0) {
  return hashCoordsInt(seedInt, r, c, cyc, salt) / 4294967296;
}

function computeZoneGrid(b, targetCellPx, densityScale, maxCols = 9, maxRows = 9) {
  const cellPx = targetCellPx / Math.sqrt(Math.max(0.25, densityScale));
  const cols = Math.max(2, Math.min(maxCols, Math.round(b.w / cellPx)));
  const rows = Math.max(2, Math.min(maxRows, Math.round(b.h / cellPx)));
  return {
    cols,
    rows,
    cellW: b.w / cols,
    cellH: b.h / rows
  };
}

function createOffscreenCanvas(w, h) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext?.('2d');
  return ctx ? { canvas: c, ctx } : null;
}

function buildFlowWaveTile(tone) {
  const size = 192;
  const off = createOffscreenCanvas(size, size);
  if (!off) return null;
  const { canvas, ctx } = off;
  const ribbons = [
    [24, 6.5, 1, 14, 0.4],
    [54, 5.0, 2, 11, 2.1],
    [88, 7.5, 1, 15, 4.0],
    [120, 5.5, 2, 12, 1.3],
    [152, 6.5, 1, 14, 3.2],
    [180, 4.5, 2, 10, 5.1]
  ];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [baseY, amp, freq, width, phase] of ribbons) {
    for (let oy = -size; oy <= size; oy += size) {
      const cy = baseY + oy;
      ctx.beginPath();
      const steps = 24;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = u * size;
        const y = cy + Math.sin(u * Math.PI * 2 * freq + phase) * amp;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineWidth = width;
      ctx.strokeStyle = `rgba(${tone.rgb}, 0.13)`;
      ctx.stroke();

      ctx.lineWidth = Math.max(2, width * 0.28);
      ctx.strokeStyle = `rgba(${tone.brightRgb}, 0.25)`;
      ctx.stroke();
    }
  }
  return canvas;
}

function buildMistCloudTile(tone) {
  const size = 192;
  const off = createOffscreenCanvas(size, size);
  if (!off) return null;
  const { canvas, ctx } = off;
  const clouds = [
    [32, 36, 58, 0.25], [116, 28, 50, 0.20], [164, 72, 54, 0.22],
    [62, 102, 64, 0.27], [134, 124, 56, 0.21], [28, 158, 48, 0.19],
    [96, 166, 44, 0.18], [156, 174, 40, 0.16]
  ];
  for (const [nx, ny, nr, peakAlpha] of clouds) {
    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        const cx = nx + ox;
        const cy = ny + oy;
        const grad = ctx.createRadialGradient(cx, cy, nr * 0.08, cx, cy, nr);
        grad.addColorStop(0, `rgba(${tone.brightRgb}, ${peakAlpha})`);
        grad.addColorStop(0.45, `rgba(${tone.rgb}, ${(peakAlpha * 0.58).toFixed(3)})`);
        grad.addColorStop(0.78, `rgba(${tone.rgb}, ${(peakAlpha * 0.18).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${tone.rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, nr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  return canvas;
}

function buildSoftPuffSprite(rgbStr) {
  const size = 96;
  const off = createOffscreenCanvas(size, size);
  if (!off) return null;
  const { canvas, ctx } = off;
  const r = size / 2;
  const grad = ctx.createRadialGradient(r, r, 2, r, r, r);
  grad.addColorStop(0, `rgba(${rgbStr}, 0.42)`);
  grad.addColorStop(0.4, `rgba(${rgbStr}, 0.22)`);
  grad.addColorStop(0.75, `rgba(${rgbStr}, 0.06)`);
  grad.addColorStop(1, `rgba(${rgbStr}, 0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(r, r, r, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

function buildGlowDotSprite(tone) {
  const size = 32;
  const off = createOffscreenCanvas(size, size);
  if (!off) return null;
  const { canvas, ctx } = off;
  const r = size / 2;
  const grad = ctx.createRadialGradient(r, r, 0.5, r, r, r);
  grad.addColorStop(0, `rgba(${tone.brightRgb}, 0.94)`);
  grad.addColorStop(0.34, `rgba(${tone.rgb}, 0.65)`);
  grad.addColorStop(0.72, `rgba(${tone.rgb}, 0.18)`);
  grad.addColorStop(1, `rgba(${tone.rgb}, 0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(r, r, r, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

function buildBubbleSprite(tone) {
  const size = 32;
  const off = createOffscreenCanvas(size, size);
  if (!off) return null;
  const { canvas, ctx } = off;
  const c = size / 2;
  const r = 12;
  const grad = ctx.createRadialGradient(c - 3, c - 3, 1, c, c, r);
  grad.addColorStop(0, `rgba(${tone.brightRgb}, 0.14)`);
  grad.addColorStop(0.65, `rgba(${tone.rgb}, 0.28)`);
  grad.addColorStop(0.92, `rgba(${tone.brightRgb}, 0.78)`);
  grad.addColorStop(1, `rgba(${tone.rgb}, 0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.beginPath();
  ctx.arc(c - 4, c - 4, 2.2, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

const RUNE_GLYPHS = [
  [[[-0.3, 0.8], [-0.3, -0.8]], [[-0.3, -0.35], [0.45, -0.75]], [[-0.3, 0.15], [0.4, -0.25]]],
  [[[-0.35, 0.8], [-0.35, -0.8]], [[-0.35, -0.75], [0.45, -0.3]], [[-0.35, -0.25], [0.45, 0.2]]],
  [[[-0.35, 0.8], [-0.35, -0.8]], [[-0.35, -0.75], [0.45, -0.2]], [[0.45, -0.2], [-0.35, 0.15]], [[-0.35, 0.15], [0.5, 0.8]]],
  [[[0, 0.85], [0, -0.8]], [[0, 0.05], [-0.55, -0.55]], [[0, 0.05], [0.55, -0.55]]],
  [[[-0.45, 0.8], [0.45, -0.2]], [[0.45, -0.2], [0, -0.8]], [[0, -0.8], [-0.45, -0.2]], [[-0.45, -0.2], [0.45, 0.8]]],
  [[[-0.5, 0.7], [-0.5, -0.7]], [[-0.5, -0.7], [0.5, 0.7]], [[0.5, 0.7], [0.5, -0.7]], [[0.5, -0.7], [-0.5, 0.7]]],
  [[[-0.45, -0.75], [0.35, -0.15]], [[0.35, -0.15], [-0.35, 0.15]], [[-0.35, 0.15], [0.45, 0.75]]],
  [[[0, 0.85], [0, -0.8]], [[-0.55, -0.2], [0, -0.8]], [[0, -0.8], [0.55, -0.2]], [[-0.35, 0.3], [0.35, 0.3]]]
];

function strokeRuneGlyph(ctx, glyph, cx, cy, halfSize) {
  ctx.beginPath();
  for (const [[x1, y1], [x2, y2]] of glyph) {
    ctx.moveTo(cx + x1 * halfSize, cy + y1 * halfSize);
    ctx.lineTo(cx + x2 * halfSize, cy + y2 * halfSize);
  }
  ctx.stroke();
}

function buildRuneSprites(tone) {
  return RUNE_GLYPHS.map((glyph) => {
    const size = 40;
    const off = createOffscreenCanvas(size, size);
    if (!off) return null;
    const { canvas, ctx } = off;
    const c = size / 2;
    const hs = 11;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4.6;
    ctx.strokeStyle = `rgba(${tone.rgb}, 0.35)`;
    strokeRuneGlyph(ctx, glyph, c, c, hs);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = `rgba(${tone.rgb}, 0.68)`;
    strokeRuneGlyph(ctx, glyph, c, c, hs);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = `rgba(${tone.brightRgb}, 0.96)`;
    strokeRuneGlyph(ctx, glyph, c, c, hs);
    return canvas;
  });
}

const _toneSpriteCache = new Map();

function getToneSprites(toneKey) {
  const key = MAP_ZONE_TONE_META[toneKey] ? toneKey : 'slate';
  if (_toneSpriteCache.has(key)) return _toneSpriteCache.get(key);
  const tone = MAP_ZONE_TONE_META[key];
  const flowTile = buildFlowWaveTile(tone);
  if (!flowTile) return null;
  const bundle = {
    flowTile,
    mistTile: buildMistCloudTile(tone),
    softPuff: buildSoftPuffSprite(tone.rgb),
    glowDot: buildGlowDotSprite(tone),
    bubbleSprite: buildBubbleSprite(tone),
    runeSprites: buildRuneSprites(tone)
  };
  _toneSpriteCache.set(key, bundle);
  return bundle;
}

function drawTiledLayer(ctx, tile, bx, by, bw, bh, offsetX, offsetY, alpha = 1) {
  if (!tile || !ctx.drawImage) return;
  const ts = tile.width || 128;
  const ox = ((offsetX % ts) + ts) % ts;
  const oy = ((offsetY % ts) + ts) % ts;
  ctx.save();
  ctx.globalAlpha = alpha;
  for (let x = bx - ox; x < bx + bw; x += ts) {
    for (let y = by - oy; y < by + bh; y += ts) {
      ctx.drawImage(tile, x, y);
    }
  }
  ctx.restore();
}

export function drawZoneFxInBounds(ctx, zone, nowMs = 0, { densityScale = 1 } = {}) {
  const fx = normalizeZoneFx(zone?.fx);
  if (!ctx || !zone || fx === 'perimeter') return;
  const b = getMapZoneBounds(zone);
  if (b.w <= 0 || b.h <= 0) return;

  const tone = MAP_ZONE_TONE_META[zone.tone] || MAP_ZONE_TONE_META.slate;
  const t = (Number(nowMs) || 0) * 0.001;
  const dScale = Math.max(0.25, Math.min(1, Number(densityScale) || 1));
  const seedInt = hashInt(zone.id);
  const seed = seedInt / 4294967296;
  const sprites = getToneSprites(tone.id);

  if (fx === 'flow') {
    if (!tone.isNeutral) {
      ctx.fillStyle = `rgba(${tone.deepRgb}, 0.10)`;
      ctx.fillRect(b.x, b.y, b.w, b.h);
    }

    if (sprites?.flowTile) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      drawTiledLayer(ctx, sprites.flowTile, b.x, b.y, b.w, b.h, t * 24 + seed * 50, t * 5, 0.55);
      drawTiledLayer(ctx, sprites.flowTile, b.x, b.y, b.w, b.h, t * 14 + 96, -t * 4 + 64, 0.36);
      ctx.restore();
    } else {
      const rows = Math.max(2, Math.min(8, Math.round((b.h / 42) * dScale)));
      ctx.lineWidth = 1.4;
      for (let r = 1; r <= rows; r++) {
        const baseY = b.y + (b.h * r) / (rows + 1);
        ctx.beginPath();
        ctx.moveTo(b.x, baseY);
        ctx.lineTo(b.x + b.w, baseY + Math.sin(t * 2 + r) * 3);
        ctx.strokeStyle = `rgba(${tone.brightRgb}, 0.18)`;
        ctx.stroke();
      }
    }

    const sg = computeZoneGrid(b, 115, dScale, 6, 6);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.3;
    for (let r = 0; r < sg.rows; r++) {
      for (let c = 0; c < sg.cols; c++) {
        const f = hashCoords(seedInt, r, c, 0, 1);
        const speed = 0.20 + f * 0.14;
        const phase = t * speed + hashCoords(seedInt, r, c, 0, 2) * 5;
        const cyc = phase % 1;
        const fade = Math.sin(cyc * Math.PI);
        if (fade < 0.05) continue;

        const cycIdx = Math.floor(phase);
        const len = 18 + hashCoords(seedInt, r, c, cycIdx, 3) * 22;
        const sx = b.x + (c + 0.12 + 0.72 * hashCoords(seedInt, r, c, cycIdx, 4)) * sg.cellW + cyc * 18;
        const sy = b.y + (r + 0.18 + 0.64 * hashCoords(seedInt, r, c, cycIdx, 5)) * sg.cellH + Math.sin(t * 1.6 + f * 6) * 2;
        const arch = (hashCoords(seedInt, r, c, cycIdx, 6) - 0.5) * 6;

        ctx.beginPath();
        ctx.moveTo(sx - len * 0.5, sy);
        if (typeof ctx.quadraticCurveTo === 'function') {
          ctx.quadraticCurveTo(sx, sy + arch, sx + len * 0.5, sy);
        } else {
          ctx.lineTo(sx + len * 0.5, sy);
        }
        ctx.strokeStyle = `rgba(${tone.brightRgb}, ${(fade * 0.26).toFixed(3)})`;
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  if (fx === 'bubbles') {
    ctx.fillStyle = `rgba(${tone.deepRgb}, ${tone.isNeutral ? '0.16' : '0.24'})`;
    ctx.fillRect(b.x, b.y, b.w, b.h);

    if (sprites?.softPuff && ctx.drawImage) {
      const fg = computeZoneGrid(b, 125, dScale, 5, 5);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let r = 0; r < fg.rows; r++) {
        for (let c = 0; c < fg.cols; c++) {
          const f = hashCoords(seedInt, r, c, 0, 10);
          const fxPos = b.x + (c + 0.2 + 0.6 * hashCoords(seedInt, r, c, 0, 11)) * fg.cellW + Math.sin(t * 0.6 + f * 6) * 12;
          const fyPos = b.y + (r + 0.2 + 0.6 * hashCoords(seedInt, r, c, 0, 12)) * fg.cellH;
          const sz = 72 + f * 48;
          ctx.globalAlpha = 0.22 + 0.1 * Math.sin(t * 1.2 + f * 6.28);
          ctx.drawImage(sprites.softPuff, fxPos - sz / 2, fyPos - sz / 2, sz, sz);
        }
      }
      ctx.restore();
    }

    const bg = computeZoneGrid(b, 78, dScale, 9, 9);
    const hasBubbleSprite = Boolean(sprites?.bubbleSprite && ctx.drawImage);
    ctx.save();
    ctx.lineWidth = 1.2;
    for (let r = 0; r < bg.rows; r++) {
      for (let c = 0; c < bg.cols; c++) {
        const f = hashCoords(seedInt, r, c, 0, 20);
        const speed = 0.26 + f * 0.2;
        const phase = t * speed + hashCoords(seedInt, r, c, 0, 21) * 5;
        const cyc = phase % 1;
        const cycIdx = Math.floor(phase);

        const baseX = b.x + (c + 0.16 + 0.68 * hashCoords(seedInt, r, c, cycIdx, 22)) * bg.cellW;
        const baseY = b.y + (r + 0.16 + 0.68 * hashCoords(seedInt, r, c, cycIdx, 23)) * bg.cellH;
        const maxSize = 11 + hashCoords(seedInt, r, c, cycIdx, 24) * 11;

        if (cyc < 0.78) {
          const u = cyc / 0.78;
          const bx = baseX + Math.sin(t * 3 + f * 10) * 2;
          const by = baseY - u * 7;
          const size = maxSize * (0.35 + 0.65 * Math.sin(u * Math.PI * 0.5));
          const alpha = Math.min(1, u * 4) * 0.9;
          if (hasBubbleSprite) {
            ctx.globalAlpha = alpha;
            ctx.drawImage(sprites.bubbleSprite, bx - size / 2, by - size / 2, size, size);
          } else {
            ctx.beginPath();
            ctx.arc(bx, by, size * 0.4, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${tone.rgb}, ${(alpha * 0.45).toFixed(3)})`;
            ctx.fill();
          }
        } else {
          const p = (cyc - 0.78) / 0.22;
          const ringR = maxSize * 0.36 + p * 6;
          const popAlpha = (1 - p) * 0.65;
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(baseX, baseY - 7, ringR, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${tone.brightRgb}, ${popAlpha.toFixed(3)})`;
          ctx.stroke();
        }
      }
    }
    ctx.restore();
    return;
  }

  if (fx === 'mist') {
    ctx.fillStyle = `rgba(${tone.rgb}, 0.08)`;
    ctx.fillRect(b.x, b.y, b.w, b.h);

    if (sprites?.mistTile) {
      drawTiledLayer(ctx, sprites.mistTile, b.x, b.y, b.w, b.h, t * 26 + seed * 50, t * 9, 0.68);
      drawTiledLayer(ctx, sprites.mistTile, b.x, b.y, b.w, b.h, t * 16 + 92, -t * 11 + 48, 0.48);
    }

    const g = computeZoneGrid(b, 125, dScale, 5, 5);
    const hasMistPuff = Boolean(sprites?.softPuff && ctx.drawImage);
    ctx.save();
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        const f = hashCoords(seedInt, r, c, 0, 30);
        const wrap = ((f + t * (0.07 + f * 0.03)) % 1.4) - 0.2;
        const cx = b.x + wrap * b.w;
        const cy = b.y + (r + 0.2 + 0.6 * hashCoords(seedInt, r, c, 0, 31)) * g.cellH + Math.sin(t * 0.8 + f * 6.28) * 8;
        const sz = 92 + f * 64;
        const alpha = 0.22 + 0.08 * Math.sin(t * 0.9 + f * 6.28);
        if (hasMistPuff) {
          ctx.globalAlpha = alpha;
          ctx.drawImage(sprites.softPuff, cx - sz / 2, cy - sz * 0.4, sz, sz * 0.8);
        } else {
          ctx.beginPath();
          ctx.arc(cx, cy, sz * 0.3, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${tone.rgb}, ${(alpha * 0.4).toFixed(3)})`;
          ctx.fill();
        }
      }
    }
    ctx.restore();
    return;
  }

  if (fx === 'runes') {
    ctx.fillStyle = `rgba(${tone.deepRgb}, ${tone.isNeutral ? '0.14' : '0.18'})`;
    ctx.fillRect(b.x, b.y, b.w, b.h);

    if (sprites?.softPuff && ctx.drawImage) {
      const wg = computeZoneGrid(b, 135, dScale, 5, 5);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let r = 0; r < wg.rows; r++) {
        for (let c = 0; c < wg.cols; c++) {
          const f = hashCoords(seedInt, r, c, 0, 40);
          const wx = b.x + (c + 0.2 + 0.6 * hashCoords(seedInt, r, c, 0, 41)) * wg.cellW + Math.cos(t * 0.35 + f * 6) * 10;
          const wy = b.y + (r + 0.2 + 0.6 * hashCoords(seedInt, r, c, 0, 42)) * wg.cellH + Math.sin(t * 0.35 + f * 6) * 8;
          const sz = 84 + f * 48;
          ctx.globalAlpha = 0.22 + 0.1 * Math.sin(t * 1.1 + f * 6.28);
          ctx.drawImage(sprites.softPuff, wx - sz / 2, wy - sz / 2, sz, sz);
        }
      }
      ctx.restore();
    }

    const rg = computeZoneGrid(b, 88, dScale, 8, 8);
    const hasGlowSprite = Boolean(sprites?.glowDot && ctx.drawImage);
    const hasRuneSprites = Boolean(sprites?.runeSprites && ctx.drawImage);
    ctx.save();
    if (hasGlowSprite || hasRuneSprites) ctx.globalCompositeOperation = 'screen';
    ctx.lineWidth = 1.6;
    for (let r = 0; r < rg.rows; r++) {
      for (let c = 0; c < rg.cols; c++) {
        const f = hashCoords(seedInt, r, c, 0, 50);
        const speed = 0.16 + f * 0.12;
        const phase = t * speed + hashCoords(seedInt, r, c, 0, 51) * 5;
        const cyc = phase % 1;
        if (cyc > 0.62) continue;
        const u = cyc / 0.62;
        const glow = Math.sin(u * Math.PI);
        if (glow < 0.04) continue;

        const cycIdx = Math.floor(phase);
        const rx = b.x + (c + 0.18 + 0.64 * hashCoords(seedInt, r, c, cycIdx, 52)) * rg.cellW;
        const ry = b.y + (r + 0.18 + 0.64 * hashCoords(seedInt, r, c, cycIdx, 53)) * rg.cellH - u * 5;
        const glyphIdx = hashCoordsInt(seedInt, r, c, cycIdx, 54) % RUNE_GLYPHS.length;
        const sz = 24 + hashCoords(seedInt, r, c, cycIdx, 55) * 12;

        if (hasGlowSprite) {
          ctx.globalAlpha = glow * 0.55;
          const haloSz = sz * 1.5;
          ctx.drawImage(sprites.glowDot, rx - haloSz / 2, ry - haloSz / 2, haloSz, haloSz);
        }

        const runeSprite = hasRuneSprites ? sprites.runeSprites[glyphIdx] : null;
        if (runeSprite) {
          ctx.globalAlpha = glow * 0.92;
          ctx.drawImage(runeSprite, rx - sz / 2, ry - sz / 2, sz, sz);
        } else {
          ctx.strokeStyle = `rgba(${tone.brightRgb}, ${(glow * 0.85).toFixed(3)})`;
          strokeRuneGlyph(ctx, RUNE_GLYPHS[glyphIdx], rx, ry, sz * 0.34);
        }
      }
    }
    ctx.restore();

    const mg = computeZoneGrid(b, 105, dScale, 7, 7);
    ctx.save();
    if (hasGlowSprite) ctx.globalCompositeOperation = 'screen';
    for (let r = 0; r < mg.rows; r++) {
      for (let c = 0; c < mg.cols; c++) {
        const f = hashCoords(seedInt, r, c, 0, 60);
        const twinkle = Math.max(0, Math.sin(t * (2.2 + f * 1.4) + f * 12));
        if (twinkle < 0.3) continue;
        const mx = b.x + (c + 0.15 + 0.7 * hashCoords(seedInt, r, c, 0, 61)) * mg.cellW;
        const my = b.y + (r + 0.15 + 0.7 * hashCoords(seedInt, r, c, 0, 62)) * mg.cellH;
        if (hasGlowSprite) {
          const sz = 8 + twinkle * 7;
          ctx.globalAlpha = twinkle * 0.7;
          ctx.drawImage(sprites.glowDot, mx - sz / 2, my - sz / 2, sz, sz);
        } else {
          ctx.beginPath();
          ctx.arc(mx, my, 2.2, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${tone.brightRgb}, ${(twinkle * 0.7).toFixed(3)})`;
          ctx.fill();
        }
      }
    }
    ctx.restore();
    return;
  }

  if (fx === 'sparks') {
    const breath = (tone.isNeutral ? 0.10 : 0.18) + 0.05 * Math.sin(t * 1.4 + seed * 5);
    ctx.fillStyle = `rgba(${tone.deepRgb}, ${breath.toFixed(3)})`;
    ctx.fillRect(b.x, b.y, b.w, b.h);

    if (sprites?.softPuff && ctx.drawImage) {
      const fg = computeZoneGrid(b, 130, dScale, 5, 5);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let r = 0; r < fg.rows; r++) {
        for (let c = 0; c < fg.cols; c++) {
          const f = hashCoords(seedInt, r, c, 0, 70);
          const sx = b.x + (c + 0.2 + 0.6 * hashCoords(seedInt, r, c, 0, 71)) * fg.cellW + Math.cos(t * 0.5 + f * 6) * 10;
          const sy = b.y + (r + 0.2 + 0.6 * hashCoords(seedInt, r, c, 0, 72)) * fg.cellH;
          const sz = 76 + f * 44;
          ctx.globalAlpha = 0.22 + 0.1 * Math.sin(t * 1.3 + f * 6.28);
          ctx.drawImage(sprites.softPuff, sx - sz / 2, sy - sz / 2, sz, sz);
        }
      }
      ctx.restore();
    }

    const sg = computeZoneGrid(b, 92, dScale, 8, 8);
    const hasGlowSprite = Boolean(sprites?.glowDot && ctx.drawImage);
    ctx.save();
    if (hasGlowSprite) ctx.globalCompositeOperation = 'lighter';
    for (let r = 0; r < sg.rows; r++) {
      for (let c = 0; c < sg.cols; c++) {
        const f = hashCoords(seedInt, r, c, 0, 80);
        const phase = t * (0.28 + f * 0.2) + hashCoords(seedInt, r, c, 0, 81) * 5;
        const cyc = phase % 1;
        const cycIdx = Math.floor(phase);
        const ex = b.x + (c + 0.15 + 0.7 * hashCoords(seedInt, r, c, cycIdx, 82)) * sg.cellW + Math.sin(t * 2.4 + f * 8) * 7;
        const ey = b.y + (r + 0.2 + 0.65 * hashCoords(seedInt, r, c, cycIdx, 83)) * sg.cellH - cyc * 18;
        const alpha = Math.sin(cyc * Math.PI) * 0.88;
        if (hasGlowSprite) {
          const sz = 9 + f * 11;
          ctx.globalAlpha = alpha;
          ctx.drawImage(sprites.glowDot, ex - sz / 2, ey - sz / 2, sz, sz);
        } else {
          ctx.beginPath();
          ctx.arc(ex, ey, 3.5 + f * 4, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${tone.brightRgb}, ${alpha.toFixed(3)})`;
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }
}
