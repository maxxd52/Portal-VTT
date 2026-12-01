/* ==========================================================================
   TOOLTIP VIEW: UNIFIED APPLE-STYLE FLOATING TOOLTIP WITH SHORTCUT KEYCAP
   ========================================================================== */

import { computeTooltipPosition, parseTooltipSpec } from '../utils/tooltipModel.js?v=20261130a3';

export const TooltipViewMethods = {
  bindUnifiedTooltips() {
    if (this._unifiedTooltipsBound || typeof document === 'undefined') return;
    this._unifiedTooltipsBound = true;

    const getTooltipEl = () => {
      if (this._unifiedTooltipEl && document.body.contains(this._unifiedTooltipEl)) {
        return this._unifiedTooltipEl;
      }
      const el = document.createElement('div');
      el.id = 'portalUnifiedTooltip';
      el.className = 'portal-unified-tooltip';
      el.setAttribute('role', 'tooltip');
      el.setAttribute('aria-hidden', 'true');
      document.body.appendChild(el);
      this._unifiedTooltipEl = el;
      return el;
    };

    const restoreNativeTitle = (anchor) => {
      if (!anchor || !anchor.dataset || anchor.dataset.tooltipNative === undefined) return;
      anchor.setAttribute('title', anchor.dataset.tooltipNative);
      delete anchor.dataset.tooltipNative;
    };

    const hideUnifiedTooltip = () => {
      clearTimeout(this._tooltipShowTimer);
      this._tooltipShowTimer = null;
      const tip = this._unifiedTooltipEl;
      if (tip) {
        tip.classList.remove('is-visible');
        tip.setAttribute('aria-hidden', 'true');
      }
      if (this._tooltipAnchor) {
        restoreNativeTitle(this._tooltipAnchor);
        this._tooltipAnchor = null;
        this._tooltipLastHideAt = Date.now();
      }
    };

    const showUnifiedTooltip = (anchor) => {
      if (!anchor || !document.body.contains(anchor)) return;
      const raw =
        anchor.dataset?.tooltip ||
        anchor.dataset?.tooltipNative ||
        anchor.getAttribute('title') ||
        '';
      const { label, shortcut } = parseTooltipSpec(raw, anchor.dataset?.shortcut || '');
      if (!label) {
        hideUnifiedTooltip();
        return;
      }

      if (this._tooltipAnchor && this._tooltipAnchor !== anchor) {
        restoreNativeTitle(this._tooltipAnchor);
      }
      this._tooltipAnchor = anchor;
      if (anchor.hasAttribute('title')) {
        anchor.dataset.tooltipNative = anchor.getAttribute('title') || '';
        anchor.removeAttribute('title');
      }

      const tip = getTooltipEl();
      const esc = (s) =>
        typeof this.escapeHtml === 'function'
          ? this.escapeHtml(s)
          : String(s ?? '')
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;');
      tip.innerHTML = shortcut
        ? `<span class="portal-tooltip-label">${esc(label)}</span><kbd class="portal-tooltip-kbd">${esc(shortcut)}</kbd>`
        : `<span class="portal-tooltip-label">${esc(label)}</span>`;

      const anchorRect = anchor.getBoundingClientRect();
      const pos = computeTooltipPosition({
        anchorRect,
        tooltipWidth: tip.offsetWidth || 140,
        tooltipHeight: tip.offsetHeight || 28,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight
      });
      tip.style.left = `${pos.left}px`;
      tip.style.top = `${pos.top}px`;
      tip.dataset.placement = pos.placement;
      tip.setAttribute('aria-hidden', 'false');
      tip.classList.add('is-visible');
    };

    const scheduleShow = (anchor, delayMs) => {
      clearTimeout(this._tooltipShowTimer);
      this._tooltipShowTimer = setTimeout(() => {
        showUnifiedTooltip(anchor);
      }, delayMs);
    };

    document.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'touch') return;
      const target = e.target?.closest?.('[data-tooltip], [title]');
      if (!target) {
        hideUnifiedTooltip();
        return;
      }
      if (target === this._tooltipAnchor) return;
      hideUnifiedTooltip();
      const warm = Date.now() - (this._tooltipLastHideAt || 0) < 220;
      scheduleShow(target, warm ? 20 : 160);
    });

    document.addEventListener('pointerout', (e) => {
      if (!this._tooltipAnchor) return;
      if (e.relatedTarget && this._tooltipAnchor.contains(e.relatedTarget)) return;
      hideUnifiedTooltip();
    });

    document.addEventListener('focusin', (e) => {
      const target = e.target?.closest?.('[data-tooltip], [title]');
      if (!target || !target.matches?.(':focus-visible')) return;
      hideUnifiedTooltip();
      scheduleShow(target, 120);
    });

    for (const evt of ['focusout', 'pointerdown', 'keydown', 'wheel']) {
      document.addEventListener(evt, hideUnifiedTooltip, true);
    }
    document.addEventListener('scroll', hideUnifiedTooltip, true);
  }
};
