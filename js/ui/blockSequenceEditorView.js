/* ==========================================================================
   BLOCK SEQUENCE EDITOR VIEW: SHARED STEP CARDS & INLINE BLOCK SEQUENCE EDITOR
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { buildSequenceFlowSummary } from '../utils/sequenceSummaryModel.js?v=20261227a1';
import { formatStepTagLabel, getSystemStepTags, normalizeTagList } from '../utils/rollAlertsModel.js?v=20261227a1';

export const CREATOR_ICONS = {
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

export function createSequenceStepBlock(type, existingBlocks = [], state = Service.state, ownerBlock = null) {
  const stats = Selector.getSheetStatsDef(state);
  const firstStat = stats[0] ? stats[0].key : 'str';
  if (type === 'roll') {
    const sysStepTags = getSystemStepTags(state);
    const primaryLabel = formatStepTagLabel(sysStepTags[0]) || 'Tirada';
    const secondaryLabel = formatStepTagLabel(sysStepTags[1]) || 'Tirada 2';
    const firstSelfRoll = existingBlocks.find((b) => b.type === 'roll' && b.rollKind !== 'request');
    const hasSelfRoll = Boolean(firstSelfRoll);
    if (firstSelfRoll && firstSelfRoll.label === primaryLabel && firstSelfRoll.allowHpAction !== false) {
      firstSelfRoll.allowHpAction = false;
      firstSelfRoll.isDamage = false;
    }
    const statRef = ownerBlock?.key && ownerBlock.valueMode !== 'die'
      ? ownerBlock.key
      : (stats[0]?.alias || firstStat);
    const sysFormula = String(state?.systemConfig?.rollFormula || '1d20+@stat').trim() || '1d20+@stat';
    const primaryFormula = sysFormula.includes('@stat')
      ? sysFormula.replace(/@stat\b/gi, `@${statRef}`)
      : sysFormula;
    return {
      type: 'roll',
      rollKind: 'self',
      label: hasSelfRoll ? secondaryLabel : primaryLabel,
      formula: hasSelfRoll ? '1d8' : primaryFormula,
      statKey: stats[1]?.key || firstStat,
      dc: 13,
      resultMode: 'inherit',
      successThreshold: 6,
      message: '',
      allowHpAction: true,
      isHeal: false
    };
  }
  if (type === 'targets' || type === 'area') {
    return { type: 'targets', label: 'Objetivos', shape: 'targets', maxTargets: 1, radiusCells: 2, message: '' };
  }
  const firstCond = Selector.getSystemStatuses(state)[0]?.key || 'confused';
  return {
    type: 'modify',
    label: type === 'passive' ? 'Pasivo' : 'Modificar',
    effectMode: type === 'passive' ? 'passive' : 'damage',
    targetScope: 'targets',
    resourceKey: 'hp',
    amount: 0,
    conditionKey: firstCond,
    passiveMode: 'stat',
    passiveScope: 'all',
    passiveNote: '',
    passiveBonusFormula: '',
    passiveTarget: 'ac',
    passiveValue: 1,
    message: ''
  };
}

export const BlockSequenceEditorViewMethods = {
  /** Render unified sequence step cards (targets, roll, modify) for both Item Creator and Block Inspector. */
  renderSequenceStepCardsHtml(blocks, activeIndices, { stats, resourceOptions, statusDefs, caps }) {
    const esc = (v) => this.escapeHtml(v || '');
    const stepTagSuggestions = getSystemStepTags(Service.state);
    return activeIndices
      .map((idx, activePos) => {
        const s = blocks[idx];
        const stepNum = activePos + 1;
        const isAdvOpen = this.activeAdvBlockIdx === idx;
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

        const stepTagsList = normalizeTagList(s.tags);
        const showStepTags = caps.tagsAndAlerts || stepTagsList.length > 0;
        const stepTagsBadgeHtml = stepTagsList.length > 0 && !isAdvOpen
          ? `<div class="flex flex-wrap gap-1">${stepTagsList.map((t) => `<span class="px-1.5 py-0.5 rounded-full text-[9px] font-mono-tech opacity-75 border" style="border-color: var(--hairline);">${esc(formatStepTagLabel(t) || `#${t}`)}</span>`).join('')}</div>`
          : '';
        const stepTagsEditorHtml = showStepTags
          ? this.renderTagPillsEditorHtml(stepTagsList, {
              boxAttr: `data-b-stags-box="${idx}"`,
              inputAttr: `data-b-stags="${idx}"`,
              placeholder: 'Etiqueta del paso (ej. ataque, daño)...',
              suggestions: stepTagSuggestions,
              formatTagLabel: formatStepTagLabel
            })
          : '';
        const stepNoteInput = `<input type="text" data-b-msg="${idx}" value="${esc(s.message)}" placeholder="Nota de este paso (opcional)..." class="portal-input px-2 py-0.5 text-[10px] opacity-85" />${stepTagsEditorHtml}`;

        if (s.type === 'roll') {
          const isRequest = s.rollKind === 'request';
          const isOpposed = s.rollKind === 'opposed';
          const kindSwitch = `
            <div class="portal-seg grid grid-cols-3 gap-0.5 text-[9.5px] flex-1 min-w-0">
              <button type="button" data-b-rollkind="${idx}:self" class="portal-seg-btn py-0.5 font-semibold ${!isRequest && !isOpposed ? 'is-active' : ''}">Propia</button>
              <button type="button" data-b-rollkind="${idx}:opposed" class="portal-seg-btn py-0.5 font-semibold ${isOpposed ? 'is-active' : ''}">Enfrentada</button>
              <button type="button" data-b-rollkind="${idx}:request" class="portal-seg-btn py-0.5 font-semibold ${isRequest ? 'is-active' : ''}">Pedir</button>
            </div>`;
          const rMode = s.resultMode || 'inherit';
          const feedsModify = s.isDamage !== false && s.allowHpAction !== false;
          const hasCustomAdv = Boolean(stepTagsList.length > 0 || String(s.message || '').trim() || String(s.resultTable || '').trim() || Number(s.critThreshold) > 0 || Number(s.fumbleThreshold) > 0 || (!isRequest && !isOpposed && !feedsModify) || (isRequest ? String(s.formula || '').trim() : rMode !== 'inherit') || (isOpposed && (s.opposedStatKey || String(s.opposedFormula || '').trim())));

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

          return this.renderCreatorCardShell(stepBadge, kindSwitch, controls, `${row2Html}${stepTagsBadgeHtml}`, advHtml);
        }

        if (s.type === 'targets' || s.type === 'area') {
          const shape = s.shape || 'targets';
          const isTargets = shape === 'targets';
          const isSelf = shape === 'self';
          const tMode = isTargets ? 'targets' : isSelf ? 'self' : 'area';
          const modeSwitch = `
            <div class="portal-seg grid grid-cols-2 gap-0.5 text-[9.5px] flex-1 min-w-0">
              <button type="button" data-b-tmode="${idx}:targets" class="portal-seg-btn py-0.5 font-semibold ${tMode === 'targets' ? 'is-active' : ''}">Objetivos</button>
              <button type="button" data-b-tmode="${idx}:area" class="portal-seg-btn py-0.5 font-semibold ${tMode === 'area' ? 'is-active' : ''}">Área</button>
            </div>`;
          const areaOpts = [['circle', 'Círculo'], ['cube', 'Cubo'], ['cone', 'Cono'], ['line', 'Línea']];
          const tgtDisplay = String(s.targetFormula || '').trim() || String(Math.max(1, Math.round(Number(s.maxTargets ?? s.radiusCells) || 1)));
          const val = Number(s.radiusCells) || 2;
          const tgtHelperKey = `block:${idx}:targets`;
          const hasCustomAdv = Boolean(stepTagsList.length > 0 || String(s.message || '').trim());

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

          const advHtml = isAdvOpen ? `<div class="pt-1.5 border-t flex flex-col gap-1.5" style="border-color: var(--hairline);">${stepNoteInput}</div>` : '';
          return this.renderCreatorCardShell(stepBadge, modeSwitch, controls, `${row2Html}${stepTagsBadgeHtml}`, advHtml);
        }

        if (s.type === 'modify' || s.type === 'apply_hp') {
          const eff = s.effectMode || (s.isHeal ? 'heal' : 'damage');
          const mCat = eff === 'condition' ? 'condition' : eff === 'bonus' ? 'bonus' : 'resource';
          const scope = s.targetScope === 'self' ? 'self' : 'targets';
          const nextScope = scope === 'self' ? 'targets' : 'self';
          const curCond = s.conditionKey || statusDefs[0]?.key || 'confused';
          const resKey = s.resourceKey || 'hp';
          const hasCustomAdv = Boolean(stepTagsList.length > 0 || String(s.message || '').trim() || Number(s.conditionRounds) > 0 || Number(s.conditionStacks) > 0);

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
          return this.renderCreatorCardShell(stepBadge, catSwitch, controls, `${row2Html}${stepTagsBadgeHtml}`, advHtml);
        }

        return '';
      })
      .join('');
  },

  /** Bind all unified sequence step-card events for both Item Creator and Block Inspector. */
  bindSequenceStepCardInputs(box, blocks, { stats, onSummary, onCommit, onRerender, onAdvToggle, textEvent = 'input', feedbackRoot = null } = {}) {
    if (!box) return;
    const on = (sel, evt, fn) => box.querySelectorAll(sel).forEach((el) => el.addEventListener(evt, () => fn(el)));
    const syncFb = () => this.refreshActiveFormulaFeedback?.(feedbackRoot || this.els?.customItemForm, stats);
    const commitText = () => {
      onSummary?.();
      syncFb();
      if (textEvent === 'change') onCommit?.();
    };
    const commitImmediate = () => {
      if (typeof onCommit === 'function') {
        onCommit();
        return;
      }
      onRerender?.();
    };

    on('[data-b-label]', textEvent, (el) => { const blk = blocks[Number(el.dataset.bLabel)]; if (blk) { blk.label = el.value; commitText(); } });
    on('[data-b-formula]', textEvent, (el) => { const blk = blocks[Number(el.dataset.bFormula)]; if (blk) { blk.formula = el.value; commitText(); } });
    on('[data-b-msg]', textEvent, (el) => { const blk = blocks[Number(el.dataset.bMsg)]; if (blk) { blk.message = el.value; if (textEvent === 'change') onCommit?.(); } });
    box.querySelectorAll('[data-b-stags-box]').forEach((el) => {
      const blk = blocks[Number(el.dataset.bStagsBox)];
      if (!blk) return;
      this.bindTagPillsEditor(el, {
        getTags: () => blk.tags,
        setTags: (csv) => { blk.tags = normalizeTagList(csv); },
        onChange: commitImmediate
      });
    });
    on('[data-b-rollkind]', 'click', (btn) => {
      const [iRaw, kind] = btn.dataset.bRollkind.split(':');
      const blk = blocks[Number(iRaw)];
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
      commitImmediate();
    });
    on('[data-b-opp-stat]', 'change', (el) => { const blk = blocks[Number(el.dataset.bOppStat)]; if (blk) { blk.opposedStatKey = el.value; onCommit?.(); } });
    on('[data-b-opp-formula]', textEvent, (el) => { const blk = blocks[Number(el.dataset.bOppFormula)]; if (blk) { blk.opposedFormula = el.value; commitText(); } });
    this.bindFormulaHelperEvents(box, { onCommit, onRefresh: onRerender });
    on('[data-b-rmode]', 'change', (el) => { const blk = blocks[Number(el.dataset.bRmode)]; if (blk) { blk.resultMode = el.value; commitImmediate(); } });
    on('[data-b-rtarget]', textEvent, (el) => { const blk = blocks[Number(el.dataset.bRtarget)]; if (blk) { blk.targetFormula = el.value; if (textEvent === 'change') onCommit?.(); } });
    on('[data-b-rtable]', textEvent, (el) => { const blk = blocks[Number(el.dataset.bRtable)]; if (blk) { blk.resultTable = el.value; if (textEvent === 'change') onCommit?.(); } });
    on('[data-b-feeds]', 'change', (el) => { const blk = blocks[Number(el.dataset.bFeeds)]; if (blk) { blk.allowHpAction = Boolean(el.checked); blk.isDamage = Boolean(el.checked); onCommit?.(); } });
    on('[data-b-thr]', 'change', (el) => { const blk = blocks[Number(el.dataset.bThr)]; if (blk) { blk.successThreshold = Math.max(1, Math.min(100, Math.round(Number(el.value) || 6))); onCommit?.(); } });
    on('[data-b-crit]', 'change', (el) => { const blk = blocks[Number(el.dataset.bCrit)]; if (blk) { blk.critThreshold = Math.max(0, Math.min(100, Math.round(Number(el.value) || 0))); onCommit?.(); } });
    on('[data-b-fumble]', 'change', (el) => { const blk = blocks[Number(el.dataset.bFumble)]; if (blk) { blk.fumbleThreshold = Math.max(0, Math.min(100, Math.round(Number(el.value) || 0))); onCommit?.(); } });
    on('[data-b-stat]', 'change', (el) => {
      const idx = Number(el.dataset.bStat);
      const blk = blocks[idx];
      if (!blk) return;
      blk.statKey = el.value;
      const st = stats.find((x) => x.key === el.value);
      if (st) blk.label = `Salvación de ${st.label}`;
      if (!el.value) this.activeAdvBlockIdx = idx;
      commitImmediate();
    });
    on('[data-b-dc]', textEvent, (el) => { const blk = blocks[Number(el.dataset.bDc)]; if (!blk) return; const raw = String(el.value || '').trim(); if (/^\d+$/.test(raw)) { blk.dc = Math.max(0, Math.min(99, Number(raw))); blk.dcFormula = ''; } else { blk.dcFormula = raw; blk.dc = 0; } commitText(); });
    on('[data-b-shape]', 'change', (el) => { const blk = blocks[Number(el.dataset.bShape)]; if (!blk) return; blk.shape = el.value; blk.label = el.value === 'self' ? 'A sí mismo' : el.value === 'targets' ? 'Objetivos' : 'Área'; if (el.value === 'targets') blk.maxTargets = Math.max(1, Math.round(Number(blk.maxTargets ?? blk.radiusCells) || 1)); commitImmediate(); });
    on('[data-b-radius]', textEvent, (el) => {
      const blk = blocks[Number(el.dataset.bRadius)];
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
      commitText();
    });
    on('[data-b-mcat]', 'click', (btn) => {
      const [iRaw, cat] = btn.dataset.bMcat.split(':');
      const blk = blocks[Number(iRaw)];
      if (!blk) return;
      if (cat === 'resource') blk.effectMode = blk.effectMode === 'heal' ? 'heal' : 'damage';
      else if (cat === 'condition') blk.effectMode = 'condition';
      else if (cat === 'bonus') { blk.effectMode = 'bonus'; blk.bonusOp = blk.bonusOp === '-' ? '-' : '+'; }
      commitImmediate();
    });
    on('[data-b-msign]', 'click', (btn) => {
      const [iRaw, signMode] = btn.dataset.bMsign.split(':');
      const blk = blocks[Number(iRaw)];
      if (!blk) return;
      blk.effectMode = signMode === 'heal' ? 'heal' : 'damage';
      commitImmediate();
    });
    on('[data-b-bop]', 'click', (btn) => {
      const [iRaw, op] = btn.dataset.bBop.split(':');
      const blk = blocks[Number(iRaw)];
      if (!blk) return;
      blk.bonusOp = op === '-' ? '-' : '+';
      commitImmediate();
    });
    on('[data-b-scope]', 'click', (btn) => { const [iRaw, scope] = btn.dataset.bScope.split(':'); const blk = blocks[Number(iRaw)]; if (blk) { blk.targetScope = scope === 'self' ? 'self' : 'targets'; commitImmediate(); } });
    on('[data-b-res]', 'change', (el) => { const blk = blocks[Number(el.dataset.bRes)]; if (blk) { blk.resourceKey = el.value || 'hp'; onCommit?.(); } });
    on('[data-b-amt]', textEvent, (el) => {
      const blk = blocks[Number(el.dataset.bAmt)];
      if (!blk) return;
      const raw = String(el.value || '').trim();
      if (!raw) { blk.amount = 0; blk.amountFormula = ''; }
      else if (/^\d+$/.test(raw)) { blk.amount = Math.max(0, Math.min(999, Math.round(Number(raw) || 0))); blk.amountFormula = ''; }
      else { blk.amountFormula = raw; blk.amount = 0; }
      commitText();
    });
    on('[data-b-cond]', 'change', (el) => { const blk = blocks[Number(el.dataset.bCond)]; if (blk) { blk.conditionKey = el.value; onCommit?.(); } });
    on('[data-b-caction]', 'click', (btn) => { const [iRaw, act] = btn.dataset.bCaction.split(':'); const blk = blocks[Number(iRaw)]; if (blk) { blk.conditionAction = act === 'remove' ? 'remove' : 'apply'; commitImmediate(); } });
    on('[data-b-crounds]', 'change', (el) => { const blk = blocks[Number(el.dataset.bCrounds)]; if (blk) { blk.conditionRounds = Math.max(0, Math.min(999, Math.round(Number(el.value) || 0))); onCommit?.(); } });
    on('[data-b-cstacks]', 'change', (el) => { const blk = blocks[Number(el.dataset.bCstacks)]; if (blk) { blk.conditionStacks = Math.max(0, Math.min(999, Math.round(Number(el.value) || 0))); onCommit?.(); } });
    on('[data-b-adv]', 'click', (el) => {
      const i = Number(el.dataset.bAdv);
      this.activeAdvBlockIdx = this.activeAdvBlockIdx === i ? null : i;
      if (typeof onAdvToggle === 'function') onAdvToggle();
      else onRerender?.();
    });
    on('[data-b-tmode]', 'click', (btn) => {
      const [iRaw, mode] = btn.dataset.bTmode.split(':');
      const blk = blocks[Number(iRaw)];
      if (!blk) return;
      this.activeFormulaHelperKey = null;
      if (mode === 'targets') { blk.shape = 'targets'; blk.label = 'Objetivos'; blk.maxTargets = Math.max(1, Math.round(Number(blk.maxTargets ?? blk.radiusCells) || 1)); }
      else if (mode === 'self') { blk.shape = 'self'; blk.label = 'A sí mismo'; }
      else { blk.shape = ['circle', 'cube', 'cone', 'line'].includes(blk.shape) ? blk.shape : 'circle'; blk.label = 'Área'; blk.radiusCells = Number(blk.radiusCells) || 2; }
      commitImmediate();
    });
    on('[data-b-up]', 'click', (el) => {
      const i = Number(el.dataset.bUp);
      let p = i - 1;
      while (p >= 0 && blocks[p]?.effectMode === 'passive') p -= 1;
      if (p >= 0) {
        this.activeFormulaHelperKey = null;
        this.activeAdvBlockIdx = null;
        [blocks[p], blocks[i]] = [blocks[i], blocks[p]];
        commitImmediate();
      }
    });
    on('[data-b-down]', 'click', (el) => {
      const i = Number(el.dataset.bDown);
      let n = i + 1;
      while (n < blocks.length && blocks[n]?.effectMode === 'passive') n += 1;
      if (n < blocks.length) {
        this.activeFormulaHelperKey = null;
        this.activeAdvBlockIdx = null;
        [blocks[i], blocks[n]] = [blocks[n], blocks[i]];
        commitImmediate();
      }
    });
    on('[data-b-del]', 'click', (el) => {
      this.activeFormulaHelperKey = null;
      this.activeAdvBlockIdx = null;
      blocks.splice(Number(el.dataset.bDel), 1);
      commitImmediate();
    });
  },

  /** Render the inline linear sequence editor inside Block Inspector's advanced options. */
  renderBlockSequenceEditor(state, blk) {
    const esc = (s) => this.escapeHtml(s ?? '');
    const steps = Array.isArray(blk?.steps) ? blk.steps : [];
    this._activeFormulaBlocks = steps;
    const stats = Selector.getSheetStatsDef(state);
    const sysBlocks = Selector.getSystemSheetBlocks(state, Service.getActiveEditSheetTypeId());
    const extraResources = sysBlocks.filter((b) => b.kind === 'resource' && b.key !== 'hp');
    const resourceOptions = [
      { key: 'hp', label: 'Salud (HP)' },
      ...extraResources.map((r) => ({ key: r.key, label: r.label }))
    ];
    const statusDefs = Selector.getSystemStatuses(state);
    const caps = Selector.getSystemCapabilities(state);
    const flowSummary = buildSequenceFlowSummary(steps, { stats, resources: extraResources, statuses: statusDefs });
    const summary = Array.isArray(flowSummary?.steps) ? flowSummary.steps.join(' → ') : '';
    const activeIndices = steps.map((_, idx) => idx);
    const cardsHtml = steps.length > 0
      ? this.renderSequenceStepCardsHtml(steps, activeIndices, { stats, resourceOptions, statusDefs, caps })
      : '<p class="text-[10.5px] opacity-60 italic px-1">Sin pasos aún. Añade Objetivos, Tirada o Modificar.</p>';

    const showTagsField = Boolean(caps.tagsAndAlerts || (Array.isArray(blk.tags) && blk.tags.length > 0));
    return `
      <div data-blk-seq-editor class="portal-subpanel rounded-xl p-2.5 flex flex-col gap-2">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[10.5px] font-semibold">Secuencia del bloque</span>
          ${summary ? `<span class="text-[9.5px] opacity-65 truncate">${esc(summary)}</span>` : ''}
        </div>
        <div class="grid grid-cols-1 ${showTagsField ? 'sm:grid-cols-2' : ''} gap-1.5">
          <label class="flex flex-col gap-0.5">
            <span class="text-[9.5px] opacity-65">Nombre de secuencia</span>
            <input type="text" data-blk-edit="sequenceName" value="${esc(blk.sequenceName || '')}" placeholder="${esc(blk.label || 'Ataque')}" class="portal-input px-2 py-1 text-[10.5px]" />
          </label>
          ${
            showTagsField
              ? `<label class="flex flex-col gap-0.5">
                  <span class="text-[9.5px] opacity-65">Etiquetas (coma)</span>
                  <input type="text" data-blk-edit="tagsText" value="${esc((blk.tags || []).join(', '))}" placeholder="melee, escalation" class="portal-input px-2 py-1 text-[10.5px]" />
                </label>`
              : ''
          }
        </div>
        <div class="flex flex-col gap-1.5">${cardsHtml}</div>
        <div class="flex flex-wrap items-center gap-1 pt-0.5">
          <button type="button" data-blk-seq-add="targets" class="portal-btn portal-subpanel px-2 py-1 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1">${CREATOR_ICONS.targets}<span>+ Objetivos/Área</span></button>
          <button type="button" data-blk-seq-add="roll" class="portal-btn portal-subpanel px-2 py-1 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1">${CREATOR_ICONS.roll}<span>+ Tirada</span></button>
          <button type="button" data-blk-seq-add="modify" class="portal-btn portal-subpanel px-2 py-1 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1">${CREATOR_ICONS.modify}<span>+ Modificar</span></button>
        </div>
      </div>
    `;
  },

  /** Bind event listeners for the inline block sequence editor. */
  bindBlockSequenceEditorEvents(insp, blkId) {
    const seqRoot = insp?.querySelector('[data-blk-seq-editor]');
    if (!seqRoot) return;
    const curBlk = Selector.getSystemSheetBlocks(Service.state, Service.getActiveEditSheetTypeId()).find((b) => b.id === blkId);
    const steps = Array.isArray(curBlk?.steps) ? curBlk.steps.map((s) => ({ ...s })) : [];
    this._activeFormulaBlocks = steps;
    const stats = Selector.getSheetStatsDef(Service.state);
    const commitSteps = () => Service.updateSystemBlock(blkId, { steps });
    const rerenderModal = () => this.renderSystemModal?.(Service.state);

    seqRoot.querySelectorAll('[data-blk-seq-add]').forEach((btn) => {
      btn.addEventListener('click', () => {
        steps.push(createSequenceStepBlock(btn.dataset.blkSeqAdd, steps, Service.state, curBlk));
        commitSteps();
      });
    });

    this.bindSequenceStepCardInputs(seqRoot, steps, {
      stats,
      textEvent: 'change',
      onCommit: commitSteps,
      onRerender: rerenderModal,
      onAdvToggle: rerenderModal,
      feedbackRoot: insp
    });
  }
};
