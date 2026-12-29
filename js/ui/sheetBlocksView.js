/* ==========================================================================
   SHEET BLOCKS VIEW: RENDERIZADO POLIMÓRFICO DE 3 BLOQUES (NÚMERO, RECURSO, TEXTO)
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { buildZoneRows } from '../utils/sheetLayoutModel.js?v=20261227a1';
import { formatPassiveBreakdownTooltip } from '../utils/sheetSchemaSelector.js?v=20261227a1';
import { renderUiLineIcon } from '../utils/uiIcons.js?v=20261227a1';

function renderClockSvg(cur, max, color) {
  const segs = Math.max(2, Math.min(12, Math.trunc(Number(max) || 4)));
  const filled = Math.max(0, Math.min(segs, Math.trunc(Number(cur) || 0)));
  const r = 13;
  const cx = 16;
  const cy = 16;
  const wedges = [];
  for (let i = 0; i < segs; i += 1) {
    const a0 = (-Math.PI / 2) + (i * 2 * Math.PI) / segs;
    const a1 = (-Math.PI / 2) + ((i + 1) * 2 * Math.PI) / segs;
    const x0 = (cx + r * Math.cos(a0)).toFixed(2);
    const y0 = (cy + r * Math.sin(a0)).toFixed(2);
    const x1 = (cx + r * Math.cos(a1)).toFixed(2);
    const y1 = (cy + r * Math.sin(a1)).toFixed(2);
    const largeArc = (a1 - a0) > Math.PI ? 1 : 0;
    const d = `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 ${largeArc} 1 ${x1} ${y1} Z`;
    const fill = i < filled ? color : 'transparent';
    wedges.push(`<path d="${d}" fill="${fill}" stroke="currentColor" stroke-opacity="0.35" stroke-width="1"/>`);
  }
  return `<svg viewBox="0 0 32 32" width="28" height="28" class="w-7 h-7 shrink-0">${wedges.join('')}<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-opacity="0.6" stroke-width="1.3"/></svg>`;
}

export const SheetBlocksViewMethods = {
  renderSheetBlocksInto(containerEl, rawBlocks, tok, sysCfg, { sumTotal = false, editMode = false, zoneId = '', sheetRows = null } = {}) {
    if (!containerEl || !tok) return;
    if (!this.collapsedSheetContainers) this.collapsedSheetContainers = new Set();
    if (!this.collapsedSheetRows) this.collapsedSheetRows = new Set();
    if (!this.sheetContainerFilters) this.sheetContainerFilters = new Map();
    if (!this.sheetContainerActiveOnly) this.sheetContainerActiveOnly = new Set();
    if (!this.sheetContainerGrouped) this.sheetContainerGrouped = new Set();
    const esc = (s) => this.escapeHtml(s);
    const blocks = (Array.isArray(rawBlocks) ? rawBlocks : [])
      .map((b) => Selector.normalizeSheetBlock(b))
      .filter(Boolean);
    const texts = tok.texts || {};

    const resolvedZoneId = zoneId || blocks[0]?.tabId || 'attrs';
    const rawRows = Array.isArray(sheetRows)
      ? sheetRows
      : (Array.isArray(sysCfg?.sheetRows) ? sysCfg.sheetRows : []);
    const zoneRows = rawRows.filter((r) => r && (r.tabId || 'attrs') === resolvedZoneId);

    if (!blocks.length && (!editMode || zoneRows.length === 0)) {
      containerEl.innerHTML = '<div class="text-[10px] opacity-55 text-center py-2">Sin bloques en esta zona (agrega uno abajo).</div>';
      return;
    }

    const evalState = Array.isArray(sysCfg?.sheetBlocks)
      ? { ...(Service?.state || {}), systemConfig: { ...(Service?.state?.systemConfig || {}), ...sysCfg, sheetBlocks: sysCfg.sheetBlocks } }
      : Service?.state?.systemConfig?.sheetBlocks
        ? Service.state
        : { systemConfig: { ...(sysCfg || {}), sheetBlocks: blocks } };

    const ensureTokRes = (blk) => {
      if (!Array.isArray(tok.resources)) tok.resources = [];
      let found = tok.resources.find((r) => r.id === blk.id || Selector.normalizeStatKey(r.name) === blk.key);
      if (!found) {
        const effMax = Selector.resolveResourceMax(evalState, tok, blk);
        found = {
          id: blk.id,
          name: blk.label,
          cur: blk.startEmpty ? 0 : (effMax > 0 ? effMax : 0),
          max: effMax,
          color: blk.color || '#8b5cf6',
          kind: blk.resStyle === 'pips' || blk.resStyle === 'bar' ? blk.resStyle : effMax > 0 && effMax <= 6 ? 'pips' : 'bar'
        };
        tok.resources.push(found);
      }
      return found;
    };

    const renderTextHeaderBtn = (blk, cls, extraTitle = '') => {
      const ca = blk.clickAction || 'none';
      if (ca === 'roll') {
        return `<button type="button" data-blk-roll-btn="${esc(blk.id)}" class="${cls} inline-flex items-center gap-1 hover:opacity-80" title="Tirar ${esc(blk.label)} (${esc(blk.formula || '1d20')})">${renderUiLineIcon('dice', 'w-3 h-3 shrink-0 opacity-75')}<span>${esc(blk.label)}</span></button>`;
      }
      if (ca === 'sequence') {
        return `<button type="button" data-blk-seq-btn="${esc(blk.id)}" class="${cls} inline-flex items-center gap-1 hover:opacity-80" title="Lanzar ${esc(blk.sequenceName || blk.label)}">${renderUiLineIcon('dice', 'w-3 h-3 shrink-0 opacity-75')}<span>${esc(blk.label)}</span></button>`;
      }
      if (ca === 'announce') {
        return `<button type="button" data-blk-announce="${esc(blk.id)}" class="${cls} hover:opacity-80" title="${esc(extraTitle || 'Anunciar en mesa')}">${esc(blk.label)}</button>`;
      }
      return `<span class="${cls}">${esc(blk.label)}</span>`;
    };

    const renderBlockCard = (blk, subSpan, inColumn = false) => {
      const isCompact = Boolean(blk.compact);
      const spanStyle = inColumn ? '' : `grid-column: span ${subSpan} / span ${subSpan};`;

      if (blk.kind === 'number') {
        const isCalc = blk.valueMode === 'calc';
        const isScore = blk.valueMode === 'score';
        const isDie = blk.valueMode === 'die';
        const isHidden = Boolean(blk.hideValue);
        const val = Selector.resolveTokenBlockValue(evalState, tok, blk);
        const rawScore = isScore ? Selector.resolveTokenBlockRawScore(tok, blk) : val;
        const scoreModTxt = `${(blk.showSign !== false && val >= 0) ? '+' : ''}${val}${blk.suffix || ''}`;
        const canRoll = blk.rollMode !== 'none';
        const rollHint = blk.rollMode === 'sequence'
          ? (blk.sequenceName || blk.label || 'Secuencia')
          : blk.rollMode === 'custom'
            ? blk.formula
            : isDie
              ? `1d${val}`
              : (sysCfg.rollFormula || '1d20+@stat');
        const showFormulaHint = canRoll && subSpan >= 8;
        const checkRank = Selector.getTokenBlockCheckRank(tok, blk);
        const checkBonus = Selector.resolveTokenBlockCheckBonus(Service.state, tok, blk);
        const checkLabel = checkRank === 2 ? 'Pericia ×2' : checkRank === 1 ? 'Competencia' : 'Sin marca';
        const checkDotSvg = checkRank === 2
          ? '<circle cx="8" cy="8" r="6.2"/><circle cx="8" cy="8" r="3.8"/><circle cx="8" cy="8" r="1.8" fill="currentColor" stroke="none"/>'
          : `<circle cx="8" cy="8" r="5"/>${checkRank === 1 ? '<circle cx="8" cy="8" r="2.4" fill="currentColor" stroke="none"/>' : ''}`;
        const checkDotHtml = blk.hasCheck
          ? `<button type="button" data-blk-toggle-check="${esc(blk.key)}" class="w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-colors ${checkRank > 0 ? 'bg-violet-500/30 text-violet-300' : 'opacity-45 hover:opacity-90'}" title="${checkLabel} (${checkBonus >= 0 ? `+${checkBonus}` : checkBonus})"><svg class="w-2.5 h-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">${checkDotSvg}</svg></button>`
          : '';
        const checkBadgeHtml = checkRank > 0 && checkBonus !== 0
          ? `<span class="text-[9.5px] font-mono-tech text-violet-300 font-semibold shrink-0">${checkBonus >= 0 ? `+${checkBonus}` : checkBonus}</span>`
          : '';
        const passiveBreakdown = Selector.getTokenPassiveBonusBreakdown(evalState, tok, blk.key);
        const passiveTip = formatPassiveBreakdownTooltip(passiveBreakdown);
        const passiveBadgeHtml = passiveTip
          ? `<span class="text-[8.5px] font-mono-tech text-emerald-300/85 font-semibold shrink-0" title="Bonos pasivos: ${esc(passiveTip)}">${passiveBreakdown.total >= 0 ? `+${passiveBreakdown.total}` : passiveBreakdown.total}</span>`
          : '';

        if (isHidden) {
          const innerLbl = canRoll
            ? `<button type="button" data-blk-roll-num="${esc(blk.id)}" class="flex-1 min-w-0 flex items-center justify-center gap-1.5 hover:opacity-80 text-[11px] font-semibold" title="Tirar ${esc(blk.label)} (${esc(rollHint)})"><span class="inline-flex items-center gap-1 min-w-0 truncate">${renderUiLineIcon('dice', 'w-3 h-3 shrink-0 opacity-75')}<span class="truncate">${esc(blk.label)}</span></span>${showFormulaHint ? `<span class="text-[9.5px] font-mono-tech opacity-50 shrink-0">${esc(rollHint)}</span>` : ''}</button>`
            : `<span class="flex-1 min-w-0 text-[11px] font-semibold opacity-80 truncate text-center">${esc(blk.label)}</span>`;
          return `
            <div data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" style="${spanStyle}" class="portal-subpanel rounded-xl px-2.5 ${isCompact ? 'py-0.5' : 'py-1.5'} flex items-center justify-between gap-1.5 min-w-0">
              ${checkDotHtml}
              ${innerLbl}
              ${checkBadgeHtml}
            </div>
          `;
        }

        const fxBadge = isCalc ? '<span class="text-[8.5px] font-mono-tech opacity-55 shrink-0" title="Autocalculado">fx</span>' : '';
        const lblInner = `<span class="text-[9.5px] font-semibold opacity-75 tracking-wide truncate block">${esc(blk.label)}${isCalc ? ' <span class="opacity-55 font-mono-tech text-[8px]">fx</span>' : ''}</span>`;
        const lblHtml = canRoll
          ? `<button type="button" data-blk-roll-num="${esc(blk.id)}" class="w-full text-center hover:opacity-80" title="Tirar ${esc(blk.label)} (${esc(rollHint)})">${lblInner}</button>`
          : `<span class="w-full text-center">${lblInner}</span>`;

        let numDisplay = '';
        if (isDie) {
          numDisplay = `
            <div class="portal-input relative w-full max-w-[64px] h-6 flex items-center justify-center cursor-pointer focus-within:border-[var(--accent-primary)]">
              <span class="text-xs font-mono-tech font-bold pointer-events-none select-none">d${val}</span>
              <select data-blk-die="${esc(blk.key)}" aria-label="${esc(blk.label)}" class="absolute inset-0 w-full h-full opacity-0 cursor-pointer">
                ${[4, 6, 8, 10, 12, 20].map((d) => `<option value="${d}" ${val === d ? 'selected' : ''}>d${d}</option>`).join('')}
              </select>
            </div>`;
        } else if (isScore) {
          const scoreModEl = canRoll
            ? `<button type="button" data-blk-roll-num="${esc(blk.id)}" class="min-w-[2.25rem] shrink-0 px-2 py-0.5 text-center text-sm font-bold tabular-nums rounded-md hover:opacity-85" style="background: var(--accent-soft); color: var(--accent-primary);" title="Tirar ${esc(blk.label)} (${esc(rollHint)})">${esc(scoreModTxt)}</button>`
            : `<span data-blk-calc="${esc(blk.key)}" class="min-w-[2.25rem] shrink-0 px-2 py-0.5 text-center text-sm font-bold tabular-nums rounded-md select-none" style="background: var(--accent-soft); color: var(--accent-primary);" title="Bono calculado: ${esc(blk.calcFormula || 'floor((@valor-10)/2)')}">${esc(scoreModTxt)}</span>`;
          numDisplay = `
            <div class="inline-flex items-center justify-center gap-1.5 w-full">
              <input type="number" data-blk-num="${esc(blk.key)}" value="${rawScore}" min="-99" max="999" class="portal-num-input w-10 text-center text-xs font-semibold tabular-nums bg-black/15 rounded-md py-0.5 outline-none" title="Valor base" />
              ${scoreModEl}
            </div>`;
        } else if (isCalc) {
          const calcTxt = `${blk.showSign && val >= 0 ? '+' : ''}${val}${blk.suffix || ''}`;
          numDisplay = `<span data-blk-calc="${esc(blk.key)}" class="w-full max-w-[64px] text-center text-sm font-bold tabular-nums bg-black/15 rounded-md py-0.5 select-none opacity-90" title="Calculado: ${esc(blk.calcFormula || '0')}">${esc(calcTxt)}</span>`;
        } else {
          const signPrefix = blk.showSign && val >= 0 ? '<span class="text-xs font-bold opacity-70">+</span>' : '';
          const suffixTxt = blk.suffix ? `<span class="text-[10px] opacity-65 shrink-0">${esc(blk.suffix)}</span>` : '';
          numDisplay = `
            <div class="inline-flex items-center justify-center gap-0.5 w-full">
              ${signPrefix}
              <input type="number" data-blk-num="${esc(blk.key)}" value="${val}" min="-99" max="999" class="portal-num-input w-full max-w-[56px] text-center text-sm font-bold tabular-nums bg-black/15 rounded-md py-0.5 outline-none" />
              ${suffixTxt}
            </div>`;
        }

        if (isCompact) {
          const compactInp = isDie
            ? `<div class="portal-input relative w-11 shrink-0 h-6 flex items-center justify-center cursor-pointer focus-within:border-[var(--accent-primary)]">
                <span class="text-[11px] font-mono-tech font-bold pointer-events-none select-none">d${val}</span>
                <select data-blk-die="${esc(blk.key)}" aria-label="${esc(blk.label)}" class="absolute inset-0 w-full h-full opacity-0 cursor-pointer">
                  ${[4, 6, 8, 10, 12, 20].map((d) => `<option value="${d}" ${val === d ? 'selected' : ''}>d${d}</option>`).join('')}
                </select>
              </div>`
            : isScore
              ? `<div class="inline-flex items-center gap-1 shrink-0">
                  <input type="number" data-blk-num="${esc(blk.key)}" value="${rawScore}" min="-99" max="999" class="portal-num-input portal-score-base w-8 text-center text-[10.5px] font-semibold tabular-nums bg-black/15 rounded py-0.5 outline-none" title="Valor base" />
                  ${
                    canRoll
                      ? `<button type="button" data-blk-roll-num="${esc(blk.id)}" class="min-w-[1.9rem] shrink-0 px-1 text-center text-xs font-bold tabular-nums rounded py-0.5 hover:opacity-85" style="background: var(--accent-soft); color: var(--accent-primary);" title="Tirar ${esc(blk.label)} (${esc(rollHint)})">${esc(scoreModTxt)}</button>`
                      : `<span data-blk-calc="${esc(blk.key)}" class="min-w-[1.9rem] shrink-0 px-1 text-center text-xs font-bold tabular-nums rounded py-0.5 select-none" style="background: var(--accent-soft); color: var(--accent-primary);" title="Bono calculado: ${esc(blk.calcFormula || 'floor((@valor-10)/2)')}">${esc(scoreModTxt)}</span>`
                  }
                </div>`
              : isCalc
                ? `<span data-blk-calc="${esc(blk.key)}" class="min-w-[1.85rem] shrink-0 px-1 text-center text-xs font-bold tabular-nums bg-black/15 rounded py-0.5 select-none opacity-90" title="Calculado: ${esc(blk.calcFormula || '0')}">${esc(`${blk.showSign && val >= 0 ? '+' : ''}${val}${blk.suffix || ''}`)}</span>`
                : `<div class="inline-flex items-center gap-0.5 shrink-0">
                    ${blk.showSign && val >= 0 ? '<span class="text-[10px] font-bold opacity-70">+</span>' : ''}
                    <input type="number" data-blk-num="${esc(blk.key)}" value="${val}" min="-99" max="999" class="portal-num-input ${subSpan <= 3 ? 'w-7' : 'w-9'} text-center text-xs font-bold tabular-nums bg-black/15 rounded py-0.5 outline-none" />
                    ${blk.suffix ? `<span class="text-[9px] opacity-65 shrink-0">${esc(blk.suffix)}</span>` : ''}
                  </div>`;
          const compactLbl = canRoll
            ? (isDie || blk.rollMode === 'sequence'
              ? `<button type="button" data-blk-roll-num="${esc(blk.id)}" class="flex-1 min-w-0 inline-flex items-center gap-1 text-left text-[10px] font-semibold opacity-85 truncate hover:opacity-100" title="Tirar ${esc(blk.label)} (${esc(rollHint)})">${renderUiLineIcon('dice', 'w-3 h-3 shrink-0 opacity-75')}<span class="truncate">${esc(blk.label)}</span></button>`
              : `<button type="button" data-blk-roll-num="${esc(blk.id)}" class="flex-1 min-w-0 text-left text-[10px] font-semibold opacity-80 truncate hover:opacity-100" title="Tirar ${esc(blk.label)} (${esc(rollHint)})">${esc(blk.label)}</button>`)
            : `<span class="flex-1 min-w-0 text-left text-[10px] font-semibold opacity-80 truncate" title="${esc(blk.label)}">${esc(blk.label)}</span>`;
          return `
            <div data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" style="${spanStyle}" class="portal-subpanel rounded-lg px-2 py-0.5 flex items-center justify-between gap-1 min-w-0">
              ${checkDotHtml}
              ${compactLbl}
              ${passiveBadgeHtml}
              ${checkBadgeHtml}
              ${compactInp}
            </div>
          `;
        }

        return `
          <div data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" style="${spanStyle}" class="portal-subpanel rounded-xl p-1.5 flex flex-col items-center justify-center gap-1 min-w-0">
            <div class="flex items-center justify-center gap-1 w-full min-w-0">
              ${checkDotHtml}
              ${lblHtml}
              ${passiveBadgeHtml}
            </div>
            <div class="flex items-center justify-center gap-1 w-full">
              ${numDisplay}
              ${checkBadgeHtml}
            </div>
          </div>
        `;
      }

      if (blk.kind === 'resource') {
        const isHp = blk.key === 'hp';
        const resObj = isHp ? null : ensureTokRes(blk);
        const cur = isHp ? Math.max(0, Number(tok.hp) || 0) : Math.max(0, Number(resObj.cur) || 0);
        const max = Selector.resolveResourceMax(evalState, tok, blk, resObj);
        const color = blk.color || (isHp ? '#10b981' : '#8b5cf6');
        const style = blk.resStyle || 'auto';
        const maxPips = subSpan >= 8 ? 16 : 8;
        const pipShape = ['circle', 'square', 'diamond'].includes(blk.pipShape) ? blk.pipShape : 'circle';
        const pipStates = [1, 2, 3].includes(Number(blk.pipStates)) ? Number(blk.pipStates) : 1;
        const isClock = max > 0 && style === 'clock';
        const usePips = max > 0 && style !== 'counter' && !isClock && max <= maxPips && (style === 'pips' || (style === 'auto' && !isHp && max <= 6));
        const isCounter = max === 0 || style === 'counter';
        const pipsSource = isHp ? tok.hpPips : resObj?.pips;
        const displayCur = usePips && pipStates > 1 && Array.isArray(pipsSource)
          ? pipsSource.slice(0, max).filter((v) => v > 0).length
          : cur;
        const singleLineRes = isCompact;
        const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((cur / max) * 100))) : 0;

        let bodyHtml = '';
        if (isCounter) {
          bodyHtml = `
            <div class="flex items-center justify-center gap-1.5">
              <button type="button" data-blk-res-delta="${esc(blk.id)}:-1" class="portal-btn portal-panel w-5 h-5 p-0 rounded-full flex items-center justify-center shrink-0" aria-label="Restar"><svg class="w-2.5 h-2.5" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3.5 8h9" /></svg></button>
              <input type="number" data-blk-res-cur="${esc(blk.id)}" value="${cur}" min="0" max="${max > 0 ? max : 999}" class="portal-num-input w-10 text-center text-xs font-bold tabular-nums bg-black/15 rounded-md py-0.5 outline-none" />
              <button type="button" data-blk-res-delta="${esc(blk.id)}:1" class="portal-btn portal-panel w-5 h-5 p-0 rounded-full flex items-center justify-center shrink-0" aria-label="Sumar"><svg class="w-2.5 h-2.5" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" /></svg></button>
            </div>
          `;
        } else if (usePips) {
          const shapeCls = pipShape === 'square'
            ? 'w-3.5 h-3.5 rounded-[3px]'
            : pipShape === 'diamond'
              ? 'w-3 h-3 rounded-[2px] rotate-45 mx-0.5'
              : 'w-3.5 h-3.5 rounded-full';
          const innerUnrotate = pipShape === 'diamond' ? '-rotate-45' : '';
          const dots = Array.from({ length: max }, (_, idx) => {
            const cellVal = pipStates > 1
              ? (Array.isArray(pipsSource) ? (Number(pipsSource[idx]) || 0) : (idx < cur ? pipStates : 0))
              : (idx < cur ? 1 : 0);
            let fillStyle = 'background: transparent;';
            let innerHtml = '';
            let titleText = `${idx + 1}/${max}`;

            if (pipStates === 1) {
              fillStyle = `background: ${cellVal > 0 ? color : 'transparent'};`;
            } else if (pipStates === 2) {
              const stateNames = ['Vacío', 'Medio (½)', 'Lleno'];
              titleText = `#${idx + 1} · ${stateNames[Math.min(2, cellVal)]}`;
              fillStyle = cellVal >= 2
                ? `background: ${color};`
                : cellVal === 1
                  ? `background: linear-gradient(135deg, ${color} 50%, transparent 50%);`
                  : 'background: transparent;';
            } else {
              const stateNames = ['Vacío', 'Marca /', 'Marca ✕', 'Lleno'];
              titleText = `#${idx + 1} · ${stateNames[Math.min(3, cellVal)]}`;
              if (cellVal >= 3) {
                fillStyle = `background: ${color};`;
              } else if (cellVal === 2) {
                fillStyle = 'background: transparent;';
                innerHtml = `<svg viewBox="0 0 12 12" class="w-full h-full ${innerUnrotate}"><path d="M2.5 9.5 L9.5 2.5 M2.5 2.5 L9.5 9.5" stroke="${color}" stroke-width="2" stroke-linecap="round"/></svg>`;
              } else if (cellVal === 1) {
                fillStyle = 'background: transparent;';
                innerHtml = `<svg viewBox="0 0 12 12" class="w-full h-full ${innerUnrotate}"><path d="M2.5 9.5 L9.5 2.5" stroke="${color}" stroke-width="2" stroke-linecap="round"/></svg>`;
              }
            }

            return `<button type="button" data-blk-res-pip="${esc(blk.id)}:${idx}:${pipStates}" class="${shapeCls} border inline-flex items-center justify-center transition-transform hover:scale-110 overflow-hidden" style="border-color:${color}; ${fillStyle}" title="${titleText}">${innerHtml}</button>`;
          }).join('');
          bodyHtml = `<div class="flex flex-wrap items-center ${pipShape === 'diamond' ? 'gap-1.5' : 'gap-1'} pt-0.5">${dots}</div>`;
        } else if (isClock) {
          bodyHtml = `
            <div class="flex items-center justify-center gap-1.5">
              <button type="button" data-blk-res-delta="${esc(blk.id)}:-1" class="portal-btn portal-panel w-5 h-5 p-0 rounded-full flex items-center justify-center shrink-0" aria-label="Restar"><svg class="w-2.5 h-2.5" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3.5 8h9" /></svg></button>
              <button type="button" data-blk-res-clock="${esc(blk.id)}" data-blk-res-delta="${esc(blk.id)}:1" class="inline-flex items-center justify-center rounded-full hover:scale-105 transition-transform" title="Avanzar reloj (${cur}/${max})">${renderClockSvg(cur, max, color)}</button>
              <button type="button" data-blk-res-delta="${esc(blk.id)}:1" class="portal-btn portal-panel w-5 h-5 p-0 rounded-full flex items-center justify-center shrink-0" aria-label="Sumar"><svg class="w-2.5 h-2.5" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" /></svg></button>
            </div>
          `;
        } else {
          bodyHtml = `
            <div class="flex items-center justify-between gap-1">
              <button type="button" data-blk-res-delta="${esc(blk.id)}:-1" class="portal-btn portal-panel w-5 h-5 p-0 rounded-full flex items-center justify-center shrink-0" aria-label="Restar"><svg class="w-2.5 h-2.5" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3.5 8h9" /></svg></button>
              <div class="portal-res-bar-track flex-1 h-1.5 rounded-full bg-black/25 overflow-hidden">
                <div class="h-full rounded-full transition-all" style="width:${pct}%; background:${color};"></div>
              </div>
              <button type="button" data-blk-res-delta="${esc(blk.id)}:1" class="portal-btn portal-panel w-5 h-5 p-0 rounded-full flex items-center justify-center shrink-0" aria-label="Sumar"><svg class="w-2.5 h-2.5" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" /></svg></button>
            </div>
          `;
        }

        const tempVal = isHp ? Math.max(0, Number(tok.tempHp) || 0) : Math.max(0, Number(resObj?.temp) || 0);
        const tempBadgeHtml = blk.hasTemp
          ? `<input type="number" data-blk-res-temp="${esc(blk.id)}" value="${tempVal > 0 ? tempVal : ''}" placeholder="+0" min="0" max="999" class="portal-num-input w-9 px-1 py-0 text-center text-[9.5px] font-semibold tabular-nums rounded bg-sky-500/15 text-sky-300 border border-sky-400/30 outline-none shrink-0" title="Temporal / Escudo (absorbe daño primero)" />`
          : '';
        const rawFixedMax = isHp
          ? Math.max(1, Number(tok?.maxHp) || Number(blk.max) || 18)
          : Math.max(1, Number(resObj?.max) || Number(blk.max) || 1);
        const hasResPassive = max !== rawFixedMax && blk.maxMode === 'fixed';
        const baseReadout = max === 0
          ? '<span class="text-[9px] opacity-55 shrink-0">libre</span>'
          : blk.editableMax && blk.maxMode === 'fixed' && !hasResPassive
            ? `<div class="flex items-center gap-0.5 text-[10px] font-semibold tabular-nums shrink-0">
                <span>${displayCur}</span><span class="opacity-50">/</span>
                <input type="number" data-blk-res-max="${esc(blk.id)}" value="${max}" min="1" max="999" class="portal-num-input w-7 text-right bg-transparent outline-none" title="Máximo" />
              </div>`
            : `<span class="text-[10px] font-semibold tabular-nums opacity-85 shrink-0" title="${hasResPassive ? `Base ${rawFixedMax} (modificado por pasivos)` : ''}">${displayCur}/${max}</span>`;
        const rightReadout = tempBadgeHtml
          ? `<div class="flex items-center gap-1 shrink-0">${baseReadout}${tempBadgeHtml}</div>`
          : baseReadout;

        const canRollRes = blk.rollMode === 'custom' && blk.formula;
        const resNameHtml = canRollRes
          ? `<button type="button" data-blk-roll-res="${esc(blk.id)}" class="text-[10px] font-medium inline-flex items-center gap-1 min-w-0 truncate hover:opacity-80 text-left" title="Tirar ${esc(blk.label)} (${esc(blk.formula)})">${renderUiLineIcon('dice', 'w-3 h-3 shrink-0 opacity-75')}<span class="truncate">${esc(blk.label)}</span></button>`
          : `<span class="text-[10px] font-medium truncate" title="${esc(blk.label)} · @${esc(blk.key)}">${esc(blk.label)}</span>`;

        if (singleLineRes) {
          const bgFillHtml = !isCounter && !usePips && !isClock && max > 0
            ? `<div class="portal-res-bg-fill" style="width:${pct}%; background:${color};"></div>`
            : '';
          return `
            <div data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" style="${spanStyle}" class="portal-subpanel portal-res-compact relative overflow-hidden rounded-lg px-2 py-0.5 flex items-center gap-1.5 min-w-0">
              ${bgFillHtml}
              <span class="portal-res-label relative z-[1] inline-flex items-center gap-1 min-w-0 max-w-[38%] shrink-0">
                <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${color};"></span>
                ${resNameHtml}
              </span>
              <div class="portal-res-controls relative z-[1] flex-1 min-w-0">${bodyHtml}</div>
              <span class="relative z-[1] shrink-0">${rightReadout}</span>
            </div>
          `;
        }

        return `
          <div data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" style="${spanStyle}" class="portal-subpanel rounded-xl ${isCompact ? 'px-2 py-1 gap-1' : 'px-2 py-1.5 gap-1.5'} flex flex-col justify-center min-w-0">
            <div class="flex items-center justify-between gap-1">
              <span class="inline-flex items-center gap-1 min-w-0">
                <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${color};"></span>
                ${resNameHtml}
              </span>
              ${rightReadout}
            </div>
            ${bodyHtml}
          </div>
        `;
      }

      const tm = blk.textMode || 'input';
      const ca = blk.clickAction || 'none';

      if (tm === 'fixed') {
        const fixedSub = String(blk.fixedText || '').trim();
        if (ca === 'roll') {
          const showFormulaText = subSpan >= 6 && blk.formula;
          return `
            <button type="button" data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" data-blk-roll-btn="${esc(blk.id)}" style="${spanStyle}" class="portal-btn portal-subpanel ${isCompact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1.5 text-[10.5px]'} rounded-xl flex items-center ${showFormulaText ? 'justify-between' : 'justify-center'} gap-1.5 min-w-0 text-left" title="Tirar ${esc(blk.label)} (${esc(blk.formula || '1d20')})">
              <span class="min-w-0 flex ${isCompact ? 'items-center gap-1.5' : 'flex-col'}">
                <span class="font-semibold inline-flex items-center gap-1 min-w-0 truncate">${renderUiLineIcon('dice', 'w-3 h-3 shrink-0 opacity-75')}<span class="truncate">${esc(blk.label)}</span></span>
                ${fixedSub ? `<span class="text-[9px] opacity-65 truncate font-normal">${esc(fixedSub)}</span>` : ''}
              </span>
              ${showFormulaText ? `<span class="portal-roll-hint text-[9.5px] font-mono-tech opacity-65 shrink-0">${esc(blk.formula)}</span>` : ''}
            </button>
          `;
        }
        if (ca === 'sequence') {
          const seqTitle = blk.sequenceName || blk.label;
          return `
            <button type="button" data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" data-blk-seq-btn="${esc(blk.id)}" style="${spanStyle}" class="portal-btn portal-subpanel ${isCompact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1.5 text-[10.5px]'} rounded-xl flex items-center justify-center gap-1.5 min-w-0 text-left" title="Lanzar ${esc(seqTitle)}">
              <span class="min-w-0 flex ${isCompact ? 'items-center gap-1.5' : 'flex-col'}">
                <span class="font-semibold inline-flex items-center gap-1 min-w-0 truncate">${renderUiLineIcon('dice', 'w-3 h-3 shrink-0 opacity-75')}<span class="truncate">${esc(blk.label)}</span></span>
                ${fixedSub ? `<span class="text-[9px] opacity-65 truncate font-normal">${esc(fixedSub)}</span>` : ''}
              </span>
            </button>
          `;
        }
        if (ca === 'announce') {
          return `
            <button type="button" data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" data-blk-announce="${esc(blk.id)}" style="${spanStyle}" class="portal-btn portal-subpanel ${isCompact ? 'px-2 py-0.5 flex items-center justify-between gap-1.5' : 'px-2.5 py-1.5 flex flex-col items-start justify-center gap-0.5'} rounded-xl text-left min-w-0" title="Anunciar en mesa">
              <span class="${isCompact ? 'text-[10px] shrink-0' : 'text-[11px] w-full'} font-semibold truncate">${esc(blk.label)}</span>
              ${fixedSub ? `<span class="text-[10px] opacity-70 leading-snug ${isCompact ? 'truncate' : 'w-full truncate'} font-normal">${esc(fixedSub)}</span>` : ''}
            </button>
          `;
        }
        if (fixedSub) {
          return `
            <div data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" style="${spanStyle}" class="portal-subpanel rounded-xl ${isCompact ? 'px-2 py-0.5 flex items-center justify-between gap-1.5' : 'px-2.5 py-1.5 flex flex-col justify-center gap-0.5'} text-left min-w-0">
              <span class="${isCompact ? 'text-[10px] opacity-75 shrink-0 max-w-[40%]' : 'text-[9.5px] opacity-65'} font-semibold tracking-wide truncate">${esc(blk.label)}</span>
              <span class="${isCompact ? 'text-[10px] truncate' : 'text-[11px] leading-snug break-words'} font-medium">${esc(fixedSub)}</span>
            </div>
          `;
        }
        return `
          <div data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" data-blk-divider="1" style="${spanStyle}" class="px-1 pt-1.5 pb-0.5 flex items-center gap-2 min-w-0">
            <span class="text-[10px] font-bold uppercase tracking-wider opacity-60 truncate">${esc(blk.label)}</span>
            <span class="flex-1 h-px" style="background: var(--hairline);"></span>
          </div>
        `;
      }

      if (tm === 'select') {
        const curVal = String(texts[blk.key] || '');
        const opts = Array.isArray(blk.options) ? blk.options : [];
        const hasCur = !curVal || opts.includes(curVal);
        const isInline = isCompact;
        return `
          <div data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" style="${spanStyle}" class="portal-subpanel rounded-xl ${isCompact ? 'px-2 py-0.5 flex items-center gap-1.5' : isInline ? 'px-2.5 py-1 flex items-center gap-2' : 'px-2 py-1.5 flex flex-col justify-center gap-0.5'} text-left min-w-0">
            ${renderTextHeaderBtn(blk, `${isCompact ? 'text-[10px] opacity-75 shrink-0 max-w-[40%]' : isInline ? 'text-[10.5px] opacity-75 shrink-0 max-w-[38%]' : 'text-[9.5px] opacity-65'} font-semibold tracking-wide truncate text-left`)}
            <div class="portal-input relative ${isCompact || isInline ? 'flex-1 min-w-0' : 'w-full'} ${isCompact ? 'h-6' : 'h-7'} px-2 flex items-center justify-center cursor-pointer focus-within:border-[var(--accent-primary)]">
              <span class="${isCompact ? 'text-[10.5px]' : 'text-[11px]'} font-medium truncate pointer-events-none select-none">${esc(curVal || '—')}</span>
              <select data-blk-text="${esc(blk.key)}" aria-label="${esc(blk.label)}" class="absolute inset-0 w-full h-full opacity-0 cursor-pointer">
                <option value="">—</option>
                ${!hasCur ? `<option value="${esc(curVal)}" selected>${esc(curVal)}</option>` : ''}
                ${opts.map((o) => `<option value="${esc(o)}" ${curVal === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
              </select>
            </div>
          </div>
        `;
      }

      if (tm === 'tags') {
        const tags = String(texts[blk.key] || '').split('\n').map((s) => s.trim()).filter(Boolean);
        const tagsHtml = tags.length
          ? `<div class="flex flex-wrap gap-1">${tags
              .map((tag, tIdx) => {
                const tagText = ca === 'announce'
                  ? `<button type="button" data-blk-tag-announce="${esc(blk.id)}:${tIdx}" class="hover:opacity-80 text-left truncate max-w-[140px]" title="Anunciar en mesa">${esc(tag)}</button>`
                  : `<span class="truncate max-w-[140px]">${esc(tag)}</span>`;
                return `<span class="portal-roll-pill inline-flex items-center gap-1 text-[10px]">${tagText}<button type="button" data-blk-tag-rm="${esc(blk.key)}:${tIdx}" class="opacity-60 hover:opacity-100 leading-none" title="Quitar">×</button></span>`;
              })
              .join('')}</div>`
          : '';
        return `
          <div data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" style="${spanStyle}" class="portal-subpanel rounded-xl px-2.5 py-2 flex flex-col gap-1.5 text-left min-w-0">
            ${renderTextHeaderBtn(blk, 'text-[10px] font-semibold opacity-70 tracking-wide truncate text-left')}
            ${tagsHtml}
            <input type="text" data-blk-tag-add="${esc(blk.key)}" placeholder="${esc(blk.placeholder || 'Añadir y Enter...')}" class="portal-input px-2 py-1 text-[10.5px]" />
          </div>
        `;
      }

      if (blk.kind === 'container') {
        if (editMode) {
          return `
            <div data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" style="${spanStyle}" class="portal-subpanel rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 min-w-0">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="text-[9.5px] px-1.5 py-0.5 rounded-full font-semibold shrink-0" style="background: var(--accent-soft); color: var(--accent-primary);">Contenedor</span>
                <span class="text-[11px] font-semibold truncate">${esc(blk.label)}</span>
              </div>
              <span class="text-[10px] opacity-55 shrink-0">${isCompact ? 'Compacto' : 'Normal'}</span>
            </div>
          `;
        }
        const inv = Array.isArray(tok.inventory) ? tok.inventory : [];
        const containerItems = inv.filter((it) => this.getItemCategory(it.kind, tok) === blk.id);
        const itemCount = containerItems.length;
        const hasInactive = containerItems.some((it) => it.active === false);
        const needsRecharge = containerItems.some((it) => {
          const max = Number(it.maxUses) || 0;
          const cur = it.uses !== undefined ? Math.max(0, Math.trunc(Number(it.uses) || 0)) : max;
          return (it.usageMode === 'charges' || (max > 0 && it.usageMode !== 'consumable')) && max > 0 && cur < max;
        });
        const isGm = Service.state.role === 'gm' && !Service.state.playerPreview;
        const isActiveOnly = this.sheetContainerActiveOnly.has(blk.id);
        const distinctBadges = new Set(containerItems.map((it) => String(it.badge || '').trim()).filter(Boolean));
        const canGroup = itemCount >= 4 && distinctBadges.size >= 2;
        const isGrouped = canGroup && this.sheetContainerGrouped.has(blk.id);
        const isInspectingThis = Boolean(
          this.inspectingInvTokenId === tok.id && this.inspectingInvUid && this.inspectingInvCategoryId === blk.id
        );
        const isFlashing = this._flashContainerId === blk.id;
        const cardSpanStyle = isInspectingThis ? 'grid-column: 1 / -1;' : spanStyle;
        const isCollapsed = Boolean(blk.collapsible && this.collapsedSheetContainers.has(blk.id));
        const chevronSvg = `<svg class="w-3 h-3 opacity-65 transition-transform shrink-0 ${isCollapsed ? '' : 'rotate-90'}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4l4 4-4 4"/></svg>`;
        const rechargeBtnHtml = needsRecharge
          ? `<button type="button" data-container-recharge="${esc(blk.id)}" class="portal-btn w-5 h-5 p-0 rounded-md flex items-center justify-center opacity-70 hover:opacity-100" title="Recargar cargas"><svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg></button>`
          : '';
        const groupBtnHtml = canGroup
          ? `<button type="button" data-container-group="${esc(blk.id)}" class="portal-btn px-1.5 py-0.5 rounded-full text-[9px] font-semibold ${isGrouped ? 'portal-btn-accent' : 'opacity-70 hover:opacity-100'}" title="Agrupar por etiqueta">Agrupar</button>`
          : '';
        const activeOnlyBtnHtml = hasInactive
          ? `<button type="button" data-container-active-only="${esc(blk.id)}" class="portal-btn px-1.5 py-0.5 rounded-full text-[9px] font-semibold ${isActiveOnly ? 'portal-btn-accent' : 'opacity-70 hover:opacity-100'}" title="Mostrar solo activos">Activos</button>`
          : '';
        const addBtnHtml = isGm
          ? `<button type="button" data-container-add="${esc(blk.id)}" class="portal-btn w-5 h-5 p-0 rounded-md flex items-center justify-center opacity-70 hover:opacity-100" title="Nuevo complemento aquí"><svg class="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 3.5v9M3.5 8h9"/></svg></button>`
          : '';
        const maxSlots = Selector.resolveContainerMaxSlots(evalState, tok, blk);
        const isOverSlots = maxSlots > 0 && itemCount > maxSlots;
        const countText = maxSlots > 0 ? `${itemCount}/${maxSlots}` : String(itemCount);
        const countCls = isOverSlots ? 'bg-rose-500/25 text-rose-300' : 'bg-white/10 opacity-75';
        const countTitle = isOverSlots
          ? `Sobrecarga (${itemCount}/${maxSlots} ranuras)`
          : maxSlots > 0
            ? `${itemCount} de ${maxSlots} ranuras`
            : '';
        const rightMetaHtml = `<div class="flex items-center gap-1 shrink-0">${rechargeBtnHtml}${groupBtnHtml}${activeOnlyBtnHtml}${addBtnHtml}<span class="text-[9.5px] font-mono-tech font-semibold px-1.5 py-0.5 rounded-full ${countCls} shrink-0"${countTitle ? ` title="${esc(countTitle)}"` : ''}>${countText}</span></div>`;
        const headerHtml = blk.collapsible
          ? `<div class="w-full flex items-center justify-between gap-1.5">
              <button type="button" data-container-toggle="${esc(blk.id)}" class="flex-1 min-w-0 flex items-center gap-1.5 text-left hover:opacity-85">${chevronSvg}<span class="text-[11px] font-semibold truncate">${esc(blk.label)}</span></button>
              ${rightMetaHtml}
            </div>`
          : `<div class="w-full flex items-center justify-between gap-1.5">
              <span class="text-[11px] font-semibold truncate min-w-0">${esc(blk.label)}</span>
              ${rightMetaHtml}
            </div>`;
        const filterVal = this.sheetContainerFilters.get(blk.id) || '';
        const filterHtml = !isCollapsed && itemCount >= 7
          ? `<input type="text" data-container-filter="${esc(blk.id)}" value="${esc(filterVal)}" placeholder="Filtrar..." class="portal-input px-2 py-1 text-[10.5px] w-full" />`
          : '';
        const bodyHtml = isCollapsed
          ? ''
          : `${filterHtml}<div data-container-body="${esc(blk.id)}" class="flex flex-col gap-1"></div>`;
        return `
          <div data-blk-id="${esc(blk.id)}" data-item-container-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" style="${cardSpanStyle}" class="portal-subpanel rounded-xl px-2.5 py-2 flex flex-col gap-1.5 min-w-0 transition-colors${isFlashing ? ' portal-container-pulse' : ''}">
            ${headerHtml}
            ${bodyHtml}
          </div>
        `;
      }

      const textRows = subSpan >= 12 ? Math.max(1, Math.min(5, Number(blk.textRows) || 1)) : 1;
      if (textRows > 1) {
        return `
          <div data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" style="${spanStyle}" class="portal-subpanel rounded-xl px-2.5 py-2 flex flex-col gap-1 text-left min-w-0">
            ${renderTextHeaderBtn(blk, 'text-[10px] font-semibold opacity-70 tracking-wide truncate text-left')}
            <textarea data-blk-text="${esc(blk.key)}" rows="${textRows}" placeholder="${esc(blk.placeholder || '...')}" class="w-full text-[11px] font-medium leading-relaxed bg-black/15 rounded-lg px-2 py-1.5 border border-white/10 focus:border-violet-400 outline-none resize-y">${esc(texts[blk.key] || '')}</textarea>
          </div>
        `;
      }

      const isInlineText = isCompact;
      return `
        <div data-blk-id="${esc(blk.id)}" data-blk-compact="${isCompact ? '1' : '0'}" style="${spanStyle}" class="portal-subpanel rounded-xl ${isCompact ? 'px-2 py-0.5 flex items-center gap-1.5' : isInlineText ? 'px-2.5 py-1 flex items-center gap-2' : 'px-2 py-1.5 flex flex-col justify-center gap-0.5'} text-left min-w-0">
          ${renderTextHeaderBtn(blk, `${isCompact ? 'text-[10px] opacity-75 shrink-0 max-w-[40%]' : isInlineText ? 'text-[10.5px] opacity-75 shrink-0 max-w-[38%]' : 'text-[9.5px] opacity-65'} font-semibold tracking-wide truncate text-left`)}
          <input type="text" data-blk-text="${esc(blk.key)}" value="${esc(texts[blk.key] || '')}" placeholder="${esc(blk.placeholder || '...')}" class="${isInlineText ? `flex-1 min-w-0 border-white/10 ${isCompact ? 'py-0' : 'py-0.5'}` : 'w-full border-transparent'} ${isCompact ? 'text-[10.5px]' : 'text-[11px]'} font-medium bg-transparent border-b focus:border-violet-400 outline-none" />
        </div>
      `;
    };

    const rows = buildZoneRows(blocks, zoneRows, (b) => Selector.resolveBlockGridSpan(b));
    const visibleRows = editMode
      ? rows
      : rows.filter((r) => r.columns.some((col) => col.length > 0));

    const blockUnits = (blk) => {
      if (blk.compact) return 1;
      if (blk.kind === 'text' && blk.textMode === 'tags') return 3;
      if (blk.kind === 'text' && (Number(blk.textRows) || 1) > 1) return Math.max(2, Number(blk.textRows) || 2);
      return 2;
    };

    const bandsHtml = visibleRows
      .map((row) => {
        const colUnits = row.columns.map((col) => col.reduce((sum, b) => sum + blockUnits(b), 0));
        const rowMaxUnits = Math.max(0, ...colUnits);
        const colsHtml = row.columns
          .map((colBlocks, colIdx) => {
            const colSpan = row.colSpans[colIdx] || 6;
            const hasInspectingContainer = !editMode && colBlocks.some(
              (b) => b.kind === 'container' && this.inspectingInvTokenId === tok.id && this.inspectingInvUid && this.inspectingInvCategoryId === b.id
            );
            const colSpanStyle = hasInspectingContainer ? 'grid-column: 1 / -1;' : `grid-column: span ${colSpan} / span ${colSpan};`;
            const slotAttr = editMode ? ` data-sys-slot="${esc(resolvedZoneId)}:${esc(row.id)}:${colIdx}"` : '';
            const slotCls = editMode ? 'portal-slot-box ' : '';
            const allCompact = colBlocks.length > 0 && colBlocks.every((b) => Boolean(b.compact));
            const hasEmptyUnits = allCompact && colUnits[colIdx] < rowMaxUnits;
            const cardsHtml = colBlocks.length
              ? `${colBlocks.map((blk) => renderBlockCard(blk, colSpan, true)).join('')}${editMode && hasEmptyUnits ? '<div class="portal-slot-empty portal-slot-tail">Arrastra aquí</div>' : ''}`
              : (editMode ? '<div class="portal-slot-empty">Arrastra aquí</div>' : '');
            return `<div data-sheet-band-col="${colIdx}"${slotAttr} class="${slotCls}flex flex-col gap-1.5 min-w-0" style="${colSpanStyle}">${cardsHtml}</div>`;
          })
          .join('');
        const isRowCollapsed = Boolean(!editMode && row.title && row.collapsible && this.collapsedSheetRows.has(row.id));
        const rowHeaderHtml = !editMode && row.title
          ? (row.collapsible
              ? `<button type="button" data-row-collapse="${esc(row.id)}" class="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider opacity-70 hover:opacity-100 px-0.5 text-left">
                  <svg class="w-3 h-3 transition-transform shrink-0 ${isRowCollapsed ? '' : 'rotate-90'}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4l4 4-4 4"/></svg>
                  <span class="truncate">${esc(row.title)}</span>
                </button>`
              : `<div class="text-[10px] font-semibold uppercase tracking-wider opacity-60 px-0.5 truncate">${esc(row.title)}</div>`)
          : '';
        if (isRowCollapsed) {
          return `<div class="flex flex-col gap-1">${rowHeaderHtml}</div>`;
        }
        const gridHtml = `<div data-sheet-band-id="${esc(row.id)}" data-sheet-band-layout="${esc(row.layout)}" class="grid gap-1.5 items-stretch" style="grid-template-columns: repeat(12, minmax(0, 1fr));">${colsHtml}</div>`;
        return rowHeaderHtml ? `<div class="flex flex-col gap-1">${rowHeaderHtml}${gridHtml}</div>` : gridHtml;
      })
      .join('');

    const numBlocks = blocks.filter((b) => b.kind === 'number' && !b.hideValue && b.valueMode !== 'die');
    const sumVal = numBlocks.reduce(
      (acc, b) => acc + Selector.resolveTokenBlockValue(evalState, tok, b),
      0
    );

    containerEl.innerHTML = `
      <div class="flex flex-col gap-1.5">
        ${bandsHtml}
      </div>
      ${
        sumTotal && numBlocks.length > 0
          ? `<div class="portal-subpanel rounded-xl px-2.5 py-1.5 flex items-center justify-between text-[11px] mt-1">
              <span class="opacity-70 font-medium">Σ Suma total</span>
              <strong class="font-bold tabular-nums text-xs">${sumVal}</strong>
            </div>`
          : ''
      }
    `;

    containerEl.querySelectorAll('[data-blk-num]').forEach((inp) => {
      inp.addEventListener('change', () => Service.updateTokenStat(tok.id, inp.dataset.blkNum, inp.value));
    });
    containerEl.querySelectorAll('[data-blk-die]').forEach((sel) => {
      sel.addEventListener('change', () => Service.setTokenBlockDie(tok.id, sel.dataset.blkDie, sel.value));
    });
    containerEl.querySelectorAll('[data-blk-toggle-check]').forEach((btn) => {
      btn.addEventListener('click', () => Service.toggleTokenBlockCheck(tok.id, btn.dataset.blkToggleCheck));
    });
    containerEl.querySelectorAll('[data-blk-roll-num]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const blk = blocks.find((b) => b.id === btn.dataset.blkRollNum);
        if (!blk || blk.rollMode === 'none') return;
        if (blk.rollMode === 'sequence' && Array.isArray(blk.steps) && blk.steps.length > 0) {
          Service.startItemSequence(tok.id, {
            name: blk.sequenceName || blk.label,
            kind: 'weapon',
            tags: Array.isArray(blk.tags) ? blk.tags : [],
            steps: blk.steps
          });
          return;
        }
        const val = Selector.resolveTokenBlockValue(evalState, tok, blk);
        const checkExtra = Selector.resolveTokenBlockCheckBonus(evalState, tok, blk);
        const isDie = blk.valueMode === 'die';
        const roll = Service.rollSheetCheck(
          tok,
          `${tok.name} · ${blk.label}`,
          (isDie ? 0 : val) + checkExtra,
          blk.rollMode === 'custom' ? blk.formula : '',
          {
            statKey: blk.key || '',
            isSave: Boolean(blk.isSave),
            dieSides: isDie && blk.rollMode !== 'custom' ? val : 0,
            resultMode: blk.resultMode,
            successThreshold: blk.successThreshold
          }
        );
        if ((blk.isInitiative || blk.key === 'init') && roll && Service.state.combat?.active && sysCfg.autoInitiative !== false) {
          Service.setTokenInitiative(tok.id, roll.total, roll.isDeckRoll ? roll.headline : '');
        }
      });
    });
    containerEl.querySelectorAll('[data-blk-roll-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const blk = blocks.find((b) => b.id === btn.dataset.blkRollBtn);
        if (!blk) return;
        const isInit = Boolean(blk.isInitiative || blk.key === 'init');
        const usedFormula = isInit && !blk.formula ? Service.getSystemInitiativeFormula() : (blk.formula || '1d20');
        const roll = Service.rollSheetCheck(tok, `${tok.name} · ${blk.label}`, 0, usedFormula, {
          statKey: blk.key || '',
          isSave: Boolean(blk.isSave),
          resultMode: blk.resultMode,
          successThreshold: blk.successThreshold,
          target: blk.resultMode === 'rollUnder' ? (Number(blk.successThreshold) || 10) : undefined
        });
        if (isInit && roll && Service.state.combat?.active && sysCfg.autoInitiative !== false) {
          Service.setTokenInitiative(tok.id, roll.total, roll.isDeckRoll ? roll.headline : '');
        }
      });
    });
    containerEl.querySelectorAll('[data-blk-seq-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const blk = blocks.find((b) => b.id === btn.dataset.blkSeqBtn);
        if (!blk || !Array.isArray(blk.steps) || blk.steps.length === 0) return;
        Service.startItemSequence(tok.id, {
          name: blk.sequenceName || blk.label,
          kind: 'weapon',
          tags: Array.isArray(blk.tags) ? blk.tags : [],
          steps: blk.steps
        });
      });
    });
    containerEl.querySelectorAll('[data-blk-announce]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const blk = blocks.find((b) => b.id === btn.dataset.blkAnnounce);
        if (!blk) return;
        const bodyText = blk.textMode === 'fixed'
          ? (blk.fixedText || blk.label)
          : (tok.texts?.[blk.key] || blk.fixedText || blk.label);
        Service.announceSheetBlock(tok, blk.label, bodyText);
      });
    });
    containerEl.querySelectorAll('[data-blk-tag-announce]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [id, idxStr] = btn.dataset.blkTagAnnounce.split(':');
        const blk = blocks.find((b) => b.id === id);
        if (!blk) return;
        const curList = String(tok.texts?.[blk.key] || '').split('\n').map((s) => s.trim()).filter(Boolean);
        const tag = curList[Number(idxStr)];
        if (tag) Service.announceSheetBlock(tok, blk.label, tag);
      });
    });
    containerEl.querySelectorAll('[data-blk-tag-add]').forEach((inp) => {
      inp.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const val = inp.value.trim();
        if (!val) return;
        const key = inp.dataset.blkTagAdd;
        const curList = String(tok.texts?.[key] || '').split('\n').map((s) => s.trim()).filter(Boolean);
        if (!curList.includes(val)) curList.push(val);
        inp.value = '';
        Service.updateTokenText(tok.id, key, curList.join('\n'));
      });
    });
    containerEl.querySelectorAll('[data-blk-tag-rm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [key, idxStr] = btn.dataset.blkTagRm.split(':');
        const curList = String(tok.texts?.[key] || '').split('\n').map((s) => s.trim()).filter(Boolean);
        curList.splice(Number(idxStr), 1);
        Service.updateTokenText(tok.id, key, curList.join('\n'));
      });
    });
    containerEl.querySelectorAll('[data-blk-text]').forEach((inp) => {
      inp.addEventListener('change', () => Service.updateTokenText(tok.id, inp.dataset.blkText, inp.value));
    });
    containerEl.querySelectorAll('[data-blk-roll-res]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const blk = blocks.find((b) => b.id === btn.dataset.blkRollRes);
        if (!blk || !blk.formula) return;
        const isHp = blk.key === 'hp';
        const resObj = isHp ? null : ensureTokRes(blk);
        const cur = isHp ? Math.max(0, Number(tok.hp) || 0) : Math.max(0, Number(resObj?.cur) || 0);
        Service.rollSheetCheck(tok, `${tok.name} · ${blk.label}`, cur, blk.formula, {
          statKey: blk.key || '',
          resultMode: blk.resultMode,
          successThreshold: blk.successThreshold
        });
        if (blk.consumeOnRoll && cur > 0) {
          if (isHp) Service.adjustTokenHp(tok.id, -1);
          else Service.adjustTokenResource(tok.id, blk.id, -1);
        }
      });
    });
    containerEl.querySelectorAll('[data-blk-res-max]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const id = inp.dataset.blkResMax;
        const blk = blocks.find((b) => b.id === id);
        const nextMax = Math.max(1, Math.min(999, Math.trunc(Number(inp.value) || 1)));
        if (blk?.key === 'hp') {
          tok.maxHp = nextMax;
          tok.hp = Math.min(tok.hp, nextMax);
          Service.notify();
        } else {
          Service.setTokenResourceMax(tok.id, id, nextMax);
        }
      });
    });
    containerEl.querySelectorAll('[data-blk-res-delta]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [id, d] = btn.dataset.blkResDelta.split(':');
        const blk = blocks.find((b) => b.id === id);
        if (blk?.key === 'hp') Service.adjustTokenHp(tok.id, Number(d));
        else Service.adjustTokenResource(tok.id, id, Number(d));
      });
    });
    containerEl.querySelectorAll('[data-blk-res-cur]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const id = inp.dataset.blkResCur;
        const blk = blocks.find((b) => b.id === id);
        if (blk?.key === 'hp') {
          const effMax = Selector.resolveResourceMax(evalState, tok, blk);
          const upper = effMax === 0 ? 999 : Math.max(1, effMax);
          tok.hp = Math.max(0, Math.min(upper, Math.trunc(Number(inp.value) || 0)));
          Service.notify();
        } else {
          Service.setTokenResourceValue(tok.id, id, inp.value);
        }
      });
    });
    containerEl.querySelectorAll('[data-blk-res-temp]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const id = inp.dataset.blkResTemp;
        const blk = blocks.find((b) => b.id === id);
        Service.setTokenResourceTemp(tok.id, blk?.key === 'hp' ? 'hp' : id, inp.value);
      });
    });
    containerEl.querySelectorAll('[data-blk-res-pip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [id, idxStr, statesStr] = btn.dataset.blkResPip.split(':');
        const blk = blocks.find((b) => b.id === id);
        const effMax = blk ? Selector.resolveResourceMax(evalState, tok, blk) : 0;
        Service.cycleTokenResourcePip(tok.id, id, Number(idxStr) || 0, Number(statesStr) || 1, effMax);
      });
    });

    if (!editMode) {
      this._flashContainerId = null;
      containerEl.querySelectorAll('[data-container-body]').forEach((bodyEl) => {
        const id = bodyEl.dataset.containerBody;
        const blk = blocks.find((b) => b.id === id && b.kind === 'container');
        if (!blk) return;
        this.renderItemCollectionInto?.(bodyEl, tok, blk.id, {
          compact: Boolean(blk.compact),
          filterQuery: this.sheetContainerFilters.get(blk.id) || '',
          activeOnly: this.sheetContainerActiveOnly.has(blk.id),
          groupByBadge: this.sheetContainerGrouped.has(blk.id),
          compactEmpty: true,
          allowInlineFilter: !blk.showSearch,
          placeholder: blk.placeholder || 'Arrastra complementos desde el Baúl.',
          onReRender: () => this.renderCharacterSheet(Service.state)
        });
      });

      containerEl.querySelectorAll('[data-container-group]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = btn.dataset.containerGroup;
          if (this.sheetContainerGrouped.has(id)) this.sheetContainerGrouped.delete(id);
          else this.sheetContainerGrouped.add(id);
          this.renderCharacterSheet(Service.state);
        });
      });

      containerEl.querySelectorAll('[data-container-recharge]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = btn.dataset.containerRecharge;
          const n = Service.rechargeTokenContainerItems(tok.id, id);
          if (n > 0) this.showActionToast?.(`${n} complemento${n > 1 ? 's' : ''} recargado${n > 1 ? 's' : ''}.`);
        });
      });

      containerEl.querySelectorAll('[data-container-active-only]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = btn.dataset.containerActiveOnly;
          if (this.sheetContainerActiveOnly.has(id)) this.sheetContainerActiveOnly.delete(id);
          else this.sheetContainerActiveOnly.add(id);
          this.renderCharacterSheet(Service.state);
        });
      });

      containerEl.querySelectorAll('[data-container-add]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openNewItemForTokenContainer?.(tok.id, btn.dataset.containerAdd);
        });
      });

      containerEl.querySelectorAll('[data-container-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.containerToggle;
          if (this.collapsedSheetContainers.has(id)) this.collapsedSheetContainers.delete(id);
          else this.collapsedSheetContainers.add(id);
          this.renderCharacterSheet(Service.state);
        });
      });

      containerEl.querySelectorAll('[data-row-collapse]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.rowCollapse;
          if (this.collapsedSheetRows.has(id)) this.collapsedSheetRows.delete(id);
          else this.collapsedSheetRows.add(id);
          this.renderCharacterSheet(Service.state);
        });
      });

      containerEl.querySelectorAll('[data-container-filter]').forEach((inp) => {
        inp.addEventListener('input', () => {
          const id = inp.dataset.containerFilter;
          const blk = blocks.find((b) => b.id === id && b.kind === 'container');
          this.sheetContainerFilters.set(id, inp.value);
          const bodyEl = containerEl.querySelector(`[data-container-body="${globalThis.CSS?.escape ? globalThis.CSS.escape(id) : id}"]`);
          if (bodyEl && blk) {
            this.renderItemCollectionInto?.(bodyEl, tok, blk.id, {
              compact: Boolean(blk.compact),
              filterQuery: inp.value,
              activeOnly: this.sheetContainerActiveOnly.has(blk.id),
              groupByBadge: this.sheetContainerGrouped.has(blk.id),
              compactEmpty: true,
              allowInlineFilter: !blk.showSearch,
              placeholder: blk.placeholder || 'Arrastra complementos desde el Baúl.',
              onReRender: () => this.renderCharacterSheet(Service.state)
            });
          }
        });
      });
    }
  }
};
