/* ==========================================================================
   CANVAS LIGHTING VIEW: AMBIENT LAYER, ANIMATION LOOP & OFFSCREEN CACHES
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261223a3';
import { Service } from '../core/service.js?v=20261223a3';
import { fillFogMist } from '../utils/fogShader.js?v=20261223a3';
import {
  computeLightAnimationSample,
  MAP_LIGHT_TONE_META
} from '../utils/lightingModel.js?v=20261223a3';

export const CanvasLightingViewMethods = {
  getFogResolution() {
    const profile = this.getGraphicsProfile?.();
    const scale = Number(profile?.fogScale) > 0 ? Number(profile.fogScale) : 1;
    const rawSoft = profile?.fogSoftMaskScale;
    const softMaskScale = Number.isFinite(Number(rawSoft)) ? Math.max(0, Number(rawSoft)) : 0;
    return {
      scale,
      width: Math.round(2400 * scale),
      height: Math.round(1600 * scale),
      softMaskScale,
      softMaskWidth: softMaskScale > 0 ? Math.round(2400 * softMaskScale) : 0,
      softMaskHeight: softMaskScale > 0 ? Math.round(1600 * softMaskScale) : 0
    };
  },

  _ensureFogBufferSize(propName, width, height) {
    if (typeof document === 'undefined') return null;
    if (!this[propName]) {
      this[propName] = document.createElement('canvas');
    }
    const canvas = this[propName];
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      this._fogStaticReady = false;
      this._darknessStaticReady = false;
    }
    return canvas;
  },

  getAmbientLightCanvas() {
    const res = this.getFogResolution();
    return this._ensureFogBufferSize('_ambientLightCanvas', res.width, res.height);
  },

  getStaticFogCanvas() {
    const res = this.getFogResolution();
    return this._ensureFogBufferSize('_staticFogCanvas', res.width, res.height);
  },

  getStaticDarknessCanvas() {
    const res = this.getFogResolution();
    return this._ensureFogBufferSize('_staticDarknessCanvas', res.width, res.height);
  },

  getSoftMaskCanvas() {
    if (typeof document === 'undefined') return null;
    const res = this.getFogResolution();
    if (res.softMaskScale <= 0 || res.softMaskWidth <= 0 || res.softMaskHeight <= 0) {
      if (this._softMaskCanvas) {
        this._softMaskCanvas.width = 1;
        this._softMaskCanvas.height = 1;
        this._softMaskCanvas = null;
      }
      return null;
    }
    if (!this._softMaskCanvas) {
      this._softMaskCanvas = document.createElement('canvas');
    }
    if (this._softMaskCanvas.width !== res.softMaskWidth || this._softMaskCanvas.height !== res.softMaskHeight) {
      this._softMaskCanvas.width = res.softMaskWidth;
      this._softMaskCanvas.height = res.softMaskHeight;
    }
    return this._softMaskCanvas;
  },

  _tracePolyPath(ctx, poly) {
    if (!ctx || !Array.isArray(poly) || poly.length < 3) return false;
    ctx.beginPath();
    ctx.moveTo(poly[0].x, poly[0].y);
    for (let i = 1; i < poly.length; i++) {
      ctx.lineTo(poly[i].x, poly[i].y);
    }
    ctx.closePath();
    return true;
  },

  _traceZoneLightShape(ctx, lp) {
    if (lp?.zoneRect && typeof ctx?.roundRect === 'function') {
      const { x, y, w, h, r } = lp.zoneRect;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r || 12);
      return true;
    }
    return this._tracePolyPath(ctx, lp?.zonePoly);
  },

  _getLightSeed(id) {
    const s = String(id || '');
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
    return h;
  },

  _syncLightAnimationLoop(state, lightPolys = [], { fromAnimLoop = false } = {}) {
    const hasAnimated =
      !Selector.isNarrativeScene(state) &&
      lightPolys.some((lp) => (lp.kind === 'map' || lp.kind === 'zone-area') && lp.animation && lp.animation !== 'steady');

    if (!hasAnimated) {
      if (this._lightAnimRafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._lightAnimRafId);
      }
      this._lightAnimRafId = null;
      return;
    }

    if (fromAnimLoop || this._lightAnimRafId || typeof requestAnimationFrame !== 'function') return;
    let lastDraw = 0;
    const tick = (now) => {
      this._lightAnimRafId = null;
      const isHidden = typeof document !== 'undefined' && document.hidden;
      const isDraggingToken = Boolean(this.draggingTokenId || Service.activeDragTokenId);
      const minFrameMs = Math.max(62, this.getGraphicsProfile?.()?.lightAnimMinFrameMs || 62);
      if (isHidden || isDraggingToken || (lastDraw > 0 && !(now - lastDraw >= 62 && now - lastDraw >= minFrameMs))) {
        this._lightAnimRafId = requestAnimationFrame(tick);
        return;
      }
      const curLights = Selector.getActiveLightPolygons(Service.state);
      const stillActive =
        !Selector.isNarrativeScene(Service.state) &&
        curLights.some((lp) => (lp.kind === 'map' || lp.kind === 'zone-area') && lp.animation && lp.animation !== 'steady');
      if (!stillActive) return;
      lastDraw = now;
      this.drawFogCanvas(Service.state, now, { fromAnimLoop: true, precomputedLightPolys: curLights });
      this._lightAnimRafId = requestAnimationFrame(tick);
    };
    this._lightAnimRafId = requestAnimationFrame(tick);
  },

  _renderAmbientLightLayer(state, plan, visSources = [], lightPolys = [], nowMs = 0, { fromAnimLoop = false } = {}) {
    const res = this.getFogResolution();
    const canvas = this.getAmbientLightCanvas();
    if (!canvas) return null;
    const actx = canvas.getContext('2d');
    if (!actx) return null;

    actx.clearRect(0, 0, res.width, res.height);

    if (plan.useDarknessMask) {
      const staticDarkness = this.getStaticDarknessCanvas();
      const dctx = staticDarkness?.getContext?.('2d') || null;
      const hasFaulty = lightPolys.some((lp) => lp.animation === 'faulty');
      if (!dctx || !fromAnimLoop || hasFaulty || !this._darknessStaticReady) {
        const fillTarget = dctx || actx;
        if (dctx) dctx.clearRect(0, 0, res.width, res.height);
        fillTarget.save();
        fillTarget.scale(res.scale, res.scale);
        if (plan.ambientId === 'darkness') {
          const fogOpacity = state.role === 'gm' ? 0.60 : 1;
          const baseFog = this.getFogBaseCanvas(state.theme, fogOpacity);
          if (baseFog) {
            fillTarget.drawImage(baseFog, 0, 0, 2400, 1600);
          } else {
            fillFogMist(fillTarget, 2400, 1600, { opacity: fogOpacity });
          }
        } else {
          if (plan.darknessAlpha > 0) {
            fillTarget.fillStyle = `rgba(4, 7, 16, ${plan.darknessAlpha})`;
            fillTarget.fillRect(0, 0, 2400, 1600);
          }
          if (plan.meta?.tintColor) {
            fillTarget.fillStyle = plan.meta.tintColor;
            fillTarget.fillRect(0, 0, 2400, 1600);
          }
        }
        fillTarget.restore();

        const softMask = this.getSoftMaskCanvas();
        const mctx = softMask?.getContext?.('2d') || null;
        const targetCtx = mctx || fillTarget;

        if (mctx) {
          mctx.clearRect(0, 0, res.softMaskWidth, res.softMaskHeight);
          mctx.save();
          mctx.scale(res.softMaskScale, res.softMaskScale);
        } else {
          fillTarget.save();
          fillTarget.scale(res.scale, res.scale);
          fillTarget.globalCompositeOperation = 'destination-out';
        }

        const punchRadial = (x, y, radius, poly, alpha = 1, innerRadius = null) => {
          if (!(radius > 0) || !this._tracePolyPath(targetCtx, poly)) return;
          targetCtx.save();
          targetCtx.globalAlpha = alpha;
          targetCtx.clip();
          const r0 = innerRadius !== null ? Math.max(0, Math.min(radius * 0.92, innerRadius)) : radius * 0.14;
          const grad = targetCtx.createRadialGradient(x, y, r0, x, y, radius);
          grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
          grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.94)');
          grad.addColorStop(0.84, 'rgba(0, 0, 0, 0.45)');
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          targetCtx.fillStyle = grad;
          targetCtx.beginPath();
          targetCtx.arc(x, y, radius, 0, Math.PI * 2);
          targetCtx.fill();
          targetCtx.restore();
        };

        const maskScale = mctx ? res.softMaskScale : res.scale;
        const punchZoneArea = (lp, edgeRadius, alpha = 1) => {
          if (!(edgeRadius > 0) || !this._tracePolyPath(targetCtx, lp.poly)) return;
          const blurPx = Math.min(32, Math.max(4, Math.round(edgeRadius * 0.36 * maskScale)));
          targetCtx.save();
          targetCtx.clip();
          if (this._traceZoneLightShape(targetCtx, lp)) {
            targetCtx.lineJoin = 'round';
            targetCtx.lineCap = 'round';
            targetCtx.globalAlpha = alpha;
            if ('filter' in targetCtx) targetCtx.filter = `blur(${blurPx}px)`;
            targetCtx.fillStyle = 'rgba(0, 0, 0, 1)';
            targetCtx.fill();
            targetCtx.strokeStyle = 'rgba(0, 0, 0, 1)';
            targetCtx.lineWidth = Math.max(2, edgeRadius * 1.15);
            targetCtx.stroke();
            if ('filter' in targetCtx) targetCtx.filter = 'none';
          }
          targetCtx.restore();
        };

        for (const lp of lightPolys) {
          const sample = computeLightAnimationSample(lp.animation || 'steady', nowMs, this._getLightSeed(lp.id));
          const punchAlpha = lp.animation === 'faulty' ? Math.min(1, sample.alphaScale) : 1;
          if (lp.kind === 'zone-area' && Array.isArray(lp.zonePoly)) {
            const effEdge = Math.max(8, (lp.edgeRadiusPx || 80) * sample.radiusScale);
            punchZoneArea(lp, effEdge, punchAlpha);
          } else {
            const effR = Math.max(10, lp.radiusPx * sample.radiusScale);
            punchRadial(lp.x, lp.y, effR, lp.poly, punchAlpha, lp.occupiedHalfPx || null);
          }
        }

        if ((plan.ambientId === 'darkness' || plan.ambientId === 'night') && visSources.length > 0) {
          for (const src of visSources) {
            if (plan.ambientId === 'darkness' && src.clearRadiusPx > 0) {
              const selfAlpha = src.lightRadiusPx > 0 ? 1 : 0.38;
              punchRadial(src.token.x, src.token.y, src.clearRadiusPx, src.poly, selfAlpha, src.occupiedHalfPx || null);
            } else if (plan.ambientId === 'night' && src.nightDetectRadiusPx > 0) {
              punchRadial(src.token.x, src.token.y, src.nightDetectRadiusPx, src.poly, 0.38, src.occupiedHalfPx || null);
            }
            if (src.darkvisionRadiusPx > 0) {
              punchRadial(
                src.token.x,
                src.token.y,
                src.darkvisionRadiusPx,
                src.poly,
                plan.ambientId === 'darkness' ? 0.72 : 0.45,
                src.occupiedHalfPx || null
              );
            }
          }
        }

        if (mctx) {
          mctx.restore();
          fillTarget.save();
          fillTarget.globalCompositeOperation = 'destination-out';
          fillTarget.imageSmoothingEnabled = true;
          fillTarget.imageSmoothingQuality = 'low';
          fillTarget.drawImage(softMask, 0, 0, res.width, res.height);
          fillTarget.restore();
        } else {
          fillTarget.restore();
        }
        if (dctx) this._darknessStaticReady = true;
      }
      if (dctx) {
        actx.drawImage(staticDarkness, 0, 0, res.width, res.height);
      }
    }

    actx.save();
    actx.scale(res.scale, res.scale);

    // Colored light glows + bright central luminous hotspot clipped by each light's wall polygon
    for (const lp of lightPolys) {
      if (!(lp.radiusPx > 0) || !this._tracePolyPath(actx, lp.poly)) continue;
      const tone = MAP_LIGHT_TONE_META[lp.tone] || MAP_LIGHT_TONE_META.warm;
      const sample = computeLightAnimationSample(lp.animation || 'steady', nowMs, this._getLightSeed(lp.id));
      actx.save();
      actx.clip();
      const baseAlpha = Math.max(0.15, Math.min(1, sample.alphaScale));
      if (lp.kind === 'zone-area' && Array.isArray(lp.zonePoly)) {
        const effEdge = Math.max(8, (lp.edgeRadiusPx || 80) * sample.radiusScale);
        const glowBlur = Math.min(28, Math.max(4, Math.round(effEdge * 0.34 * res.scale)));
        if (this._traceZoneLightShape(actx, lp)) {
          actx.lineJoin = 'round';
          actx.lineCap = 'round';
          if ('filter' in actx) actx.filter = `blur(${glowBlur}px)`;
          actx.strokeStyle = tone.midRgba;
          actx.globalAlpha = baseAlpha * 0.55;
          actx.lineWidth = Math.max(2, effEdge * 1.15);
          actx.stroke();
          actx.globalAlpha = baseAlpha * 0.62;
          actx.fillStyle = tone.coreRgba;
          actx.fill();
          if ('filter' in actx) actx.filter = 'none';
        }
        actx.restore();
        continue;
      }

      const effR = Math.max(10, lp.radiusPx * sample.radiusScale);
      actx.globalAlpha = baseAlpha;
      const grad = actx.createRadialGradient(lp.x, lp.y, effR * 0.04, lp.x, lp.y, effR);
      grad.addColorStop(0, tone.coreRgba);
      grad.addColorStop(0.48, tone.midRgba);
      grad.addColorStop(1, tone.outerRgba);
      actx.fillStyle = grad;
      actx.beginPath();
      actx.arc(lp.x, lp.y, effR, 0, Math.PI * 2);
      actx.fill();

      if (lp.kind === 'map' && tone.hotspotRgba) {
        const hx = lp.x + (sample.coreOffsetX || 0);
        const hy = lp.y + (sample.coreOffsetY || 0);
        const hotR = Math.max(14, Math.min(48, effR * 0.22)) * sample.coreScale;
        const hotGrad = actx.createRadialGradient(hx, hy, 0, hx, hy, hotR);
        hotGrad.addColorStop(0, tone.hotspotRgba);
        hotGrad.addColorStop(0.45, tone.coreRgba);
        hotGrad.addColorStop(1, tone.outerRgba);
        actx.fillStyle = hotGrad;
        actx.beginPath();
        actx.arc(hx, hy, hotR, 0, Math.PI * 2);
        actx.fill();
      }
      actx.restore();
    }

    // Cool moonlit penumbra tint for darkvision in total darkness
    if (plan.ambientId === 'darkness' && visSources.length > 0) {
      for (const src of visSources) {
        if (!src.darkvision || !(src.darkvisionRadiusPx > 0) || !this._tracePolyPath(actx, src.poly)) continue;
        actx.save();
        actx.clip();
        const dvGrad = actx.createRadialGradient(
          src.token.x,
          src.token.y,
          src.darkvisionRadiusPx * 0.1,
          src.token.x,
          src.token.y,
          src.darkvisionRadiusPx
        );
        dvGrad.addColorStop(0, 'rgba(148, 197, 255, 0.08)');
        dvGrad.addColorStop(0.75, 'rgba(100, 149, 237, 0.05)');
        dvGrad.addColorStop(1, 'rgba(100, 149, 237, 0)');
        actx.fillStyle = dvGrad;
        actx.beginPath();
        actx.arc(src.token.x, src.token.y, src.darkvisionRadiusPx, 0, Math.PI * 2);
        actx.fill();
        actx.restore();
      }
    }

    // Subtle silver-blue moonlit halo for Night detection radius and unlit Darkness personal aura
    if ((plan.ambientId === 'night' || plan.ambientId === 'darkness') && visSources.length > 0) {
      for (const src of visSources) {
        const haloRadius =
          plan.ambientId === 'night'
            ? src.nightDetectRadiusPx
            : !(src.lightRadiusPx > 0)
              ? src.clearRadiusPx
              : 0;
        if (!(haloRadius > 0) || !this._tracePolyPath(actx, src.poly)) continue;
        actx.save();
        actx.clip();
        const r0 = Math.max(0, Math.min(haloRadius * 0.9, src.occupiedHalfPx || 0));
        const grad = actx.createRadialGradient(
          src.token.x,
          src.token.y,
          r0,
          src.token.x,
          src.token.y,
          haloRadius
        );
        grad.addColorStop(0, 'rgba(165, 196, 245, 0.09)');
        grad.addColorStop(0.55, 'rgba(148, 179, 235, 0.04)');
        grad.addColorStop(1, 'rgba(148, 179, 235, 0)');
        actx.fillStyle = grad;
        actx.beginPath();
        actx.arc(src.token.x, src.token.y, haloRadius, 0, Math.PI * 2);
        actx.fill();
        actx.restore();
      }
    }

    actx.restore();
    return canvas;
  }
};
