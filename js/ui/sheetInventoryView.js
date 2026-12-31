/* ==========================================================================
   SHEET INVENTORY VIEW: INVENTARIO, LECTURA DE DETALLE Y DRAG & DROP
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { buildSequenceFlowSummary } from '../utils/sequenceSummaryModel.js?v=20261227a1';
import { normalizeItemUsage } from '../utils/tokenTemplateSync.js?v=20261227a1';
import { evaluateVariantRequirement, formatVariantRequirement } from '../utils/sequenceVariantsModel.js?v=20261227a1';
import { bindJournalRichTextActions, renderJournalBlockBodyHtml } from './journalRichTextView.js?v=20261227a1';

export const SheetInventoryViewMethods = {
  inspectingInvTokenId: null,
  inspectingInvUid: null,
  inspectingInvCategoryId: null,

  _buildInventoryReadSummary(item) {
    const norm = Selector.normalizeItemSchema(item);
    const stats = Selector.getSheetStatsDef(Service.state);
    const sysBlocks = Selector.getSystemSheetBlocks(Service.state);
    const resources = [
      { key: 'hp', label: 'Salud (HP)' },
      ...sysBlocks.filter((b) => b.kind === 'resource' && b.key !== 'hp').map((b) => ({ key: b.key, label: b.label }))
    ];
    const statuses = Selector.getSystemStatuses(Service.state);
    const passiveBlocks = norm.passives.map((p) => ({
      type: 'modify',
      effectMode: 'passive',
      passiveMode: p.mode === 'alert' ? 'alert' : 'stat',
      passiveScope: p.scope || 'all',
      passiveRequireTags: p.requireTags || [],
      passiveNote: p.note || '',
      passiveBonusFormula: p.bonusFormula || '',
      passiveTarget: p.target,
      passiveValue: p.value,
      passiveFormula: p.formula || ''
    }));
    const effectiveSteps = (norm.variantMode === 'select' && Array.isArray(norm.variants) && norm.variants.length > 1)
      ? (norm.variants.find((v) => v.id === norm.activeVariantId)?.steps || norm.variants[0].steps || norm.steps)
      : norm.steps;
    const flow = buildSequenceFlowSummary([...passiveBlocks, ...effectiveSteps], { stats, resources, statuses });
    if (flow.steps.length === 0 && item.formula) {
      flow.steps.push(`Tirada: ${item.formula}`);
    }
    if (Number(item.lightMeters) > 0) {
      flow.passives.push(`Luz ${item.lightMeters} m`);
    }
    if (Number(item.heal) > 0) {
      flow.steps.push(`Cura +${item.heal} HP`);
    }
    return { ...flow, message: norm.message || '', tags: norm.tags || [] };
  },

  renderSheetInventoryReadView(tok, item, sheetTab, isInvTab, { box = this.els.sheetInventoryList, onReRender = null } = {}) {
    if (!box || !tok || !item) return;
    const reRender = typeof onReRender === 'function' ? onReRender : () => this.renderSheetInventory(tok, sheetTab, isInvTab);
    const esc = (v) => this.escapeHtml(v || '');
    const isActive = item.active !== false;
    const isGm = Service.state.role === 'gm' && !Service.state.playerPreview;
    const { usageMode, maxUses } = normalizeItemUsage(item);
    const curUses = item.uses !== undefined ? Math.max(0, Math.trunc(Number(item.uses) || 0)) : maxUses;
    const canUse = isActive && !(usageMode === 'charges' && curUses <= 0);
    const summary = this._buildInventoryReadSummary(item);
    const itemColor = item.color || '#8b5cf6';

    const usageControls = usageMode === 'permanent'
      ? ''
      : `
        <div class="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10 text-[10.5px]">
          <span class="opacity-70 font-medium">${usageMode === 'charges' ? 'Cargas' : 'Usos'}: <strong class="font-mono-tech text-white/95">${usageMode === 'charges' ? `${curUses}/${maxUses}` : `×${curUses}`}</strong></span>
          <div class="flex items-center gap-1">
            <button type="button" data-inv-delta="-1" class="portal-btn h-6 px-2 text-[10px]" title="Restar 1">-1</button>
            <button type="button" data-inv-delta="1" class="portal-btn h-6 px-2 text-[10px]" title="Sumar 1">+1</button>
            ${usageMode === 'charges' && curUses < maxUses
              ? `<button type="button" data-inv-recharge class="portal-btn h-6 px-2 text-[10px]" title="Recargar al máximo">Recargar</button>`
              : ''}
          </div>
        </div>
      `;

    const resCostPill = (() => {
      const rk = String(item.consumeResourceKey || '').trim();
      if (!rk) return '';
      const rb = Selector.getSystemSheetBlocks(Service.state, tok).find((b) => b && b.kind === 'resource' && b.key === rk);
      return `<span class="portal-subpanel px-1.5 py-0.5 rounded-full text-[9.5px] font-medium">Gasta 1 · ${esc(rb?.label || rk)}</span>`;
    })();
    const tagsHtml = summary.tags.length
      ? summary.tags.map((t) => `<span class="px-1.5 py-0.5 rounded-full text-[9px] font-mono-tech opacity-75 border border-white/10">#${esc(t)}</span>`).join('')
      : '';
    const passivesHtml = summary.passives.length || resCostPill || tagsHtml
      ? `<div class="flex flex-wrap gap-1">${resCostPill}${summary.passives.map((p) => `<span class="portal-subpanel px-1.5 py-0.5 rounded-full text-[9.5px] font-medium">${esc(p)}</span>`).join('')}${tagsHtml}</div>`
      : '';

    const stepsHtml = summary.steps.length
      ? `<div class="flex flex-wrap items-center gap-1 text-[10px]">${summary.steps.map((s) => `<span class="portal-subpanel px-1.5 py-0.5 rounded-full font-medium">${esc(s)}</span>`).join('<span class="opacity-45">→</span>')}</div>`
      : '';

    const normItem = Selector.normalizeItemSchema(item);
    const variants = normItem.variants || [];
    let variantsHtml = '';
    if (variants.length > 1) {
      const stats = Selector.getSheetStatsDef(Service.state, tok);
      const resources = Selector.getSystemSheetBlocks(Service.state, tok).filter((b) => b && b.kind === 'resource');
      const evalCtx = Service._buildVariantEvalContext ? Service._buildVariantEvalContext(tok, item) : { actor: tok, item };
      const isSelect = normItem.variantMode === 'select';
      const activeVid = normItem.activeVariantId || variants[0].id;
      variantsHtml = `<div class="flex flex-col gap-1 pt-1 border-t border-white/10">
        <span class="text-[9.5px] font-semibold uppercase tracking-wider opacity-60">${isSelect ? 'Versión activa' : 'Variantes al lanzar'}</span>
        <div class="flex flex-wrap gap-1">
          ${variants.map((v) => {
            const evalRes = evaluateVariantRequirement(v, evalCtx);
            const reqLabel = formatVariantRequirement(v.requires, { stats, resources });
            if (isSelect) {
              const isSelected = activeVid === v.id;
              return `<button type="button" data-inv-variant-select="${esc(v.id)}" ${evalRes.met ? '' : 'disabled'} aria-pressed="${isSelected ? 'true' : 'false'}" class="portal-btn px-2 py-1 rounded-lg text-[10px] font-medium inline-flex items-center gap-1.5 ${isSelected ? 'portal-btn-accent' : 'portal-panel'} ${evalRes.met ? 'opacity-90 hover:opacity-100' : 'opacity-45 cursor-not-allowed'}" title="${esc(reqLabel || v.label)}">
                <span>${isSelected ? '●' : '○'}</span>
                <span>${esc(v.label)}</span>
                ${reqLabel ? `<span class="opacity-75 font-mono-tech text-[9px]">${esc(reqLabel)}</span>` : ''}
              </button>`;
            }
            return `<span class="portal-subpanel px-2 py-0.5 rounded-full text-[10px] font-medium inline-flex items-center gap-1 ${evalRes.met ? '' : 'opacity-45'}" title="${esc(reqLabel || v.label)}">
              <span>${esc(v.label)}</span>
              ${reqLabel ? `<span class="opacity-75 font-mono-tech text-[9px]">· ${esc(reqLabel)}</span>` : ''}
            </span>`;
          }).join('')}
        </div>
      </div>`;
    }

    const msgHtml = summary.message
      ? `<div class="text-[11px] leading-relaxed opacity-90 break-words pt-1 flex flex-col gap-1">${renderJournalBlockBodyHtml(summary.message, { state: Service.state, interactive: true })}</div>`
      : `<div class="text-[10.5px] opacity-45 italic pt-1">Sin descripción adicional.</div>`;

    box.innerHTML = `
      <div class="portal-subpanel rounded-xl p-2.5 flex flex-col gap-2">
        <div class="flex items-center justify-between gap-2 shrink-0">
          <button type="button" data-inv-back class="portal-btn h-6 px-2 text-[10.5px] flex items-center gap-1" title="Volver a la lista">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5L5.5 8 10 12.5"/></svg>
            <span>Lista</span>
          </button>
          <button type="button" data-inv-toggle-active aria-pressed="${isActive ? 'true' : 'false'}" class="portal-btn h-6 px-2 rounded-full text-[10px] font-semibold ${isActive ? 'portal-btn-accent' : 'opacity-70'}" title="Activar o desactivar complemento">
            ${isActive ? 'Activo' : 'Inactivo'}
          </button>
        </div>

        <div class="flex items-center gap-2 min-w-0">
          <span class="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border" style="background:${esc(itemColor)}22; color:${esc(itemColor)}; border-color:${esc(itemColor)}44;">
            ${this.renderItemIconSvg ? this.renderItemIconSvg(item.icon || this.getDefaultItemIcon?.(item.kind) || 'shield', 'w-4 h-4', 2) : ''}
          </span>
          <div class="min-w-0 flex-1">
            <div class="font-semibold text-xs truncate">${esc(item.name)}</div>
            <div class="text-[10px] opacity-65 truncate">${esc(item.badge || '')}</div>
          </div>
        </div>

        ${passivesHtml}
        ${stepsHtml}
        ${variantsHtml}
        ${msgHtml}
        ${usageControls}

        <div class="flex items-center justify-between gap-1.5 pt-1.5 border-t border-white/10 shrink-0">
          <button type="button" data-inv-use-detail class="portal-btn portal-btn-accent flex-1 h-7 text-[11px] font-semibold flex items-center justify-center gap-1 ${canUse ? '' : 'opacity-45 cursor-not-allowed'}" ${canUse ? '' : 'disabled'}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 4 14 12 14 11 22 20 10 12 10 13 2"/></svg>
            <span>Usar / Tirar</span>
          </button>
          ${isGm
            ? `<button type="button" data-inv-edit class="portal-btn h-7 px-2.5 text-[11px] font-medium flex items-center gap-1" title="Editar complemento en este personaje">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                <span>Editar</span>
              </button>`
            : ''}
        </div>
      </div>
    `;

    box.querySelectorAll('[data-inv-back]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.inspectingInvUid = null;
        this.inspectingInvCategoryId = null;
        reRender();
      });
    });
    box.querySelectorAll('[data-inv-toggle-active]').forEach((btn) => {
      btn.addEventListener('click', () => {
        Service.toggleTokenInventoryItemActive(tok.id, item.uid);
        reRender();
      });
    });
    box.querySelectorAll('[data-inv-use-detail]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const msg = Service.useTokenInventoryItem(tok.id, item.uid);
        if (msg) this.showActionToast(msg);
      });
    });
    box.querySelectorAll('[data-inv-delta]').forEach((btn) => {
      btn.addEventListener('click', () => {
        Service.adjustTokenItemUses(tok.id, item.uid, Number(btn.dataset.invDelta) || 0);
      });
    });
    box.querySelectorAll('[data-inv-recharge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        Service.rechargeTokenItem(tok.id, item.uid);
        this.showActionToast(`${item.name} recargado (${maxUses}/${maxUses}).`);
      });
    });
    box.querySelectorAll('[data-inv-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.openTokenItemEditor?.(tok.id, item.uid);
      });
    });
    box.querySelectorAll('[data-inv-variant-select]').forEach((btn) => {
      btn.addEventListener('click', () => {
        Service.selectTokenItemVariant(tok.id, item.uid, btn.dataset.invVariantSelect);
        reRender();
      });
    });
    bindJournalRichTextActions(this, box, { tok });
  },

  renderItemCollectionInto(box, tok, categoryId, { compact = false, filterQuery = '', activeOnly = false, groupByBadge = false, compactEmpty = false, allowInlineFilter = true, placeholder = '', onReRender = null } = {}) {
    if (!box || !tok) return;
    if (this.inspectingInvTokenId !== tok.id) {
      this.inspectingInvTokenId = tok.id;
      this.inspectingInvUid = null;
      this.inspectingInvCategoryId = null;
    }

    const reRender = typeof onReRender === 'function'
      ? onReRender
      : () => this.renderItemCollectionInto(box, tok, categoryId, { compact, filterQuery, placeholder, onReRender });

    const inv = Array.isArray(tok.inventory) ? tok.inventory : [];
    const visibleInv = inv.filter((item) => this.getItemCategory(item.kind, tok) === categoryId);

    if (this.inspectingInvUid && (!this.inspectingInvCategoryId || this.inspectingInvCategoryId === categoryId)) {
      const inspected = visibleInv.find((x) => x.uid === this.inspectingInvUid);
      if (inspected) {
        this.renderSheetInventoryReadView(tok, inspected, categoryId, true, { box, onReRender: reRender });
        return;
      }
      this.inspectingInvUid = null;
      this.inspectingInvCategoryId = null;
    }

    this._invInlineFilters = this._invInlineFilters || {};
    const inlineKey = `${tok.id}:${categoryId}`;
    const inlineQuery = !filterQuery ? String(this._invInlineFilters[inlineKey] || '') : '';
    const q = String(filterQuery || inlineQuery || '').trim().toLowerCase();
    const activeFiltered = activeOnly
      ? visibleInv.filter((item) => item.active !== false)
      : visibleInv;
    const showInlineFilter = allowInlineFilter && !filterQuery && (activeFiltered.length > 8 || Boolean(inlineQuery));
    const filteredInv = q
      ? activeFiltered.filter((item) =>
          String(item.name || '').toLowerCase().includes(q) ||
          String(item.badge || '').toLowerCase().includes(q)
        )
      : activeFiltered;

    const isGm = Service.state.role === 'gm' && !Service.state.playerPreview;
    const emptyText = q
      ? 'Sin coincidencias.'
      : (placeholder || 'Arrastra armas, escudos o pociones desde el Compendio.');

    const renderRowHtml = (item) => {
      const isActive = item.active !== false;
      const { usageMode, maxUses } = normalizeItemUsage(item);
      const curUses = item.uses !== undefined ? Math.max(0, Math.trunc(Number(item.uses) || 0)) : maxUses;
      const usagePill =
        usageMode === 'consumable'
          ? `<span class="text-[9.5px] font-mono-tech font-semibold px-1.5 py-0.5 rounded-full bg-white/10 opacity-85 shrink-0">×${curUses}</span>`
          : usageMode === 'charges'
            ? `<span class="text-[9.5px] font-mono-tech font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${curUses <= 0 ? 'bg-amber-500/20 text-amber-300' : 'bg-white/10 opacity-85'}">${curUses}/${maxUses}</span>`
            : '';
      const inactivePill = !isActive
        ? `<span class="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-white/10 opacity-75 shrink-0">Inactivo</span>`
        : '';
      if (compact) {
        return `
          <div
            draggable="true"
            data-inv-uid="${item.uid}"
            data-inv-inspect="${item.uid}"
            class="group portal-list-row px-2 py-1 flex items-center justify-between gap-1.5 text-[10.5px] cursor-pointer transition-colors${!isActive ? ' opacity-50' : (usageMode === 'charges' && curUses <= 0 ? ' opacity-70' : '')}"
          >
            <div class="flex items-center gap-1.5 min-w-0 flex-1">
              ${this.renderItemIconBadge(item, { interactive: true })}
              <span class="font-semibold text-[11px] truncate">${this.escapeHtml(item.name)}</span>
              ${usagePill}
              ${inactivePill}
            </div>
            <button type="button" data-inv-menu="${item.uid}" aria-label="Opciones" class="portal-btn w-5 h-5 p-0 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0" title="Opciones">
              <span class="text-xs leading-none">⋯</span>
            </button>
          </div>
        `;
      }
      return `
          <div
            draggable="true"
            data-inv-uid="${item.uid}"
            data-inv-inspect="${item.uid}"
            class="group portal-list-row px-2 py-1.5 flex items-center justify-between gap-2 text-[11px] cursor-pointer transition-colors${!isActive ? ' opacity-50' : (usageMode === 'charges' && curUses <= 0 ? ' opacity-70' : '')}"
          >
            <div class="min-w-0 pl-0.5 flex-1">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="font-semibold text-xs truncate">${this.escapeHtml(item.name)}</span>
                ${usagePill}
                ${inactivePill}
              </div>
              <div class="text-[10px] opacity-65 truncate">${this.escapeHtml(item.badge || '')}</div>
            </div>
            <div class="flex items-center gap-1.5 flex-shrink-0">
              <button type="button" data-inv-menu="${item.uid}" aria-label="Opciones" class="portal-btn w-5 h-5 p-0 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity" title="Opciones">
                <span class="text-xs leading-none">⋯</span>
              </button>
              ${this.renderItemIconBadge(item, { interactive: true })}
            </div>
          </div>
        `;
    };

    const renderListHtml = () => {
      if (!groupByBadge) return filteredInv.map(renderRowHtml).join('');
      const groups = new Map();
      for (const item of filteredInv) {
        const g = String(item.badge || '').trim() || 'Otros';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(item);
      }
      return Array.from(groups.entries())
        .map(([gLabel, list]) => `<div class="text-[9.5px] font-semibold uppercase tracking-wider opacity-55 px-1 pt-1">${this.escapeHtml(gLabel)}</div>${list.map(renderRowHtml).join('')}`)
        .join('');
    };

    const inlineFilterHtml = showInlineFilter
      ? `<div class="pb-1 shrink-0"><input type="search" data-inv-inline-filter="${this.escapeHtml(inlineKey)}" value="${this.escapeHtml(inlineQuery)}" aria-label="Filtrar lista" placeholder="Filtrar (${activeFiltered.length})..." class="portal-input px-2 py-1 text-[10.5px]" /></div>`
      : '';

    box.innerHTML = `${inlineFilterHtml}${
      filteredInv.length
        ? renderListHtml()
        : `<div class="${compactEmpty ? 'text-[10px] opacity-45 text-center py-1.5 px-2' : 'text-[10.5px] opacity-55 text-center py-3 px-2'}">${this.escapeHtml(emptyText)}</div>`
    }`;

    const inlineFilterEl = box.querySelector?.('[data-inv-inline-filter]');
    if (inlineFilterEl) {
      inlineFilterEl.addEventListener('input', () => {
        const key = inlineFilterEl.dataset.invInlineFilter;
        const pos = inlineFilterEl.selectionStart;
        this._invInlineFilters[key] = inlineFilterEl.value;
        reRender();
        const searchRoot = box.isConnected ? box : document;
        const nextInput = searchRoot?.querySelector?.(`[data-inv-inline-filter="${CSS.escape(key)}"]`);
        if (nextInput) {
          nextInput.focus();
          if (typeof pos === 'number') nextInput.setSelectionRange(pos, pos);
        }
      });
    }

    const openInvMenu = (uid, cx, cy) => {
      const item = visibleInv.find((x) => x.uid === uid);
      if (!item) return;
      const isActive = item.active !== false;
      const { usageMode, maxUses } = normalizeItemUsage(item);
      const curUses = item.uses !== undefined ? Math.max(0, Math.trunc(Number(item.uses) || 0)) : maxUses;
      const actions = [
        {
          icon: 'eye',
          label: 'Ver detalle',
          onClick: () => {
            this.inspectingInvTokenId = tok.id;
            this.inspectingInvUid = item.uid;
            this.inspectingInvCategoryId = categoryId;
            reRender();
          }
        },
        {
          icon: 'zap',
          label: 'Usar / Tirar',
          onClick: () => {
            const msg = Service.useTokenInventoryItem(tok.id, item.uid);
            if (msg) this.showActionToast(msg);
          }
        },
        {
          icon: isActive ? 'eyeOff' : 'sparkles',
          label: isActive ? 'Desactivar' : 'Activar',
          onClick: () => Service.toggleTokenInventoryItemActive(tok.id, item.uid)
        }
      ];
      if (isGm) {
        actions.push({
          icon: 'edit',
          label: 'Editar en ficha',
          onClick: () => this.openTokenItemEditor?.(tok.id, item.uid)
        });
      }
      if (usageMode === 'charges' && curUses < maxUses) {
        actions.push({
          icon: 'sparkles',
          label: `Recargar (${maxUses}/${maxUses})`,
          onClick: () => {
            Service.rechargeTokenItem(tok.id, item.uid);
            this.showActionToast(`${item.name} recargado (${maxUses}/${maxUses}).`);
          }
        });
      }
      if (usageMode !== 'permanent') {
        actions.push(
          {
            icon: 'plus',
            label: usageMode === 'charges' ? '+1 carga' : '+1 uso',
            onClick: () => Service.adjustTokenItemUses(tok.id, item.uid, 1)
          },
          {
            icon: 'sliders',
            label: usageMode === 'charges' ? '-1 carga' : '-1 uso',
            onClick: () => Service.adjustTokenItemUses(tok.id, item.uid, -1)
          }
        );
      }
      actions.push({
        icon: 'trash',
        label: 'Quitar del inventario',
        danger: true,
        onClick: () => Service.removeTokenInventoryItem(tok.id, item.uid)
      });
      this.openListContextMenu(cx, cy, item.name, item.badge || 'Objeto', actions);
    };

    box.querySelectorAll('[data-inv-inspect]').forEach((row) => {
      const uid = row.dataset.invInspect || row.dataset.invUid;
      row.addEventListener('click', (e) => {
        if (e.target?.closest?.('[data-use-inv], [data-inv-menu]')) return;
        this.inspectingInvTokenId = tok.id;
        this.inspectingInvUid = uid;
        this.inspectingInvCategoryId = categoryId;
        reRender();
      });
    });

    box.querySelectorAll('[data-inv-uid]').forEach((row) => {
      const uid = row.dataset.invUid;
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openInvMenu(uid, e.clientX, e.clientY);
      });
      row.addEventListener('dragstart', (e) => {
        this.draggingInvUid = uid;
        row.classList.add('opacity-50');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', `inv:${uid}`);
        }
      });
      row.addEventListener('dragend', () => {
        this.draggingInvUid = null;
        row.classList.remove('opacity-50');
        box.querySelectorAll('[data-inv-uid]').forEach((r) => {
          r.style.borderTop = '';
          r.style.borderBottom = '';
        });
      });
      row.addEventListener('dragover', (e) => {
        if (!this.draggingInvUid || this.draggingInvUid === uid) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = row.getBoundingClientRect();
        const after = e.clientY >= rect.top + rect.height / 2;
        row.style.borderTop = after ? '' : '2px solid var(--accent-primary)';
        row.style.borderBottom = after ? '2px solid var(--accent-primary)' : '';
      });
      row.addEventListener('dragleave', () => {
        row.style.borderTop = '';
        row.style.borderBottom = '';
      });
      row.addEventListener('drop', (e) => {
        if (!this.draggingInvUid || this.draggingInvUid === uid) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = row.getBoundingClientRect();
        const after = e.clientY >= rect.top + rect.height / 2;
        const sourceUid = this.draggingInvUid;
        this.draggingInvUid = null;
        row.style.borderTop = '';
        row.style.borderBottom = '';
        Service.reorderTokenInventoryItem(tok.id, sourceUid, uid, after);
      });
    });

    box.querySelectorAll('[data-use-inv]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const msg = Service.useTokenInventoryItem(tok.id, btn.dataset.useInv);
        if (msg) this.showActionToast(msg);
      });
    });
    box.querySelectorAll('[data-inv-menu]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const r = btn.getBoundingClientRect();
        openInvMenu(btn.dataset.invMenu, r.right, r.bottom + 4);
      });
    });
  },

  renderSheetInventory(tok, sheetTab, isInvTab) {
    if (!this.els.sheetInventoryList || !tok) return;
    const activeInv = isInvTab ? sheetTab : 'equipment';
    this.renderItemCollectionInto(this.els.sheetInventoryList, tok, activeInv, {
      onReRender: () => this.renderSheetInventory(tok, sheetTab, isInvTab)
    });
  }
};
