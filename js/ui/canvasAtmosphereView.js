/* ==========================================================================
   CANVAS ATMOSPHERE VIEW: PREWARM, SCENE TRANSITION CURTAIN & WEATHER OVERLAY
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261130a2';
import { Service } from '../core/service.js?v=20261130a2';
import { COMPENDIUM_MAPS } from '../data/compendium.js?v=20261130a2';
import { getFogMistCanvas } from '../utils/fogShader.js?v=20261130a2';
import {
  resolveSceneTransitionMeta,
  computeTransitionTimings
} from '../utils/sceneTransitionModel.js?v=20261130a2';
import {
  createWeatherSimulation,
  drawWeatherSimulation,
  normalizeWeatherType,
  resolveWeatherFrameBudget,
  stepWeatherSimulation
} from '../utils/weatherEngine.js?v=20261130a2';

export const CanvasAtmosphereViewMethods = {
  async prewarmActiveScene(state, decodeTimeoutMs = 700) {
    if (!state) return;
    const isNarrative = Selector.isNarrativeScene(state);
    const raceTimeout = (promise, ms) =>
      Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]);

    const decodeImgElement = (imgEl) => {
      if (!imgEl || !imgEl.getAttribute('src')) return Promise.resolve();
      if (typeof imgEl.decode === 'function') {
        return raceTimeout(imgEl.decode().catch(() => {}), decodeTimeoutMs);
      }
      return Promise.resolve();
    };

    if (Selector._visPolyCache instanceof Map) {
      Selector._visPolyCache.clear();
    }
    Selector._visPolyCacheWallsSig = '';
    Selector._activeLightPolysCache = null;
    Selector._activeLightPolysSig = '';

    const mapImg = isNarrative ? this.els?.narrativeBackdropImg : this.els?.customMapImg;
    const mapDecodePromise = state.mapId === 'custom' ? decodeImgElement(mapImg) : Promise.resolve();
    const fadeInPrewarmPromise =
      state.mapId === 'custom' &&
      this._prewarmMapDecodeUrl === state.customMapUrl &&
      this._prewarmMapDecodePromise
        ? raceTimeout(this._prewarmMapDecodePromise, decodeTimeoutMs)
        : Promise.resolve();
    const exploredMaskPromise = this._exploredLoadPromise
      ? raceTimeout(this._exploredLoadPromise, decodeTimeoutMs)
      : Promise.resolve();

    // Pre-decode unique token portraits in parallel (capped at 16 for low-spec CPUs)
    const uniqueTokenUrls = [];
    const seen = new Set();
    for (const tok of Array.isArray(state.tokens) ? state.tokens : []) {
      const url = String(tok?.imageUrl || '').trim();
      if (!url || seen.has(url)) continue;
      seen.add(url);
      uniqueTokenUrls.push(url);
      if (uniqueTokenUrls.length >= 16) break;
    }

    const tokenDecodes =
      typeof Image !== 'undefined'
        ? uniqueTokenUrls.map((url) =>
            raceTimeout(
              new Promise((resolve) => {
                const im = new Image();
                im.onload = () => (typeof im.decode === 'function' ? im.decode().then(resolve, resolve) : resolve());
                im.onerror = resolve;
                im.src = url;
              }),
              decodeTimeoutMs
            )
          )
        : [];

    await Promise.all([mapDecodePromise, fadeInPrewarmPromise, exploredMaskPromise, ...tokenDecodes]);

    if (
      state.mapId === 'custom' &&
      this._prewarmMapDecodeUrl === state.customMapUrl &&
      this._prewarmMapImg?.naturalWidth > 0 &&
      !Service.loadedMapImage?.naturalWidth
    ) {
      Service.loadedMapImage = this._prewarmMapImg;
    }

    // Single consolidated offscreen & tactical layer draw pass behind the curtain
    this.ensureBoardGrainLayer?.();
    if (!isNarrative) {
      getFogMistCanvas(512);
      const baseOpacity = state.role === 'gm' ? 0.45 : 0.85;
      this.getFogBaseCanvas?.(state.theme || 'slate', baseOpacity);
      this.syncBoardBoundsToDom?.(state);
      this.drawWallShadowCanvas?.(state);
      this.drawGridCanvas?.(state);
      this.drawFogCanvas?.(state);
    }
    this.drawZoneCanvas?.(state, { force: true });
    this.syncSceneAtmosphere?.(state);
    this.syncWeatherOverlay?.(state, { prewarmSteps: 45 });
  },

  _getTransitionTimings(isInitialLoad = false) {
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return computeTransitionTimings({ reducedMotion, isInitialLoad });
  },

  _prepareTransitionTitle(curtain, stateMetaSource) {
    const meta = resolveSceneTransitionMeta(stateMetaSource, COMPENDIUM_MAPS);
    if (this.els.sceneTransitionTitle) {
      this.els.sceneTransitionTitle.textContent = meta.title;
    }
    if (this.els.sceneTransitionSubtitle) {
      this.els.sceneTransitionSubtitle.textContent = meta.subtitle;
    }
    curtain.classList.remove('is-title-in', 'is-title-out');
    curtain.classList.add('is-title-reset');
    void curtain.offsetWidth;
    curtain.classList.remove('is-title-reset');
  },

  async beginSceneDarken(nextStatePreview) {
    const curtain = this.els?.sceneTransitionCurtain;
    if (!curtain) return;

    if (this._sceneTransitionWatchdog) {
      clearTimeout(this._sceneTransitionWatchdog);
      this._sceneTransitionWatchdog = null;
    }
    if (this._prewarmMapTimer) {
      clearTimeout(this._prewarmMapTimer);
      this._prewarmMapTimer = null;
    }

    const seq = (this._sceneTransitionSeq = (this._sceneTransitionSeq || 0) + 1);
    this._pendingTransitionSeq = seq;
    const timings = this._getTransitionTimings(false);
    this._prepareTransitionTitle(curtain, nextStatePreview);

    if (
      nextStatePreview?.mapId === 'custom' &&
      nextStatePreview?.customMapUrl &&
      typeof Image !== 'undefined'
    ) {
      const targetUrl = nextStatePreview.customMapUrl;
      this._prewarmMapDecodeUrl = targetUrl;
      this._prewarmMapDecodePromise = new Promise((resolve) => {
        this._prewarmMapTimer = setTimeout(() => {
          this._prewarmMapTimer = null;
          if (seq !== this._sceneTransitionSeq) {
            resolve();
            return;
          }
          const im = new Image();
          this._prewarmMapImg = im;
          im.onload = () => (typeof im.decode === 'function' ? im.decode().then(resolve, resolve) : resolve());
          im.onerror = resolve;
          im.src = targetUrl;
        }, 90);
      });
    } else {
      this._prewarmMapDecodeUrl = '';
      this._prewarmMapDecodePromise = null;
      this._prewarmMapImg = null;
    }

    curtain.classList.add('is-backdrop-visible');
    const titleDelay = Math.round(timings.fadeInMs * 0.35);
    setTimeout(() => {
      if (seq === this._sceneTransitionSeq) {
        curtain.classList.add('is-title-in');
      }
    }, titleDelay);

    // Safety watchdog: never allow the curtain to remain stuck if render doesn't follow
    this._sceneTransitionWatchdog = setTimeout(() => {
      if (seq === this._sceneTransitionSeq) {
        this._pendingTransitionSeq = 0;
        curtain.classList.remove('is-backdrop-visible', 'is-title-in', 'is-title-out');
      }
    }, timings.fadeInMs + 1500);

    await new Promise((resolve) => setTimeout(resolve, timings.fadeInMs));
  },

  async triggerSceneTransition(state, { isInitialLoad = false } = {}) {
    const curtain = this.els?.sceneTransitionCurtain;
    if (!curtain) return;

    if (this._sceneTransitionWatchdog) {
      clearTimeout(this._sceneTransitionWatchdog);
      this._sceneTransitionWatchdog = null;
    }

    const timings = this._getTransitionTimings(isInitialLoad);
    const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    let seq = 0;
    if (this._pendingTransitionSeq && this._pendingTransitionSeq === this._sceneTransitionSeq) {
      seq = this._pendingTransitionSeq;
      this._pendingTransitionSeq = 0;
    } else {
      seq = (this._sceneTransitionSeq = (this._sceneTransitionSeq || 0) + 1);
      this._pendingTransitionSeq = 0;
      this._prepareTransitionTitle(curtain, state);
      if (isInitialLoad) {
        curtain.classList.add('is-backdrop-instant', 'is-backdrop-visible');
      } else {
        curtain.classList.add('is-backdrop-visible');
      }
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          if (seq === this._sceneTransitionSeq) {
            curtain.classList.add('is-title-in');
          }
        });
      } else {
        curtain.classList.add('is-title-in');
      }
    }

    await Promise.all([this.prewarmActiveScene(state, timings.decodeTimeoutMs), delay(timings.minHoldMs)]);

    if (typeof requestAnimationFrame === 'function') {
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    }
    if (seq !== this._sceneTransitionSeq) return;

    if (curtain.classList.contains('is-backdrop-instant')) {
      curtain.classList.remove('is-backdrop-instant');
      const backdrop = curtain.querySelector?.('.portal-scene-curtain-backdrop');
      void (backdrop || curtain).offsetWidth;
    }
    curtain.classList.remove('is-backdrop-visible');
    await delay(timings.backdropFadeOutMs + timings.titleLingerMs);

    if (seq !== this._sceneTransitionSeq) return;
    curtain.classList.remove('is-title-in');
    curtain.classList.add('is-title-out');

    await delay(timings.titleFadeOutMs + 40);
    if (seq === this._sceneTransitionSeq) {
      curtain.classList.remove('is-title-out');
    }
  },

  syncWeatherOverlay(state, { prewarmSteps = 0 } = {}) {
    const canvas = this.els?.weatherCanvas;
    if (!canvas || typeof window === 'undefined') return;
    const weather = normalizeWeatherType(state?.sceneWeather);
    const mode = Selector.isNarrativeScene(state) ? 'narrative' : 'tactical';

    if (weather === 'none') {
      if (this._weatherRafId) {
        cancelAnimationFrame(this._weatherRafId);
        this._weatherRafId = 0;
      }
      this._weatherSim = null;
      this._weatherSimKey = '';
      canvas.classList.add('hidden');
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    if (!this._weatherResizeBound) {
      this._weatherResizeBound = true;
      window.addEventListener('resize', () => {
        if (Service.state && normalizeWeatherType(Service.state.sceneWeather) !== 'none') {
          this.syncWeatherOverlay(Service.state);
        }
      });
    }

    const gfx = this.getGraphicsProfile?.() || null;
    const budget = resolveWeatherFrameBudget(weather, { fpsScale: gfx?.weatherFpsScale ?? 1 });
    this._weatherMinFrameMs = budget.minFrameMs || 22;

    const w = Math.max(320, window.innerWidth || 1280);
    const h = Math.max(240, window.innerHeight || 800);
    const dpr = Math.min(window.devicePixelRatio || 1, budget.maxDpr || 1);
    this._weatherDpr = dpr;
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    canvas.classList.remove('hidden');

    const simKey = `${weather}|${mode}|${w}x${h}|${gfx?.tier || 'high'}`;
    if (this._weatherSimKey !== simKey || !this._weatherSim) {
      this._weatherSimKey = simKey;
      this._weatherSim = createWeatherSimulation({
        weather,
        mode,
        width: w,
        height: h,
        densityScale: gfx?.weatherDensityScale ?? 1
      });
      if (prewarmSteps > 0) {
        const steps = Math.min(60, Math.max(0, Math.trunc(prewarmSteps)));
        for (let i = 0; i < steps; i += 1) {
          stepWeatherSimulation(this._weatherSim, 1 / 30);
        }
      }
    }

    if (!this._weatherRafId) {
      let lastDrawTs = 0;
      const tick = (now) => {
        if (!this._weatherSim) {
          this._weatherRafId = 0;
          return;
        }
        const minFrameMs = this._weatherMinFrameMs || 22;
        if (!document.hidden && (lastDrawTs === 0 || now - lastDrawTs >= minFrameMs)) {
          const dt = lastDrawTs === 0 ? 1 / 60 : Math.min(0.05, Math.max(0.001, (now - lastDrawTs) / 1000));
          lastDrawTs = now;
          stepWeatherSimulation(this._weatherSim, dt);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const curDpr = this._weatherDpr || 1;
            ctx.save();
            ctx.setTransform(curDpr, 0, 0, curDpr, 0, 0);
            drawWeatherSimulation(ctx, this._weatherSim, { sprites: this.getWeatherSprites() });
            ctx.restore();
          }
        }
        this._weatherRafId = requestAnimationFrame(tick);
      };
      this._weatherRafId = requestAnimationFrame(tick);
    }
  },

  getWeatherSprites() {
    if (typeof document === 'undefined') return null;
    if (this._weatherSprites) return this._weatherSprites;

    const mistWisp = document.createElement('canvas');
    mistWisp.width = 128;
    mistWisp.height = 128;
    const mwCtx = mistWisp.getContext('2d');
    if (mwCtx) {
      const grad = mwCtx.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, 'rgba(203, 213, 225, 1)');
      grad.addColorStop(1, 'rgba(203, 213, 225, 0)');
      mwCtx.fillStyle = grad;
      mwCtx.fillRect(0, 0, 128, 128);
    }

    const mistGust = document.createElement('canvas');
    mistGust.width = 128;
    mistGust.height = 8;
    const mgCtx = mistGust.getContext('2d');
    if (mgCtx) {
      const grad = mgCtx.createLinearGradient(0, 0, 128, 0);
      grad.addColorStop(0, 'rgba(226, 232, 240, 0)');
      grad.addColorStop(0.5, 'rgba(226, 232, 240, 1)');
      grad.addColorStop(1, 'rgba(226, 232, 240, 0)');
      mgCtx.strokeStyle = grad;
      mgCtx.lineWidth = 4;
      mgCtx.lineCap = 'round';
      mgCtx.beginPath();
      mgCtx.moveTo(4, 4);
      mgCtx.lineTo(124, 4);
      mgCtx.stroke();
    }

    const makeEmberSprite = (rgb) => {
      const c = document.createElement('canvas');
      c.width = 32;
      c.height = 32;
      const ectx = c.getContext('2d');
      if (ectx) {
        ectx.fillStyle = `rgba(${rgb}, 0.28)`;
        ectx.beginPath();
        ectx.arc(16, 16, 16, 0, Math.PI * 2);
        ectx.fill();
        ectx.fillStyle = `rgba(${rgb}, 1)`;
        ectx.beginPath();
        ectx.arc(16, 16, 6.15, 0, Math.PI * 2);
        ectx.fill();
      }
      return c;
    };

    this._weatherSprites = {
      mistWisp,
      mistGust,
      emberWarm: makeEmberSprite('251, 146, 60'),
      emberGold: makeEmberSprite('253, 224, 71')
    };
    return this._weatherSprites;
  }
};
