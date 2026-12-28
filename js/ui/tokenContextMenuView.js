/* ==========================================================================
   TOKEN CONTEXT MENU VIEW: SINGLE & MULTI-TOKEN CONTEXTUAL MENUS
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { formatConditionMetaSummary } from '../utils/conditionMetaModel.js?v=20261227a1';
import {
  formatDistance,
  resolveTokenDarkvisionMeters,
  resolveTokenLightMeters,
  stepDistanceMeters
} from '../utils/lightingModel.js?v=20261227a1';
import {
  buildTokenMenuSpec,
  buildMultiTokenMenuSpec,
  parseHpInputExpression,
  stepPresetValue
} from '../utils/contextMenuModel.js?v=20261227a1';
import { renderUiLineIcon } from '../utils/uiIcons.js?v=20261227a1';

export const TokenContextMenuViewMethods = {
  renderTokenContextMenu(tok, state) {
    if (this.els.contextToolsRow) {
      this.els.contextToolsRow.classList.add('hidden');
      this.els.contextToolsRow.classList.remove('grid');
    }

    const isAlly = tok.isAlly !== false;
    const maxHp = Math.max(1, Number(tok.maxHp) || 1);
    const curHp = Math.max(0, Math.min(maxHp, Number(tok.hp) || 0));
    const hpPct = Math.max(0, Math.min(100, Math.round((curHp / maxHp) * 100)));
    const hpFillColor = hpPct <= 20 ? '#ef4444' : hpPct <= 50 ? '#f59e0b' : '#10b981';

    if (this.els.contextTokenHeader) {
      this.els.contextTokenHeader.className = 'flex items-center justify-between gap-2 px-2 py-1 rounded-xl text-[11px]';
      this.els.contextTokenHeader.innerHTML = `
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="w-2.5 h-2.5 rounded-full flex-shrink-0" style="background:${this.escapeHtml(tok.color || '#8b5cf6')};"></span>
          <span class="font-semibold truncate max-w-[130px]">${this.escapeHtml(tok.name)}</span>
        </div>
        <div class="flex items-center gap-1.5 flex-shrink-0 font-mono-tech text-[10px]">
          <span class="opacity-75">CA ${tok.ac}</span>
          <button type="button" data-ctx-focus-tok class="portal-btn portal-subpanel w-6 h-6 p-0 rounded-md flex items-center justify-center" title="Centrar cámara en ficha">${renderUiLineIcon('crosshair', 'w-3 h-3')}</button>
        </div>
      `;
      const focusBtn = this.els.contextTokenHeader.querySelector('[data-ctx-focus-tok]');
      if (focusBtn) {
        focusBtn.addEventListener('click', () => {
          this.centerCameraOnToken(tok);
          this.hideContextMenu();
        });
      }
      this.els.contextTokenHeader.dataset.ally = isAlly ? '1' : '0';
    }

    const visionCfg = Selector.getSystemVisionConfig(state);
    const lightMeters = resolveTokenLightMeters(tok);
    const spec = buildTokenMenuSpec({ role: state.role, token: tok });

    const handleTokenAction = (act) => {
      if (act === 'open-sheet') Service.selectToken(tok.id, true);
      else if (act === 'toggle-hide') Service.toggleTokenHidden(tok.id);
      else if (act === 'dup-tok') Service.duplicateToken(tok.id);
      else if (act === 'del-tok') Service.deleteToken(tok.id);
    };

    const activeConds = Array.isArray(tok.conditions) ? tok.conditions : [];
    const statusDefs = Selector.getSystemStatuses(state);
    const isGm = state.role === 'gm';
    const curSize = Math.max(1, Math.min(4, Math.round(Number(tok.size) || 1)));
    const curAura = Number(tok.auraRadius) || 0;
    const unit = visionCfg.distanceUnit || 'm';
    const dvMeters = resolveTokenDarkvisionMeters(tok);
    const tpl = tok.actorKey
      ? (state.customActors || []).find((a) => a && a.key === tok.actorKey)
      : null;
    const baseSize = Math.max(1, Math.min(4, Math.round(Number(tpl?.size) || 1)));
    const baseLight = Math.max(0, Math.min(60, Number(tpl?.lightMeters) || 0));
    const baseDv = resolveTokenDarkvisionMeters(tpl);
    const hasTempOverride =
      (isGm && curSize !== baseSize) ||
      Math.abs(lightMeters - baseLight) > 0.05 ||
      Math.abs(dvMeters - baseDv) > 0.05;

    const sizeSteps = [1, 2, 3, 4];
    const auraSteps = [0, 90, 135];

    const lightValTxt = lightMeters > 0 ? formatDistance(lightMeters, unit) : 'Off';
    const dvValTxt = dvMeters > 0 ? formatDistance(dvMeters, unit) : 'Off';
    const auraValTxt = curAura === 135 ? '15 ft' : curAura === 90 ? '10 ft' : curAura > 0 ? `${curAura}px` : 'Off';

    const triLeft = '<svg class="w-2.5 h-2.5" viewBox="0 0 16 16" fill="currentColor"><polygon points="10.5,3.5 4.5,8 10.5,12.5"/></svg>';
    const triRight = '<svg class="w-2.5 h-2.5" viewBox="0 0 16 16" fill="currentColor"><polygon points="5.5,3.5 11.5,8 5.5,12.5"/></svg>';
    const renderStepper = (propKey, iconKey, label, valTxt, stepTitle = '') => `
      <div class="portal-subpanel rounded-xl px-2 py-1.5 flex flex-col gap-1">
        <span class="opacity-75 font-medium flex items-center gap-1.5 text-[10px] leading-none">
          ${renderUiLineIcon(iconKey, 'w-3 h-3 shrink-0')}
          <span class="truncate">${label}</span>
        </span>
        <div class="flex items-center justify-between gap-1">
          <button type="button" data-ctx-step="${propKey}" data-ctx-dir="-1" class="portal-btn w-6 h-6 p-0 rounded-full flex items-center justify-center opacity-70 hover:opacity-100" aria-label="Reducir ${label}" ${stepTitle ? `title="${stepTitle}"` : ''}>${triLeft}</button>
          <span class="font-mono-tech text-[10px] font-semibold tabular-nums select-none truncate">${this.escapeHtml(valTxt)}</span>
          <button type="button" data-ctx-step="${propKey}" data-ctx-dir="1" class="portal-btn w-6 h-6 p-0 rounded-full flex items-center justify-center opacity-70 hover:opacity-100" aria-label="Aumentar ${label}" ${stepTitle ? `title="${stepTitle}"` : ''}>${triRight}</button>
        </div>
      </div>
    `;

    const quickHtml = `
      <div class="flex items-center gap-1.5">
        <div class="portal-subpanel flex-1 h-7 rounded-full p-0.5 flex items-center gap-1 select-none">
          <button type="button" data-ctx-hp-step="-1" class="portal-btn w-6 h-6 p-0 rounded-full flex items-center justify-center text-rose-400 font-bold text-xs shrink-0 hover:bg-white/10" title="−1 HP (Shift: −5)">−</button>
          <div data-ctx-hp-track class="relative flex-1 h-5 rounded-full bg-black/30 overflow-hidden cursor-ew-resize flex items-center justify-center" title="Arrastra para ajustar vida o haz clic para escribir (ej. -7)">
            <div data-ctx-hp-fill class="absolute inset-y-0 left-0 rounded-full transition-[width] duration-75 pointer-events-none" style="width:${hpPct}%; background:${hpFillColor}; opacity:0.55;"></div>
            <span data-ctx-hp-label class="relative z-10 font-mono-tech text-[10.5px] font-bold tabular-nums drop-shadow">${curHp} / ${maxHp}</span>
            <input type="text" data-ctx-hp-input class="hidden relative z-20 w-full h-full bg-black/70 text-center font-mono-tech text-[10.5px] font-bold outline-none rounded-full px-1" placeholder="-5 o 12" />
          </div>
          <button type="button" data-ctx-hp-step="1" class="portal-btn w-6 h-6 p-0 rounded-full flex items-center justify-center text-emerald-400 font-bold text-xs shrink-0 hover:bg-white/10" title="+1 HP (Shift: +5)">+</button>
        </div>
        <button type="button" data-ctx-quick="open-sheet" class="portal-subpanel portal-btn w-7 h-7 p-0 rounded-full flex items-center justify-center shrink-0" title="Abrir Ficha">${renderUiLineIcon('file-text', 'w-3.5 h-3.5')}</button>
      </div>
      <div class="grid grid-cols-5 gap-1 pt-1 border-t" style="border-color: var(--hairline);">
        ${statusDefs
          .map((def) => {
            const active = activeConds.includes(def.key);
            return `
              <button
                type="button"
                data-ctx-cond="${this.escapeHtml(def.key)}"
                title="${this.escapeHtml(def.label)}"
                class="portal-seg-btn h-6 p-0 rounded-lg flex items-center justify-center transition-transform ${active ? 'is-active scale-105' : 'portal-subpanel opacity-80 hover:opacity-100'}"
                style="${active ? `background:${def.color}; color:#ffffff; border-color:${def.color};` : `color:${def.color};`}"
              >${this.renderStatusSymbolSvg(def.icon, 'w-3.5 h-3.5', state)}</button>
            `;
          })
          .join('')}
      </div>
      ${
        activeConds.length > 0
          ? (() => {
              const hasAnyMeta = activeConds.some((k) => {
                const m = tok.conditionMeta?.[k];
                return (Number(m?.stacks) || 0) > 0 || (Number(m?.rounds) || 0) > 0;
              });
              const rowsHtml = activeConds
                .map((k) => {
                  const def = Selector.getStatusDef(state, k);
                  const m = tok.conditionMeta?.[k] || {};
                  const st = Math.max(0, Number(m.stacks) || 0);
                  const rd = Math.max(0, Number(m.rounds) || 0);
                  const sumTxt = formatConditionMetaSummary(m);
                  return `<div class="flex items-center justify-between gap-1.5 py-0.5">
                    <span class="truncate flex-1 font-medium" style="color:${def.color};" title="${this.escapeHtml(sumTxt || def.label)}">${this.escapeHtml(def.label)}</span>
                    <div class="flex items-center gap-1 shrink-0 font-mono-tech text-[9.5px]">
                      <span class="opacity-65">Nv</span>
                      <button type="button" data-ctx-cond-meta="${this.escapeHtml(k)}:stacks:-1" class="portal-btn portal-subpanel w-4 h-4 p-0 rounded text-[10px]">−</button>
                      <span class="w-4 text-center">${st}</span>
                      <button type="button" data-ctx-cond-meta="${this.escapeHtml(k)}:stacks:1" class="portal-btn portal-subpanel w-4 h-4 p-0 rounded text-[10px]">+</button>
                      <span class="opacity-65 ml-1">R</span>
                      <button type="button" data-ctx-cond-meta="${this.escapeHtml(k)}:rounds:-1" class="portal-btn portal-subpanel w-4 h-4 p-0 rounded text-[10px]">−</button>
                      <span class="w-4 text-center">${rd}</span>
                      <button type="button" data-ctx-cond-meta="${this.escapeHtml(k)}:rounds:1" class="portal-btn portal-subpanel w-4 h-4 p-0 rounded text-[10px]">+</button>
                    </div>
                  </div>`;
                })
                .join('');
              return `<details class="pt-1 border-t text-[10px]" style="border-color: var(--hairline);" ${hasAnyMeta ? 'open' : ''}>
                <summary class="cursor-pointer select-none opacity-75 hover:opacity-100 font-medium">Duración / Niveles (${activeConds.length})</summary>
                <div class="flex flex-col gap-0.5 pt-1">${rowsHtml}</div>
              </details>`;
            })()
          : ''
      }
      <div class="grid grid-cols-2 gap-1.5 pt-1.5 border-t text-[10.5px]" style="border-color: var(--hairline);">
        ${renderStepper('light', 'bulb', 'Luz', lightValTxt, '±1 (Shift: ±5)')}
        ${isGm ? renderStepper('size', 'maximize', 'Tamaño', `${curSize}×${curSize}`) : ''}
        ${isAlly ? renderStepper('darkvision', 'moon', 'Visión oscura', dvValTxt, '±1 (Shift: ±5)') : ''}
        ${renderStepper('aura', 'circle-dot', 'Aura', auraValTxt)}
        ${hasTempOverride ? `
        <button type="button" data-ctx-reset-temp class="col-span-2 portal-btn portal-subpanel w-full py-1 rounded-lg text-[9.5px] opacity-85 hover:opacity-100 flex items-center justify-center gap-1" title="Restaurar tamaño, luz y visión fijos del personaje">${renderUiLineIcon('rotate-ccw', 'w-3 h-3')}<span>Restablecer a valores fijos</span></button>
        ` : ''}
        ${isGm && isAlly ? `
        <button type="button" data-ctx-shared-control class="col-span-2 portal-btn ${tok.sharedControl ? 'portal-btn-accent' : 'portal-subpanel'} w-full min-h-6 py-1 px-2 rounded-lg text-[10px] font-semibold flex items-center justify-center gap-1.5" title="Permitir que todos los jugadores con asiento controlen este token">${tok.sharedControl ? 'Control compartido: Todos' : 'Compartir control con jugadores'}</button>
        ` : ''}
      </div>
    `;

    this.els.contextSubOptionsRow.className = 'flex flex-col gap-1.5';
    this.els.contextSubOptionsRow.style.order = '1';
    this.els.contextDynamicRow.style.order = '2';
    if (this.els.contextTokenHeader) this.els.contextTokenHeader.style.order = '0';
    this.els.contextSubOptionsRow.innerHTML = quickHtml;

    const refreshMenu = () => {
      const refreshed = Service.state.tokens.find((t) => t.id === tok.id);
      if (refreshed) this.renderTokenContextMenu(refreshed, Service.state);
    };

    this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-quick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handleTokenAction(btn.dataset.ctxQuick);
        this.hideContextMenu();
      });
    });

    this.els.contextSubOptionsRow.querySelector('[data-ctx-shared-control]')?.addEventListener('click', () => {
      Service.toggleTokenSharedControl(tok.id);
      refreshMenu();
    });

    this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-hp-step]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const baseDir = Number(btn.dataset.ctxHpStep) || 0;
        const delta = baseDir * (e.shiftKey ? 5 : 1);
        Service.adjustTokenHp(tok.id, delta);
        refreshMenu();
      });
    });

    const hpTrack = this.els.contextSubOptionsRow.querySelector('[data-ctx-hp-track]');
    const hpFill = this.els.contextSubOptionsRow.querySelector('[data-ctx-hp-fill]');
    const hpLabel = this.els.contextSubOptionsRow.querySelector('[data-ctx-hp-label]');
    const hpInput = this.els.contextSubOptionsRow.querySelector('[data-ctx-hp-input]');
    if (hpTrack && hpFill && hpLabel && hpInput) {
      let dragging = false;
      let moved = false;
      let startX = 0;
      let previewHp = curHp;

      const updateScrub = (clientX) => {
        const rect = hpTrack.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
        previewHp = Math.round(ratio * maxHp);
        const pct = Math.round((previewHp / maxHp) * 100);
        hpFill.style.width = `${pct}%`;
        hpFill.style.background = pct <= 20 ? '#ef4444' : pct <= 50 ? '#f59e0b' : '#10b981';
        hpLabel.textContent = `${previewHp} / ${maxHp}`;
      };

      hpTrack.addEventListener('pointerdown', (e) => {
        if (e.target === hpInput) return;
        e.preventDefault();
        dragging = true;
        moved = false;
        startX = e.clientX;
        previewHp = curHp;
        try {
          hpTrack.setPointerCapture(e.pointerId);
        } catch (_) {}
      });
      hpTrack.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        if (Math.abs(e.clientX - startX) > 4) moved = true;
        if (moved) updateScrub(e.clientX);
      });
      hpTrack.addEventListener('pointerup', (e) => {
        if (!dragging) return;
        dragging = false;
        try {
          hpTrack.releasePointerCapture(e.pointerId);
        } catch (_) {}
        if (moved) {
          Service.setTokenHp(tok.id, previewHp);
          refreshMenu();
        } else {
          hpLabel.classList.add('hidden');
          hpInput.classList.remove('hidden');
          hpInput.value = '';
          hpInput.focus();
        }
      });

      const commitInput = () => {
        const parsed = parseHpInputExpression(hpInput.value, curHp, maxHp);
        hpInput.classList.add('hidden');
        hpLabel.classList.remove('hidden');
        if (parsed !== null) {
          Service.setTokenHp(tok.id, parsed);
          refreshMenu();
        }
      };
      hpInput.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          commitInput();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          hpInput.classList.add('hidden');
          hpLabel.classList.remove('hidden');
        }
      });
      hpInput.addEventListener('blur', commitInput);
    }

    this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-step]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const prop = btn.dataset.ctxStep;
        const dir = Number(btn.dataset.ctxDir) || 1;
        if (prop === 'light') {
          const next = stepDistanceMeters(lightMeters, dir, { unit, shiftKey: e.shiftKey, min: 0, max: 60 });
          Service.setTokenLight(tok.id, next);
        } else if (prop === 'size') {
          const next = stepPresetValue(curSize, sizeSteps, dir);
          Service.setTokenSize(tok.id, next);
        } else if (prop === 'darkvision') {
          const next = stepDistanceMeters(dvMeters, dir, { unit, shiftKey: e.shiftKey, min: 0, max: 36 });
          Service.setTokenDarkvisionMeters(tok.id, next);
        } else if (prop === 'aura') {
          const next = stepPresetValue(curAura, auraSteps, dir);
          Service.setTokenAura(tok.id, next);
        }
        refreshMenu();
      });
    });

    const resetTempBtn = this.els.contextSubOptionsRow.querySelector('[data-ctx-reset-temp]');
    if (resetTempBtn) {
      resetTempBtn.addEventListener('click', () => {
        Service.resetTokenTempProps(tok.id);
        refreshMenu();
      });
    }

    this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-cond]').forEach((b) => {
      b.addEventListener('click', () => {
        const key = b.dataset.ctxCond;
        Service.toggleTokenCondition(tok.id, key);
        const updatedTok = Service.state.tokens.find((t) => t.id === tok.id);
        const isNowActive = Boolean(updatedTok && Array.isArray(updatedTok.conditions) && updatedTok.conditions.includes(key));
        const def = Selector.getStatusDef(Service.state, key);
        b.classList.toggle('is-active', isNowActive);
        b.classList.toggle('scale-105', isNowActive);
        b.classList.toggle('portal-subpanel', !isNowActive);
        b.classList.toggle('opacity-80', !isNowActive);
        b.style.background = isNowActive ? def.color : '';
        b.style.color = isNowActive ? '#ffffff' : def.color;
        b.style.borderColor = isNowActive ? def.color : '';
        refreshMenu();
      });
    });

    this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-cond-meta]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const [key, field, deltaRaw] = String(b.dataset.ctxCondMeta || '').split(':');
        if (!key || !field) return;
        Service.adjustTokenConditionMeta(tok.id, key, field, Number(deltaRaw));
        refreshMenu();
      });
    });

    this.renderContextMenuSections(this.els.contextDynamicRow, spec.sections, handleTokenAction);
  },

  openMultiTokenContextMenu(clientX, clientY, tokens = []) {
    const state = Service.state;
    const list = Array.isArray(tokens) ? tokens.filter(Boolean) : [];
    if (list.length < 2) return;
    const ids = list.map((t) => t.id);
    const spec = buildMultiTokenMenuSpec({ role: state.role, tokens: list });

    if (this.els.contextToolsRow) {
      this.els.contextToolsRow.classList.add('hidden');
      this.els.contextToolsRow.classList.remove('grid');
    }
    if (this.els.contextTokenHeader) {
      this.els.contextTokenHeader.style.order = '0';
      this.els.contextTokenHeader.className = 'flex items-center justify-between gap-2 px-2 py-1 rounded-xl text-[11px]';
      this.els.contextTokenHeader.innerHTML = `
        <span class="font-semibold truncate">${this.escapeHtml(spec.header.title)}</span>
        <span class="opacity-65 text-[10px] font-mono-tech">Lote</span>
      `;
    }

    const handleBatchAction = (act) => {
      if (act === 'hp-minus') Service.adjustTokensHp(ids, -1);
      else if (act === 'hp-plus') Service.adjustTokensHp(ids, 1);
      else if (act === 'hp-m5') Service.adjustTokensHp(ids, -5);
      else if (act === 'hp-p5') Service.adjustTokensHp(ids, 5);
      else if (act === 'light') Service.cycleTokensLight(ids);
      else if (act === 'aura') Service.cycleTokensAura(ids);
      else if (act === 'init') {
        const immediate = list.length > 1;
        list.forEach((tok) => Service.rollTokenInitiative(tok, { immediate }));
      } else if (act === 'toggle-hide') Service.toggleTokensHidden(ids);
      else if (act === 'dup-toks') Service.duplicateTokens(ids);
      else if (act === 'del-toks') {
        const count = Service.deleteTokens(ids);
        if (count > 0) this.showActionToast?.(`🗑 ${count} fichas eliminadas`);
      }
    };

    const statusDefs = Selector.getSystemStatuses(state);
    const quickHtml = `
      <div class="portal-ctx-quick" style="grid-template-columns: repeat(4, minmax(0, 1fr));">
        ${spec.quickActions
          .map((q) => {
            const toneCls = q.tone === 'danger' ? 'text-red-400' : q.tone === 'success' ? 'text-emerald-400' : '';
            return `<button type="button" data-ctx-quick="${q.id}" class="portal-subpanel portal-btn portal-ctx-quick-btn font-mono-tech ${toneCls}" title="${this.escapeHtml(q.title || q.label)}">${this.escapeHtml(q.label)}</button>`;
          })
          .join('')}
      </div>
      <div class="grid grid-cols-5 gap-1 pt-1 border-t" style="border-color: var(--hairline);">
        ${statusDefs
          .map((def) => {
            const allHave = list.every((t) => Array.isArray(t.conditions) && t.conditions.includes(def.key));
            return `
              <button
                type="button"
                data-ctx-cond="${this.escapeHtml(def.key)}"
                title="${this.escapeHtml(def.label)} (aplicar a todas)"
                class="portal-seg-btn h-6 p-0 rounded-lg flex items-center justify-center transition-transform ${allHave ? 'is-active scale-105' : 'portal-subpanel opacity-80 hover:opacity-100'}"
                style="${allHave ? `background:${def.color}; color:#ffffff; border-color:${def.color};` : `color:${def.color};`}"
              >${this.renderStatusSymbolSvg(def.icon, 'w-3.5 h-3.5', state)}</button>
            `;
          })
          .join('')}
      </div>
    `;

    this.els.contextSubOptionsRow.className = 'flex flex-col gap-1.5';
    this.els.contextSubOptionsRow.style.order = '1';
    this.els.contextDynamicRow.style.order = '2';
    this.els.contextSubOptionsRow.innerHTML = quickHtml;

    this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-quick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handleBatchAction(btn.dataset.ctxQuick);
        this.hideContextMenu();
      });
    });

    this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-cond]').forEach((b) => {
      b.addEventListener('click', () => {
        const key = b.dataset.ctxCond;
        Service.toggleTokensCondition(ids, key);
        const refreshed = Service.getSelectedControllableTokens(ids);
        const allNow = refreshed.length > 0 && refreshed.every((t) => Array.isArray(t.conditions) && t.conditions.includes(key));
        const def = Selector.getStatusDef(Service.state, key);
        b.classList.toggle('is-active', allNow);
        b.classList.toggle('scale-105', allNow);
        b.classList.toggle('portal-subpanel', !allNow);
        b.classList.toggle('opacity-80', !allNow);
        b.style.background = allNow ? def.color : '';
        b.style.color = allNow ? '#ffffff' : def.color;
        b.style.borderColor = allNow ? def.color : '';
      });
    });

    this.renderContextMenuSections(this.els.contextDynamicRow, spec.sections, handleBatchAction);
    this.positionContextMenu(clientX, clientY);
  }
};
