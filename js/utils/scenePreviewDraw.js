/* ==========================================================================
   SCENE PREVIEW DRAW: RENDER VISUAL DE GRILLA, TOKEN DE PRUEBA Y LUZ EN PREVIEW
   ========================================================================== */

import { fillFogMist } from './fogShader.js?v=20261218a1';
import { computeMapContentBounds, drawGridOverlay, normalizeGridConfig } from './gridGeometry.js?v=20261218a1';
import { formatDistance, metersToPixels } from './lightingModel.js?v=20261218a1';
import { isWallDoor, isWallSecretDoor, normalizeWallKind } from './wallGeometry.js?v=20261218a1';

function drawWorldWalls(ctx, walls, invZoom) {
  for (const w of walls || []) {
    if (!w) continue;
    ctx.save();
    ctx.lineCap = 'round';
    if (isWallDoor(w)) {
      const isSecret = isWallSecretDoor(w);
      ctx.strokeStyle = w.open ? '#10b981' : (isSecret ? '#a855f7' : '#f59e0b');
      ctx.lineWidth = Math.max(4, 6 * invZoom);
      if (w.open) ctx.setLineDash([8 * invZoom, 8 * invZoom]);
      else if (isSecret) ctx.setLineDash([6 * invZoom, 4 * invZoom]);
      ctx.beginPath();
      ctx.moveTo(w.x1, w.y1);
      ctx.lineTo(w.x2, w.y2);
      ctx.stroke();
      const mx = (w.x1 + w.x2) / 2;
      const my = (w.y1 + w.y2) / 2;
      ctx.setLineDash([]);
      ctx.fillStyle = w.open ? '#10b981' : (isSecret ? '#a855f7' : '#f59e0b');
      ctx.beginPath();
      ctx.arc(mx, my, Math.max(5, 7 * invZoom), 0, Math.PI * 2);
      ctx.fill();
    } else {
      const kind = normalizeWallKind(w.kind);
      ctx.strokeStyle = kind === 'terrain' ? '#34d399' : (kind === 'invisible' ? '#22d3ee' : '#38bdf8');
      ctx.lineWidth = Math.max(3, 4 * invZoom);
      ctx.beginPath();
      ctx.moveTo(w.x1, w.y1);
      ctx.lineTo(w.x2, w.y2);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawPreviewPill(ctx, x, y, text, color, invZoom) {
  ctx.save();
  const fontSize = Math.max(18, 22 * invZoom);
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  const padX = 14 * invZoom;
  const h = fontSize + 12 * invZoom;
  const tw = ctx.measureText(text).width;
  const w = tw + padX * 2;
  const cx = Math.max(w / 2 + 12, Math.min(2400 - w / 2 - 12, x));
  const cy = Math.max(h / 2 + 12, Math.min(1600 - h / 2 - 12, y));
  const rx = cx - w / 2;
  const ry = cy - h / 2;
  const r = h / 2;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, 2 * invZoom);
  ctx.beginPath();
  ctx.roundRect(rx, ry, w, h, r);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function drawProbeToken(ctx, pos, diameter, invZoom, label = 'PJ') {
  const rad = Math.max(8, diameter / 2);
  ctx.save();
  ctx.fillStyle = 'rgba(139, 92, 246, 0.34)';
  ctx.strokeStyle = '#a78bfa';
  ctx.lineWidth = Math.max(2.5, 3.5 * invZoom);
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, rad, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${Math.max(14, rad * 0.62)}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, pos.x, pos.y + 0.5);
  ctx.restore();
}

function drawCalibrationOverlay(ctx, rect, gridType, invZoom) {
  if (!rect) return;
  const minX = Math.min(rect.x1, rect.x2);
  const minY = Math.min(rect.y1, rect.y2);
  const w = Math.abs(rect.x2 - rect.x1);
  const h = Math.abs(rect.y2 - rect.y1);
  if (w < 4 && h < 4) return;

  const cells = Math.max(1, Number(rect.cells) || 3);
  ctx.save();
  ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
  ctx.fillRect(minX, minY, w, h);

  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = Math.max(2, 2.5 * invZoom);
  ctx.setLineDash([10 * invZoom, 6 * invZoom]);
  ctx.strokeRect(minX, minY, w, h);

  ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
  ctx.lineWidth = Math.max(1, 1.5 * invZoom);
  ctx.setLineDash([5 * invZoom, 5 * invZoom]);
  ctx.beginPath();
  for (let i = 1; i < cells; i++) {
    if (gridType !== 'hex-h') {
      const gx = minX + (w * i) / cells;
      ctx.moveTo(gx, minY);
      ctx.lineTo(gx, minY + h);
    }
    if (gridType !== 'hex-v') {
      const gy = minY + (h * i) / cells;
      ctx.moveTo(minX, gy);
      ctx.lineTo(minX + w, gy);
    }
  }
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.fillStyle = '#fbbf24';
  const dotR = Math.max(4, 5 * invZoom);
  for (const [cx, cy] of [
    [minX, minY],
    [minX + w, minY],
    [minX, minY + h],
    [minX + w, minY + h]
  ]) {
    ctx.beginPath();
    ctx.arc(cx, cy, dotR, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  drawPreviewPill(
    ctx,
    minX + w / 2,
    Math.max(36, minY - 24 * invZoom),
    `${cells}×${cells} casillas`,
    '#f59e0b',
    invZoom
  );
}

export function drawScenePreview({
  ctx,
  bgCanvas,
  img,
  grid,
  lighting,
  walls = [],
  probePos = { x: 1200, y: 800 },
  visionCfg,
  viewZoom = 1,
  viewX = 0,
  viewY = 0,
  width = 900,
  height = 600,
  theme = 'slate',
  activeTab = 'grid',
  fogPreviewCanvas = null,
  computeVisibilityPolygon = null,
  calibrateRect = null
}) {
  if (!ctx) return;
  const g = normalizeGridConfig(grid);
  const invZoom = 1 / Math.max(1, viewZoom);
  const scale = (width / 2400) * viewZoom;

  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-viewX, -viewY);

  const iw = img?.naturalWidth || img?.width || 0;
  const ih = img?.naturalHeight || img?.height || 0;
  if (iw > 0 && ih > 0) {
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, 2400, 1600);
    const bounds = computeMapContentBounds(iw, ih, 2400, 1600);
    ctx.drawImage(img, bounds.x, bounds.y, bounds.width, bounds.height);
  } else if (bgCanvas) {
    ctx.drawImage(bgCanvas, 0, 0, 2400, 1600);
  }

  drawGridOverlay(ctx, g, {
    width: 2400,
    height: 1600,
    theme,
    lineWidth: Math.max(1, 1.5 * invZoom)
  });

  const tokDiam = g.cellSize * 0.84;

  if (activeTab === 'lighting') {
    const unit = visionCfg?.distanceUnit || 'm';
    const nightMeters = Number(visionCfg?.nightDetectionMeters ?? 12) || 0;
    const visRadiusPx = metersToPixels(nightMeters, g);

    if (lighting?.dynamicLighting && fogPreviewCanvas) {
      const fctx = fogPreviewCanvas.getContext('2d');
      fctx.save();
      fctx.setTransform(1, 0, 0, 1, 0, 0);
      fctx.clearRect(0, 0, width, height);
      fillFogMist(fctx, width, height, { opacity: 0.9 });

      if (visRadiusPx > 0 && typeof computeVisibilityPolygon === 'function') {
        const poly = computeVisibilityPolygon(probePos, Math.max(16, visRadiusPx), walls);
        if (poly && poly.length >= 3) {
          fctx.scale(scale, scale);
          fctx.translate(-viewX, -viewY);
          fctx.globalCompositeOperation = 'destination-out';
          fctx.beginPath();
          fctx.moveTo(poly[0].x, poly[0].y);
          for (let i = 1; i < poly.length; i++) {
            fctx.lineTo(poly[i].x, poly[i].y);
          }
          fctx.closePath();
          fctx.clip();

          const grad = fctx.createRadialGradient(
            probePos.x,
            probePos.y,
            visRadiusPx * 0.18,
            probePos.x,
            probePos.y,
            visRadiusPx
          );
          grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
          grad.addColorStop(0.75, 'rgba(0, 0, 0, 0.96)');
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          fctx.fillStyle = grad;
          fctx.beginPath();
          fctx.arc(probePos.x, probePos.y, visRadiusPx, 0, Math.PI * 2);
          fctx.fill();
        }
      }
      fctx.restore();

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(fogPreviewCanvas, 0, 0, width, height);
      ctx.restore();
    }

    drawWorldWalls(ctx, walls, invZoom);

    if (visRadiusPx > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.85)';
      ctx.lineWidth = Math.max(2, 2.5 * invZoom);
      ctx.setLineDash([12 * invZoom, 8 * invZoom]);
      ctx.beginPath();
      ctx.arc(probePos.x, probePos.y, visRadiusPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const labelY = probePos.y - visRadiusPx > 80 ? probePos.y - visRadiusPx : probePos.y + visRadiusPx;
      drawPreviewPill(
        ctx,
        probePos.x,
        labelY,
        `Noche · ${formatDistance(nightMeters, unit)}`,
        'rgba(167, 139, 250, 0.85)',
        invZoom
      );
    }

    drawProbeToken(ctx, probePos, tokDiam, invZoom, 'PJ');
  } else if (g.type === 'none') {
    const unit = visionCfg?.distanceUnit || 'm';
    drawProbeToken(ctx, probePos, tokDiam, invZoom, 'PJ');
    drawPreviewPill(
      ctx,
      probePos.x,
      probePos.y + tokDiam / 2 + 26 * invZoom,
      `1 ficha = ${formatDistance(g.metersPerUnit, unit)}`,
      'rgba(167, 139, 250, 0.78)',
      invZoom
    );
  } else if (activeTab === 'grid' && calibrateRect) {
    drawCalibrationOverlay(ctx, calibrateRect, g.type, invZoom);
  }

  ctx.restore();
}
