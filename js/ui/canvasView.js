import { Selector } from '../core/selector.js?v=20261220a1';
import { CanvasAtmosphereViewMethods } from './canvasAtmosphereView.js?v=20261220a1';
import { CanvasLightingViewMethods } from './canvasLightingView.js?v=20261220a1';
import { CanvasPinsAndDoorsViewMethods } from './canvasPinsAndDoorsView.js?v=20261220a1';
import { Service } from '../core/service.js?v=20261220a1';
import { fillFogMist } from '../utils/fogShader.js?v=20261220a1';

import { drawGridOverlay } from '../utils/gridGeometry.js?v=20261220a1';
import {
  resolveAmbientShadowVector,
  resolveCanvasLightingPlan
} from '../utils/lightingModel.js?v=20261220a1';

import {
  buildWallShadowCacheKey,
  collectWallShadowSegments,
  computeActiveMapBounds,
  getLightingTemperaturePalette,
  getSurfaceGrainDataUrl,
  resolveGridBlendConfig
} from '../utils/tabletopMaterial.js?v=20261220a1';
import {
  isWallDoor,
  isWallSecretDoor,
  shouldShowWallBlueprint
} from '../utils/wallGeometry.js?v=20261220a1';

const EXPLORED_W = 600;
const EXPLORED_H = 400;
const EXPLORED_SCALE = EXPLORED_W / 2400;

function clipToActiveMapBounds(ctx, bounds) {
  if (!ctx || !bounds) return false;
  if (bounds.x <= 0 && bounds.y <= 0 && bounds.width >= 2400 && bounds.height >= 1600) {
    return false;
  }
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(bounds.x, bounds.y, bounds.width, bounds.height, 8);
  } else {
    ctx.rect(bounds.x, bounds.y, bounds.width, bounds.height);
  }
  ctx.clip();
  return true;
}

export function drawPresetMapBackground(ctx, _mapId, bgColor = '#0f172a') {
  ctx.clearRect(0, 0, 2400, 1600);
  const safeBg = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(bgColor || '').trim())
    ? String(bgColor).trim()
    : '#0f172a';
  ctx.fillStyle = safeBg;
  ctx.fillRect(0, 0, 2400, 1600);
}

/**
 * Canvas, Fog of War, Map Notes & Vector Overlay rendering methods mixed into View.
 */
