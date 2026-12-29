/* ==========================================================================
   ITEM CREATOR VIEW: CREADOR MODULAR DE COMPLEMENTOS EN 3 BLOQUES
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { buildSequenceFlowSummary } from '../utils/sequenceSummaryModel.js?v=20261227a1';
import { normalizeTagList } from '../utils/rollAlertsModel.js?v=20261227a1';
import { buildStarterBlocksForTemplate } from '../utils/sheetSchemaSelector.js?v=20261227a1';
import {
  BlockSequenceEditorViewMethods,
  CREATOR_ICONS,
  createSequenceStepBlock
} from './blockSequenceEditorView.js?v=20261227a1';

export const ItemCreatorViewMethods = {
  ...BlockSequenceEditorViewMethods,
  creatorBlocks: [],
  activeAdvBlockIdx: null,

  bindItemCreatorEvents() {
    if (this.els.btnToggleMaxUsesFormulaHelper) {
      this.els.btnToggleMaxUsesFormulaHelper.addEventListener('click', () => {
        this.activeFormulaHelperKey = this.activeFormulaHelperKey === 'item:maxUses' ? null : 'item:maxUses';
        this.renderMaxUsesFormulaHelper();
        this.renderCreatorBlocks();
      });
    }
    this.els.selCustomItemKind?.addEventListener('change', () => {
      if (!this.editingCompendiumKey && !this.editingTokenItem && this.creatorBlocks.length === 0) this.applyStarterTemplateForKind(this.els.selCustomItemKind.value, { onlyIfEmpty: true });
    });
    this.els.inpCustomItemTags?.addEventListener('input', () => this.syncTagSuggestionsUi?.());
    this.els.inpCustomItemMaxUses?.addEventListener('input', () => this.refreshActiveFormulaFeedback?.(this.els.customItemForm, Selector.getSheetStatsDef(Service.state)));
    if (!this.els.itemBlockPalette) return;
    this.els.itemBlockPalette.querySelectorAll('[data-add-block]').forEach((btn) => btn.addEventListener('click', () => this.addCreatorBlock(btn.dataset.addBlock)));
  },

  applyStarterTemplateForKind(kind, { onlyIfEmpty = true } = {}) {
    const tpl = Selector.getItemTypeDef(Service.state, kind)?.starterTemplate || 'none';
    if (tpl === 'none' || (onlyIfEmpty && Array.isArray(this.creatorBlocks) && this.creatorBlocks.length > 0)) return false;
    const blocks = buildStarterBlocksForTemplate(tpl, { stats: Selector.getSheetStatsDef(Service.state), statuses: Selector.getSystemStatuses(Service.state) });
    if (!blocks.length) return false;
    this.creatorBlocks = blocks;
    this.renderCreatorBlocks();
    return true;
  },

  resetItemCreatorBlocks({ applyTemplate = false } = {}) {
    this.creatorBlocks = [];
    this._activeFormulaBlocks = null;
    this.activeFormulaHelperKey = null;
    this.activeAdvBlockIdx = null;
    if (this.els.inpCustomItemMsg) this.els.inpCustomItemMsg.value = '';
    if (this.els.inpCustomItemTags) this.els.inpCustomItemTags.value = '';
    if (applyTemplate && this.els?.selCustomItemKind?.value) {
      this.applyStarterTemplateForKind(this.els.selCustomItemKind.value, { onlyIfEmpty: true });
    }
    this.renderMaxUsesFormulaHelper();
    this.renderCreatorBlocks();
  },

  loadItemIntoCreatorBlocks(item) {
    this._activeFormulaBlocks = null;
    this.activeFormulaHelperKey = null;
    this.activeAdvBlockIdx = null;
    const norm = Selector.normalizeItemSchema(item);
    const passiveBlocks = norm.passives.map((p) => ({
      type: 'modify', label: 'Pasivo', effectMode: 'passive',
      passiveMode: p.mode === 'alert' ? 'alert' : 'stat', passiveScope: p.scope || 'all', passiveRequireTags: (p.requireTags || []).join(', '), passiveNote: p.note || '', passiveBonusFormula: p.bonusFormula || '',
      passiveTarget: p.target || 'ac', passiveValue: Number(p.value) || 0, passiveFormula: p.formula || '', message: ''
    }));
    this.creatorBlocks = [
      ...passiveBlocks,
      ...norm.steps.map((s) => ({ ...s }))
    ];
    if (this.els.inpCustomItemMsg) this.els.inpCustomItemMsg.value = norm.message || '';
    if (this.els.inpCustomItemTags) this.els.inpCustomItemTags.value = (norm.tags || []).join(', ');
    this.renderMaxUsesFormulaHelper();
    this.renderCreatorBlocks();
  },

  _buildAlertPreviewHtml(rawNote, rawBonus, esc = (v) => this.escapeHtml(v || '')) {
    const noteText = String(rawNote || '').trim();
    if (!noteText) return '<span class="opacity-45 italic">Vista previa del aviso al armar tirada…</span>';
    const bonusText = String(rawBonus || '').trim();
    const itemTitle = String(this.els?.inpCustomItemName?.value || '').trim() || 'Complemento';
    return `<span class="min-w-0 flex-1 truncate"><strong class="font-semibold">${esc(itemTitle)}:</strong> <span class="opacity-85">${esc(noteText)}</span></span>${bonusText ? `<span class="px-1.5 py-0.5 rounded-full font-mono-tech text-[9px] font-semibold shrink-0" style="background: var(--accent-soft); color: var(--accent-primary);">${esc(bonusText)}</span>` : ''}`;
  },

  addCreatorBlock(type) {
    this.creatorBlocks.push(createSequenceStepBlock(type, this.creatorBlocks, Service.state));
    this.renderCreatorBlocks();
    if (type === 'passive') this.els.customItemPassivesList?.lastElementChild?.scrollIntoView?.({ block: 'nearest' });
    else { const scrollEl = this.els.customItemForm?.querySelector('[data-item-form-body]') || this.els.customItemBlocksList; if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight; }
  },

  getCreatorPayload() {
    const passives = [];
    const steps = [];
    this.creatorBlocks.forEach((b) => {
      if (b.type === 'modify' && b.effectMode === 'passive') {
        if (b.passiveMode === 'alert') {
          const note = String(b.passiveNote || '').trim();
          const bonusFormula = String(b.passiveBonusFormula || '').trim();
          const requireTags = normalizeTagList(b.passiveRequireTags);
          if (note) passives.push({ mode: 'alert', scope: String(b.passiveScope || 'all').trim() || 'all', note, ...(bonusFormula ? { bonusFormula } : {}), ...(requireTags.length > 0 ? { requireTags } : {}) });
          return;
        }
        const rawFormula = String(b.passiveFormula || '').trim();
        passives.push({ target: String(b.passiveTarget || 'ac'), value: rawFormula ? 0 : (Number(b.passiveValue) || 0), ...(rawFormula ? { formula: rawFormula } : {}) });
      } else {
        const nextStep = { ...b };
        const st = normalizeTagList(nextStep.tags);
        if (st.length > 0) nextStep.tags = st;
        else delete nextStep.tags;
        steps.push(nextStep);
      }
    });
    return { passives, steps, tags: normalizeTagList(this.els?.inpCustomItemTags?.value || '') };
  },

  updateCreatorFlowSummary(stats = null, resourceOptions = null, statusDefs = null) {
    const summaryEl = this.els?.customItemFlowSummary;
    if (!summaryEl) return;
    const esc = (v) => this.escapeHtml(v || '');
    const resolvedStats = stats || Selector.getSheetStatsDef(Service.state);
    const resolvedResources = resourceOptions || [{ key: 'hp', label: 'Salud (HP)' }, ...Selector.getSystemSheetBlocks(Service.state).filter((blk) => blk.kind === 'resource' && blk.key !== 'hp').map((r) => ({ key: r.key, label: r.label }))];
    const flow = buildSequenceFlowSummary(this.creatorBlocks, { stats: resolvedStats, resources: resolvedResources, statuses: statusDefs || Selector.getSystemStatuses(Service.state) });
    if (flow.steps.length >= 2) {
      summaryEl.innerHTML = flow.steps.map((t) => `<span class="portal-subpanel px-1.5 py-0.5 rounded-full font-medium">${esc(t)}</span>`).join('<span class="opacity-50">→</span>');
      summaryEl.classList.remove('hidden');
      summaryEl.classList.add('flex');
    } else {
      summaryEl.innerHTML = '';
      summaryEl.classList.add('hidden');
      summaryEl.classList.remove('flex');
    }
  },

  renderCreatorBlocks() {
    const box = this.els.customItemBlocksList;
    if (!box) return;
    const stats = Selector.getSheetStatsDef(Service.state);
    const sysBlocks = Selector.getSystemSheetBlocks(Service.state);
    const esc = (v) => this.escapeHtml(v || '');

    const statOptions = sysBlocks.length > 0
      ? sysBlocks
          .filter((blk) => blk.kind === 'number' && blk.valueMode !== 'die' && blk.key !== 'ac')
          .map((blk) => ({ key: blk.key, label: blk.label }))
      : stats.map((st) => ({ key: st.key, label: st.label }));

    const extraResources = sysBlocks.filter((blk) => blk.kind === 'resource' && blk.key !== 'hp');
    const passiveOptions = [
      { key: 'ac', label: 'CA / Defensa' },
      { key: 'maxHp', label: 'HP Máx' },
      ...statOptions,
      ...extraResources.map((r) => ({ key: r.key, label: `${r.label} (Máx)` }))
    ];
    const itemTypeScopeOptions = Selector.getSystemItemTypes(Service.state).map((t) => ({ key: `kind:${t.key}`, label: `Tipo: ${t.label}` }));
    const alertScopeOptions = [{ key: 'all', label: 'Todas las tiradas' }, { key: 'phase:attack', label: 'Tiradas de Ataque' }, { key: 'phase:damage', label: 'Tiradas de Daño' }, { key: 'saves', label: 'Salvaciones / Pedidas' }, { key: 'init', label: 'Iniciativa' }, ...itemTypeScopeOptions, ...statOptions];

    const resourceOptions = [
      { key: 'hp', label: 'Salud (HP)' },
      ...extraResources.map((r) => ({ key: r.key, label: r.label }))
    ];
    const statusDefs = Selector.getSystemStatuses(Service.state);
    const caps = Selector.getSystemCapabilities(Service.state);

    const passiveEntries = [];
    const activeIndices = [];
    this.creatorBlocks.forEach((s, idx) => {
      if (s.type === 'modify' && s.effectMode === 'passive') passiveEntries.push({ s, idx });
      else activeIndices.push(idx);
    });

    const passivesHtml = passiveEntries
      .map(({ s, idx }) => {
        const pMode = s.passiveMode === 'alert' ? 'alert' : 'stat';
        const pTarget = s.passiveTarget || 'ac';
        const pScope = s.passiveScope || 'all';
        const pDisplay = String(s.passiveFormula || '').trim() || String(Number(s.passiveValue) || 0);
        const passiveHelperKey = `block:${idx}:passive`;
        const pBadge = `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-semibold uppercase tracking-wider shrink-0" style="background: var(--accent-soft); color: var(--accent-primary);">${CREATOR_ICONS.passive}<span>Pasivo</span></span>`;
        const pModeSeg = `<span class="portal-seg p-0.5 inline-flex shrink-0 ml-auto"><button type="button" data-b-pmode="${idx}:stat" aria-pressed="${pMode === 'stat' ? 'true' : 'false'}" class="portal-seg-btn px-1.5 py-0.5 text-[9.5px] font-semibold ${pMode === 'stat' ? 'is-active' : ''}">Bono</button><button type="button" data-b-pmode="${idx}:alert" aria-pressed="${pMode === 'alert' ? 'true' : 'false'}" class="portal-seg-btn px-1.5 py-0.5 text-[9.5px] font-semibold ${pMode === 'alert' ? 'is-active' : ''}">Aviso</button></span>`;
        const pDel = `<button type="button" data-b-del="${idx}" aria-label="Quitar" class="portal-btn w-6 h-6 p-0 rounded-full hover:bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0" title="Quitar">${CREATOR_ICONS.close}</button>`;
        const alertHelperKey = `block:${idx}:pbonus`;
        const alertPreviewInner = this._buildAlertPreviewHtml(s.passiveNote, s.passiveBonusFormula, esc);
        const pRow2 = pMode === 'alert'
          ? `<div class="flex flex-col gap-1.5">
              <div class="grid grid-cols-2 gap-1">
                <div class="flex flex-col gap-0.5"><label for="ic-pscope-${idx}" class="text-[9.5px] font-semibold opacity-70">Cuándo</label><select id="ic-pscope-${idx}" data-b-pscope="${idx}" class="portal-input px-1.5 py-0.5 text-[10px] font-semibold w-full cursor-pointer">${alertScopeOptions.map((o) => `<option value="${esc(o.key)}" ${pScope === o.key ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>
                <div class="flex flex-col gap-0.5"><label for="ic-ptags-${idx}" class="text-[9.5px] font-semibold opacity-70">Etiquetas (AND)</label><input id="ic-ptags-${idx}" type="text" list="portalTagSuggestionsList" data-b-ptags="${idx}" value="${esc(Array.isArray(s.passiveRequireTags) ? s.passiveRequireTags.join(', ') : (s.passiveRequireTags || ''))}" placeholder="arma, melee..." class="portal-input px-1.5 py-0.5 text-[10px] w-full" /></div>
              </div>
              <div class="flex items-end gap-1">
                <div class="flex-1 min-w-0 flex flex-col gap-0.5"><label for="ic-pnote-${idx}" class="text-[9.5px] font-semibold opacity-70">Recordatorio</label><input id="ic-pnote-${idx}" type="text" data-b-pnote="${idx}" value="${esc(s.passiveNote || '')}" placeholder="Ej. Ventaja vs veneno / Si hay aliado..." class="portal-input w-full px-2 py-1 text-[10.5px]" /></div>
                <div class="flex flex-col gap-0.5 shrink-0"><label for="ic-pbonus-${idx}" class="text-[9.5px] font-semibold opacity-70">Bono opcional</label><div class="flex items-center gap-1"><input id="ic-pbonus-${idx}" type="text" data-b-pbonus="${idx}" value="${esc(s.passiveBonusFormula || '')}" placeholder="+2d6" title="Bono rápido opcional al pulsar (ej. 2d6 o +2)" class="portal-input w-24 px-1.5 py-1 text-center text-[10.5px] font-mono-tech shrink-0" />${this.renderFormulaHelperToggle(alertHelperKey)}</div></div>
              </div>
              ${this.renderFormulaHelperBar(alertHelperKey, stats)}
              <div data-b-alert-preview="${idx}" class="portal-subpanel rounded-lg px-2 py-1 flex items-center justify-between gap-2 text-[9.5px]">${alertPreviewInner}</div>
            </div>`
          : `<div class="flex items-center gap-1">
              ${this.renderPassiveBonusInputHtml?.(idx, s) || `<input type="text" data-b-pval="${idx}" value="${esc(pDisplay)}" placeholder="+1 o @des" class="portal-input w-24 px-1.5 py-0.5 text-center text-[10.5px] font-mono-tech font-semibold shrink-0" />`}
              ${this.renderFormulaHelperToggle(passiveHelperKey)}
              <select data-b-ptarget="${idx}" class="portal-input px-1.5 py-0.5 text-[10px] font-semibold flex-1 min-w-0 cursor-pointer">
                ${passiveOptions.map((o) => `<option value="${esc(o.key)}" ${pTarget === o.key ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
              </select>
            </div>
            ${this.renderFormulaHelperBar(passiveHelperKey, stats)}`;
        return this.renderCreatorCardShell(pBadge, pModeSeg, pDel, pRow2);
      })
      .join('');

    const blocksHtml = this.renderSequenceStepCardsHtml(this.creatorBlocks, activeIndices, {
      stats,
      resourceOptions,
      statusDefs,
      caps
    });

    const passivesBox = this.els.customItemPassivesList;
    if (passivesBox) {
      passivesBox.innerHTML = passivesHtml;
      const pSec = this.els.customItemPassivesSection || passivesBox;
      pSec.classList.toggle('hidden', !passivesHtml);
      pSec.classList.toggle('flex', Boolean(passivesHtml));
      if (passivesHtml) this.bindCreatorBlockInputs(passivesBox, stats);
    }

    this._activeFormulaBlocks = null;
    this.updateCreatorFlowSummary(stats, resourceOptions, statusDefs);

    box.innerHTML = passivesBox ? blocksHtml : (passivesHtml + blocksHtml);
    const section = this.els.customItemBlocksSection || box;
    const hasBlocks = Boolean(passivesBox ? blocksHtml : (passivesHtml || blocksHtml));
    section.classList.toggle('hidden', !hasBlocks);
    section.classList.toggle('flex', hasBlocks);

    this.bindCreatorBlockInputs(box, stats);
    this.syncTagSuggestionsUi?.();
  },

  bindCreatorBlockInputs(box, stats) {
    this._activeFormulaBlocks = null;
    const on = (sel, evt, fn) => box.querySelectorAll(sel).forEach((el) => el.addEventListener(evt, () => fn(el)));
    const syncFb = () => this.refreshActiveFormulaFeedback?.(this.els.customItemForm, stats);
    this.bindSequenceStepCardInputs(box, this.creatorBlocks, {
      stats,
      textEvent: 'input',
      onSummary: () => this.updateCreatorFlowSummary(),
      onRerender: () => this.renderCreatorBlocks(),
      feedbackRoot: this.els.customItemForm
    });
    on('[data-b-psign]', 'click', (btn) => { const blk = this.creatorBlocks[Number(btn.dataset.bPsign)]; if (!blk) return; const rawF = String(blk.passiveFormula || '').trim(); if (rawF) blk.passiveFormula = rawF.startsWith('-') ? rawF.slice(1).trim() : `-${rawF}`; else blk.passiveValue = Number(blk.passiveValue) ? -Number(blk.passiveValue) : -1; this.renderCreatorBlocks(); });
    on('[data-b-pval]', 'input', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bPval)]; if (!blk) return; const raw = String(el.value || '').trim(); const wasNeg = String(blk.passiveFormula || '').trim().startsWith('-') || Number(blk.passiveValue) < 0; const signed = raw && !raw.startsWith('-') && !raw.startsWith('+') && wasNeg ? `-${raw}` : raw; if (!signed || /^[+-]?\d+$/.test(signed)) { blk.passiveValue = Number(signed) || 0; blk.passiveFormula = ''; } else { blk.passiveFormula = signed; blk.passiveValue = 0; } syncFb(); });
    on('[data-b-ptarget]', 'change', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bPtarget)]; if (blk) blk.passiveTarget = el.value; });
    on('[data-b-pmode]', 'click', (btn) => { const [iRaw, mode] = String(btn.dataset.bPmode || '').split(':'); const blk = this.creatorBlocks[Number(iRaw)]; if (!blk) return; blk.passiveMode = mode === 'alert' ? 'alert' : 'stat'; this.renderCreatorBlocks(); });
    const updateAlertPreview = (idx, blk) => {
      const previewEl = box.querySelector(`[data-b-alert-preview="${idx}"]`);
      if (previewEl && blk) previewEl.innerHTML = this._buildAlertPreviewHtml(blk.passiveNote, blk.passiveBonusFormula);
    };
    on('[data-b-pscope]', 'change', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bPscope)]; if (blk) { blk.passiveScope = el.value; this.updateCreatorFlowSummary(); } });
    on('[data-b-ptags]', 'input', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bPtags)]; if (blk) { blk.passiveRequireTags = el.value; this.updateCreatorFlowSummary(); } });
    on('[data-b-pnote]', 'input', (el) => { const idx = Number(el.dataset.bPnote); const blk = this.creatorBlocks[idx]; if (blk) { blk.passiveNote = el.value; if (el.value.trim()) { el.removeAttribute('aria-invalid'); el.classList.remove('ring-1', 'ring-rose-400'); } updateAlertPreview(idx, blk); this.updateCreatorFlowSummary(); } });
    on('[data-b-pbonus]', 'input', (el) => { const idx = Number(el.dataset.bPbonus); const blk = this.creatorBlocks[idx]; if (blk) { blk.passiveBonusFormula = el.value; updateAlertPreview(idx, blk); this.updateCreatorFlowSummary(); syncFb(); } });
  }
};
