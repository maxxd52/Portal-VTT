/* ==========================================================================
   CANVAS PINS AND DOORS VIEW: MAP NOTES, LIGHT PINS & DOOR SPRITE GLYPHS
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { MAP_LIGHT_TONE_META } from '../utils/lightingModel.js?v=20261227a1';
import { renderUiLineIcon } from '../utils/uiIcons.js?v=20261227a1';
import {
  isDoorVisibleToSeat,
  isWallDoor,
  isWallSecretDoor,
  resolveDoorVisualState
} from '../utils/wallGeometry.js?v=20261227a1';

export const CanvasPinsAndDoorsViewMethods = {
  openNoteModal(note, wx = 0, wy = 0) {
    this.editingNoteCtx = note ? { id: note.id } : { x: wx, y: wy };
    this.els.inpNoteTitle.value = note ? note.title : '';
    this.els.inpNoteBody.value = note ? note.body || '' : '';
    this.els.chkNoteGmOnly.checked = note ? Boolean(note.gmOnly) : false;
    this.els.btnDeleteNote.classList.toggle('hidden', !note);
    this.els.noteEditorModal.classList.add('is-open');
    this.els.inpNoteTitle.focus();
  },

  closeNoteModal() {
    this.editingNoteCtx = null;
    this.els.noteEditorModal.classList.remove('is-open');
  },

  handleMapNoteClick(pin) {
    if (!pin) return;
    if (!pin.journalNoteId) {
      this.openNoteModal(pin);
      return;
    }
    const state = Service.state;
    if (state.role === 'gm') {
      const exists = (state.journal?.gmNotes || []).some((n) => n && n.id === pin.journalNoteId);
      if (!exists) {
        this.showActionToast?.('La nota vinculada ya no existe en el Diario.');
        return;
      }
      this.journalDraftNote = null;
      Service.activeJournalNoteId = pin.journalNoteId;
      Service.activeJournalNoteKind = 'gm';
      Service.toggleJournal(true);
      this.renderJournal?.(Service.state);
      return;
    }
    const reveals =
      state.isHostGm && Array.isArray(state.journal?.gmNotes) && state.journal.gmNotes.length > 0
        ? Selector.extractJournalForSeat(state, Service.getSelfSeatKey()).receivedReveals
        : (state.journal?.receivedReveals || []);
    const revealed = reveals.find((r) => r && r.id === pin.journalNoteId);
    if (!revealed) {
      this.showActionToast?.('El DJ aún no ha compartido esta nota.');
      return;
    }
    this.journalDraftNote = null;
    Service.activeJournalNoteId = pin.journalNoteId;
    Service.activeJournalNoteKind = 'revealed';
    Service.toggleJournal(true);
    this.renderJournal?.(Service.state);
  },

  renderMapNotes(state) {
    const layer = this.els.mapNotesLayer;
    if (!layer) return;
    const sceneKey = Service.getActiveSceneKey();
    const notes = (state.notes || []).filter(
      (n) => n.sceneKey === sceneKey && (!n.gmOnly || state.role === 'gm')
    );
    const sig = `${sceneKey}|${state.role}|` + notes
      .map((n) => `${n.id}:${n.x},${n.y},${n.gmOnly ? 1 : 0},${n.journalNoteId || ''},${n.title || ''},${n.body || ''}`)
      .join(';');
    if (this._lastMapNotesSig === sig) return;
    this._lastMapNotesSig = sig;
    const isGm = state.role === 'gm';
    const esc = (s) =>
      typeof this.escapeHtml === 'function'
        ? this.escapeHtml(s)
        : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    layer.innerHTML = notes
      .map((n) => {
        const toneColor = n.gmOnly ? '#f59e0b' : 'var(--accent-primary)';
        const markerHtml = n.journalNoteId
          ? `<span class="shrink-0 flex items-center" style="color:${toneColor};">${renderUiLineIcon('file-text', 'w-3 h-3')}</span>`
          : `<span class="w-2 h-2 rounded-full flex-shrink-0" style="background:${toneColor};"></span>`;
        const cursorCls = isGm ? 'cursor-grab' : 'cursor-pointer';
        return `
        <button
          type="button"
          data-map-note="${esc(n.id)}"
          class="portal-panel pointer-events-auto ${cursorCls} absolute -translate-x-1/2 -translate-y-full px-2 py-1 rounded-full flex items-center gap-1 text-[11px] font-semibold shadow-md hover:scale-105 transition-transform"
          style="left:${n.x}px; top:${n.y}px;"
          title="${esc(n.body || n.title)}"
        >
          ${markerHtml}
          <span class="max-w-[120px] truncate">${esc(n.title)}</span>
        </button>
      `;
      })
      .join('');
    layer.querySelectorAll('[data-map-note]').forEach((btn) => {
      const noteId = btn.dataset.mapNote;
      if (!isGm) {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const found = (Service.state.notes || []).find((n) => n.id === noteId);
          if (found) this.handleMapNoteClick(found);
        });
        return;
      }
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const found = (Service.state.notes || []).find((n) => n.id === noteId);
        if (found) this.openMapNoteContextMenu?.(e.clientX, e.clientY, found);
      });
      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const found = (Service.state.notes || []).find((n) => n.id === noteId);
        if (!found) return;
        const startX = e.clientX;
        const startY = e.clientY;
        const origX = Number(found.x) || 0;
        const origY = Number(found.y) || 0;
        let moved = false;
        let curX = origX;
        let curY = origY;
        try {
          btn.setPointerCapture(e.pointerId);
        } catch (_) {}

        const onMove = (ev) => {
          const dx = ev.clientX - startX;
          const dy = ev.clientY - startY;
          if (!moved && Math.hypot(dx, dy) > 4) moved = true;
          if (moved) {
            const zoom = Math.max(0.1, Number(Service.state.camera?.zoom) || 1);
            curX = Math.max(0, Math.min(2400, Math.round(origX + dx / zoom)));
            curY = Math.max(0, Math.min(1600, Math.round(origY + dy / zoom)));
            btn.style.left = `${curX}px`;
            btn.style.top = `${curY}px`;
          }
        };
        const onUp = (ev) => {
          btn.removeEventListener('pointermove', onMove);
          btn.removeEventListener('pointerup', onUp);
          btn.removeEventListener('pointercancel', onUp);
          try {
            btn.releasePointerCapture(ev.pointerId);
          } catch (_) {}
          if (moved) {
            Service.updateMapNote(noteId, { x: curX, y: curY });
          } else {
            const latest = (Service.state.notes || []).find((n) => n.id === noteId);
            if (latest) this.handleMapNoteClick(latest);
          }
        };
        btn.addEventListener('pointermove', onMove);
        btn.addEventListener('pointerup', onUp);
        btn.addEventListener('pointercancel', onUp);
      });
    });
  },

  renderMapLights(state) {
    const layer = this.els?.mapLightsLayer;
    if (!layer) return;
    if (
      state.role !== 'gm' ||
      Selector.isNarrativeScene(state) ||
      state.tool !== 'wall'
    ) {
      if (this._lastMapLightsSig === '__empty__') return;
      this._lastMapLightsSig = '__empty__';
      layer.innerHTML = '';
      return;
    }
    const lights = Selector.getActiveMapLights(state, { includeDisabled: true, includeZoneLights: false });
    if (lights.length === 0) {
      if (this._lastMapLightsSig === '__empty__') return;
      this._lastMapLightsSig = '__empty__';
      layer.innerHTML = '';
      return;
    }
    const isPassive =
      state.stageLayer === 'walls' ||
      (state.stageLayer === 'select' && state.stageSelectFilter === 'walls');
    const selectedLightSet = new Set(Array.isArray(state.selectedMapLightIds) ? state.selectedMapLightIds : []);
    const sig = `${isPassive ? 1 : 0}|${[...selectedLightSet].sort().join(',')}|` + lights
      .map((l) => `${l.id}:${l.x},${l.y},${l.radiusMeters},${l.tone || ''},${l.enabled !== false ? 1 : 0}`)
      .join(';');
    if (this._lastMapLightsSig === sig) return;
    this._lastMapLightsSig = sig;
    layer.innerHTML = lights
      .map((l) => {
        const tone = MAP_LIGHT_TONE_META[l.tone] || MAP_LIGHT_TONE_META.warm;
        const enabled = l.enabled !== false;
        const isSelected = !isPassive && selectedLightSet.has(l.id);
        const ringStyle = enabled
          ? `color:${tone.color}; border-color:${tone.color};`
          : 'color:rgba(148,163,184,0.75); border-style:dashed; opacity:0.55;';
        const selectedStyle = isSelected
          ? 'box-shadow: 0 0 0 2.5px #8b5cf6, 0 0 12px rgba(139,92,246,0.45);'
          : '';
        const passiveStyle = isPassive ? 'opacity:0.45;' : '';
        const interCls = isPassive
          ? 'pointer-events-none'
          : 'pointer-events-auto hover:scale-110 transition-transform cursor-grab';
        return `
          <button
            type="button"
            data-map-light-id="${this.escapeHtml(l.id)}"
            class="portal-panel ${interCls} absolute w-7 h-7 rounded-full flex items-center justify-center shadow-md"
            style="left:${l.x}px; top:${l.y}px; transform:translate(-50%,-50%); ${ringStyle} ${selectedStyle} ${passiveStyle}"
            title="Luz de escenario (${l.radiusMeters} m · ${tone.label}) — Arrastrar o clic para editar"
          >${renderUiLineIcon('bulb', 'w-3.5 h-3.5')}</button>
        `;
      })
      .join('');
    if (isPassive) return;

    layer.querySelectorAll('[data-map-light-id]').forEach((btn) => {
      const lightId = btn.dataset.mapLightId;
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const found = (Service.state.mapLights || []).find((ml) => ml && ml.id === lightId);
        if (found) this.openMapLightContextMenu(e.clientX, e.clientY, found);
      });
      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const found = (Service.state.mapLights || []).find((ml) => ml && ml.id === lightId);
        if (!found) return;
        const inSelectMode = Service.state.stageLayer === 'select';
        const curLightIds = Array.isArray(Service.state.selectedMapLightIds) ? [...Service.state.selectedMapLightIds] : [];
        const curWallIds = Array.isArray(Service.state.selectedWallIds) ? [...Service.state.selectedWallIds] : [];
        if (inSelectMode && e.shiftKey) {
          const idx = curLightIds.indexOf(lightId);
          if (idx >= 0) curLightIds.splice(idx, 1);
          else curLightIds.push(lightId);
          Service.setSelectedMapLightIds(curLightIds);
          return;
        }
        const isGroupSelected = inSelectMode && curLightIds.includes(lightId) && (curLightIds.length + curWallIds.length > 1);
        if (inSelectMode && !isGroupSelected) {
          if (curWallIds.length > 0) Service.setSelectedWallIds([]);
          Service.setSelectedMapLightIds([lightId]);
        }
        const startX = e.clientX;
        const startY = e.clientY;
        const origX = Number(found.x) || 0;
        const origY = Number(found.y) || 0;
        const groupLights = isGroupSelected
          ? (Service.state.mapLights || [])
              .filter((ml) => ml && curLightIds.includes(ml.id))
              .map((ml) => ({ id: ml.id, x: Number(ml.x) || 0, y: Number(ml.y) || 0 }))
          : [{ id: lightId, x: origX, y: origY }];
        const groupWalls = isGroupSelected
          ? (Service.state.walls || [])
              .filter((w) => w && curWallIds.includes(w.id))
              .map((w) => ({ id: w.id, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }))
          : [];
        let moved = false;
        let curX = origX;
        let curY = origY;
        let lastDx = 0;
        let lastDy = 0;
        try {
          btn.setPointerCapture(e.pointerId);
        } catch (_) {}

        const onMove = (ev) => {
          const dx = ev.clientX - startX;
          const dy = ev.clientY - startY;
          if (!moved && Math.hypot(dx, dy) > 4) moved = true;
          if (moved) {
            const zoom = Math.max(0.1, Number(Service.state.camera?.zoom) || 1);
            lastDx = Math.round(dx / zoom);
            lastDy = Math.round(dy / zoom);
            curX = Math.max(0, Math.min(2400, origX + lastDx));
            curY = Math.max(0, Math.min(1600, origY + lastDy));
            btn.style.left = `${curX}px`;
            btn.style.top = `${curY}px`;
            if (isGroupSelected) {
              for (const gl of groupLights) {
                if (gl.id === lightId) continue;
                const el = layer.querySelector(`[data-map-light-id="${gl.id}"]`);
                if (el) {
                  el.style.left = `${Math.max(0, Math.min(2400, gl.x + lastDx))}px`;
                  el.style.top = `${Math.max(0, Math.min(1600, gl.y + lastDy))}px`;
                }
              }
              const byId = new Map((Service.state.walls || []).filter(Boolean).map((w) => [w.id, w]));
              for (const gw of groupWalls) {
                const live = byId.get(gw.id);
                if (!live) continue;
                live.x1 = Math.max(0, Math.min(2400, gw.x1 + lastDx));
                live.y1 = Math.max(0, Math.min(1600, gw.y1 + lastDy));
                live.x2 = Math.max(0, Math.min(2400, gw.x2 + lastDx));
                live.y2 = Math.max(0, Math.min(1600, gw.y2 + lastDy));
              }
              this.scheduleFogRedraw(Service.state);
              this.renderVectorOverlay(Service.state);
            }
          }
        };
        const onUp = (ev) => {
          btn.removeEventListener('pointermove', onMove);
          btn.removeEventListener('pointerup', onUp);
          btn.removeEventListener('pointercancel', onUp);
          try {
            btn.releasePointerCapture(ev.pointerId);
          } catch (_) {}
          if (moved) {
            if (isGroupSelected) {
              Service.pushUndoSnapshot();
              for (const gl of groupLights) {
                const liveL = (Service.state.mapLights || []).find((ml) => ml && ml.id === gl.id);
                if (liveL) {
                  liveL.x = Math.max(0, Math.min(2400, gl.x + lastDx));
                  liveL.y = Math.max(0, Math.min(1600, gl.y + lastDy));
                }
              }
              Service.syncWorldToPeers();
              Service.notify({ redrawFog: true });
            } else {
              Service.updateMapLight(lightId, { x: curX, y: curY });
            }
          } else {
            const latest = (Service.state.mapLights || []).find((ml) => ml && ml.id === lightId);
            if (latest) this.openMapLightContextMenu(ev.clientX, ev.clientY, latest);
          }
        };
        btn.addEventListener('pointermove', onMove);
        btn.addEventListener('pointerup', onUp);
        btn.addEventListener('pointercancel', onUp);
      });
    });
  },

  isDoorVisibleOnBoard(door, state) {
    if (!door || !isWallDoor(door)) return false;
    const useDynamic = Boolean(state?.dynamicLighting);
    const rememberExplored = state?.rememberExplored !== false;
    const visSources = useDynamic && state?.role !== 'gm' ? Selector.getAlliedVisibilityPolygons(state) : [];
    const ambientId = Selector.getActiveAmbientLight(state);
    const lightPolys = useDynamic && state?.role !== 'gm' ? Selector.getActiveLightPolygons(state) : [];
    return isDoorVisibleToSeat(door, {
      role: state?.role || 'gm',
      dynamicLighting: useDynamic,
      visSources,
      isExploredFn: rememberExplored ? (x, y) => this.isPointExplored(x, y) : null,
      ambient: ambientId,
      lightPolys
    });
  },

  _renderDoorIconGlyph(ctx, visualState, isSecret) {
    const isOpen = visualState === 'open';
    const isLocked = visualState === 'locked';

    // Subtle frosted dark medallion for crisp legibility over any map art
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 1.5;
    ctx.fillStyle = isSecret
      ? 'rgba(38, 18, 62, 0.84)'
      : isLocked
        ? 'rgba(42, 24, 10, 0.82)'
        : isOpen
          ? 'rgba(15, 23, 42, 0.56)'
          : 'rgba(15, 23, 42, 0.78)';
    ctx.beginPath();
    ctx.arc(0, 0, 13.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Hairline ring (white for normal closed, amber for locked, emerald for open, dashed violet for GM secret door)
    ctx.lineWidth = isSecret || isLocked ? 1.5 : 1.3;
    ctx.strokeStyle = isSecret
      ? 'rgba(192, 132, 252, 0.92)'
      : isLocked
        ? 'rgba(251, 191, 36, 0.88)'
        : isOpen
          ? 'rgba(52, 211, 153, 0.85)'
          : 'rgba(255, 255, 255, 0.65)';
    if (isSecret) ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.arc(0, 0, 13.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Minimalist white line-art glyph
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.65;
    const lineColor = isSecret ? '#f3e8ff' : isLocked ? '#fef3c7' : '#ffffff';

    if (isLocked) {
      ctx.strokeStyle = lineColor;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(0, -2.1, 3.0, Math.PI, 0, false);
      ctx.lineTo(3.0, -0.3);
      ctx.moveTo(-3.0, -2.1);
      ctx.lineTo(-3.0, -0.3);
      ctx.stroke();
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(-4.8, -0.3, 9.6, 6.6, 1.8);
      } else {
        ctx.rect(-4.8, -0.3, 9.6, 6.6);
      }
      ctx.stroke();
      ctx.fillStyle = lineColor;
      ctx.beginPath();
      ctx.arc(0, 3.0, 1.1, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    ctx.strokeStyle = lineColor;
    ctx.globalAlpha = isOpen ? 0.7 : 0.95;
    ctx.beginPath();
    ctx.moveTo(-6.5, 5.5);
    ctx.lineTo(6.5, 5.5);
    ctx.stroke();

    if (!isOpen) {
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(-4.5, 5.5);
      ctx.lineTo(-4.5, -5.5);
      ctx.lineTo(4.5, -5.5);
      ctx.lineTo(4.5, 5.5);
      ctx.stroke();
      ctx.fillStyle = lineColor;
      ctx.beginPath();
      ctx.arc(2.1, 0.5, 1.15, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.moveTo(-4.5, 5.5);
      ctx.lineTo(-4.5, -5.5);
      ctx.lineTo(4.5, -5.5);
      ctx.lineTo(4.5, 5.5);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = isSecret ? '#e9d5ff' : '#ecfdf5';
      ctx.beginPath();
      ctx.moveTo(-4.5, 5.5);
      ctx.lineTo(-4.5, -5.5);
      ctx.lineTo(1.8, -3.2);
      ctx.lineTo(1.8, 7.2);
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = isSecret ? '#e9d5ff' : '#a7f3d0';
      ctx.beginPath();
      ctx.arc(-0.2, 1.6, 1.05, 0, Math.PI * 2);
      ctx.fill();
    }
  },

  getDoorIconSprite(visualState, isSecret) {
    if (typeof document === 'undefined') return null;
    if (!this._doorIconSprites) this._doorIconSprites = new Map();
    const key = `${visualState}|${isSecret ? 1 : 0}`;
    const cached = this._doorIconSprites.get(key);
    if (cached) return cached;

    const scale = 2;
    const c = document.createElement('canvas');
    c.width = 44 * scale;
    c.height = 44 * scale;
    const dctx = c.getContext('2d');
    if (dctx) {
      dctx.save();
      dctx.scale(scale, scale);
      dctx.translate(22, 22);
      this._renderDoorIconGlyph(dctx, visualState, isSecret);
      dctx.restore();
    }
    this._doorIconSprites.set(key, c);
    return c;
  },

  renderDoorIconSvg(door, { role = 'gm' } = {}) {
    if (!door) return '';
    const mx = (Number(door.x1) + Number(door.x2)) / 2;
    const my = (Number(door.y1) + Number(door.y2)) / 2;
    const isSecret = isWallSecretDoor(door);
    const visualState = resolveDoorVisualState(door, { role });
    const isOpen = visualState === 'open';
    const isLocked = visualState === 'locked';

    const fill = isSecret
      ? 'rgba(38, 18, 62, 0.84)'
      : isLocked
        ? 'rgba(42, 24, 10, 0.82)'
        : isOpen
          ? 'rgba(15, 23, 42, 0.56)'
          : 'rgba(15, 23, 42, 0.78)';
    const ringStroke = isSecret
      ? 'rgba(192, 132, 252, 0.92)'
      : isLocked
        ? 'rgba(251, 191, 36, 0.88)'
        : isOpen
          ? 'rgba(52, 211, 153, 0.85)'
          : 'rgba(255, 255, 255, 0.65)';
    const ringWidth = isSecret || isLocked ? 1.5 : 1.3;
    const ringDash = isSecret ? ' stroke-dasharray="3 2"' : '';
    const lineColor = isSecret ? '#f3e8ff' : isLocked ? '#fef3c7' : '#ffffff';

    let glyph = '';
    if (isLocked) {
      glyph = `
        <path d="M-3 -0.3 L-3 -2.1 A3 3 0 0 1 3 -2.1 L3 -0.3" fill="none" stroke="${lineColor}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" />
        <rect x="-4.8" y="-0.3" width="9.6" height="6.6" rx="1.8" fill="none" stroke="${lineColor}" stroke-width="1.65" stroke-linejoin="round" />
        <circle cx="0" cy="3" r="1.1" fill="${lineColor}" />
      `;
    } else if (!isOpen) {
      glyph = `
        <line x1="-6.5" y1="5.5" x2="6.5" y2="5.5" stroke="${lineColor}" stroke-width="1.65" stroke-linecap="round" opacity="0.95" />
        <polyline points="-4.5,5.5 -4.5,-5.5 4.5,-5.5 4.5,5.5" fill="none" stroke="${lineColor}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="2.1" cy="0.5" r="1.15" fill="${lineColor}" />
      `;
    } else {
      const leafColor = isSecret ? '#e9d5ff' : '#ecfdf5';
      const knobColor = isSecret ? '#e9d5ff' : '#a7f3d0';
      glyph = `
        <line x1="-6.5" y1="5.5" x2="6.5" y2="5.5" stroke="${lineColor}" stroke-width="1.65" stroke-linecap="round" opacity="0.7" />
        <polyline points="-4.5,5.5 -4.5,-5.5 4.5,-5.5 4.5,5.5" fill="none" stroke="${lineColor}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" opacity="0.45" />
        <polygon points="-4.5,5.5 -4.5,-5.5 1.8,-3.2 1.8,7.2" fill="none" stroke="${leafColor}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="-0.2" cy="1.6" r="1.05" fill="${knobColor}" />
      `;
    }

    const safeId = typeof this.escapeHtml === 'function' ? this.escapeHtml(door.id || '') : String(door.id || '');
    return `
      <g data-door-icon="${safeId}" transform="translate(${mx}, ${my})">
        <circle cx="0" cy="1.5" r="14" fill="rgba(0, 0, 0, 0.32)" />
        <circle cx="0" cy="0" r="13.5" fill="${fill}" stroke="${ringStroke}" stroke-width="${ringWidth}"${ringDash} />
        ${glyph}
      </g>
    `;
  },

  drawMinimalistDoorIcon(ctx, door, { role = 'gm' } = {}) {
    if (!ctx || !door) return;
    const mx = (Number(door.x1) + Number(door.x2)) / 2;
    const my = (Number(door.y1) + Number(door.y2)) / 2;
    const isSecret = isWallSecretDoor(door);
    const visualState = resolveDoorVisualState(door, { role });

    const sprite = this.getDoorIconSprite?.(visualState, isSecret);
    if (sprite) {
      ctx.drawImage(sprite, mx - 22, my - 22, 44, 44);
      return;
    }

    ctx.save();
    ctx.translate(mx, my);
    this._renderDoorIconGlyph(ctx, visualState, isSecret);
    ctx.restore();
  }
};
