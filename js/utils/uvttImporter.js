/* ==========================================================================
   UVTT IMPORTER: UNIVERSAL VTT (.dd2vtt / .uvtt) PURE PARSER & MAPPER
   ========================================================================== */

import { computeMapContentBounds, normalizeGridConfig } from './gridGeometry.js?v=20261224c1';
import { normalizeAmbientLight, normalizeMapLight } from './lightingModel.js?v=20261224c1';
import { normalizeWall } from './wallGeometry.js?v=20261224c1';

function round2(n) {
  return Math.round(n * 100) / 100;
}

function wrapModulo(val, period) {
  if (!Number.isFinite(period) || period <= 0) return 0;
  return round2(((val % period) + period) % period);
}

export function isUvttFileName(fileName) {
  return /\.(dd2vtt|uvtt)$/i.test(String(fileName || '').trim());
}

function parseHexRgb(rawColor) {
  const clean = String(rawColor || '').trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6,8}$/i.test(clean)) return null;
  const rgbHex = clean.length === 8 ? clean.slice(2) : clean;
  return {
    r: parseInt(rgbHex.slice(0, 2), 16),
    g: parseInt(rgbHex.slice(2, 4), 16),
    b: parseInt(rgbHex.slice(4, 6), 16)
  };
}

export function mapUvttColorToTone(rawColor) {
  const rgb = parseHexRgb(rawColor);
  if (!rgb) return 'warm';
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const s = max === 0 ? 0 : d / max;
  if (s < 0.16) return 'neutral';

  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  if (h < 18 || h >= 335) return 'danger';
  if (h < 70) return 'warm';
  if (h >= 160 && h < 255) return 'cool';
  if (h >= 255 && h < 335) return 'magic';
  return 'neutral';
}

export function inferUvttAmbient(environment = {}, lightCount = 0) {
  const rgb = parseHexRgb(environment?.ambient_light);
  if (rgb) {
    const lum = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
    if (lum < 0.22) return 'darkness';
    if (lum < 0.58) return 'night';
    return 'day';
  }
  if (environment?.baked_lighting === false && lightCount > 0) return 'night';
  return 'day';
}

export function parseUvttDataUrl(rawImage) {
  const clean = String(rawImage || '').trim();
  if (!clean) return '';
  if (clean.startsWith('data:image/')) return clean;
  let mime = 'image/png';
  if (clean.startsWith('/9j/')) mime = 'image/jpeg';
  else if (clean.startsWith('UklGR')) mime = 'image/webp';
  return `data:${mime};base64,${clean}`;
}

export function parseUvttMap(
  rawInput,
  { fileName = '', worldWidth = 2400, worldHeight = 1600, metersPerUnit = 1.5, idPrefix = 'uvtt' } = {}
) {
  let data = rawInput;
  if (typeof rawInput === 'string') {
    try {
      data = JSON.parse(rawInput);
    } catch (_) {
      throw new Error('El archivo UVTT no contiene un JSON válido.');
    }
  }
  if (!data || typeof data !== 'object') {
    throw new Error('El archivo UVTT no contiene un objeto válido.');
  }

  const res = data.resolution;
  const cols = Number(res?.map_size?.x);
  const rows = Number(res?.map_size?.y);
  if (!Number.isFinite(cols) || cols <= 0 || !Number.isFinite(rows) || rows <= 0) {
    throw new Error('El archivo UVTT no incluye resolution.map_size válido.');
  }

  const imageDataUrl = parseUvttDataUrl(data.image);
  if (!imageDataUrl) {
    throw new Error('El archivo UVTT no contiene datos de imagen.');
  }

  const ppg = Number(res?.pixels_per_grid) > 0 ? Number(res.pixels_per_grid) : 70;
  const imageWidth = Math.round(cols * ppg);
  const imageHeight = Math.round(rows * ppg);
  const bounds = computeMapContentBounds(imageWidth, imageHeight, worldWidth, worldHeight);

  const originX = Number(res?.map_origin?.x) || 0;
  const originY = Number(res?.map_origin?.y) || 0;
  const toStage = (pt) => ({
    x: round2(bounds.x + ((Number(pt?.x) - originX) / cols) * bounds.width),
    y: round2(bounds.y + ((Number(pt?.y) - originY) / rows) * bounds.height)
  });

  const rawCellSize = bounds.width / cols;
  const grid = normalizeGridConfig({
    type: 'square',
    cellSize: rawCellSize,
    metersPerUnit,
    offsetX: wrapModulo(bounds.x, rawCellSize),
    offsetY: wrapModulo(bounds.y, rawCellSize),
    snap: true
  });

  const walls = [];
  let wallCount = 0;
  let terrainCount = 0;
  let doorCount = 0;

  const pushPolylineWalls = (polylines, kind) => {
    if (!Array.isArray(polylines)) return;
    for (const poly of polylines) {
      if (!Array.isArray(poly) || poly.length < 2) continue;
      for (let i = 0; i < poly.length - 1; i++) {
        const a = toStage(poly[i]);
        const b = toStage(poly[i + 1]);
        if (Math.hypot(b.x - a.x, b.y - a.y) < 1) continue;
        const idx = walls.length;
        walls.push(
          normalizeWall({
            id: `${idPrefix}-${kind === 'terrain' ? 't' : 'w'}-${idx}`,
            x1: a.x,
            y1: a.y,
            x2: b.x,
            y2: b.y,
            kind,
            door: 'none',
            open: false,
            locked: false
          })
        );
        if (kind === 'terrain') terrainCount += 1;
        else wallCount += 1;
      }
    }
  };

  pushPolylineWalls(data.line_of_sight, 'wall');
  pushPolylineWalls(data.objects_line_of_sight, 'terrain');

  if (Array.isArray(data.portals)) {
    for (const portal of data.portals) {
      const bnds = portal?.bounds;
      if (!Array.isArray(bnds) || bnds.length < 2) continue;
      const a = toStage(bnds[0]);
      const b = toStage(bnds[1]);
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1) continue;
      walls.push(
        normalizeWall({
          id: `${idPrefix}-p-${walls.length}`,
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          kind: 'wall',
          door: 'normal',
          open: portal.closed === false,
          locked: false
        })
      );
      doorCount += 1;
    }
  }

  const rawLights = Array.isArray(data.lights) ? data.lights : [];
  const mapLights = [];
  for (const light of rawLights) {
    if (!light?.position) continue;
    const pos = toStage(light.position);
    const rangeCells = Number(light.range) > 0 ? Number(light.range) : 4;
    mapLights.push(
      normalizeMapLight({
        id: `${idPrefix}-l-${mapLights.length}`,
        x: pos.x,
        y: pos.y,
        radiusMeters: rangeCells * (Number(metersPerUnit) || 1.5),
        tone: mapUvttColorToTone(light.color),
        enabled: true,
        animation: 'steady'
      })
    );
  }

  const ambient = normalizeAmbientLight(inferUvttAmbient(data.environment, rawLights.length), 'day');
  const cleanName = String(fileName || '').replace(/\.(dd2vtt|uvtt)$/i, '').trim() || 'Mapa UVTT';

  return {
    name: cleanName,
    imageDataUrl,
    imageWidth,
    imageHeight,
    bounds,
    grid,
    walls,
    mapLights,
    ambient,
    stats: {
      wallCount,
      terrainCount,
      doorCount,
      lightCount: mapLights.length
    }
  };
}
