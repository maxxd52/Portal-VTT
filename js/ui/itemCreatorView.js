/* ==========================================================================
   ITEM CREATOR VIEW: CREADOR MODULAR DE COMPLEMENTOS EN 3 BLOQUES
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { buildSequenceFlowSummary } from '../utils/sequenceSummaryModel.js?v=20261227a1';
import { normalizeTagList } from '../utils/rollAlertsModel.js?v=20261227a1';
import { buildStarterBlocksForTemplate } from '../utils/sheetSchemaSelector.js?v=20261227a1';

const CREATOR_ICONS = {
  passive: '<svg class="w-3 h-3 opacity-80 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 5-3.2 8.7-7 10-3.8-1.3-7-5-7-10V6l7-3z"/></svg>',
  roll: '<svg class="w-3 h-3 opacity-80 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1" fill="currentColor"/></svg>',
  opposed: '<svg class="w-3 h-3 opacity-80 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/></svg>',
  targets: '<svg class="w-3 h-3 opacity-80 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/></svg>',
  request: '<svg class="w-3 h-3 opacity-80 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 4 14 12 14 11 22 20 10 12 10 13 2"/></svg>',
  modify: '<svg class="w-3 h-3 opacity-80 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3s5.5 6.2 5.5 10.5a5.5 5.5 0 1 1-11 0C6.5 9.2 12 3 12 3z"/></svg>',
  up: '<svg class="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 10L8 5.5l4.5 4.5"/></svg>',
  down: '<svg class="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 6L8 10.5 12.5 6"/></svg>',
  close: '<svg class="w-2.5 h-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>'
};

export const ItemCreatorViewMethods = {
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
    const stats = Selector.getSheetStatsDef(Service.state);
    const firstStat = stats[0] ? stats[0].key : 'str';
    if (type === 'roll') {
      const firstSelfRoll = this.creatorBlocks.find((b) => b.type === 'roll' && b.rollKind !== 'request');
      const hasSelfRoll = Boolean(firstSelfRoll);
      if (firstSelfRoll && firstSelfRoll.label === 'Ataque' && firstSelfRoll.allowHpAction !== false) {
        firstSelfRoll.allowHpAction = false;
        firstSelfRoll.isDamage = false;
      }
      this.creatorBlocks.push({
        type: 'roll', rollKind: 'self', label: hasSelfRoll ? 'Daño' : 'Ataque',
        formula: hasSelfRoll ? '1d8' : `1d20+@${stats[0]?.alias || firstStat}`, statKey: stats[1]?.key || firstStat,
        dc: 13, resultMode: 'inherit', successThreshold: 6, message: '', allowHpAction: true, isHeal: false
      });
    } else if (type === 'targets' || type === 'area') {
      this.creatorBlocks.push({ type: 'targets', label: 'Objetivos', shape: 'targets', maxTargets: 1, radiusCells: 2, message: '' });
    } else if (type === 'modify' || type === 'apply_hp' || type === 'passive') {
      const firstCond = Selector.getSystemStatuses(Service.state)[0]?.key || 'confused';
      this.creatorBlocks.push({
        type: 'modify', label: type === 'passive' ? 'Pasivo' : 'Modificar', effectMode: type === 'passive' ? 'passive' : 'damage',
        targetScope: 'targets', resourceKey: 'hp', amount: 0, conditionKey: firstCond, passiveMode: 'stat', passiveScope: 'all',
        passiveNote: '', passiveBonusFormula: '', passiveTarget: 'ac', passiveValue: 1, message: ''
      });
    }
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

    const blocksHtml = activeIndices
      .map((idx, activePos) => {
        const s = this.creatorBlocks[idx];
        const stepNum = activePos + 1;
        const rollSvg = s.type === 'roll'
          ? (s.rollKind === 'request' ? CREATOR_ICONS.request : s.rollKind === 'opposed' ? CREATOR_ICONS.opposed : CREATOR_ICONS.roll)
          : (CREATOR_ICONS[s.type] || CREATOR_ICONS.modify);
        const stepBadge = `<span class="inline-flex items-center gap-1 font-semibold opacity-80 shrink-0">${rollSvg}<span>${stepNum}.</span></span>`;

        const controls = `
          <div class="flex items-center gap-0.5 shrink-0">
            ${activePos > 0 ? `<button type="button" data-b-up="${idx}" aria-label="Subir" class="portal-btn w-6 h-6 p-0 rounded hover:bg-white/10 flex items-center justify-center" title="Subir">${CREATOR_ICONS.up}</button>` : ''}
            ${activePos < activeIndices.length - 1 ? `<button type="button" data-b-down="${idx}" aria-label="Bajar" class="portal-btn w-6 h-6 p-0 rounded hover:bg-white/10 flex items-center justify-center" title="Bajar">${CREATOR_ICONS.down}</button>` : ''}
            <button type="button" data-b-del="${idx}" aria-label="Quitar" class="portal-btn w-6 h-6 p-0 rounded-full hover:bg-rose-500/20 text-rose-400 flex items-center justify-center" title="Quitar">${CREATOR_ICONS.close}</button>
          </div>`;

        const rawStepTags = Array.isArray(s.tags) ? s.tags.join(', ') : (s.tags || '');
        const showStepTags = caps.tagsAndAlerts || Boolean(String(rawStepTags).trim());
        const stepNoteInput = `<input type="text" data-b-msg="${idx}" value="${esc(s.message)}" placeholder="Nota de este paso (opcional)..." class="portal-input px-2 py-0.5 text-[10px] opacity-85" />${showStepTags ? `<input type="text" list="portalTagSuggestionsList" data-b-stags="${idx}" value="${esc(rawStepTags)}" placeholder="Etiquetas del paso (ej. fuego, sutil)..." class="portal-input px-2 py-0.5 text-[10px] opacity-85" />` : ''}`;

        if (s.type === 'roll') {
          const isRequest = s.rollKind === 'request';
          const isOpposed = s.rollKind === 'opposed';
          const isAdvOpen = this.activeAdvBlockIdx === idx;
          const kindSwitch = `
            <div class="portal-seg grid grid-cols-3 gap-0.5 text-[9.5px] flex-1 min-w-0">
              <button type="button" data-b-rollkind="${idx}:self" class="portal-seg-btn py-0.5 font-semibold ${!isRequest && !isOpposed ? 'is-active' : ''}">Propia</button>
              <button type="button" data-b-rollkind="${idx}:opposed" class="portal-seg-btn py-0.5 font-semibold ${isOpposed ? 'is-active' : ''}">Enfrentada</button>
              <button type="button" data-b-rollkind="${idx}:request" class="portal-seg-btn py-0.5 font-semibold ${isRequest ? 'is-active' : ''}">Pedir</button>
            </div>`;
          const rMode = s.resultMode || 'inherit';
          const feedsModify = s.isDamage !== false && s.allowHpAction !== false;
          const hasCustomAdv = Boolean(String(s.message || '').trim() || String(s.resultTable || '').trim() || Number(s.critThreshold) > 0 || Number(s.fumbleThreshold) > 0 || (!isRequest && !isOpposed && !feedsModify) || (isRequest ? String(s.formula || '').trim() : rMode !== 'inherit') || (isOpposed && (s.opposedStatKey || String(s.opposedFormula || '').trim())));

          let row2Html = '';
          if (isRequest) {
            const statKey = s.statKey ?? '';
            const dcDisplay = String(s.dcFormula || '').trim() || String(Number(s.dc) || 0);
            const dcHelperKey = `block:${idx}:dc`;
            row2Html = `
              <div class="flex items-center gap-1">
                <select data-b-stat="${idx}" class="portal-input px-1.5 py-0.5 text-[10px] font-semibold flex-1 min-w-0 cursor-pointer">
                  <option value="" ${!statKey ? 'selected' : ''}>Fórmula libre</option>
                  ${stats.map((st) => `<option value="${esc(st.key)}" ${statKey === st.key ? 'selected' : ''}>${esc(st.label)}</option>`).join('')}
                </select>
                <span class="text-[10px] opacity-65 shrink-0">CD</span>
                <input type="text" data-b-dc="${idx}" value="${esc(dcDisplay)}" placeholder="13 o 8+@int" class="portal-input w-24 px-1.5 py-0.5 text-center text-[10.5px] font-mono-tech" title="CD fija o fórmula (ej. 8+@bc+@int)" />
                ${this.renderFormulaHelperToggle(dcHelperKey)}
                ${this.renderAdvToggle(idx, hasCustomAdv)}
              </div>
              ${this.renderFormulaHelperBar(dcHelperKey, stats)}`;
          } else {
            const formulaKey = `block:${idx}:formula`;
            row2Html = `
              <div class="flex items-center gap-1">
                <input type="text" data-b-formula="${idx}" value="${esc(s.formula)}" placeholder="1d20+@fue" class="portal-input px-2 py-1 text-[11px] font-mono-tech flex-1 min-w-0" />
                ${this.renderFormulaHelperToggle(formulaKey)}
                ${this.renderAdvToggle(idx, hasCustomAdv)}
              </div>
              ${this.renderFormulaHelperBar(formulaKey, stats)}`;
          }

          let advHtml = '';
          if (isAdvOpen) {
            const reqFormulaKey = `block:${idx}:formula`;
            const oppFormulaKey = `block:${idx}:oppFormula`;
            const rThr = Number(s.successThreshold) || 6;
            const modeOpts = Selector.getEnabledResultModeOptions(Service.state, { includeInherit: true, currentMode: rMode });
            const thrInput = rMode === 'success'
              ? `<span class="text-[10px] opacity-65">≥</span><input type="number" data-b-thr="${idx}" value="${rThr}" min="1" max="100" class="portal-num-input w-10 py-0.5 text-center text-[10px]" title="Umbral de éxito" />`
              : rMode === 'rollUnder'
                ? (this.renderRollTargetInputHtml?.(idx, s) || '')
                : '';
            const oppStatKey = s.opposedStatKey ?? '';
            const midAdv = isRequest
              ? `<div class="flex items-center gap-1">
                   <input type="text" data-b-formula="${idx}" value="${esc(s.formula || '')}" placeholder="Fórmula rival (auto según sistema)" class="portal-input px-2 py-0.5 text-[10px] font-mono-tech flex-1 min-w-0" />
                   ${this.renderFormulaHelperToggle(reqFormulaKey)}
                 </div>
                 ${this.renderFormulaHelperBar(reqFormulaKey, stats)}`
              : `<div class="flex items-center gap-1">
                   <select data-b-rmode="${idx}" class="portal-input px-1.5 py-0.5 text-[10px] font-semibold flex-1 min-w-0 cursor-pointer">
                     ${modeOpts.map(([k, lbl]) => `<option value="${k}" ${rMode === k ? 'selected' : ''}>${lbl}</option>`).join('')}
                   </select>
                   ${thrInput}
                 </div>`;
            const oppAdv = isOpposed
              ? `<div class="flex items-center gap-1.5">
                   <span class="text-[9.5px] opacity-65 shrink-0">Defensa</span>
                   <select data-b-opp-stat="${idx}" class="portal-input px-1.5 py-0.5 text-[10px] font-semibold flex-1 min-w-0 cursor-pointer">
                     <option value="" ${!oppStatKey ? 'selected' : ''}>Igual que atacante</option>
                     ${stats.map((st) => `<option value="${esc(st.key)}" ${oppStatKey === st.key ? 'selected' : ''}>${esc(st.label)}</option>`).join('')}
                   </select>
                 </div>
                 <div class="flex items-center gap-1">
                   <input type="text" data-b-opp-formula="${idx}" value="${esc(s.opposedFormula || '')}" placeholder="Fórmula rival (vacío = igual)" class="portal-input px-2 py-0.5 text-[10px] font-mono-tech flex-1 min-w-0" />
                   ${this.renderFormulaHelperToggle(oppFormulaKey)}
                 </div>
                 ${this.renderFormulaHelperBar(oppFormulaKey, stats)}`
              : '';
            const feedsCheckbox = !isRequest && !isOpposed
              ? `<label class="flex items-center gap-1.5 text-[10px] opacity-85 cursor-pointer select-none px-0.5"><input type="checkbox" data-b-feeds="${idx}" ${feedsModify ? 'checked' : ''} class="accent-violet-500" /><span>Usar total en Modificar</span></label>`
              : '';
            advHtml = `
              <div class="pt-1.5 border-t flex flex-col gap-1.5" style="border-color: var(--hairline);">
                <input type="text" data-b-label="${idx}" value="${esc(s.label)}" placeholder="${isRequest ? 'Etiqueta (ej. Salvación de DES)' : 'Etiqueta (ej. Ataque)'}" class="portal-input px-2 py-0.5 text-[10px]" />
                ${midAdv}
                ${!isRequest ? (this.renderRollCritInputsHtml?.(idx, s) || '') : ''}
                ${!isRequest && !isOpposed && (caps.resultTables || String(s.resultTable || '').trim()) ? (this.renderRollTableInputHtml?.(idx, s) || '') : ''}
                ${oppAdv}
                ${feedsCheckbox}
                ${stepNoteInput}
              </div>`;
          }

          return this.renderCreatorCardShell(stepBadge, kindSwitch, controls, row2Html, advHtml);
        }

        if (s.type === 'targets' || s.type === 'area') {
          const shape = s.shape || 'targets';
          const isTargets = shape === 'targets';
          const isSelf = shape === 'self';
          const tMode = isTargets ? 'targets' : isSelf ? 'self' : 'area';
          const isAdvOpen = this.activeAdvBlockIdx === idx;
          const modeSwitch = `
            <div class="portal-seg grid grid-cols-2 gap-0.5 text-[9.5px] flex-1 min-w-0">
              <button type="button" data-b-tmode="${idx}:targets" class="portal-seg-btn py-0.5 font-semibold ${tMode === 'targets' ? 'is-active' : ''}">Objetivos</button>
              <button type="button" data-b-tmode="${idx}:area" class="portal-seg-btn py-0.5 font-semibold ${tMode === 'area' ? 'is-active' : ''}">Área</button>
            </div>`;
          const areaOpts = [['circle', 'Círculo'], ['cube', 'Cubo'], ['cone', 'Cono'], ['line', 'Línea']];
          const tgtDisplay = String(s.targetFormula || '').trim() || String(Math.max(1, Math.round(Number(s.maxTargets ?? s.radiusCells) || 1)));
          const val = Number(s.radiusCells) || 2;
          const tgtHelperKey = `block:${idx}:targets`;
          const hasCustomAdv = Boolean(String(s.message || '').trim() || Number(s.conditionRounds) > 0 || Number(s.conditionStacks) > 0);

          let row2Html = '';
          if (isTargets) {
            row2Html = `
              <div class="flex items-center gap-1">
                <input type="text" data-b-radius="${idx}" value="${esc(tgtDisplay)}" placeholder="1 o 1d3" class="portal-input px-2 py-0.5 text-center text-[10.5px] font-mono-tech flex-1 min-w-0" title="Cantidad fija (ej. 2) o fórmula (ej. 1d2, 1d3+1, @int)" />
                <span class="text-[9.5px] opacity-65 shrink-0">obj</span>
                ${this.renderFormulaHelperToggle(tgtHelperKey)}
                ${this.renderAdvToggle(idx, hasCustomAdv)}
              </div>
              ${this.renderFormulaHelperBar(tgtHelperKey, stats)}`;
          } else if (isSelf) {
            row2Html = `
              <div class="flex items-center justify-between gap-1">
                <span class="text-[10px] opacity-65 px-1">Selecciona automáticamente al lanzador</span>
                ${this.renderAdvToggle(idx, hasCustomAdv)}
              </div>`;
          } else {
            const radDisplay = String(s.radiusFormula || '').trim() || String(val);
            const radHelperKey = `block:${idx}:radius`;
            row2Html = `
              <div class="flex items-center gap-1">
                <select data-b-shape="${idx}" class="portal-input px-1.5 py-0.5 text-[10px] font-semibold flex-1 min-w-0 cursor-pointer">
                  ${areaOpts.map(([k, lbl]) => `<option value="${k}" ${shape === k ? 'selected' : ''}>${lbl}</option>`).join('')}
                </select>
                <input type="text" data-b-radius="${idx}" value="${esc(radDisplay)}" placeholder="2 o @int" class="portal-input w-20 px-1.5 py-0.5 text-center text-[10.5px] font-mono-tech" title="Casillas fijas (ej. 2) o fórmula (ej. @int, 1d4)" />
                <span class="text-[9.5px] opacity-65 shrink-0">cas</span>
                ${this.renderFormulaHelperToggle(radHelperKey)}
                ${this.renderAdvToggle(idx, hasCustomAdv)}
              </div>
              ${this.renderFormulaHelperBar(radHelperKey, stats)}`;
          }

          const showCondMeta = caps.conditionMeta || Number(s.conditionRounds) > 0 || Number(s.conditionStacks) > 0;
          const advHtml = isAdvOpen ? `<div class="pt-1.5 border-t flex flex-col gap-1.5" style="border-color: var(--hairline);">${mCat === 'condition' && showCondMeta ? (this.renderModifyConditionAdvHtml?.(idx, s) || '') : ''}${stepNoteInput}</div>` : '';

          return this.renderCreatorCardShell(stepBadge, modeSwitch, controls, row2Html, advHtml);
        }

        if (s.type === 'modify' || s.type === 'apply_hp') {
          const eff = s.effectMode || (s.isHeal ? 'heal' : 'damage');
          const mCat = eff === 'condition' ? 'condition' : eff === 'bonus' ? 'bonus' : 'resource';
          const scope = s.targetScope === 'self' ? 'self' : 'targets';
          const nextScope = scope === 'self' ? 'targets' : 'self';
          const curCond = s.conditionKey || statusDefs[0]?.key || 'confused';
          const isAdvOpen = this.activeAdvBlockIdx === idx;
          const resKey = s.resourceKey || 'hp';
          const hasCustomAdv = Boolean(String(s.message || '').trim() || Number(s.conditionRounds) > 0 || Number(s.conditionStacks) > 0);

          const catSwitch = `
            <div class="portal-seg grid grid-cols-3 gap-0.5 text-[9.5px] flex-1 min-w-0">
              <button type="button" data-b-mcat="${idx}:resource" class="portal-seg-btn py-0.5 font-semibold ${mCat === 'resource' ? 'is-active' : ''}">Recurso</button>
              <button type="button" data-b-mcat="${idx}:condition" class="portal-seg-btn py-0.5 font-semibold ${mCat === 'condition' ? 'is-active' : ''}">Estado</button>
              <button type="button" data-b-mcat="${idx}:bonus" class="portal-seg-btn py-0.5 font-semibold ${mCat === 'bonus' ? 'is-active' : ''}">Barra</button>
            </div>`;
          const scopePill = `<button type="button" data-b-scope="${idx}:${nextScope}" class="portal-seg-btn portal-panel px-1.5 py-0.5 text-[9.5px] font-semibold shrink-0 ${scope === 'self' ? 'is-active' : ''}" title="Cambiar alcance: Objetivos / Propio">${scope === 'self' ? '→ Yo' : '→ Obj'}</button>`;

          let row2Html = '';
          if (mCat === 'condition') {
            const isRemC = s.conditionAction === 'remove';
            const nextCAct = isRemC ? 'apply' : 'remove';
            const cSwitch = `<button type="button" data-b-caction="${idx}:${nextCAct}" class="w-6 self-stretch flex items-center justify-center text-xs font-bold shrink-0 border-r hover:bg-white/10 transition-colors ${isRemC ? 'text-rose-400' : 'text-emerald-400'}" style="border-color: var(--hairline);" title="${isRemC ? 'Quitar estado · clic para cambiar a Aplicar' : 'Aplicar estado · clic para cambiar a Quitar'}">${isRemC ? '−' : '+'}</button>`;
            row2Html = `
              <div class="flex items-center gap-1">
                <div class="portal-input flex items-center p-0 overflow-hidden flex-1 min-w-0">
                  ${cSwitch}
                  <select data-b-cond="${idx}" class="bg-transparent border-0 outline-none px-1.5 py-0.5 text-[10px] font-semibold flex-1 min-w-0 cursor-pointer">
                    ${statusDefs.map((st) => `<option value="${esc(st.key)}" ${curCond === st.key ? 'selected' : ''}>${esc(st.label)}</option>`).join('')}
                  </select>
                </div>
                ${scopePill}
                ${this.renderAdvToggle(idx, hasCustomAdv)}
              </div>`;
          } else if (mCat === 'bonus') {
            const amtHelperKey = `block:${idx}:amount`;
            const amtDisplay = String(s.amountFormula || '').trim() || (Number(s.amount) > 0 ? String(Number(s.amount)) : '');
            const isNegBar = s.bonusOp === '-';
            const nextBarOp = isNegBar ? '+' : '-';
            const bOpSwitch = `<button type="button" data-b-bop="${idx}:${nextBarOp}" class="w-6 self-stretch flex items-center justify-center text-xs font-bold shrink-0 border-r hover:bg-white/10 transition-colors ${isNegBar ? 'text-rose-400' : 'text-emerald-400'}" style="border-color: var(--hairline);" title="${isNegBar ? 'Restar a la barra · clic para cambiar a Sumar' : 'Sumar a la barra · clic para cambiar a Restar'}">${isNegBar ? '−' : '+'}</button>`;
            row2Html = `
              <div class="flex items-center gap-1">
                <div class="portal-input flex items-center p-0 overflow-hidden flex-1 min-w-0">
                  ${bOpSwitch}
                  <input type="text" data-b-amt="${idx}" value="${esc(amtDisplay)}" placeholder="= Tirada o 3d10" class="bg-transparent border-0 outline-none px-1.5 py-0.5 text-[10px] font-mono-tech flex-1 min-w-0 w-full" title="Vacío = total de tirada; número (+2) modifica la barra; dados (3d10, (@fue)d10) cargan la mano" />
                </div>
                ${this.renderFormulaHelperToggle(amtHelperKey)}
                ${this.renderAdvToggle(idx, hasCustomAdv)}
              </div>
              ${this.renderFormulaHelperBar(amtHelperKey, stats)}`;
          } else {
            const amtHelperKey = `block:${idx}:amount`;
            const amtDisplay = String(s.amountFormula || '').trim() || (Number(s.amount) > 0 ? String(Number(s.amount)) : '');
            const isHeal = eff === 'heal';
            const nextSign = isHeal ? 'damage' : 'heal';
            const signSwitch = `<button type="button" data-b-msign="${idx}:${nextSign}" class="w-6 self-stretch flex items-center justify-center text-xs font-bold shrink-0 border-r hover:bg-white/10 transition-colors ${isHeal ? 'text-emerald-400' : 'text-rose-400'}" style="border-color: var(--hairline);" title="${isHeal ? 'Sumar al recurso · clic para cambiar a Restar' : 'Restar al recurso · clic para cambiar a Sumar'}">${isHeal ? '+' : '−'}</button>`;
            const resControl = resourceOptions.length > 1
              ? `<select data-b-res="${idx}" class="portal-input px-1 py-0.5 text-[9.5px] font-semibold max-w-[78px] min-w-0 cursor-pointer">
                   ${resourceOptions.map((r) => `<option value="${esc(r.key)}" ${resKey === r.key ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}
                 </select>`
              : '<span class="text-[9.5px] font-semibold opacity-70 px-1 shrink-0">HP</span>';
            row2Html = `
              <div class="flex items-center gap-1">
                <div class="portal-input flex items-center p-0 overflow-hidden flex-1 min-w-0">
                  ${signSwitch}
                  <input type="text" data-b-amt="${idx}" value="${esc(amtDisplay)}" placeholder="= Tirada" class="bg-transparent border-0 outline-none px-1.5 py-0.5 text-[10px] font-mono-tech flex-1 min-w-0 w-full" title="Vacío = toma el total de la tirada; o escribe un número / fórmula (ej. @nivel, 1d4)" />
                </div>
                ${this.renderFormulaHelperToggle(amtHelperKey)}
                ${resControl}
                ${scopePill}
                ${this.renderAdvToggle(idx, hasCustomAdv)}
              </div>
              ${this.renderFormulaHelperBar(amtHelperKey, stats)}`;
          }

          const showCondMeta = caps.conditionMeta || Number(s.conditionRounds) > 0 || Number(s.conditionStacks) > 0;
          const advHtml = isAdvOpen ? `<div class="pt-1.5 border-t flex flex-col gap-1.5" style="border-color: var(--hairline);">${mCat === 'condition' && showCondMeta ? (this.renderModifyConditionAdvHtml?.(idx, s) || '') : ''}${stepNoteInput}</div>` : '';

          return this.renderCreatorCardShell(stepBadge, catSwitch, controls, row2Html, advHtml);
        }
        return '';
      })
      .join('');

    const passivesBox = this.els.customItemPassivesList;
    if (passivesBox) {
      passivesBox.innerHTML = passivesHtml;
      const pSec = this.els.customItemPassivesSection || passivesBox;
      pSec.classList.toggle('hidden', !passivesHtml);
      pSec.classList.toggle('flex', Boolean(passivesHtml));
      if (passivesHtml) this.bindCreatorBlockInputs(passivesBox, stats);
    }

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
    const on = (sel, evt, fn) => box.querySelectorAll(sel).forEach((el) => el.addEventListener(evt, () => fn(el)));
    const syncFb = () => this.refreshActiveFormulaFeedback?.(this.els.customItemForm, stats);
    on('[data-b-label]', 'input', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bLabel)]; if (blk) { blk.label = el.value; this.updateCreatorFlowSummary(); } });
    on('[data-b-formula]', 'input', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bFormula)]; if (blk) { blk.formula = el.value; this.updateCreatorFlowSummary(); syncFb(); } });
    on('[data-b-msg]', 'input', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bMsg)]; if (blk) blk.message = el.value; });
    on('[data-b-rollkind]', 'click', (btn) => {
      const [iRaw, kind] = btn.dataset.bRollkind.split(':');
      const blk = this.creatorBlocks[Number(iRaw)];
      if (!blk) return;
      blk.rollKind = kind === 'request' ? 'request' : kind === 'opposed' ? 'opposed' : 'self';
      if (blk.rollKind === 'request') {
        const st = stats.find((x) => x.key === blk.statKey) || stats[1] || stats[0];
        if (!blk.label || blk.label === 'Ataque' || blk.label === 'Daño' || blk.label === 'Tirada enfrentada') blk.label = st ? `Salvación de ${st.label}` : 'Tirada requerida';
        if (blk.formula === '1d8' || /^1d20\+@/.test(blk.formula || '')) blk.formula = '';
      } else {
        if (!blk.formula) blk.formula = `1d20+@${stats[0]?.alias || stats[0]?.key || 'fue'}`;
        if (blk.rollKind === 'opposed') { if (!blk.label || blk.label === 'Ataque' || blk.label.startsWith('Salvación')) blk.label = 'Tirada enfrentada'; }
        else if (!blk.label || blk.label.startsWith('Salvación') || blk.label === 'Tirada enfrentada') blk.label = 'Ataque';
      }
      this.renderCreatorBlocks();
    });
    on('[data-b-opp-stat]', 'change', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bOppStat)]; if (blk) blk.opposedStatKey = el.value; });
    on('[data-b-opp-formula]', 'input', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bOppFormula)]; if (blk) { blk.opposedFormula = el.value; syncFb(); } });
    this.bindFormulaHelperEvents(box);
    on('[data-b-rmode]', 'change', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bRmode)]; if (blk) { blk.resultMode = el.value; this.renderCreatorBlocks(); } });
    on('[data-b-rtarget]', 'input', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bRtarget)]; if (blk) blk.targetFormula = el.value; });
    on('[data-b-rtable]', 'input', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bRtable)]; if (blk) blk.resultTable = el.value; });
    on('[data-b-feeds]', 'change', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bFeeds)]; if (blk) { blk.allowHpAction = Boolean(el.checked); blk.isDamage = Boolean(el.checked); } });
    on('[data-b-thr]', 'change', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bThr)]; if (blk) blk.successThreshold = Math.max(1, Math.min(100, Math.round(Number(el.value) || 6))); });
    on('[data-b-crit]', 'change', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bCrit)]; if (blk) blk.critThreshold = Math.max(0, Math.min(100, Math.round(Number(el.value) || 0))); });
    on('[data-b-fumble]', 'change', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bFumble)]; if (blk) blk.fumbleThreshold = Math.max(0, Math.min(100, Math.round(Number(el.value) || 0))); });
    on('[data-b-stat]', 'change', (el) => {
      const idx = Number(el.dataset.bStat);
      const blk = this.creatorBlocks[idx];
      if (!blk) return;
      blk.statKey = el.value;
      const st = stats.find((x) => x.key === el.value);
      if (st) blk.label = `Salvación de ${st.label}`;
      if (!el.value) {
        this.activeAdvBlockIdx = idx;
        this.renderCreatorBlocks();
      }
    });
    on('[data-b-dc]', 'input', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bDc)]; if (!blk) return; const raw = String(el.value || '').trim(); if (/^\d+$/.test(raw)) { blk.dc = Math.max(0, Math.min(99, Number(raw))); blk.dcFormula = ''; } else { blk.dcFormula = raw; blk.dc = 0; } this.updateCreatorFlowSummary(); syncFb(); });
    on('[data-b-shape]', 'change', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bShape)]; if (!blk) return; blk.shape = el.value; blk.label = el.value === 'self' ? 'A sí mismo' : el.value === 'targets' ? 'Objetivos' : 'Área'; if (el.value === 'targets') blk.maxTargets = Math.max(1, Math.round(Number(blk.maxTargets ?? blk.radiusCells) || 1)); this.renderCreatorBlocks(); });
    on('[data-b-radius]', 'input', (el) => {
      const blk = this.creatorBlocks[Number(el.dataset.bRadius)];
      if (!blk) return;
      if (blk.shape === 'targets') {
        const raw = String(el.value || '').trim();
        if (/^\d+$/.test(raw)) { blk.maxTargets = Math.max(1, Math.min(20, Math.round(Number(raw) || 1))); blk.targetFormula = ''; }
        else if (raw) { blk.targetFormula = raw; blk.maxTargets = Math.max(1, Math.round(Number(blk.maxTargets) || 1)); }
        else { blk.targetFormula = ''; blk.maxTargets = 1; }
      } else {
        const raw = String(el.value || '').trim();
        if (!raw || /^\d+(?:\.\d+)?$/.test(raw)) { blk.radiusCells = Math.max(0.5, Math.min(20, Number(raw) || 2)); blk.radiusFormula = ''; }
        else { blk.radiusFormula = raw; blk.radiusCells = Number(blk.radiusCells) || 2; }
      }
      this.updateCreatorFlowSummary();
      syncFb();
    });
    on('[data-b-mcat]', 'click', (btn) => {
      const [iRaw, cat] = btn.dataset.bMcat.split(':');
      const blk = this.creatorBlocks[Number(iRaw)];
      if (!blk) return;
      if (cat === 'resource') blk.effectMode = blk.effectMode === 'heal' ? 'heal' : 'damage';
      else if (cat === 'condition') blk.effectMode = 'condition';
      else if (cat === 'bonus') { blk.effectMode = 'bonus'; blk.bonusOp = blk.bonusOp === '-' ? '-' : '+'; }
      this.renderCreatorBlocks();
    });
    on('[data-b-msign]', 'click', (btn) => {
      const [iRaw, signMode] = btn.dataset.bMsign.split(':');
      const blk = this.creatorBlocks[Number(iRaw)];
      if (!blk) return;
      blk.effectMode = signMode === 'heal' ? 'heal' : 'damage';
      this.renderCreatorBlocks();
    });
    on('[data-b-bop]', 'click', (btn) => {
      const [iRaw, op] = btn.dataset.bBop.split(':');
      const blk = this.creatorBlocks[Number(iRaw)];
      if (!blk) return;
      blk.bonusOp = op === '-' ? '-' : '+';
      this.renderCreatorBlocks();
    });
    on('[data-b-scope]', 'click', (btn) => { const [iRaw, scope] = btn.dataset.bScope.split(':'); const blk = this.creatorBlocks[Number(iRaw)]; if (blk) { blk.targetScope = scope === 'self' ? 'self' : 'targets'; this.renderCreatorBlocks(); } });
    on('[data-b-res]', 'change', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bRes)]; if (blk) blk.resourceKey = el.value || 'hp'; });
    on('[data-b-amt]', 'input', (el) => {
      const blk = this.creatorBlocks[Number(el.dataset.bAmt)];
      if (!blk) return;
      const raw = String(el.value || '').trim();
      if (!raw) { blk.amount = 0; blk.amountFormula = ''; }
      else if (/^\d+$/.test(raw)) { blk.amount = Math.max(0, Math.min(999, Math.round(Number(raw) || 0))); blk.amountFormula = ''; }
      else { blk.amountFormula = raw; blk.amount = 0; }
      this.updateCreatorFlowSummary();
      syncFb();
    });
    on('[data-b-cond]', 'change', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bCond)]; if (blk) blk.conditionKey = el.value; });
    on('[data-b-caction]', 'click', (btn) => { const [iRaw, act] = btn.dataset.bCaction.split(':'); const blk = this.creatorBlocks[Number(iRaw)]; if (blk) { blk.conditionAction = act === 'remove' ? 'remove' : 'apply'; this.renderCreatorBlocks(); } });
    on('[data-b-crounds]', 'change', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bCrounds)]; if (blk) blk.conditionRounds = Math.max(0, Math.min(999, Math.round(Number(el.value) || 0))); });
    on('[data-b-cstacks]', 'change', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bCstacks)]; if (blk) blk.conditionStacks = Math.max(0, Math.min(999, Math.round(Number(el.value) || 0))); });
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
    on('[data-b-stags]', 'input', (el) => { const blk = this.creatorBlocks[Number(el.dataset.bStags)]; if (blk) { blk.tags = el.value; } });
    on('[data-b-pnote]', 'input', (el) => { const idx = Number(el.dataset.bPnote); const blk = this.creatorBlocks[idx]; if (blk) { blk.passiveNote = el.value; if (el.value.trim()) { el.removeAttribute('aria-invalid'); el.classList.remove('ring-1', 'ring-rose-400'); } updateAlertPreview(idx, blk); this.updateCreatorFlowSummary(); } });
    on('[data-b-pbonus]', 'input', (el) => { const idx = Number(el.dataset.bPbonus); const blk = this.creatorBlocks[idx]; if (blk) { blk.passiveBonusFormula = el.value; updateAlertPreview(idx, blk); this.updateCreatorFlowSummary(); syncFb(); } });
    on('[data-b-adv]', 'click', (el) => { const i = Number(el.dataset.bAdv); this.activeAdvBlockIdx = this.activeAdvBlockIdx === i ? null : i; this.renderCreatorBlocks(); });
    on('[data-b-tmode]', 'click', (btn) => {
      const [iRaw, mode] = btn.dataset.bTmode.split(':');
      const blk = this.creatorBlocks[Number(iRaw)];
      if (!blk) return;
      this.activeFormulaHelperKey = null;
      if (mode === 'targets') { blk.shape = 'targets'; blk.label = 'Objetivos'; blk.maxTargets = Math.max(1, Math.round(Number(blk.maxTargets ?? blk.radiusCells) || 1)); }
      else if (mode === 'self') { blk.shape = 'self'; blk.label = 'A sí mismo'; }
      else { blk.shape = ['circle', 'cube', 'cone', 'line'].includes(blk.shape) ? blk.shape : 'circle'; blk.label = 'Área'; blk.radiusCells = Number(blk.radiusCells) || 2; }
      this.renderCreatorBlocks();
    });
    on('[data-b-up]', 'click', (el) => { const i = Number(el.dataset.bUp); let p = i - 1; while (p >= 0 && this.creatorBlocks[p]?.effectMode === 'passive') p -= 1; if (p >= 0) { this.activeFormulaHelperKey = null; this.activeAdvBlockIdx = null; [this.creatorBlocks[p], this.creatorBlocks[i]] = [this.creatorBlocks[i], this.creatorBlocks[p]]; this.renderCreatorBlocks(); } });
    on('[data-b-down]', 'click', (el) => { const i = Number(el.dataset.bDown); let n = i + 1; while (n < this.creatorBlocks.length && this.creatorBlocks[n]?.effectMode === 'passive') n += 1; if (n < this.creatorBlocks.length) { this.activeFormulaHelperKey = null; this.activeAdvBlockIdx = null; [this.creatorBlocks[i], this.creatorBlocks[n]] = [this.creatorBlocks[n], this.creatorBlocks[i]]; this.renderCreatorBlocks(); } });
    on('[data-b-del]', 'click', (el) => { this.activeFormulaHelperKey = null; this.activeAdvBlockIdx = null; this.creatorBlocks.splice(Number(el.dataset.bDel), 1); this.renderCreatorBlocks(); });
  }
};
