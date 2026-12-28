/* ==========================================================================
   FORMULA HELPER VIEW: AYUDANTE COLAPSABLE DE FÓRMULAS PARA EL CREADOR DE ÍTEMS
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { appendTagToCsv, collectSystemTagSuggestions, normalizeTagList } from '../utils/rollAlertsModel.js?v=20261227a1';

export const FormulaHelperViewMethods = {
  activeFormulaHelperKey: null,

  syncTagSuggestionsUi() {
    if (typeof document === 'undefined') return;
    const suggestions = collectSystemTagSuggestions(Service.state);
    const datalist = document.getElementById('portalTagSuggestionsList');
    if (datalist) {
      datalist.innerHTML = suggestions.map((t) => `<option value="${this.escapeHtml(t)}"></option>`).join('');
    }
    const chipsBox = document.getElementById('customItemTagSuggestions');
    if (!chipsBox) return;
    const currentSet = new Set(normalizeTagList(this.els?.inpCustomItemTags?.value || ''));
    const available = suggestions.filter((t) => !currentSet.has(t)).slice(0, 8);
    chipsBox.innerHTML = available
      .map((t) => `<button type="button" data-quick-tag="${this.escapeHtml(t)}" class="portal-btn portal-subpanel px-1.5 py-0.5 rounded-full text-[9px] opacity-75 hover:opacity-100">+ ${this.escapeHtml(t)}</button>`)
      .join('');
    chipsBox.querySelectorAll('[data-quick-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!this.els?.inpCustomItemTags) return;
        this.els.inpCustomItemTags.value = appendTagToCsv(this.els.inpCustomItemTags.value, btn.dataset.quickTag);
        this.syncTagSuggestionsUi();
      });
    });
  },

  renderRollCritInputsHtml(idx, step) {
    const critVal = Number(step?.critThreshold) > 0 ? Number(step.critThreshold) : '';
    const fumbleVal = Number(step?.fumbleThreshold) > 0 ? Number(step.fumbleThreshold) : '';
    return `<div class="grid grid-cols-2 gap-1.5 text-[10px]">
      <label class="flex items-center gap-1 opacity-85"><span class="shrink-0">Crít ≥/≤</span><input type="number" data-b-crit="${idx}" value="${critVal}" min="1" max="100" placeholder="Auto" class="portal-num-input w-full py-0.5 text-center text-[10px]" title="Umbral opcional de crítico" /></label>
      <label class="flex items-center gap-1 opacity-85"><span class="shrink-0">Pifia</span><input type="number" data-b-fumble="${idx}" value="${fumbleVal}" min="1" max="100" placeholder="Auto" class="portal-num-input w-full py-0.5 text-center text-[10px]" title="Umbral opcional de pifia" /></label>
    </div>`;
  },

  renderFormulaHelperToggle(helperKey) {
    const active = this.activeFormulaHelperKey === helperKey;
    return `<button type="button" data-fh-toggle="${this.escapeHtml(helperKey)}" class="portal-seg-btn portal-panel px-1.5 py-0.5 text-[9.5px] font-mono-tech font-bold shrink-0 ${active ? 'is-active' : ''}" title="Ayudante de fórmulas">fx</button>`;
  },

  renderAdvToggle(idx, hasCustom = false) {
    const isOpen = this.activeAdvBlockIdx === idx;
    const dot = hasCustom && !isOpen
      ? '<span class="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full" style="background: var(--accent-primary);"></span>'
      : '';
    return `<button type="button" data-b-adv="${idx}" class="relative portal-seg-btn portal-panel px-1.5 py-0.5 text-[9.5px] font-bold shrink-0 ${isOpen ? 'is-active' : ''}" title="Opciones avanzadas">⋯${dot}</button>`;
  },

  renderCreatorCardShell(stepBadge, headerCenter, controls, row2Html, advHtml = '') {
    return `
      <div class="portal-subpanel rounded-xl p-2 flex flex-col gap-1.5 text-[10.5px]">
        <div class="flex items-center justify-between gap-1.5">${stepBadge}${headerCenter}${controls}</div>
        ${row2Html}
        ${advHtml}
      </div>`;
  },

  renderFormulaHelperBar(helperKey, stats) {
    if (this.activeFormulaHelperKey !== helperKey) return '';
    const esc = (v) => this.escapeHtml(v || '');
    const op = this.creatorFormulaOp === '-' ? '-' : '+';
    const opSwitch = `
      <div class="portal-seg inline-grid grid-cols-2 gap-0.5 text-[10px] mr-0.5" title="Modo: sumar (+) o restar (−)">
        <button type="button" data-b-formula-op="+" class="portal-seg-btn px-1.5 py-0.5 font-bold ${op === '+' ? 'is-active' : ''}">+</button>
        <button type="button" data-b-formula-op="-" class="portal-seg-btn px-1.5 py-0.5 font-bold ${op === '-' ? 'is-active' : ''}">−</button>
      </div>`;
    const statChips = stats
      .map(
        (st) =>
          `<button type="button" data-fh-stat="${esc(helperKey)}:${esc(st.alias || st.key)}" class="portal-seg-btn portal-panel px-1.5 py-0.5 text-[9.5px] font-semibold" title="${op === '-' ? 'Restar' : 'Sumar'} @${esc(st.alias || st.key)}">${op === '-' ? '−' : ''}@${esc(st.label)}</button>`
      )
      .join('');
    const defaultStepKey = stats[0]?.alias || stats[0]?.key || 'Nivel';
    const opTokChips = [
      ['*', '×', 'Multiplicar (*)'],
      ['/', '÷', 'Dividir (/)'],
      ['(', '(', 'Abrir paréntesis'],
      [')', ')', 'Cerrar paréntesis'],
      ['kh1', 'kh1', 'Mantener el dado más alto (kh1)'],
      ['kl1', 'kl1', 'Mantener el dado más bajo (kl1)'],
      ['!', '!', 'Dado explosivo (!): repite al sacar máximo']
    ]
      .map(([tok, lbl, hint]) => `<button type="button" data-b-add-tok="${esc(helperKey)}:${tok}" class="portal-seg-btn portal-panel px-1.5 py-0.5 text-[9.5px] font-mono-tech" title="${hint}">${lbl}</button>`)
      .join('');
    const stepChip = `<button type="button" data-fh-step="${esc(helperKey)}:${esc(defaultStepKey)}" class="portal-seg-btn portal-panel px-1.5 py-0.5 text-[9.5px] font-mono-tech" title="Insertar progresión por umbral step(...)">${op}escala</button>`;
    const diceList = [
      ...[4, 6, 8, 10, 12, 20, 30, 100].map((d) => [String(d), `${op}d${d}`, `d${d}`]),
      ['f', `${op}dF`, 'dado Fudge'],
      ['2', `${op}d2`, 'Moneda (1/2)'],
      ['card', `${op}carta`, 'Baraja']
    ];
    const diceChips = diceList
      .map(
        ([k, lbl, hint]) =>
          `<button type="button" data-fh-die="${esc(helperKey)}:${k}" class="portal-seg-btn portal-panel px-1.5 py-0.5 text-[9.5px] font-mono-tech" title="Clic: ${op === '-' ? 'restar' : 'sumar'} ${hint} · Clic derecho: quitar">${lbl}</button>`
      )
      .join('');

    return `
      <div class="portal-formula-bar">
        <div class="w-full flex flex-wrap items-center gap-1">
          ${opSwitch}${opTokChips}${stepChip}
        </div>
        <div class="w-full pt-1 mt-0.5 border-t flex flex-wrap gap-1" style="border-color: var(--hairline);">
          ${diceChips}
        </div>
        ${statChips ? `<div class="w-full pt-1 mt-0.5 border-t flex flex-wrap gap-1" style="border-color: var(--hairline);">${statChips}</div>` : ''}
      </div>`;
  },

  _getFormulaFieldValue(helperKey) {
    if (helperKey === 'item:maxUses') {
      return String(this.els.inpCustomItemMaxUses?.value || '').trim();
    }
    const parts = String(helperKey || '').split(':');
    const blk = this.creatorBlocks[Number(parts[1])];
    const field = parts[2];
    if (!blk) return '';
    if (field === 'formula') return String(blk.formula || '');
    if (field === 'oppFormula') return String(blk.opposedFormula || '');
    if (field === 'dc') return String(blk.dcFormula || (blk.dc ? String(blk.dc) : ''));
    if (field === 'targets') return String(blk.targetFormula || String(blk.maxTargets || 1));
    if (field === 'radius') return String(blk.radiusFormula || String(blk.radiusCells || 2));
    if (field === 'amount') return String(blk.amountFormula || (blk.amount ? String(blk.amount) : ''));
    if (field === 'passive') return String(blk.passiveFormula || (blk.passiveValue !== undefined ? String(blk.passiveValue) : ''));
    if (field === 'pbonus') return String(blk.passiveBonusFormula || '');
    return '';
  },

  _setFormulaFieldValue(helperKey, nextVal) {
    const val = String(nextVal || '').trim();
    if (helperKey === 'item:maxUses') {
      if (this.els.inpCustomItemMaxUses) this.els.inpCustomItemMaxUses.value = val;
      return;
    }
    const parts = String(helperKey || '').split(':');
    const blk = this.creatorBlocks[Number(parts[1])];
    const field = parts[2];
    if (!blk) return;
    if (field === 'formula') {
      blk.formula = val;
    } else if (field === 'oppFormula') {
      blk.opposedFormula = val;
    } else if (field === 'dc') {
      if (/^\d+$/.test(val)) {
        blk.dc = Math.max(0, Math.min(99, Number(val)));
        blk.dcFormula = '';
      } else {
        blk.dcFormula = val;
        blk.dc = 0;
      }
    } else if (field === 'targets') {
      if (/^\d+$/.test(val)) {
        blk.maxTargets = Math.max(1, Math.min(20, Number(val) || 1));
        blk.targetFormula = '';
      } else {
        blk.targetFormula = val;
        blk.maxTargets = Math.max(1, Math.round(Number(blk.maxTargets) || 1));
      }
    } else if (field === 'radius') {
      if (/^\d+(?:\.\d+)?$/.test(val)) {
        blk.radiusCells = Math.max(0.5, Math.min(20, Number(val) || 2));
        blk.radiusFormula = '';
      } else {
        blk.radiusFormula = val;
        blk.radiusCells = Number(blk.radiusCells) || 2;
      }
    } else if (field === 'amount') {
      if (/^\d+$/.test(val)) {
        blk.amount = Math.max(0, Math.min(999, Number(val) || 0));
        blk.amountFormula = '';
      } else {
        blk.amountFormula = val;
        blk.amount = 0;
      }
    } else if (field === 'passive') {
      if (/^-?\d+$/.test(val)) {
        blk.passiveValue = Number(val) || 0;
        blk.passiveFormula = '';
      } else {
        blk.passiveFormula = val;
        blk.passiveValue = 0;
      }
    } else if (field === 'pbonus') {
      blk.passiveBonusFormula = val;
    }
  },

  bindFormulaHelperEvents(rootEl) {
    if (!rootEl) return;
    const refresh = () => {
      this.renderMaxUsesFormulaHelper();
      this.renderCreatorBlocks();
    };
    rootEl.querySelectorAll('[data-fh-toggle]').forEach((el) => {
      el.addEventListener('click', () => {
        const key = el.dataset.fhToggle;
        this.activeFormulaHelperKey = this.activeFormulaHelperKey === key ? null : key;
        refresh();
      });
    });
    rootEl.querySelectorAll('[data-b-formula-op]').forEach((el) => {
      el.addEventListener('click', () => {
        this.creatorFormulaOp = el.dataset.bFormulaOp === '-' ? '-' : '+';
        refresh();
      });
    });
    rootEl.querySelectorAll('[data-fh-die]').forEach((el) => {
      el.addEventListener('click', () => {
        const sep = el.dataset.fhDie.lastIndexOf(':');
        const key = el.dataset.fhDie.slice(0, sep);
        const dRaw = el.dataset.fhDie.slice(sep + 1);
        const op = this.creatorFormulaOp === '-' ? '-' : '+';
        this._setFormulaFieldValue(key, Selector.appendDiceToFormula(this._getFormulaFieldValue(key), dRaw, op));
        refresh();
      });
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const sep = el.dataset.fhDie.lastIndexOf(':');
        const key = el.dataset.fhDie.slice(0, sep);
        const dRaw = el.dataset.fhDie.slice(sep + 1);
        this._setFormulaFieldValue(key, Selector.decrementDiceInFormula(this._getFormulaFieldValue(key), dRaw));
        refresh();
      });
    });
    rootEl.querySelectorAll('[data-fh-stat]').forEach((el) => {
      el.addEventListener('click', () => {
        const sep = el.dataset.fhStat.lastIndexOf(':');
        const key = el.dataset.fhStat.slice(0, sep);
        const alias = el.dataset.fhStat.slice(sep + 1);
        const op = this.creatorFormulaOp === '-' ? '-' : '+';
        this._setFormulaFieldValue(key, Selector.appendStatToFormula(this._getFormulaFieldValue(key), alias, op));
        refresh();
      });
    });
    rootEl.querySelectorAll('[data-fh-step]').forEach((el) => {
      el.addEventListener('click', () => {
        const sep = el.dataset.fhStep.lastIndexOf(':');
        const key = el.dataset.fhStep.slice(0, sep);
        const statKey = el.dataset.fhStep.slice(sep + 1);
        const op = this.creatorFormulaOp === '-' ? '-' : '+';
        this._setFormulaFieldValue(key, Selector.appendStepToFormula(this._getFormulaFieldValue(key), statKey || 'Nivel', op));
        refresh();
      });
    });
    rootEl.querySelectorAll('[data-b-add-tok]').forEach((el) => {
      el.addEventListener('click', () => {
        const sep = el.dataset.bAddTok.lastIndexOf(':');
        const key = el.dataset.bAddTok.slice(0, sep);
        const tok = el.dataset.bAddTok.slice(sep + 1);
        this._setFormulaFieldValue(key, Selector.appendTokenToFormula(this._getFormulaFieldValue(key), tok));
        refresh();
      });
    });
  },

  renderMaxUsesFormulaHelper() {
    const slot = this.els.customItemMaxUsesHelperSlot;
    const btn = this.els.btnToggleMaxUsesFormulaHelper;
    const isOpen = this.activeFormulaHelperKey === 'item:maxUses' && this.selectedItemUsageMode !== 'permanent';
    if (btn) btn.classList.toggle('is-active', isOpen);
    if (!slot) return;
    if (!isOpen) {
      slot.innerHTML = '';
      slot.classList.add('hidden');
      return;
    }
    const stats = Selector.getSheetStatsDef(Service.state);
    slot.innerHTML = this.renderFormulaHelperBar('item:maxUses', stats);
    slot.classList.remove('hidden');
    this.bindFormulaHelperEvents(slot);
  },

  parseMaxUsesInput() {
    const usageMode = this.selectedItemUsageMode || 'permanent';
    const raw = String(this.els.inpCustomItemMaxUses?.value || '').trim();
    const isInt = /^\d+$/.test(raw);
    return {
      usageMode,
      maxUses: usageMode === 'permanent' ? 0 : (isInt ? Math.max(1, Math.min(999, Math.trunc(Number(raw) || 1))) : 1),
      maxUsesFormula: usageMode !== 'permanent' && raw && !isInt ? raw : ''
    };
  }
};