export const CanvasViewMethods = {
  ...CanvasAtmosphereViewMethods,
  ...CanvasLightingViewMethods,
  ...CanvasPinsAndDoorsViewMethods,
  getExploredContext() {
    if (!this.exploredCanvas && typeof document !== 'undefined') {
      this.exploredCanvas = document.createElement('canvas');
      this.exploredCanvas.width = EXPLORED_W;
      this.exploredCanvas.height = EXPLORED_H;
    }
    return this.exploredCanvas ? this.exploredCanvas.getContext('2d', { willReadFrequently: true }) : null;
  },

  _setCanvasActive(canvas, active, w = 2400, h = 1600) {
    if (!canvas) return false;
    if (!active) {
      canvas.classList?.add('hidden');
      if (canvas.width !== 1 || canvas.height !== 1) {
        canvas.width = 1;
        canvas.height = 1;
      }
      return false;
    }
    canvas.classList?.remove('hidden');
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return true;
  },

  syncFogCanvasResolution() {
    const res = this.getFogResolution();
    const fogCanvas = this.els?.fogCanvas;
    if (fogCanvas && (fogCanvas.width !== res.width || fogCanvas.height !== res.height)) {
      fogCanvas.width = res.width;
      fogCanvas.height = res.height;
      this._fogBaseCacheKey = null;
      this._fogStaticReady = false;
      this._darknessStaticReady = false;
    }
    return res;
  },

  /**
   * Pre-caches the profile-sized base fog mist + cool night glaze per (theme, opacity, resolution)
   * so drawFogCanvas blits it in one drawImage instead of 2 full-canvas passes every frame.
   */
  getFogBaseCanvas(theme, opacity) {
    if (typeof document === 'undefined') return null;
    const res = this.getFogResolution();
    const key = `${theme || 'slate'}|${Number(opacity).toFixed(2)}|${res.width}x${res.height}`;
    if (this._fogBaseCanvas && this._fogBaseCacheKey === key) {
      return this._fogBaseCanvas;
    }
    if (!this._fogBaseCanvas) {
      this._fogBaseCanvas = document.createElement('canvas');
    }
    if (this._fogBaseCanvas.width !== res.width || this._fogBaseCanvas.height !== res.height) {
      this._fogBaseCanvas.width = res.width;
      this._fogBaseCanvas.height = res.height;
    }
    const bctx = this._fogBaseCanvas.getContext('2d');
    bctx.clearRect(0, 0, res.width, res.height);
    bctx.save();
    bctx.scale(res.scale, res.scale);
    fillFogMist(bctx, 2400, 1600, { opacity });
    bctx.restore();
    const tempPalette = getLightingTemperaturePalette(theme);
    bctx.save();
    bctx.globalCompositeOperation = 'source-atop';
    bctx.fillStyle = tempPalette.coolGlazeColor;
    bctx.fillRect(0, 0, res.width, res.height);
    bctx.restore();
    this._fogBaseCacheKey = key;
    return this._fogBaseCanvas;
  },

  scheduleFogRedraw(state) {
    this._pendingFogState = state || Service.state;
    if (this._fogRafId != null) return;
    const raf = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
      ? window.requestAnimationFrame.bind(window)
      : null;
    if (!raf) {
      const st = this._pendingFogState;
      this._pendingFogState = null;
      this.drawFogCanvas(st);
      return;
    }
    this._fogRafId = raf(() => {
      this._fogRafId = null;
      const st = this._pendingFogState || Service.state;
      this._pendingFogState = null;
      this.drawFogCanvas(st);
    });
  },

  clearExploredMemory() {
    if (this._saveExploredTimer) {
      clearTimeout(this._saveExploredTimer);
      this._saveExploredTimer = null;
    }
    const ectx = this.getExploredContext();
    if (ectx) {
      ectx.clearRect(0, 0, EXPLORED_W, EXPLORED_H);
    }
    this._exploredHasPixels = false;
    this._exploredAlphaCache = null;
    this._exploredLoadSeq = (this._exploredLoadSeq || 0) + 1;
    this._loadedExploredKey = Service.getActiveSceneKey();
    this._loadedExploredRev = Number(Service.state?.exploredRev) || 0;
  },

  exportExploredMaskDataUrl() {
    if (!this.exploredCanvas || !this._exploredHasPixels) return '';
    try {
      return this.exploredCanvas.toDataURL('image/png');
    } catch (_) {
      return '';
    }
  },

  syncExploredMemoryFromState(state) {
    if (!state || typeof document === 'undefined') return;
    if (!this.exploredCanvas) {
      this.exploredCanvas = document.createElement('canvas');
      this.exploredCanvas.width = EXPLORED_W;
      this.exploredCanvas.height = EXPLORED_H;
    }
    const key = Service.getActiveSceneKey();
    const rev = Number(state.exploredRev) || 0;
    const mask = String(state.exploredMask || '');
    const sameScene = key === this._loadedExploredKey && rev === this._loadedExploredRev;
    if (sameScene && (!mask || this._exploredHasPixels)) {
      if (!this._exploredLoadPromise) this._exploredLoadPromise = Promise.resolve();
      return this._exploredLoadPromise;
    }

    if (!sameScene) {
      if (this._saveExploredTimer) {
        clearTimeout(this._saveExploredTimer);
        this._saveExploredTimer = null;
      }
      this.getExploredContext()?.clearRect(0, 0, EXPLORED_W, EXPLORED_H);
      this._exploredHasPixels = false;
      this._exploredAlphaCache = null;
      this._loadedExploredKey = key;
      this._loadedExploredRev = rev;
    }

    const seq = (this._exploredLoadSeq = (this._exploredLoadSeq || 0) + 1);
    if (mask && (mask.startsWith('data:image/') || mask.startsWith('blob:'))) {
      this._exploredLoadPromise = new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          if (seq !== this._exploredLoadSeq || !this.exploredCanvas) {
            resolve();
            return;
          }
          const ectx = this.getExploredContext();
          ectx.drawImage(img, 0, 0, EXPLORED_W, EXPLORED_H);
          this._exploredHasPixels = true;
          this._exploredAlphaCache = null;
          this.drawFogCanvas(Service.state);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = mask;
      });
      return this._exploredLoadPromise;
    }
    this._exploredLoadPromise = Promise.resolve();
    return this._exploredLoadPromise;
  },

  scheduleSaveExploredMask() {
    if (Service.state.role !== 'gm' || Service.state.rememberExplored === false) return;
    if (this._saveExploredTimer) clearTimeout(this._saveExploredTimer);
    this._saveExploredTimer = setTimeout(() => {
      this._saveExploredTimer = null;
      const url = this.exportExploredMaskDataUrl();
      if (url) Service.saveActiveExploredMask(url);
    }, 450);
  },

  ensureBoardGrainLayer() {
    const el = this.els?.boardGrainLayer;
    if (!el || this._boardGrainReady) return;
    const url = getSurfaceGrainDataUrl(128);
    if (!url) return;
    el.style.backgroundImage = `url("${url}")`;
    this._boardGrainReady = true;
  },

  getActiveMapBounds(state) {
    if (state?.mapId === 'custom') {
      const img = this.els?.customMapImg;
      const loaded = Service.loadedMapImage;
      const iw = (img && img.complete && img.naturalWidth > 0 ? img.naturalWidth : 0) || loaded?.naturalWidth || loaded?.width || 0;
      const ih = (img && img.complete && img.naturalHeight > 0 ? img.naturalHeight : 0) || loaded?.naturalHeight || loaded?.height || 0;
      if (iw > 0 && ih > 0) {
        return computeActiveMapBounds(iw, ih, 2400, 1600);
      }
    }
    return { x: 0, y: 0, width: 2400, height: 1600 };
  },

  syncBoardBoundsToDom(state) {
    const bounds = this.getActiveMapBounds(state);
    const key = `${bounds.x},${bounds.y},${bounds.width},${bounds.height}`;
    const changed = this._activeMapBoundsKey !== key;
    this._activeMapBoundsKey = key;
    this._activeMapBounds = bounds;
    const wl = this.els?.worldLayer;
    if (wl && wl.style) {
      wl.style.setProperty('--map-x', `${bounds.x}px`);
      wl.style.setProperty('--map-y', `${bounds.y}px`);
      wl.style.setProperty('--map-w', `${bounds.width}px`);
      wl.style.setProperty('--map-h', `${bounds.height}px`);
    }
    return { bounds, changed };
  },

  drawMapCanvas(state) {
    this.ensureBoardGrainLayer();
    const isNarrative = Selector.isNarrativeScene(state);
    this.els.stage?.classList.toggle('is-narrative', isNarrative);
    const customSrc = state.mapId === 'custom' ? (state.customMapUrl || Service.loadedMapImage?.src || '') : '';

    if (isNarrative) {
      if (this.els.narrativeBackdropLayer) {
        this.els.narrativeBackdropLayer.classList.remove('hidden');
        this.els.narrativeBackdropLayer.dataset.ambient = Selector.getActiveAmbientLight(state);
      }
      if (this.els.narrativeBackdropImg) {
        if (customSrc) {
          if (this.els.narrativeBackdropImg.getAttribute('src') !== customSrc) {
            this.els.narrativeBackdropImg.src = customSrc;
          }
          this.els.narrativeBackdropImg.classList.remove('hidden');
        } else {
          this.els.narrativeBackdropImg.classList.add('hidden');
          this.els.narrativeBackdropImg.removeAttribute('src');
        }
      }
      if (this.els.customMapImg) {
        this.els.customMapImg.classList.add('hidden');
        this.els.customMapImg.removeAttribute('src');
      }
      this._setCanvasActive(this.els.mapCanvas, false);
      this.syncSceneAtmosphere?.(state);
      this.syncWeatherOverlay?.(state);
      return;
    }

    if (this.els.narrativeBackdropLayer) {
      this.els.narrativeBackdropLayer.classList.add('hidden');
      this.els.narrativeBackdropLayer.dataset.ambient = 'day';
    }

    if (customSrc && this.els.customMapImg) {
      this._setCanvasActive(this.els.mapCanvas, false);
      if (!this._customMapAtmoBound) {
        this._customMapAtmoBound = true;
        this.els.customMapImg.addEventListener('load', () => {
          this._lastAtmoKey = '';
          this.syncSceneAtmosphere?.(Service.state);
          const { changed } = this.syncBoardBoundsToDom(Service.state);
          if (changed) {
            this.drawWallShadowCanvas?.(Service.state);
            this.drawGridCanvas?.(Service.state);
            this.drawFogCanvas?.(Service.state);
          }
        });
      }
      if (this.els.customMapImg.getAttribute('src') !== customSrc) {
        this.els.customMapImg.src = customSrc;
      }
      this.els.customMapImg.classList.remove('hidden');
      this.syncBoardBoundsToDom(state);
      this.syncSceneAtmosphere?.(state);
      this.syncWeatherOverlay?.(state);
      return;
    }
    if (this.els.customMapImg) {
      this.els.customMapImg.classList.add('hidden');
      this.els.customMapImg.removeAttribute('src');
    }

    this._setCanvasActive(this.els.mapCanvas, true, 2400, 1600);
    const ctx = this.els.mapCanvas.getContext('2d');
    const activeScene = (state.customMaps || []).find((m) => m.key === state.activeMapKey);
    drawPresetMapBackground(ctx, state.mapId, state.sceneBgColor || activeScene?.bgColor || '#0f172a');
    this.syncBoardBoundsToDom(state);
    this.syncSceneAtmosphere?.(state);
    this.syncWeatherOverlay?.(state);
  },

  drawWallShadowCanvas(state) {
    const canvas = this.els?.wallShadowCanvas;
    if (!canvas) return;
    const enabled = this.isDynamicShadowsEnabled?.() !== false;
    const ambientDir = resolveAmbientShadowVector(Selector.getActiveAmbientLight(state));
    const bounds = this.getActiveMapBounds(state);
    const cacheKey = buildWallShadowCacheKey(state.walls, ambientDir, enabled, bounds);
    if (this._lastWallShadowKey === cacheKey) return;
    this._lastWallShadowKey = cacheKey;

    const segments = enabled ? collectWallShadowSegments(state.walls) : [];
    if (!enabled || segments.length === 0) {
      this._setCanvasActive(canvas, false);
      return;
    }
    this._setCanvasActive(canvas, true, 2400, 1600);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 2400, 1600);

    const ox = Math.round((Number(ambientDir.x) || -0.28) * 14 * 10) / 10;
    const oy = Math.round((Number(ambientDir.y) || 0.36) * 14 * 10) / 10;

    const traceKind = (isDoor, dx = 0, dy = 0) => {
      ctx.beginPath();
      for (const seg of segments) {
        if (seg.isDoor !== isDoor) continue;
        ctx.moveTo(seg.x1 + dx, seg.y1 + dy);
        ctx.lineTo(seg.x2 + dx, seg.y2 + dy);
      }
      ctx.stroke();
    };

    const hasWalls = segments.some((s) => !s.isDoor);
    const hasDoors = segments.some((s) => s.isDoor);

    ctx.save();
    clipToActiveMapBounds(ctx, bounds);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const passes = [
      { width: 32, color: 'rgba(4, 9, 20, 0.13)', dx: ox, dy: oy },
      { width: 20, color: 'rgba(4, 8, 18, 0.21)', dx: ox * 0.35, dy: oy * 0.35 },
      { width: 9, color: 'rgba(2, 5, 12, 0.30)', dx: 0, dy: 0 }
    ];

    if (hasWalls) {
      for (const p of passes) {
        ctx.lineWidth = p.width;
        ctx.strokeStyle = p.color;
        traceKind(false, p.dx, p.dy);
      }
    }
    if (hasDoors) {
      for (const p of passes) {
        ctx.lineWidth = Math.round(p.width * 0.72);
        ctx.strokeStyle = p.color;
        traceKind(true, p.dx * 0.65, p.dy * 0.65);
      }
    }
    ctx.restore();
  },

  drawGridCanvas(state) {
    const canvas = this.els.gridCanvas;
    if (!canvas) return;
    const g = state.grid || {};
    const bounds = this.getActiveMapBounds(state);
    const isOff = g.type === 'none' || Number(g.opacity) <= 0;
    const gridKey = isOff
      ? 'off'
      : `${g.type}|${g.cellSize}|${g.offsetX}|${g.offsetY}|${g.opacity}|${g.color}|${state.theme}|${bounds.x},${bounds.y},${bounds.width},${bounds.height}`;
    if (this._lastGridCacheKey === gridKey) return;
    this._lastGridCacheKey = gridKey;

    if (isOff) {
      this._setCanvasActive(canvas, false);
      return;
    }
    this._setCanvasActive(canvas, true, 2400, 1600);

    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 2400, 1600);
    const blend = resolveGridBlendConfig(state.grid, state.theme);
    if (canvas.style) {
      canvas.style.mixBlendMode = blend.mixBlendMode;
    }
    ctx.save();
    clipToActiveMapBounds(ctx, bounds);
    drawGridOverlay(ctx, state.grid, {
      width: 2400,
      height: 1600,
      theme: state.theme,
      dualInk: blend.dualInk,
      darkStroke: blend.darkStroke,
      lightStroke: blend.lightStroke
    });
    ctx.restore();
  },

  drawStrokesCanvas(state) {
    const canvas = this.els.drawCanvas;
    if (!canvas) return;
    const strokes = Array.isArray(state.strokes) ? state.strokes : [];
    if (strokes.length === 0) {
      this._setCanvasActive(canvas, false);
      return;
    }
    this._setCanvasActive(canvas, true, 2400, 1600);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 2400, 1600);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6;

    for (const stroke of strokes) {
      if (!stroke.points || stroke.points.length < 2) continue;
      ctx.strokeStyle = stroke.color || '#ef4444';
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
      ctx.stroke();
    }
  },

  isPointExplored(wx, wy) {
    if (!this.exploredCanvas || !this._exploredHasPixels) return false;
    const ex = Math.max(0, Math.min(EXPLORED_W - 1, Math.round(Number(wx) * EXPLORED_SCALE)));
    const ey = Math.max(0, Math.min(EXPLORED_H - 1, Math.round(Number(wy) * EXPLORED_SCALE)));
    try {
      const ectx = this.getExploredContext();
      if (!ectx) return false;
      if (!this._exploredAlphaCache) {
        const full = ectx.getImageData(0, 0, EXPLORED_W, EXPLORED_H)?.data;
        if (full && full.length >= EXPLORED_W * EXPLORED_H * 4) {
          this._exploredAlphaCache = full;
        }
      }
      if (this._exploredAlphaCache) {
        return this._exploredAlphaCache[(ey * EXPLORED_W + ex) * 4 + 3] > 24;
      }
      const data = ectx.getImageData(ex, ey, 1, 1).data;
      return data[3] > 24;
    } catch (_) {
      return false;
    }
  },

  drawFogCanvas(
    state,
    nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now(),
    { fromAnimLoop = false, precomputedLightPolys = null } = {}
  ) {
    const res = this.syncFogCanvasResolution();
    const fogCanvas = this.els?.fogCanvas;
    if (!fogCanvas) return;
    const ctx = fogCanvas.getContext?.('2d');
    if (!ctx) return;
    const fogW = fogCanvas.width || res.width;
    const fogH = fogCanvas.height || res.height;
    ctx.clearRect(0, 0, fogW, fogH);

    const useDynamic = Boolean(state.dynamicLighting);
    const rememberExplored = state.rememberExplored !== false;
    const ambientId = Selector.getActiveAmbientLight(state);
    const lightPolys = Array.isArray(precomputedLightPolys)
      ? precomputedLightPolys
      : Selector.getActiveLightPolygons(state);
    this._syncLightAnimationLoop(state, lightPolys, { fromAnimLoop });
    const plan = resolveCanvasLightingPlan({
      dynamicLighting: useDynamic,
      ambient: ambientId,
      role: state.role,
      hasActiveLights: lightPolys.length > 0,
      showBlueprint: false,
      hasAnyDoors: false
    });

    if (!plan.shouldRender) return;

    const bounds = this.getActiveMapBounds(state);
    ctx.save();
    ctx.scale(fogW / 2400, fogH / 1600);
    clipToActiveMapBounds(ctx, bounds);

    let visSources = [];
    if (useDynamic) {
      visSources = Selector.getAlliedVisibilityPolygons(state);
      const staticFog = this.getStaticFogCanvas();
      const fctx = staticFog?.getContext?.('2d') || null;
      const fogTarget = fctx || ctx;

      if (!fctx || !fromAnimLoop || !this._fogStaticReady) {
        if (fctx) fctx.clearRect(0, 0, res.width, res.height);

        // 1. Actualizar capa persistente de memoria explorada (omitida en ticks de animación)
        if (!fromAnimLoop && rememberExplored && this.exploredCanvas && visSources.length > 0) {
          const ectx = this.getExploredContext();
          ectx.save();
          ectx.scale(EXPLORED_SCALE, EXPLORED_SCALE);
          ectx.fillStyle = '#ffffff';
          for (const src of visSources) {
            if (!src.poly || src.poly.length < 3) continue;
            const selfRadius = plan.restrictExploredToLit
              ? Math.max(src.clearRadiusPx || 0, src.darkvisionRadiusPx || 0)
              : src.radius;
            if (selfRadius > 0) {
              ectx.save();
              this._tracePolyPath(ectx, src.poly);
              if (src.fullMapSight && !plan.restrictExploredToLit) {
                ectx.fill();
              } else {
                ectx.clip();
                ectx.beginPath();
                ectx.arc(src.token.x, src.token.y, selfRadius * 0.92, 0, Math.PI * 2);
                ectx.fill();
              }
              ectx.restore();
            }
            if (plan.restrictExploredToLit && lightPolys.length > 0) {
              for (const lp of lightPolys) {
                if (!(lp.radiusPx > 0) || !lp.poly || lp.poly.length < 3) continue;
                ectx.save();
                this._tracePolyPath(ectx, src.poly);
                ectx.clip();
                this._tracePolyPath(ectx, lp.poly);
                ectx.clip();
                ectx.beginPath();
                ectx.arc(lp.x, lp.y, lp.radiusPx * 0.92, 0, Math.PI * 2);
                ectx.fill();
                ectx.restore();
              }
            }
          }
          ectx.restore();
          this._exploredHasPixels = true;
          this._exploredAlphaCache = null;
          this.scheduleSaveExploredMask();
        }

        // 2. Cubrir el tablero con niebla de guerra procedural pre-cacheada (60% GM, 100% Jugador)
        const fogOpacity = state.role === 'gm' ? 0.60 : 1;
        const baseFog = this.getFogBaseCanvas(state.theme, fogOpacity);
        if (baseFog) {
          fogTarget.drawImage(baseFog, 0, 0, fctx ? res.width : 2400, fctx ? res.height : 1600);
        } else {
          fogTarget.save();
          if (fctx) fogTarget.scale(res.scale, res.scale);
          fillFogMist(fogTarget, 2400, 1600, { opacity: fogOpacity });
          fogTarget.restore();
        }

        // 3. Revelar en penumbra las zonas previamente exploradas (upscale bilineal 600x400 -> res.width x res.height)
        if (rememberExplored && this.exploredCanvas && this._exploredHasPixels) {
          fogTarget.save();
          fogTarget.globalCompositeOperation = 'destination-out';
          fogTarget.globalAlpha = state.role === 'gm' ? 0.36 : 0.26;
          fogTarget.imageSmoothingEnabled = true;
          fogTarget.imageSmoothingQuality = 'low';
          fogTarget.drawImage(this.exploredCanvas, 0, 0, fctx ? res.width : 2400, fctx ? res.height : 1600);
          fogTarget.restore();
        }

        // 4. Recortar visión/luz dinámica activa (directo en Alto, o con softMask offscreen en Equilibrado/Ligero)
        if (visSources.length > 0) {
          const softMask = this.getSoftMaskCanvas();
          const mctx = softMask?.getContext?.('2d') || null;
          const cutCtx = mctx || fogTarget;
          if (mctx) {
            mctx.clearRect(0, 0, res.softMaskWidth, res.softMaskHeight);
            mctx.save();
            mctx.scale(res.softMaskScale, res.softMaskScale);
          } else {
            fogTarget.save();
            if (fctx) fogTarget.scale(res.scale, res.scale);
            fogTarget.globalCompositeOperation = 'destination-out';
          }
          for (const src of visSources) {
            if (!src.poly || src.poly.length < 3) continue;
            cutCtx.save();
            this._tracePolyPath(cutCtx, src.poly);
            if (src.fullMapSight) {
              cutCtx.fillStyle = '#000000';
              cutCtx.fill();
            } else {
              cutCtx.clip();
              const grad = cutCtx.createRadialGradient(
                src.token.x,
                src.token.y,
                src.radius * 0.18,
                src.token.x,
                src.token.y,
                src.radius
              );
              grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
              grad.addColorStop(0.58, 'rgba(0, 0, 0, 0.99)');
              grad.addColorStop(0.82, 'rgba(0, 0, 0, 0.72)');
              grad.addColorStop(0.94, 'rgba(0, 0, 0, 0.25)');
              grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
              cutCtx.fillStyle = grad;
              cutCtx.beginPath();
              cutCtx.arc(src.token.x, src.token.y, src.radius, 0, Math.PI * 2);
              cutCtx.fill();
            }
            cutCtx.restore();
          }
          if (mctx) {
            mctx.restore();
            fogTarget.save();
            fogTarget.globalCompositeOperation = 'destination-out';
            fogTarget.imageSmoothingEnabled = true;
            fogTarget.imageSmoothingQuality = 'low';
            fogTarget.drawImage(softMask, 0, 0, fctx ? res.width : 2400, fctx ? res.height : 1600);
            fogTarget.restore();
          } else {
            fogTarget.restore();
          }
        }
        if (fctx) this._fogStaticReady = true;
      }

      if (fctx) {
        ctx.drawImage(staticFog, 0, 0, 2400, 1600);
      }

      // 5. Luz ambiental + luces fijas/de token compuestas DETRÁS de la niebla (anti-spoiler Luz ∩ LoS)
      if (plan.useDarknessMask || lightPolys.length > 0) {
        const ambientCanvas = this._renderAmbientLightLayer(state, plan, visSources, lightPolys, nowMs, {
          fromAnimLoop
        });
        if (ambientCanvas) {
          ctx.save();
          ctx.globalCompositeOperation = 'destination-over';
          ctx.drawImage(ambientCanvas, 0, 0, 2400, 1600);
          ctx.restore();
        }
      }
    } else if (plan.useDarknessMask || lightPolys.length > 0) {
      const ambientCanvas = this._renderAmbientLightLayer(state, plan, [], lightPolys, nowMs, { fromAnimLoop });
      if (ambientCanvas) {
        ctx.drawImage(ambientCanvas, 0, 0, 2400, 1600);
      }
    }

    ctx.restore();
    if (!fromAnimLoop && useDynamic) {
      this.renderVectorOverlay?.(state);
    }
  },

  /**
   * Captures the current tabletop viewport (without HUD/menus/drawers) scaled to ~1/4
   * of viewport area in WebP format, preserving dynamic fog so players cannot see hidden rooms.
   */
  captureTableSnapshotDataUrl() {
    const state = Service.state;
    const stage = this.els.vttStage;
    const rect = stage?.getBoundingClientRect?.() || { width: window.innerWidth || 1280, height: window.innerHeight || 720 };
    const vw = Math.max(1, rect.width || window.innerWidth || 1280);
    const vh = Math.max(1, rect.height || window.innerHeight || 720);
    const { width: outW, height: outH } = Selector.computeQuarterViewportDimensions(vw, vh);

    const renderComposite = (allowExternalImgs) => {
      const out = document.createElement('canvas');
      out.width = outW;
      out.height = outH;
      const ctx = out.getContext('2d');
      if (!ctx) return '';

      const bgColor = getComputedStyle(document.documentElement).getPropertyValue('--bg-canvas')?.trim() || '#0b1220';
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, outW, outH);

      const cam = state.camera || { x: 0, y: 0, zoom: 1 };
      const sx = outW / vw;
      const sy = outH / vh;
      ctx.save();
      ctx.scale(sx, sy);
      ctx.translate(Number(cam.x) || 0, Number(cam.y) || 0);
      ctx.scale(Number(cam.zoom) || 1, Number(cam.zoom) || 1);

      const customImg = this.els.customMapImg;
      const hasCustomMap = state.mapId === 'custom' && customImg && !customImg.classList.contains('hidden') && customImg.complete && customImg.naturalWidth > 0;
      const isDataUrl = (u) => String(u || '').startsWith('data:');
      if (hasCustomMap && (allowExternalImgs || isDataUrl(customImg.src))) {
        const mb = this.getActiveMapBounds(state);
        ctx.drawImage(customImg, mb.x, mb.y, mb.width, mb.height);
      } else if (this.els.mapCanvas && !this.els.mapCanvas.classList?.contains('hidden') && this.els.mapCanvas.width > 1) {
        ctx.drawImage(this.els.mapCanvas, 0, 0, 2400, 1600);
      }
      if (this.els.wallShadowCanvas && !this.els.wallShadowCanvas.classList?.contains('hidden') && this.els.wallShadowCanvas.width > 1) {
        ctx.drawImage(this.els.wallShadowCanvas, 0, 0, 2400, 1600);
      }
      if (this.els.gridCanvas && !this.els.gridCanvas.classList?.contains('hidden') && this.els.gridCanvas.width > 1) {
        ctx.drawImage(this.els.gridCanvas, 0, 0, 2400, 1600);
      }
      if (this.els.drawCanvas && !this.els.drawCanvas.classList?.contains('hidden') && this.els.drawCanvas.width > 1) {
        ctx.drawImage(this.els.drawCanvas, 0, 0, 2400, 1600);
      }

      if (shouldShowWallBlueprint(state)) {
        for (const w of state.walls || []) {
          const isDoor = isWallDoor(w);
          const isSecret = isWallSecretDoor(w);
          ctx.save();
          ctx.strokeStyle = isDoor ? (w.open ? '#10b981' : (isSecret ? '#a855f7' : '#f59e0b')) : '#38bdf8';
          ctx.lineWidth = isDoor ? 5 : 4;
          ctx.lineCap = 'round';
          if (isDoor && w.open) ctx.setLineDash([8, 6]);
          ctx.beginPath();
          ctx.moveTo(w.x1, w.y1);
          ctx.lineTo(w.x2, w.y2);
          ctx.stroke();
          ctx.restore();
        }
      }

      const cs = state.grid?.cellSize || 60;
      const visibleTokens = Selector.getVisibleTokensForSeat(state);
      for (const tok of visibleTokens) {
        const radius = (cs * (tok.size || 1) * 0.84) / 2;
        ctx.save();
        ctx.beginPath();
        ctx.arc(tok.x, tok.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = tok.color || '#8b5cf6';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = tok.isAlly !== false ? '#f8fafc' : '#f43f5e';
        ctx.stroke();

        const domImg = this.els.tokensLayer?.querySelector(`[data-token-id="${CSS.escape(tok.id)}"] img`);
        if (domImg && domImg.complete && domImg.naturalWidth > 0 && (allowExternalImgs || isDataUrl(domImg.src))) {
          ctx.clip();
          ctx.drawImage(domImg, tok.x - radius, tok.y - radius, radius * 2, radius * 2);
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${Math.max(11, Math.round(radius * 0.72))}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(tok.name || '?').slice(0, 2).toUpperCase(), tok.x, tok.y);
        }
        ctx.restore();
      }

      if (state.dynamicLighting && this.els.fogCanvas) {
        ctx.drawImage(this.els.fogCanvas, 0, 0, 2400, 1600);
      }

      ctx.restore();
      return out.toDataURL('image/webp', 0.8);
    };

    try {
      return renderComposite(true);
    } catch (_) {
      try {
        return renderComposite(false);
      } catch (_err) {
        return '';
      }
    }
  }
};
