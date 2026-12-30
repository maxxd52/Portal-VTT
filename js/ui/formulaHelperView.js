/* ==========================================================================
   FORMULA HELPER VIEW: AYUDANTE COLAPSABLE DE FÓRMULAS PARA EL CREADOR DE ÍTEMS
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import {
  appendTagToCsv,
  collectSystemTagGroups,
  collectSystemTagSuggestions,
  findEmptyAlertBlockIndices,
  normalizeTagList,
  removeTagFromCsv
} from '../utils/rollAlertsModel.js?v=20261227a1';
import { humanizeFormula, parseStepExpr, replaceOrAppendStepExpr, formatFormulaTestSummary } from '../utils/formulaHumanizerModel.js?v=20261227a1';
import { resolveRollTableOutcome } from '../utils/rollTableModel.js?v=20261227a1';

export function renderTagPillsEditorHtml(rawTags, {
  boxAttr = '',
  inputAttr = '',
  placeholder = 'Añadir etiqueta...',
  suggestions = [],
  suggestionGroups = null,
  itemTypes = [],
  includeItemTypes = false,
  emptyHint = '',
  formatTagLabel = null,
  escapeHtml = null
} = {}) {
  const esc = typeof escapeHtml === 'function'
    ? escapeHtml
    : (typeof this?.escapeHtml === 'function' ? (v) => this.escapeHtml(v || '') : (v) => String(v || ''));
  const activeTags = normalizeTagList(rawTags);
  const activeSet = new Set(activeTags);
  const typeLabelMap = new Map(
    (Array.isArray(itemTypes) ? itemTypes : [])
      .filter((t) => t && t.key)
      .map((t) => [String(t.key).trim().toLowerCase(), String(t.label || t.key).trim()])
  );
  const groupLabelMap = new Map();
  if (Array.isArray(suggestionGroups)) {
    for (const g of suggestionGroups) {
      if (!g || !Array.isArray(g.items)) continue;
      for (const it of g.items) {
        if (it && it.tag && it.label) groupLabelMap.set(it.tag, it.label);
      }
    }
  }

  const activePillsHtml = activeTags.length > 0
    ? `<div class="flex flex-wrap gap-1">${activeTags.map((tag) => {
        const isKind = tag.startsWith('kind:');
        const customLbl = typeof formatTagLabel === 'function' ? formatTagLabel(tag) : '';
        const label = isKind
          ? `Tipo: ${typeLabelMap.get(tag.slice(5)) || tag.slice(5)}`
          : (customLbl || groupLabelMap.get(tag) || (typeLabelMap.has(tag) ? typeLabelMap.get(tag) : `#${tag}`));
        return `<button type="button" data-tag-pill-remove="${esc(tag)}" class="portal-btn portal-btn-accent px-1.5 py-0.5 rounded-full text-[9.5px] font-medium inline-flex items-center gap-1 leading-none" title="Quitar etiqueta"><span>${esc(label)}</span><span class="opacity-80 text-[10px]">×</span></button>`;
      }).join('')}</div>`
    : (emptyHint ? `<span class="text-[9.5px] opacity-50">${esc(emptyHint)}</span>` : '');

  let suggestionsHtml = '';
  if (Array.isArray(suggestionGroups) && suggestionGroups.length > 0) {
    const groupRows = suggestionGroups
      .map((g) => {
        if (!g || !Array.isArray(g.items)) return '';
        const avail = g.items.filter((it) => it && it.tag && !activeSet.has(it.tag)).slice(0, 8);
        if (avail.length === 0) return '';
        const chips = avail
          .map((it) => `<button type="button" data-tag-pill-add="${esc(it.tag)}" class="portal-btn portal-subpanel px-1.5 py-0.5 rounded-full text-[9px] font-medium opacity-80 hover:opacity-100">+ ${esc(it.label || it.tag)}</button>`)
          .join('');
        return `<div class="flex flex-wrap items-center gap-1"><span class="text-[9px] uppercase tracking-wider opacity-55 shrink-0">${esc(g.label)}:</span>${chips}</div>`;
      })
      .filter(Boolean);
    if (groupRows.length > 0) {
      suggestionsHtml = `<div class="flex flex-col gap-1">${groupRows.join('')}</div>`;
    }
  } else {
    const typeChips = includeItemTypes
      ? (Array.isArray(itemTypes) ? itemTypes : [])
          .filter((t) => t && t.key && !activeSet.has(`kind:${String(t.key).trim().toLowerCase()}`))
          .slice(0, 6)
          .map((t) => {
            const key = `kind:${String(t.key).trim().toLowerCase()}`;
            return `<button type="button" data-tag-pill-add="${esc(key)}" class="portal-btn portal-subpanel px-1.5 py-0.5 rounded-full text-[9px] font-medium opacity-80 hover:opacity-100">+ ${esc(t.label || t.key)}</button>`;
          })
      : [];
    const tagChips = (Array.isArray(suggestions) ? suggestions : [])
      .filter((t) => t && !activeSet.has(t))
      .slice(0, 8)
      .map((t) => {
        const chipLbl = (typeof formatTagLabel === 'function' ? formatTagLabel(t) : '') || `#${t}`;
        return `<button type="button" data-tag-pill-add="${esc(t)}" class="portal-btn portal-subpanel px-1.5 py-0.5 rounded-full text-[9px] opacity-75 hover:opacity-100">+ ${esc(chipLbl)}</button>`;
      });
    if (typeChips.length > 0 || tagChips.length > 0) {
      suggestionsHtml = `<div class="flex flex-wrap gap-1">${typeChips.join('')}${tagChips.join('')}</div>`;
    }
  }

  return `<div ${boxAttr} class="flex flex-col gap-1">
    ${activePillsHtml}
    <input type="text" data-tag-pill-input="1" ${inputAttr} placeholder="${esc(placeholder)}" class="portal-input px-2 py-0.5 text-[10px] w-full" />
    ${suggestionsHtml}
  </div>`;
}

export function bindTagPillsEditor(container, { getTags, setTags, onChange } = {}) {
  if (!container || typeof getTags !== 'function' || typeof setTags !== 'function') return;
  container.querySelectorAll('[data-tag-pill-remove]').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      setTags(removeTagFromCsv(getTags(), btn.dataset.tagPillRemove));
      onChange?.();
    });
  });
  container.querySelectorAll('[data-tag-pill-add]').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      setTags(appendTagToCsv(getTags(), btn.dataset.tagPillAdd));
      onChange?.();
    });
  });
  const input = container.querySelector('[data-tag-pill-input]');
  if (!input) return;
  const commitInput = () => {
    const raw = String(input.value || '').trim();
    if (!raw) return false;
    setTags(appendTagToCsv(getTags(), raw));
    input.value = '';
    onChange?.();
    return true;
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      commitInput();
    }
  });
  input.addEventListener('blur', () => {
    commitInput();
  });
}

export const FormulaHelperViewMethods = {
  activeFormulaHelperKey: null,
  activeStepBuilderKey: null,
  _stepDraft: null,
  renderTagPillsEditorHtml,
  bindTagPillsEditor,

  syncTagSuggestionsUi() {
    if (typeof document === 'undefined') return;
    const caps = Selector.getSystemCapabilities(Service.state);
    const hasTags = Boolean(String(this.els?.inpCustomItemTags?.value || '').trim());
    const showTags = caps.tagsAndAlerts || hasTags;
    if (this.els?.inpCustomItemTags) this.els.inpCustomItemTags.classList.add('hidden');
    const itemTypes = Selector.getSystemItemTypes(Service.state);
    const groups = collectSystemTagGroups(Service.state, { itemTypes });
    const suggestions = groups.itemTags.map((x) => x.tag);
    const allSuggestions = collectSystemTagSuggestions(Service.state);
    const datalist = document.getElementById('portalTagSuggestionsList');
    if (datalist) {
      datalist.innerHTML = allSuggestions.map((t) => `<option value="${this.escapeHtml(t)}"></option>`).join('');
    }
    const chipsBox = document.getElementById('customItemTagSuggestions');
    if (!chipsBox) return;
    chipsBox.classList.toggle('hidden', !showTags);
    if (!showTags) return;
    chipsBox.innerHTML = this.renderTagPillsEditorHtml(this.els?.inpCustomItemTags?.value || '', {
      suggestions,
      placeholder: 'Etiquetas del complemento (Enter para añadir)...'
    });
    this.bindTagPillsEditor(chipsBox, {
      getTags: () => this.els?.inpCustomItemTags?.value || '',
      setTags: (csv) => {
        if (this.els?.inpCustomItemTags) this.els.inpCustomItemTags.value = csv;
      },
      onChange: () => this.syncTagSuggestionsUi()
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

  renderRollTargetInputHtml(idx, step) {
    const esc = (v) => this.escapeHtml(v || '');
    const val = String(step?.targetFormula || '');
    return `<span class="text-[10px] opacity-65">≤</span><input type="text" data-b-rtarget="${idx}" value="${esc(val)}" placeholder="@hab o 65" class="portal-input w-20 px-1.5 py-0.5 text-center text-[10px] font-mono-tech" title="Objetivo fijo (ej. 65) o atributo (ej. @espadas)" />`;
  },

  renderRollTableInputHtml(idx, step) {
    const esc = (v) => this.escapeHtml(v || '');
    const val = String(step?.resultTable || '');
    return `<div class="flex flex-col gap-1">
      <span class="text-[9.5px] opacity-70">Tabla de resultados (opcional · 1 línea por rango)</span>
      <textarea data-b-rtable="${idx}" rows="3" placeholder="1-2: Mordisco (2d6)&#10;3-4: Coletazo&#10;5-6: Aliento" class="portal-input px-2 py-1 text-[10px] font-mono-tech leading-snug resize-y">${esc(val)}</textarea>
    </div>`;
  },

  renderModifyConditionAdvHtml(idx, step) {
    if (step?.conditionAction === 'remove') return '';
    const roundsVal = Number(step?.conditionRounds) > 0 ? Number(step.conditionRounds) : '';
    const stacksVal = Number(step?.conditionStacks) > 0 ? Number(step.conditionStacks) : '';
    return `<div class="grid grid-cols-2 gap-1.5 text-[10px]">
      <label class="flex items-center gap-1 opacity-85"><span class="shrink-0">Rondas</span><input type="number" data-b-crounds="${idx}" value="${roundsVal}" min="0" max="999" placeholder="0" class="portal-num-input w-full py-0.5 text-center text-[10px]" title="Duración inicial en rondas (0 = sin límite)" /></label>
      <label class="flex items-center gap-1 opacity-85"><span class="shrink-0">Cargas</span><input type="number" data-b-cstacks="${idx}" value="${stacksVal}" min="0" max="999" placeholder="0" class="portal-num-input w-full py-0.5 text-center text-[10px]" title="Cargas o intensidad inicial (0 = ninguna)" /></label>
    </div>`;
  },

  renderPassiveBonusInputHtml(idx, s) {
    const esc = (v) => this.escapeHtml(v || '');
    const rawF = String(s?.passiveFormula || '').trim();
    const isNeg = rawF ? rawF.startsWith('-') : Number(s?.passiveValue) < 0;
    const absDisplay = rawF
      ? (isNeg ? rawF.slice(1).trim() : rawF)
      : String(Math.abs(Number(s?.passiveValue) || 0));
    const pSignSwitch = `<button type="button" data-b-psign="${idx}" class="w-6 self-stretch flex items-center justify-center text-xs font-bold shrink-0 border-r hover:bg-white/10 transition-colors ${isNeg ? 'text-rose-400' : 'text-emerald-400'}" style="border-color: var(--hairline);" title="${isNeg ? 'Restar bono · clic para cambiar a Sumar' : 'Sumar bono · clic para cambiar a Restar'}">${isNeg ? '−' : '+'}</button>`;
    return `<div class="portal-input flex items-center p-0 overflow-hidden w-28 shrink-0">
      ${pSignSwitch}
      <input type="text" data-b-pval="${idx}" value="${esc(absDisplay)}" placeholder="1 o @des" class="bg-transparent border-0 outline-none px-1.5 py-0.5 text-center text-[10.5px] font-mono-tech font-semibold flex-1 min-w-0 w-full" title="Bono fijo o fórmula al equipar (ej. @des)" />
    </div>`;
  },

  renderFormulaHelperToggle(helperKey) {
    const active = this.activeFormulaHelperKey === helperKey;
    return `<button type="button" data-fh-toggle="${this.escapeHtml(helperKey)}" class="portal-seg-btn portal-panel min-w-6 min-h-6 inline-flex items-center justify-center px-1.5 py-0.5 text-[9.5px] font-mono-tech font-bold shrink-0 ${active ? 'is-active' : ''}" title="Ayudante de fórmulas">fx</button>`;
  },

  renderAdvToggle(idx, hasCustom = false) {
    const isOpen = this.activeAdvBlockIdx === idx;
    const dot = hasCustom && !isOpen
      ? '<span class="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full" style="background: var(--accent-primary);"></span>'
      : '';
    return `<button type="button" data-b-adv="${idx}" class="relative portal-seg-btn portal-panel min-w-6 min-h-6 inline-flex items-center justify-center px-1.5 py-0.5 text-[9.5px] font-bold shrink-0 ${isOpen ? 'is-active' : ''}" title="Opciones avanzadas">⋯${dot}</button>`;
  },

  renderCreatorCardShell(stepBadge, headerCenter, controls, row2Html, advHtml = '') {
    return `
      <div class="portal-subpanel rounded-xl p-2 flex flex-col gap-1.5 text-[10.5px]">
        <div class="flex items-center justify-between gap-1.5">${stepBadge}${headerCenter}${controls}</div>
        ${row2Html}
        ${advHtml}
      </div>`;
  },

  _getFormulaBlocks() {
    return Array.isArray(this._activeFormulaBlocks) ? this._activeFormulaBlocks : (this.creatorBlocks || []);
  },

  renderFormulaFeedbackHtml(helperKey, stats) {
    const raw = this._getFormulaFieldValue(helperKey);
    const parts = String(helperKey || '').split(':');
    const blk = parts[0] === 'block' ? this._getFormulaBlocks()[Number(parts[1])] : null;
    const effMode = blk?.resultMode && blk.resultMode !== 'inherit'
      ? blk.resultMode
      : (Service.state?.dice?.resultMode || Service.state?.systemConfig?.resultMode || 'sum');
    const { summary, warnings } = humanizeFormula(raw, stats, { resultMode: effMode });
    if (!summary && warnings.length === 0) return '';
    const esc = (v) => this.escapeHtml(v || '');
    const previewHtml = summary
      ? `<div data-fh-preview class="text-[9.5px] opacity-80 leading-snug"><span class="opacity-60">Lectura:</span> ${esc(summary)}</div>`
      : '';
    const warnHtml = warnings.length > 0
      ? `<div data-fh-warning class="text-[9.5px] text-amber-400 font-medium leading-snug">${warnings.map((w) => esc(w)).join(' · ')}</div>`
      : '';
    return `${previewHtml}${warnHtml}`;
  },

  refreshActiveFormulaFeedback(rootEl, stats) {
    if (!this.activeFormulaHelperKey) return;
    const container = rootEl || this.els?.customItemForm;
    const box = container?.querySelector(`[data-fh-feedback="${this.activeFormulaHelperKey}"]`);
    if (box) box.innerHTML = this.renderFormulaFeedbackHtml(this.activeFormulaHelperKey, stats);
  },

  renderStepBuilderHtml(helperKey, stats) {
    if (this.activeStepBuilderKey !== helperKey) return '';
    const esc = (v) => this.escapeHtml(v || '');
    const draft = this._stepDraft || { statKey: stats[0]?.alias || stats[0]?.key || 'Nivel', suffix: 'd6', tiers: [{ min: 1, val: '1' }, { min: 5, val: '2' }] };
    const statOpts = stats.length
      ? stats.map((st) => {
          const val = st.alias || st.key;
          return `<option value="${esc(val)}" ${String(draft.statKey).toLowerCase() === String(val).toLowerCase() ? 'selected' : ''}>${esc(st.label)}</option>`;
        }).join('')
      : `<option value="Nivel" selected>Nivel</option>`;
    const tierRows = (draft.tiers || []).map((t, i) => `
      <div class="flex items-center gap-1">
        <span class="text-[9.5px] opacity-65 shrink-0">Desde</span>
        <input type="number" data-step-min="${i}" value="${Number(t.min) || 1}" class="portal-input w-12 px-1 py-0.5 text-center text-[10px] font-mono-tech" />
        <span class="text-[9.5px] opacity-65 shrink-0">→</span>
        <input type="text" data-step-val="${i}" value="${esc(t.val)}" placeholder="1" class="portal-input flex-1 min-w-0 px-1.5 py-0.5 text-center text-[10px] font-mono-tech" />
        ${draft.tiers.length > 1 ? `<button type="button" data-step-del="${i}" class="portal-btn w-6 h-6 p-0 rounded-full text-rose-400 hover:bg-rose-500/20 flex items-center justify-center shrink-0" title="Quitar tramo">×</button>` : ''}
      </div>`).join('');
    return `
      <div class="w-full pt-1.5 mt-1 border-t flex flex-col gap-1.5" style="border-color: var(--hairline);">
        <div class="flex items-center gap-1">
          <span class="text-[9.5px] font-semibold opacity-75 shrink-0">Según</span>
          <select data-step-stat class="portal-input flex-1 min-w-0 px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer">${statOpts}</select>
          <input type="text" data-step-suffix value="${esc(draft.suffix)}" placeholder="d6 (opc.)" class="portal-input w-16 px-1.5 py-0.5 text-center text-[10px] font-mono-tech shrink-0" title="Dado opcional al final (ej. d6)" />
        </div>
        <div class="flex flex-col gap-1">${tierRows}</div>
        <div class="flex items-center justify-between gap-1">
          <button type="button" data-step-add class="portal-seg-btn portal-panel px-2 py-0.5 text-[9.5px] font-semibold">+ Tramo</button>
          <div class="flex items-center gap-1">
            <button type="button" data-step-close class="portal-seg-btn portal-panel px-2 py-0.5 text-[9.5px]">Cerrar</button>
            <button type="button" data-step-apply class="portal-btn portal-btn-accent px-2.5 py-0.5 rounded-full text-[9.5px] font-semibold">Aplicar</button>
          </div>
        </div>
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
    const modTokChips = [
      ['kh1', 'Mayor', 'Quedarse con el dado más alto (kh1)'],
      ['kl1', 'Menor', 'Quedarse con el dado más bajo (kl1)'],
      ['!', 'Explosivo', 'Repetir dado al sacar el máximo (!)']
    ]
      .map(([tok, lbl, hint]) => `<button type="button" data-b-add-tok="${esc(helperKey)}:${tok}" class="portal-seg-btn portal-panel px-1.5 py-0.5 text-[9.5px] font-semibold" title="${hint}">${lbl}</button>`)
      .join('');
    const mathTokChips = [
      ['*', '×', 'Multiplicar (*)'],
      ['/', '÷', 'Dividir (/)'],
      ['(', '(', 'Abrir paréntesis'],
      [')', ')', 'Cerrar paréntesis']
    ]
      .map(([tok, lbl, hint]) => `<button type="button" data-b-add-tok="${esc(helperKey)}:${tok}" class="portal-seg-btn portal-panel px-1.5 py-0.5 text-[9.5px] font-mono-tech opacity-75" title="${hint}">${lbl}</button>`)
      .join('');
    const stepChip = `<button type="button" data-fh-step="${esc(helperKey)}:${esc(defaultStepKey)}" class="portal-seg-btn portal-panel px-1.5 py-0.5 text-[9.5px] font-semibold ${this.activeStepBuilderKey === helperKey ? 'is-active' : ''}" title="Constructor visual de escala por nivel o atributo">${op}Escala</button>`;
    const testChip = `<button type="button" data-fh-test="${esc(helperKey)}" class="portal-seg-btn portal-panel px-1.5 py-0.5 text-[9.5px] font-semibold" title="Simular tirada de prueba sin enviar al chat">Probar</button>`;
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
    const roleChips = Selector.getSystemDiceRoles(Service.state)
      .map((r) => `<button type="button" data-b-add-tok="${esc(helperKey)}:[${esc(r.key)}]" class="portal-seg-btn portal-panel px-1.5 py-0.5 text-[9.5px] font-semibold inline-flex items-center gap-1" title="Etiquetar último dado como ${esc(r.label)}"><span class="w-2 h-2 rounded-full shrink-0" style="background:${esc(r.color)};"></span><span>${esc(r.label)}</span></button>`)
      .join('');
    const feedbackHtml = this.renderFormulaFeedbackHtml(helperKey, stats);

    return `
      <div class="portal-formula-bar">
        <div data-fh-feedback="${esc(helperKey)}" class="w-full flex flex-col gap-0.5 empty:hidden">${feedbackHtml}</div>
        <div data-fh-test-out="${esc(helperKey)}" class="w-full text-[9.5px] font-mono-tech text-emerald-400 empty:hidden"></div>
        <div class="w-full flex flex-wrap items-center gap-1">
          ${opSwitch}${modTokChips}${stepChip}${testChip}${mathTokChips}
        </div>
        ${this.renderStepBuilderHtml(helperKey, stats)}
        <div class="w-full pt-1 mt-0.5 border-t flex flex-wrap gap-1" style="border-color: var(--hairline);">
          ${diceChips}
        </div>
        ${roleChips ? `<div class="w-full pt-1 mt-0.5 border-t flex flex-wrap gap-1" style="border-color: var(--hairline);">${roleChips}</div>` : ''}
        ${statChips ? `<div class="w-full pt-1 mt-0.5 border-t flex flex-wrap gap-1" style="border-color: var(--hairline);">${statChips}</div>` : ''}
      </div>`;
  },

  _getFormulaFieldValue(helperKey) {
    if (helperKey === 'item:maxUses') {
      return String(this.els.inpCustomItemMaxUses?.value || '').trim();
    }
    const parts = String(helperKey || '').split(':');
    const blk = this._getFormulaBlocks()[Number(parts[1])];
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
    const blk = this._getFormulaBlocks()[Number(parts[1])];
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

  bindFormulaHelperEvents(rootEl, opts = {}) {
    if (!rootEl) return;
    const refresh = () => {
      if (typeof opts.onRefresh === 'function') {
        opts.onRefresh();
        return;
      }
      this.renderMaxUsesFormulaHelper();
      this.renderCreatorBlocks();
    };
    const commitAndRefresh = () => {
      if (typeof opts.onCommit === 'function') {
        opts.onCommit();
        return;
      }
      refresh();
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
        commitAndRefresh();
      });
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const sep = el.dataset.fhDie.lastIndexOf(':');
        const key = el.dataset.fhDie.slice(0, sep);
        const dRaw = el.dataset.fhDie.slice(sep + 1);
        this._setFormulaFieldValue(key, Selector.decrementDiceInFormula(this._getFormulaFieldValue(key), dRaw));
        commitAndRefresh();
      });
    });
    rootEl.querySelectorAll('[data-fh-stat]').forEach((el) => {
      el.addEventListener('click', () => {
        const sep = el.dataset.fhStat.lastIndexOf(':');
        const key = el.dataset.fhStat.slice(0, sep);
        const alias = el.dataset.fhStat.slice(sep + 1);
        const op = this.creatorFormulaOp === '-' ? '-' : '+';
        this._setFormulaFieldValue(key, Selector.appendStatToFormula(this._getFormulaFieldValue(key), alias, op));
        commitAndRefresh();
      });
    });
    rootEl.querySelectorAll('[data-fh-step]').forEach((el) => {
      el.addEventListener('click', () => {
        const sep = el.dataset.fhStep.lastIndexOf(':');
        const key = el.dataset.fhStep.slice(0, sep);
        const statKey = el.dataset.fhStep.slice(sep + 1) || 'Nivel';
        if (this.activeStepBuilderKey === key) {
          this.activeStepBuilderKey = null;
        } else {
          const parsed = parseStepExpr(this._getFormulaFieldValue(key));
          this._stepDraft = parsed
            ? { statKey: parsed.statKey, suffix: parsed.suffix, tiers: parsed.tiers.map((t) => ({ ...t })) }
            : { statKey, suffix: 'd6', tiers: [{ min: 1, val: '1' }, { min: 5, val: '2' }] };
          this.activeStepBuilderKey = key;
        }
        refresh();
      });
    });
    rootEl.querySelectorAll('[data-fh-test]').forEach((el) => {
      el.addEventListener('click', () => {
        const key = el.dataset.fhTest;
        const raw = this._getFormulaFieldValue(key);
        const outEl = rootEl.querySelector(`[data-fh-test-out="${key}"]`);
        if (!outEl || !raw) return;
        const tok = Selector.getSelectedToken?.(Service.state) || null;
        const res = Service.rollFormula(raw, tok, '', '', { silent: true, ignoreTray: true });
        let txt = formatFormulaTestSummary(res);
        const parts = String(key || '').split(':');
        const blk = parts[0] === 'block' ? this._getFormulaBlocks()[Number(parts[1])] : null;
        if (blk?.resultTable && String(blk.resultTable).trim()) {
          const outcome = resolveRollTableOutcome(blk.resultTable, { rollTotal: res.total });
          if (outcome?.text) txt += ` → ${outcome.text}`;
        }
        outEl.textContent = txt;
      });
    });
    rootEl.querySelectorAll('[data-step-stat]').forEach((el) => el.addEventListener('change', () => { if (this._stepDraft) this._stepDraft.statKey = el.value; }));
    rootEl.querySelectorAll('[data-step-suffix]').forEach((el) => el.addEventListener('input', () => { if (this._stepDraft) this._stepDraft.suffix = el.value; }));
    rootEl.querySelectorAll('[data-step-min]').forEach((el) => el.addEventListener('input', () => { const t = this._stepDraft?.tiers?.[Number(el.dataset.stepMin)]; if (t) t.min = Number(el.value) || 1; }));
    rootEl.querySelectorAll('[data-step-val]').forEach((el) => el.addEventListener('input', () => { const t = this._stepDraft?.tiers?.[Number(el.dataset.stepVal)]; if (t) t.val = el.value; }));
    rootEl.querySelectorAll('[data-step-del]').forEach((el) => el.addEventListener('click', () => { this._stepDraft?.tiers?.splice(Number(el.dataset.stepDel), 1); refresh(); }));
    rootEl.querySelectorAll('[data-step-add]').forEach((el) => el.addEventListener('click', () => {
      if (!this._stepDraft) return;
      const last = this._stepDraft.tiers[this._stepDraft.tiers.length - 1];
      this._stepDraft.tiers.push({ min: (Number(last?.min) || 1) + 4, val: String((Number(last?.val) || 1) + 1) });
      refresh();
    }));
    rootEl.querySelectorAll('[data-step-close]').forEach((el) => el.addEventListener('click', () => { this.activeStepBuilderKey = null; refresh(); }));
    rootEl.querySelectorAll('[data-step-apply]').forEach((el) => el.addEventListener('click', () => {
      if (!this.activeStepBuilderKey || !this._stepDraft) return;
      const op = this.creatorFormulaOp === '-' ? '-' : '+';
      const next = replaceOrAppendStepExpr(this._getFormulaFieldValue(this.activeStepBuilderKey), this._stepDraft, op);
      this._setFormulaFieldValue(this.activeStepBuilderKey, next);
      this.activeStepBuilderKey = null;
      commitAndRefresh();
    }));
    rootEl.querySelectorAll('[data-b-add-tok]').forEach((el) => {
      el.addEventListener('click', () => {
        const sep = el.dataset.bAddTok.lastIndexOf(':');
        const key = el.dataset.bAddTok.slice(0, sep);
        const tok = el.dataset.bAddTok.slice(sep + 1);
        this._setFormulaFieldValue(key, Selector.appendTokenToFormula(this._getFormulaFieldValue(key), tok));
        commitAndRefresh();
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
  },

  validateCreatorBlocks() {
    const emptyIndices = findEmptyAlertBlockIndices(this.creatorBlocks);
    if (emptyIndices.length > 0) {
      let firstInput = null;
      emptyIndices.forEach((idx) => {
        const input = this.els?.customItemForm?.querySelector(`#ic-pnote-${idx}`);
        if (!input) return;
        input.setAttribute('aria-invalid', 'true');
        input.classList.add('ring-1', 'ring-rose-400');
        if (!firstInput) firstInput = input;
      });
      if (firstInput) {
        firstInput.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
        firstInput.focus?.();
      }
      this.showActionToast?.('Completa el recordatorio del aviso o quita el bloque.');
      return false;
    }

    const variants = Array.isArray(this.creatorVariants) ? this.creatorVariants : [];
    const emptyVarIdx = variants.findIndex((v) => v && !String(v.label || '').trim());
    if (emptyVarIdx >= 0) {
      if (this.activeCreatorVariantIdx !== emptyVarIdx && typeof this.switchCreatorVariant === 'function') {
        this.switchCreatorVariant(emptyVarIdx);
      }
      const varInput = this.els?.customItemVariantsBar?.querySelector('[data-v-label]');
      if (varInput) {
        varInput.setAttribute('aria-invalid', 'true');
        varInput.classList.add('ring-1', 'ring-rose-400');
        varInput.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
        varInput.focus?.();
      }
      this.showActionToast?.('Completa el nombre de la variante antes de guardar.');
      return false;
    }
    return true;
  }
};
