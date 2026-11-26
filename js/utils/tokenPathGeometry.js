/* ==========================================================================
   TOKEN PATH GEOMETRY: POLYLINE SIMPLIFICATION, ARC-LENGTH & GLIDE EASING
   ========================================================================== */

export const TokenPathGeometryMethods = {
  /**
   * Computes total Euclidean length along a polyline of {x, y} points.
   * @param {Array<{x: number, y: number}>} points
   * @returns {number}
   */
  getPolylineLength(points) {
    if (!Array.isArray(points) || points.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    return total;
  },

  /**
   * Simplifies a dragged token polyline with Ramer-Douglas-Peucker,
   * dropping near-straight points and capping to maxPoints. Returns null
   * for straight segments (<= 2 points) so compact moves omit path.
   * @param {Array<{x: number, y: number}>} rawPoints
   * @param {{x: number, y: number}} finalPt
   * @param {number} maxPoints
   * @returns {Array<{x: number, y: number}>|null}
   */
  simplifyMovePath(rawPoints, finalPt, maxPoints = 12) {
    const clampPt = (p) => {
      if (!p || typeof p !== 'object') return null;
      const x = Number(p.x);
      const y = Number(p.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      return {
        x: Math.round(Math.max(40, Math.min(2360, x))),
        y: Math.round(Math.max(40, Math.min(1560, y)))
      };
    };

    const end = clampPt(finalPt);
    if (!end || !Array.isArray(rawPoints) || rawPoints.length === 0) return null;

    const cleaned = [];
    for (const raw of rawPoints) {
      const pt = clampPt(raw);
      if (!pt) continue;
      if (cleaned.length === 0 || Math.hypot(pt.x - cleaned[cleaned.length - 1].x, pt.y - cleaned[cleaned.length - 1].y) >= 8) {
        cleaned.push(pt);
      }
    }
    if (cleaned.length === 0) return null;

    if (Math.hypot(end.x - cleaned[cleaned.length - 1].x, end.y - cleaned[cleaned.length - 1].y) <= 28) {
      cleaned[cleaned.length - 1] = end;
    } else {
      cleaned.push(end);
    }

    if (cleaned.length < 2) return null;
    if (cleaned[0].x === end.x && cleaned[0].y === end.y && cleaned.length === 2) return null;

    const perpDist = (pt, a, b) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq <= 0.0001) return Math.hypot(pt.x - a.x, pt.y - a.y);
      return Math.abs(dy * pt.x - dx * pt.y + b.x * a.y - b.y * a.x) / Math.sqrt(lenSq);
    };

    const rdp = (pts, eps) => {
      if (pts.length <= 2) return pts.slice();
      let maxD = -1;
      let maxIdx = 0;
      const first = pts[0];
      const last = pts[pts.length - 1];
      for (let i = 1; i < pts.length - 1; i++) {
        const d = perpDist(pts[i], first, last);
        if (d > maxD) {
          maxD = d;
          maxIdx = i;
        }
      }
      if (maxD > eps) {
        const left = rdp(pts.slice(0, maxIdx + 1), eps);
        const right = rdp(pts.slice(maxIdx), eps);
        return left.slice(0, -1).concat(right);
      }
      return [first, last];
    };

    let eps = 18;
    let simplified = rdp(cleaned, eps);
    for (let pass = 0; pass < 8 && simplified.length > maxPoints; pass++) {
      eps *= 1.45;
      const cand = rdp(cleaned, eps);
      if (cand.length < 3) break;
      simplified = cand;
    }

    if (simplified.length > maxPoints && maxPoints >= 2) {
      const thinned = [simplified[0]];
      const innerCount = maxPoints - 2;
      const avail = simplified.length - 2;
      for (let k = 1; k <= innerCount; k++) {
        const idx = Math.min(simplified.length - 2, Math.max(1, Math.round((k / (innerCount + 1)) * (avail + 1))));
        const cand = simplified[idx];
        if (cand !== thinned[thinned.length - 1]) thinned.push(cand);
      }
      thinned.push(simplified[simplified.length - 1]);
      simplified = thinned;
    }

    if (simplified.length <= 2) return null;
    return simplified;
  },

  /**
   * Arc-length-parameterized sample along a polyline for progress in [0, 1].
   * @param {Array<{x: number, y: number}>} points
   * @param {number} progress
   * @returns {{x: number, y: number}|null}
   */
  samplePointAlongPath(points, progress) {
    if (!Array.isArray(points) || points.length === 0) return null;
    if (points.length === 1) return { x: points[0].x, y: points[0].y };
    const p = Math.max(0, Math.min(1, Number(progress) || 0));
    if (p <= 0) return { x: points[0].x, y: points[0].y };
    const last = points[points.length - 1];
    if (p >= 1) return { x: last.x, y: last.y };

    const totalLen = this.getPolylineLength(points);
    if (totalLen <= 0) return { x: last.x, y: last.y };

    const target = totalLen * p;
    let accum = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (accum + segLen >= target && segLen > 0) {
        const localT = (target - accum) / segLen;
        return {
          x: a.x + (b.x - a.x) * localT,
          y: a.y + (b.y - a.y) * localT
        };
      }
      accum += segLen;
    }
    return { x: last.x, y: last.y };
  },

  /**
   * C2-smooth asymmetric ease-in-out (half-cosine / half-sine, split = 0.38)
   * capping peak velocity near ~1.57x so 60 Hz playback stays crisp without judder.
   * @param {number} t
   * @returns {number}
   */
  easeTokenGlide(t) {
    const x = Math.max(0, Math.min(1, Number(t) || 0));
    const split = 0.38;
    if (x <= split) {
      return split * (1 - Math.cos((Math.PI * x) / (2 * split)));
    }
    return split + (1 - split) * Math.sin((Math.PI * (x - split)) / (2 * (1 - split)));
  },

  computeTokenGlideDuration(totalDist, cellSize = 80) {
    const cs = Math.max(20, Number(cellSize) || 80);
    const dist = Math.max(0, Number(totalDist) || 0);
    const cells = dist / cs;
    return Math.max(280, Math.min(2400, Math.round(140 + cells * 165)));
  },

  /**
   * Smooths multi-segment paths by replacing sharp interior corners with short
   * quadratic Bezier fillets while keeping start/end points exact.
   * @param {Array<{x: number, y: number}>} points
   * @param {number} cornerRadius
   * @param {number} stepsPerCorner
   * @returns {Array<{x: number, y: number}>}
   */
  smoothMovePath(points, cornerRadius = 36, stepsPerCorner = 4) {
    if (!Array.isArray(points) || points.length <= 2) {
      return Array.isArray(points) ? points.map((p) => ({ x: p.x, y: p.y })) : [];
    }
    const out = [{ x: points[0].x, y: points[0].y }];
    for (let i = 1; i < points.length - 1; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const next = points[i + 1];
      const dx1 = curr.x - prev.x;
      const dy1 = curr.y - prev.y;
      const len1 = Math.hypot(dx1, dy1);
      const dx2 = next.x - curr.x;
      const dy2 = next.y - curr.y;
      const len2 = Math.hypot(dx2, dy2);
      if (len1 < 4 || len2 < 4) {
        out.push({ x: curr.x, y: curr.y });
        continue;
      }
      const trim = Math.min(cornerRadius, len1 * 0.35, len2 * 0.35);
      const ax = curr.x - (dx1 / len1) * trim;
      const ay = curr.y - (dy1 / len1) * trim;
      const cx = curr.x + (dx2 / len2) * trim;
      const cy = curr.y + (dy2 / len2) * trim;
      for (let s = 0; s <= stepsPerCorner; s++) {
        const u = s / stepsPerCorner;
        const inv = 1 - u;
        const bx = inv * inv * ax + 2 * inv * u * curr.x + u * u * cx;
        const by = inv * inv * ay + 2 * inv * u * curr.y + u * u * cy;
        const last = out[out.length - 1];
        if (Math.hypot(bx - last.x, by - last.y) >= 0.5) {
          out.push({ x: bx, y: by });
        }
      }
    }
    const end = points[points.length - 1];
    const last = out[out.length - 1];
    if (Math.hypot(end.x - last.x, end.y - last.y) >= 0.5) {
      out.push({ x: end.x, y: end.y });
    } else {
      out[out.length - 1] = { x: end.x, y: end.y };
    }
    return out;
  }
};
