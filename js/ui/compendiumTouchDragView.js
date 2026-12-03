/* ==========================================================================
   COMPENDIUM TOUCH DRAG VIEW: MOBILE LONG-PRESS DRAG-AND-DROP FROM VAULT
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261203a1';
import { Service } from '../core/service.js?v=20261203a1';
import {
  getMobileDragTargetTabs,
  parseDragSpec,
  shouldCollapseVaultOnMobileDrag
} from '../utils/compendiumDragModel.js?v=20261203a1';

export const CompendiumTouchDragViewMethods = {
  bindMobileCompendiumTouchDrag() {
    const grid = this.els?.tokenTemplatesGrid;
    if (!grid || this._mobileCompendiumTouchBound) return;
    this._mobileCompendiumTouchBound = true;

    let session = null;
    const cleanup = () => {
      if (!session) return;
      clearTimeout(session.timer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('touchmove', onTouchMove, { passive: false });
      session.ghost?.remove();
      session.sheetPill?.remove();
      this.els.tokenDrawer?.classList?.remove('is-mobile-drag-collapsed');
      this.els.mobileBottomNav?.querySelectorAll('[data-mobile-tab]').forEach((b) => {
        b.classList.remove('is-mobile-drag-target', 'is-mobile-drop-hover');
      });
      this.els.tokensLayer?.querySelectorAll('.is-drop-hover').forEach((n) => n.classList.remove('is-drop-hover'));
      this._activeDragSpec = '';
      session = null;
    };

    const onTouchMove = (ev) => {
      if (session?.active) ev.preventDefault();
    };

    const updateHover = (cx, cy) => {
      const el = document.elementFromPoint(cx, cy);
      this.els.mobileBottomNav?.querySelectorAll('[data-mobile-tab]').forEach((b) => {
        const isTarget = b.classList.contains('is-mobile-drag-target');
        b.classList.toggle('is-mobile-drop-hover', Boolean(isTarget && el?.closest?.('[data-mobile-tab]') === b));
      });
      if (session?.dragSpec?.startsWith('item:')) {
        const hitTok = el?.closest?.('[data-token-id]');
        this.els.tokensLayer?.querySelectorAll('.is-drop-hover').forEach((n) => {
          if (n !== hitTok) n.classList.remove('is-drop-hover');
        });
        if (hitTok) hitTok.classList.add('is-drop-hover');
      }
      return el;
    };

    const onMove = (ev) => {
      if (!session || ev.pointerId !== session.pointerId) return;
      if (!session.active) {
        if (Math.hypot(ev.clientX - session.startX, ev.clientY - session.startY) > 10) cleanup();
        return;
      }
      session.lastX = ev.clientX;
      session.lastY = ev.clientY;
      if (session.ghost) {
        session.ghost.style.transform = `translate3d(${Math.round(ev.clientX)}px, ${Math.round(ev.clientY)}px, 0)`;
      }
      updateHover(ev.clientX, ev.clientY);
    };

    const onEnd = async (ev) => {
      if (!session || ev.pointerId !== session.pointerId) return;
      const wasActive = session.active;
      const spec = session.dragSpec;
      const cx = ev.clientX ?? session.lastX;
      const cy = ev.clientY ?? session.lastY;
      // Hit-test BEFORE cleanup() restores #tokenDrawer pointer-events.
      const dropTarget = wasActive ? document.elementFromPoint(cx, cy) : null;
      cleanup();
      if (!wasActive) return;
      this._suppressNextCompendiumClick = true;
      setTimeout(() => { this._suppressNextCompendiumClick = false; }, 120);
      const resolved = await this.executeCompendiumDrop?.(spec, { clientX: cx, clientY: cy, target: dropTarget });
      if (resolved?.action === 'activate_map' || resolved?.action === 'spawn_actor') {
        Service.state.drawerOpen = false;
        Service.notify({ skipVaultSave: true, skipPeerSync: true });
      }
    };

    const onCancel = (ev) => {
      if (session && ev.pointerId === session.pointerId) cleanup();
    };

    grid.addEventListener('click', (ev) => {
      if (this._suppressNextCompendiumClick) {
        ev.preventDefault();
        ev.stopPropagation();
      }
    }, true);

    grid.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType !== 'touch') return;
      if (ev.target?.closest?.('button, a, input, select, textarea')) return;
      const card = ev.target?.closest?.('[data-drag-spec]');
      const spec = card?.dataset?.dragSpec || '';
      if (!spec || !parseDragSpec(spec)) return;
      cleanup();
      const label = card.querySelector('.font-semibold, .truncate')?.textContent?.trim() || spec.split(':')[1] || '';
      session = {
        pointerId: ev.pointerId,
        dragSpec: spec,
        label,
        startX: ev.clientX,
        startY: ev.clientY,
        lastX: ev.clientX,
        lastY: ev.clientY,
        active: false,
        ghost: null,
        sheetPill: null,
        timer: setTimeout(() => {
          if (!session) return;
          session.active = true;
          this._activeDragSpec = spec;
          const ghost = document.createElement('div');
          ghost.className = 'mobile-drag-ghost';
          ghost.textContent = session.label;
          ghost.style.transform = `translate3d(${Math.round(session.lastX)}px, ${Math.round(session.lastY)}px, 0)`;
          document.body.appendChild(ghost);
          session.ghost = ghost;

          if (shouldCollapseVaultOnMobileDrag(spec)) {
            this.els.tokenDrawer?.classList?.add('is-mobile-drag-collapsed');
          }
          const targets = getMobileDragTargetTabs(spec);
          for (const tab of targets) {
            const btn = this.els.mobileBottomNav?.querySelector(`[data-mobile-tab="${tab}"]`);
            if (!btn || btn.classList.contains('hidden')) continue;
            btn.classList.add('is-mobile-drag-target');
            if (tab === 'sheet') {
              const selTok = Selector.getSelectedToken(Service.state);
              const pill = document.createElement('span');
              pill.className = 'mobile-drop-target-pill';
              pill.textContent = selTok ? `→ ${selTok.name}` : 'Sin ficha';
              btn.appendChild(pill);
              session.sheetPill = pill;
            }
          }
          updateHover(session.lastX, session.lastY);
        }, 240)
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('touchmove', onTouchMove, { passive: false });
    });
  }
};
