/* ==========================================================================
   SYSTEM BLOCK BUILDER VIEW: CONSTRUCTOR POR BLOQUES, PESTAÑAS Y VISTA PREVIA
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { resolveSystemDisplayLabel } from '../utils/systemPackageModel.js?v=20261227a1';
import {
  BLOCK_BADGES,
  BlockInspectorViewMethods,
  SVG_ICONS
} from './blockInspectorView.js?v=20261227a1';
import { BlockSequenceEditorViewMethods } from './blockSequenceEditorView.js?v=20261227a1';

export { BLOCK_BADGES, SVG_ICONS };

const SIZE_BADGE_MAP = { '1/4': '¼', '1/3': '⅓', '1/2': '½', '2/3': '⅔', '1/1': 'Todo' };

export const SystemBlockBuilderViewMethods = {
  ...BlockInspectorViewMethods,
  ...BlockSequenceEditorViewMethods,

  renderDeleteTabWarning(tab) {
    const esc = (s) => this.escapeHtml(s);
    return this.confirmDeleteTabId === tab.id
      ? `<div class="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
          <span class="inline-flex items-center gap-1.5 text-rose-200 leading-snug">${SVG_ICONS.warn}<span>Si eliminás "${esc(tab.label)}", se perderán sus elementos.</span></span>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" data-sys-del-tab-confirm="${esc(tab.id)}" class="portal-btn px-2.5 py-1 rounded-lg text-[10.5px] font-semibold bg-rose-500/85 text-white hover:bg-rose-500">Eliminar</button>
            <button type="button" data-sys-del-tab-cancel class="portal-btn px-2.5 py-1 rounded-lg text-[10.5px] font-semibold portal-panel opacity-90">Cancelar</button>
          </div>
        </div>`
      : '';
  },

  renderTabOrderBtns(allTabs, tabId) {
    if (allTabs.length <= 1) return '';
    const esc = (s) => this.escapeHtml(s);
    const idx = allTabs.findIndex((t) => t.id === tabId);
    return `
      ${idx > 0 ? `<button type="button" data-sys-move-tab="${esc(tabId)}:-1" class="portal-btn portal-panel w-6 h-6 p-0 rounded-lg" title="Subir pestaña">${SVG_ICONS.arrowUp}</button>` : ''}
      ${idx < allTabs.length - 1 ? `<button type="button" data-sys-move-tab="${esc(tabId)}:1" class="portal-btn portal-panel w-6 h-6 p-0 rounded-lg" title="Bajar pestaña">${SVG_ICONS.arrowDown}</button>` : ''}
    `;
  },

  renderAddBlockPalette(zoneId, labelPrefix = 'Añadir:') {
    const esc = (s) => this.escapeHtml(s);
    const kinds = zoneId === 'header'
      ? ['number', 'resource', 'text']
      : ['number', 'resource', 'text', 'container'];
    return `
      <div class="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t" style="border-color: var(--hairline);">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[10px] opacity-60 mr-0.5">${esc(labelPrefix)}</span>
          ${kinds
            .map((kind) => {
              const info = BLOCK_BADGES[kind];
              return `<button type="button" data-sys-add-blk="${esc(zoneId)}:${kind}" class="portal-btn portal-panel px-2 py-0.5 rounded-lg text-[10px] font-medium gap-1"><span class="opacity-75">${info.icon}</span><span>${info.name}</span></button>`;
            })
            .join('')}
        </div>
        <button type="button" data-sys-add-row="${esc(zoneId)}" class="portal-btn portal-panel px-2 py-0.5 rounded-lg text-[10px] font-semibold opacity-85 hover:opacity-100" title="Agregar una nueva fila con casillas">+ Fila</button>
      </div>
    `;
  },

  renderBlockZone(state, zoneObj) {
    const esc = (s) => this.escapeHtml(s);
    const activeTypeId = Service.getActiveEditSheetTypeId();
    const allTabs = Selector.getSystemSheetTabs(state, activeTypeId);
    const blocks = Selector.getSystemSheetBlocks(state, activeTypeId);
    const zoneCount = blocks.filter((b) => (b.tabId || 'attrs') === zoneObj.id).length;
    const isPreviewActive = this.sysPreviewTabId === zoneObj.id;

    return `
      <div class="portal-settings-group">
        <div class="portal-settings-col">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <button type="button" data-sys-focus-tab="${esc(zoneObj.id)}" class="text-[10px] px-2 py-0.5 rounded-full font-medium shrink-0 transition-colors ${isPreviewActive ? 'portal-btn-accent' : 'portal-panel opacity-80 hover:opacity-100'}" title="Ver en vista previa">Fija · ${zoneCount}</button>
              <input type="text" data-sys-rename-tab="${esc(zoneObj.id)}" value="${esc(zoneObj.label)}" class="portal-input px-2.5 py-1 text-xs font-semibold flex-1 min-w-0" />
            </div>
            <div class="flex items-center gap-1 shrink-0">
              ${this.renderTabOrderBtns(allTabs, zoneObj.id)}
              <button type="button" data-sys-sum-tab="${esc(zoneObj.id)}" class="portal-btn px-2 h-6 rounded-lg text-[10.5px] font-semibold ${zoneObj.sumTotal ? 'portal-btn-accent' : 'portal-panel opacity-75'}" title="Mostrar Σ suma total de números">Σ</button>
              ${allTabs.length > 1 ? `<button type="button" data-sys-del-tab="${esc(zoneObj.id)}" class="portal-btn w-6 h-6 p-0 rounded-full text-rose-400 opacity-75 hover:opacity-100" title="Eliminar pestaña">${SVG_ICONS.close}</button>` : ''}
            </div>
          </div>
          ${this.renderDeleteTabWarning(zoneObj)}
        </div>
      </div>
    `;
  },

  renderTabItemCard(state, tab) {
    if (tab.mode === 'fixed') return this.renderBlockZone(state, tab, false);
    const esc = (s) => this.escapeHtml(s);
    const allTabs = Selector.getSystemSheetTabs(state, Service.getActiveEditSheetTypeId());
    return `
      <div class="portal-settings-group">
        <div class="portal-settings-col">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <span class="text-[10px] px-2 py-0.5 rounded-full font-medium shrink-0" style="background: var(--accent-soft); color: var(--accent-primary);">Complementos</span>
              <input type="text" data-sys-rename-tab="${esc(tab.id)}" value="${esc(tab.label)}" class="portal-input px-2.5 py-1 text-xs font-semibold flex-1 min-w-0" />
            </div>
            <div class="flex items-center gap-1 shrink-0">
              ${this.renderTabOrderBtns(allTabs, tab.id)}
              ${allTabs.length > 1 ? `<button type="button" data-sys-del-tab="${esc(tab.id)}" class="portal-btn w-6 h-6 p-0 rounded-full text-rose-400 opacity-75 hover:opacity-100" title="Eliminar pestaña">${SVG_ICONS.close}</button>` : ''}
            </div>
          </div>
          ${this.renderDeleteTabWarning(tab)}
          <span class="text-[10.5px] opacity-60">Acepta complementos arrastrados y aparece como destino en el Compendio.</span>
        </div>
      </div>
    `;
  },

  renderSheetTypesBar(state) {
    const esc = (s) => this.escapeHtml(s);
    const types = Selector.getSystemSheetTypes(state);
    const activeTypeId = Service.getActiveEditSheetTypeId();
    const activeType = types.find((t) => t.id === activeTypeId) || types[0];
    const showNewForm = Boolean(this.sysAddingSheetType);
    const createMode = this.sysNewSheetTypeMode === 'duplicate' ? 'duplicate' : 'empty';
    const confirmDel = this.confirmDeleteSheetTypeId === activeTypeId && activeTypeId !== 'default';

    return `
      <div class="flex flex-col gap-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="portal-settings-label">Tipos de ficha (${types.length})</span>
          <button type="button" data-sys-add-sheet-type class="portal-btn portal-panel px-2.5 py-1 rounded-lg text-[10.5px] font-semibold">
            ${showNewForm ? 'Cerrar' : '+ Nueva ficha'}
          </button>
        </div>
        <div class="portal-settings-group">
          <div class="portal-settings-col gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              ${types
                .map((t) => `<button type="button" data-sys-sheet-type="${esc(t.id)}" class="portal-block-pill ${t.id === activeTypeId ? 'is-active' : ''}">${esc(t.label)}</button>`)
                .join('')}
            </div>
            <div class="flex items-center gap-1.5 pt-1 border-t" style="border-color: var(--hairline);">
              <span class="text-[10.5px] opacity-60 shrink-0">Nombre:</span>
              <input type="text" data-sys-rename-sheet-type="${esc(activeTypeId)}" value="${esc(activeType.label)}" class="portal-input px-2.5 py-1 text-xs font-semibold flex-1 min-w-0" />
              ${
                activeTypeId !== 'default'
                  ? `<button type="button" data-sys-del-sheet-type="${esc(activeTypeId)}" class="portal-btn w-7 h-7 p-0 rounded-full text-rose-400 opacity-75 hover:opacity-100 shrink-0" title="Eliminar tipo de ficha">${SVG_ICONS.close}</button>`
                  : ''
              }
            </div>
            ${
              confirmDel
                ? `<div class="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                    <span class="inline-flex items-center gap-1.5 text-rose-200 leading-snug">${SVG_ICONS.warn}<span>Los tokens con "${esc(activeType.label)}" pasarán a la ficha base.</span></span>
                    <div class="flex items-center gap-1 shrink-0">
                      <button type="button" data-sys-del-sheet-type-confirm="${esc(activeTypeId)}" class="portal-btn px-2.5 py-1 rounded-lg text-[10.5px] font-semibold bg-rose-500/85 text-white hover:bg-rose-500">Eliminar</button>
                      <button type="button" data-sys-del-sheet-type-cancel class="portal-btn px-2.5 py-1 rounded-lg text-[10.5px] font-semibold portal-panel opacity-90">Cancelar</button>
                    </div>
                  </div>`
                : ''
            }
            ${
              showNewForm
                ? `<form id="sysAddSheetTypeForm" class="flex flex-col gap-1.5 pt-1.5 border-t" style="border-color: var(--hairline);">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <input type="text" id="inpSysNewSheetTypeName" value="${esc(this.sysNewSheetTypeDraftName || '')}" placeholder="Ej. Enemigo, PNJ, Vehículo..." required class="portal-input flex-1 min-w-[150px] px-2.5 py-1 text-xs" />
                      <div class="portal-seg grid grid-cols-2 text-[10.5px]">
                        <button type="button" data-sys-new-sheet-mode="empty" class="portal-seg-btn px-2 py-1 font-semibold ${createMode === 'empty' ? 'is-active' : ''}">Vacía</button>
                        <button type="button" data-sys-new-sheet-mode="duplicate" class="portal-seg-btn px-2 py-1 font-semibold ${createMode === 'duplicate' ? 'is-active' : ''}">Duplicar</button>
                      </div>
                      <button type="submit" class="portal-btn portal-btn-accent px-3 py-1 rounded-xl text-[11px] font-semibold shrink-0">Crear</button>
                    </div>
                  </form>`
                : ''
            }
          </div>
        </div>
      </div>
    `;
  },

  renderGenericSheetPane(state) {
    const activeTypeId = Service.getActiveEditSheetTypeId();
    const allTabs = Selector.getSystemSheetTabs(state, activeTypeId);
    return `
      ${this.renderSheetTypesBar(state)}

      <div class="flex flex-col gap-2">
        <span class="portal-settings-label">Pestañas de la ficha (${allTabs.length})</span>
        <div class="portal-settings-group">
          <form id="sysAddTabForm" class="portal-settings-col">
            <div class="flex flex-wrap items-center gap-1.5">
              <input type="text" id="inpSysNewTabName" placeholder="Nueva pestaña (ej. Disciplinas, Magia...)" required class="portal-input flex-1 min-w-[160px] px-2.5 py-1.5 text-xs" />
              <button type="submit" class="portal-btn portal-btn-accent px-3 py-1.5 rounded-xl text-[11px] font-semibold shrink-0">+ Crear</button>
            </div>
          </form>
        </div>
        <div class="flex flex-col gap-2">${allTabs.map((t) => this.renderTabItemCard(state, t)).join('')}</div>
      </div>
    `;
  },

  renderLivePreview(state) {
    const esc = (s) => this.escapeHtml(s);
    const activeTypeId = Service.getActiveEditSheetTypeId();
    const allTabs = Selector.getSystemSheetTabs(state, activeTypeId);
    const blocks = Selector.getSystemSheetBlocks(state, activeTypeId);
    const fixedTargets = [{ id: 'header', label: 'Vista Fija' }, ...allTabs.filter((t) => t.mode === 'fixed')];
    const selectedBlk = blocks.find((b) => b.id === this.selectedSysBlockId) || null;
    const unlocked = !Service.isSystemLocked();
    const activePreviewTab = allTabs.find((t) => t.id === this.sysPreviewTabId) || allTabs[0] || null;
    const baseTok = state.tokens?.find((t) => t.id === state.selectedTokenId) || state.tokens?.[0];
    const previewTitle = baseTok?.name || 'Kaelen (Ejemplo)';
    const previewInitials = previewTitle.trim().slice(0, 2).toUpperCase() || 'KA';

    return `
      <div class="flex flex-col gap-2">
        <span class="portal-settings-label">Editor visual de ficha</span>
        <div class="portal-settings-group flex flex-col">
          <div class="portal-settings-row">
            <div class="flex items-center gap-2.5 min-w-0">
              <div class="w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center text-xs font-bold text-white shrink-0">${esc(previewInitials)}</div>
              <div class="min-w-0">
                <div class="text-xs font-bold leading-tight truncate">${esc(previewTitle)}</div>
                <div class="text-[10.5px] opacity-60 truncate">${esc(resolveSystemDisplayLabel(state.systemConfig, state.room?.moduleTitle || 'Sistema Genérico'))}</div>
              </div>
            </div>
            <span class="text-[10px] opacity-55 shrink-0">Toca un bloque para editar · Arrastra entre casillas</span>
          </div>
          <div class="p-3 border-t flex flex-col gap-2.5" style="border-color: var(--hairline);">
            <div id="sysPreviewHeaderBlocks" class="select-none"></div>
            ${unlocked ? this.renderAddBlockPalette('header', 'Cabecera:') : ''}
            ${
              allTabs.length
                ? `<div class="portal-seg flex flex-wrap gap-1 p-1 rounded-xl">
                    ${allTabs
                      .map((t) => `<button type="button" data-sys-preview-tab="${esc(t.id)}" class="portal-seg-btn flex-1 min-w-[72px] px-2 py-1 text-[10.5px] font-semibold truncate ${activePreviewTab?.id === t.id ? 'is-active' : ''}">${esc(t.label)}</button>`)
                      .join('')}
                  </div>`
                : ''
            }
            <div id="sysPreviewTabBody" class="select-none">
              ${
                activePreviewTab?.mode === 'items'
                  ? `<div class="flex flex-col gap-1.5 text-[11px]">
                      <div class="portal-subpanel rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 opacity-80">
                        <span class="font-semibold">Ejemplo de complemento</span>
                        <span class="text-[10px] opacity-60">Arrastrado del Compendio</span>
                      </div>
                    </div>`
                  : ''
              }
            </div>
            ${unlocked && activePreviewTab?.mode === 'fixed' ? this.renderAddBlockPalette(activePreviewTab.id, 'Añadir:') : ''}
          </div>
        </div>
        ${unlocked && selectedBlk ? this.renderBlockInspector(state, selectedBlk, fixedTargets) : ''}
      </div>
    `;
  },

  annotatePreviewBlocks(containerEl, zoneId = 'attrs') {
    if (!containerEl) return;
    const esc = (s) => this.escapeHtml(s);
    const unlocked = !Service.isSystemLocked();
    containerEl.querySelectorAll('[data-blk-id]').forEach((card) => {
      const blkId = card.dataset.blkId;
      if (!blkId) return;
      card.setAttribute('data-sys-preview-blk', blkId);
      card.classList.add(unlocked ? 'cursor-grab' : 'cursor-pointer', 'transition-all');
      if (unlocked) card.setAttribute('draggable', 'true');
      if (this.selectedSysBlockId === blkId) {
        card.style.outline = '1.5px solid var(--accent-primary)';
        card.style.outlineOffset = '1px';
      }
    });
    if (unlocked) {
      const layouts = [
        ['100', '1'],
        ['50-50', '½·½'],
        ['33-67', '⅓·⅔'],
        ['67-33', '⅔·⅓'],
        ['33-33-33', '⅓·⅓·⅓']
      ];
      const activeTypeId = Service.getActiveEditSheetTypeId();
      const rowMetaMap = new Map(
        Selector.getSystemSheetRows(Service.state, activeTypeId).map((r) => [r.id, r])
      );
      const bandEls = Array.from(containerEl.querySelectorAll('[data-sheet-band-id]'));
      bandEls.forEach((bandEl, idx) => {
        const rowId = bandEl.dataset.sheetBandId;
        const curLayout = bandEl.dataset.sheetBandLayout || '50-50';
        const rowMeta = rowMetaMap.get(rowId);
        const bar = document.createElement('div');
        bar.className = 'portal-band-bar';
        bar.innerHTML = `
          <div class="flex flex-wrap items-center gap-1 min-w-0">
            <span class="text-[9px] uppercase tracking-wider opacity-60 font-semibold mr-0.5">Fila</span>
            ${layouts
              .map(([k, lbl]) => `<button type="button" data-sys-row-layout="${esc(zoneId)}:${esc(rowId)}:${k}" class="portal-btn px-1.5 py-0.5 text-[9.5px] font-semibold ${curLayout === k ? 'portal-btn-accent' : 'portal-panel opacity-75'}">${lbl}</button>`)
              .join('')}
            <input type="text" data-sys-row-title="${esc(zoneId)}:${esc(rowId)}" value="${esc(rowMeta?.title || '')}" placeholder="Título sección..." class="portal-input px-1.5 py-0.5 text-[9.5px] w-28 min-w-0" title="Título opcional de sección para esta fila" />
            <button type="button" data-sys-row-collapsible="${esc(zoneId)}:${esc(rowId)}" class="portal-btn px-1.5 py-0.5 text-[9.5px] font-semibold ${rowMeta?.collapsible ? 'portal-btn-accent' : 'portal-panel opacity-75'}" title="Hacer esta sección plegable en la ficha">Plegable</button>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            ${idx > 0 ? `<button type="button" data-sys-row-move="${esc(zoneId)}:${esc(rowId)}:-1" class="portal-btn portal-panel w-5 h-5 p-0 flex items-center justify-center opacity-75 hover:opacity-100" title="Subir fila">${SVG_ICONS.arrowUp}</button>` : ''}
            ${idx < bandEls.length - 1 ? `<button type="button" data-sys-row-move="${esc(zoneId)}:${esc(rowId)}:1" class="portal-btn portal-panel w-5 h-5 p-0 flex items-center justify-center opacity-75 hover:opacity-100" title="Bajar fila">${SVG_ICONS.arrowDown}</button>` : ''}
            ${bandEls.length > 1 ? `<button type="button" data-sys-row-del="${esc(zoneId)}:${esc(rowId)}" class="portal-btn portal-panel w-5 h-5 p-0 flex items-center justify-center text-rose-400 opacity-75 hover:opacity-100" title="Eliminar fila">${SVG_ICONS.close}</button>` : ''}
          </div>
        `;
        bandEl.parentNode?.insertBefore(bar, bandEl);
      });
    }
  },

  bindSystemBlockBuilderEvents(body) {
    if (!body) return;

    body.querySelectorAll('[data-sys-sheet-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sysModalSection = 'sheet';
        this.selectedSysBlockId = null;
        this.confirmDeleteSheetTypeId = null;
        Service.setActiveEditSheetType(btn.dataset.sysSheetType);
        const tabs = Selector.getSystemSheetTabs(Service.state, Service.getActiveEditSheetTypeId());
        this.sysPreviewTabId = tabs[0]?.id || 'attrs';
        this.renderSystemModal(Service.state);
      });
    });
    body.querySelector('[data-sys-add-sheet-type]')?.addEventListener('click', () => {
      this.sysModalSection = 'sheet';
      this.sysAddingSheetType = !this.sysAddingSheetType;
      if (!this.sysAddingSheetType) this.sysNewSheetTypeDraftName = '';
      this.renderSystemModal(Service.state);
      if (this.sysAddingSheetType) {
        body.querySelector('#inpSysNewSheetTypeName')?.focus();
      }
    });
    body.querySelector('#inpSysNewSheetTypeName')?.addEventListener('input', (e) => {
      this.sysNewSheetTypeDraftName = e.target.value;
    });
    body.querySelectorAll('[data-sys-new-sheet-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const curInp = body.querySelector('#inpSysNewSheetTypeName');
        if (curInp) this.sysNewSheetTypeDraftName = curInp.value;
        this.sysNewSheetTypeMode = btn.dataset.sysNewSheetMode === 'duplicate' ? 'duplicate' : 'empty';
        this.renderSystemModal(Service.state);
      });
    });
    body.querySelector('#sysAddSheetTypeForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = body.querySelector('#inpSysNewSheetTypeName')?.value.trim();
      if (!name) return;
      const mode = this.sysNewSheetTypeMode === 'duplicate' ? 'duplicate' : 'empty';
      const fromId = Service.getActiveEditSheetTypeId();
      this.sysAddingSheetType = false;
      this.sysNewSheetTypeDraftName = '';
      this.selectedSysBlockId = null;
      this.sysModalSection = 'sheet';
      const created = Service.addSystemSheetType(name, { mode, fromId });
      if (created) {
        this.sysPreviewTabId = created.sheetTabs?.[0]?.id || 'attrs';
        this.renderSystemModal(Service.state);
      }
    });
    body.querySelectorAll('[data-sys-rename-sheet-type]').forEach((inp) => {
      inp.addEventListener('change', () => {
        if (inp.value.trim()) {
          Service.renameSystemSheetType(inp.dataset.sysRenameSheetType, inp.value.trim());
        }
      });
    });
    body.querySelectorAll('[data-sys-del-sheet-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.sysDelSheetType;
        this.sysModalSection = 'sheet';
        this.confirmDeleteSheetTypeId = this.confirmDeleteSheetTypeId === id ? null : id;
        this.renderSystemModal(Service.state);
      });
    });
    body.querySelectorAll('[data-sys-del-sheet-type-confirm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.sysDelSheetTypeConfirm;
        this.sysModalSection = 'sheet';
        this.confirmDeleteSheetTypeId = null;
        this.selectedSysBlockId = null;
        Service.removeSystemSheetType(id);
      });
    });
    body.querySelectorAll('[data-sys-del-sheet-type-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.confirmDeleteSheetTypeId = null;
        this.renderSystemModal(Service.state);
      });
    });

    body.querySelector('#sysAddTabForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = body.querySelector('#inpSysNewTabName')?.value.trim();
      const mode = body.querySelector('#selSysNewTabMode')?.value || 'fixed';
      if (name) {
        this.sysModalSection = 'sheet';
        const created = Service.addSystemCustomTab(name, mode);
        if (created) {
          this.sysPreviewTabId = created.id;
          this.renderSystemModal(Service.state);
        }
      }
    });
    body.querySelectorAll('[data-sys-move-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [tabId, dir] = btn.dataset.sysMoveTab.split(':');
        this.sysModalSection = 'sheet';
        Service.moveSystemTabOrder(tabId, Number(dir));
      });
    });
    body.querySelectorAll('[data-sys-rename-tab]').forEach((inp) => {
      inp.addEventListener('change', () => Service.renameSystemCustomTab(inp.dataset.sysRenameTab, inp.value));
    });
    body.querySelectorAll('[data-sys-sum-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sysModalSection = 'sheet';
        Service.toggleSystemCustomTabSum(btn.dataset.sysSumTab);
      });
    });
    body.querySelectorAll('[data-sys-del-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.sysDelTab;
        this.sysModalSection = 'sheet';
        this.confirmDeleteTabId = this.confirmDeleteTabId === id ? null : id;
        this.renderSystemModal(Service.state);
      });
    });
    body.querySelectorAll('[data-sys-del-tab-confirm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.sysDelTabConfirm;
        this.sysModalSection = 'sheet';
        this.confirmDeleteTabId = null;
        Service.removeSystemCustomTab(id);
      });
    });
    body.querySelectorAll('[data-sys-del-tab-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.confirmDeleteTabId = null;
        this.renderSystemModal(Service.state);
      });
    });

    body.querySelectorAll('[data-sys-preview-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sysPreviewTabId = btn.dataset.sysPreviewTab;
        this.renderSystemModal(Service.state);
      });
    });
    body.querySelectorAll('[data-sys-focus-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sysPreviewTabId = btn.dataset.sysFocusTab;
        this.renderSystemModal(Service.state);
      });
    });

    const selectBlock = (id, requireSheetMatch = false) => {
      const shouldClear = this.selectedSysBlockId === id && (!requireSheetMatch || this.sysModalSection === 'sheet');
      this.selectedSysBlockId = shouldClear ? null : id;
      this.sysModalSection = 'sheet';
      const blk = Selector.getSystemSheetBlocks(Service.state, Service.getActiveEditSheetTypeId()).find((b) => b.id === id);
      if (this.selectedSysBlockId && blk?.tabId && blk.tabId !== 'header') {
        this.sysPreviewTabId = blk.tabId;
      }
      this.renderSystemModal(Service.state);
    };

    let dragSourceId = null;
    let suppressClickUntil = 0;
    const clearSlotDropIndicators = () => {
      body.querySelectorAll('.portal-slot-drop').forEach((el) => el.classList.remove('portal-slot-drop'));
      body.querySelectorAll('.portal-blk-drop-before').forEach((el) => el.classList.remove('portal-blk-drop-before'));
    };

    if (!Service.isSystemLocked()) {
      body.querySelectorAll('[data-sys-preview-blk]').forEach((card) => {
        const blkId = card.dataset.sysPreviewBlk;
        card.addEventListener('dragstart', (e) => {
          dragSourceId = blkId;
          card.classList.add('portal-blk-dragging');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', blkId);
          }
        });
        card.addEventListener('dragend', () => {
          dragSourceId = null;
          suppressClickUntil = Date.now() + 180;
          card.classList.remove('portal-blk-dragging');
          clearSlotDropIndicators();
        });
      });

      body.querySelectorAll('[data-sys-slot]').forEach((slotEl) => {
        const [targetTabId, targetRowId, colStr] = String(slotEl.dataset.sysSlot || '').split(':');
        const targetCol = Number(colStr) || 0;

        slotEl.addEventListener('dragover', (e) => {
          const src = dragSourceId || e.dataTransfer?.getData('text/plain');
          if (!src) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
          clearSlotDropIndicators();
          slotEl.classList.add('portal-slot-drop');
          const hoverCard = e.target?.closest?.('[data-sys-preview-blk]');
          if (hoverCard && hoverCard.dataset.sysPreviewBlk !== src && slotEl.contains(hoverCard)) {
            const rect = hoverCard.getBoundingClientRect();
            if (rect.height > 0 && (e.clientY - rect.top) < rect.height * 0.5) {
              hoverCard.classList.add('portal-blk-drop-before');
            }
          }
        });

        slotEl.addEventListener('dragleave', (e) => {
          if (e.relatedTarget && slotEl.contains(e.relatedTarget)) return;
          slotEl.classList.remove('portal-slot-drop');
          slotEl.querySelectorAll('.portal-blk-drop-before').forEach((el) => el.classList.remove('portal-blk-drop-before'));
        });

        slotEl.addEventListener('drop', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const src = dragSourceId || e.dataTransfer?.getData('text/plain');
          let beforeBlockId = null;
          const hoverCard = e.target?.closest?.('[data-sys-preview-blk]');
          if (hoverCard && hoverCard.dataset.sysPreviewBlk !== src && slotEl.contains(hoverCard)) {
            const rect = hoverCard.getBoundingClientRect();
            if (rect.height > 0 && (e.clientY - rect.top) < rect.height * 0.5) {
              beforeBlockId = hoverCard.dataset.sysPreviewBlk;
            }
          }
          dragSourceId = null;
          suppressClickUntil = Date.now() + 180;
          clearSlotDropIndicators();
          body.querySelectorAll('.portal-blk-dragging').forEach((el) => el.classList.remove('portal-blk-dragging'));
          if (src) {
            this.sysModalSection = 'sheet';
            Service.moveSystemBlockToSlot(src, targetTabId, targetRowId, targetCol, beforeBlockId);
          }
        });
      });

      body.querySelectorAll('[data-sys-add-row]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sysModalSection = 'sheet';
          Service.addSystemRow(btn.dataset.sysAddRow, '50-50');
        });
      });
      body.querySelectorAll('[data-sys-row-layout]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [zoneId, rowId, layout] = btn.dataset.sysRowLayout.split(':');
          this.sysModalSection = 'sheet';
          Service.setSystemRowLayout(zoneId, rowId, layout);
        });
      });
      body.querySelectorAll('[data-sys-row-move]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [zoneId, rowId, dir] = btn.dataset.sysRowMove.split(':');
          this.sysModalSection = 'sheet';
          Service.moveSystemRowOrder(zoneId, rowId, Number(dir));
        });
      });
      body.querySelectorAll('[data-sys-row-del]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [zoneId, rowId] = btn.dataset.sysRowDel.split(':');
          this.sysModalSection = 'sheet';
          Service.removeSystemRow(zoneId, rowId);
        });
      });
      body.querySelectorAll('[data-sys-row-title]').forEach((inp) => {
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            inp.blur();
          }
        });
        inp.addEventListener('change', () => {
          const [zoneId, rowId] = inp.dataset.sysRowTitle.split(':');
          this.sysModalSection = 'sheet';
          Service.updateSystemRowMeta(zoneId, rowId, { title: inp.value });
        });
      });
      body.querySelectorAll('[data-sys-row-collapsible]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [zoneId, rowId] = btn.dataset.sysRowCollapsible.split(':');
          const rows = Selector.getSystemSheetRows(Service.state, Service.getActiveEditSheetTypeId());
          const curRow = rows.find((r) => r.id === rowId);
          this.sysModalSection = 'sheet';
          Service.updateSystemRowMeta(zoneId, rowId, { collapsible: !curRow?.collapsible });
        });
      });
    }

    body.querySelectorAll('[data-sys-preview-blk]').forEach((card) => {
      card.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (Date.now() < suppressClickUntil) return;
        selectBlock(card.dataset.sysPreviewBlk, true);
      }, { capture: true });
    });

    body.querySelectorAll('[data-sys-pick-blk]').forEach((btn) => {
      btn.addEventListener('click', () => selectBlock(btn.dataset.sysPickBlk, false));
    });
    body.querySelectorAll('[data-sys-add-blk]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [tabId, kind] = btn.dataset.sysAddBlk.split(':');
        this.sysModalSection = 'sheet';
        if (tabId && tabId !== 'header') this.sysPreviewTabId = tabId;
        const created = Service.addSystemBlock(kind, { tabId });
        if (created) {
          this.selectedSysBlockId = created.id;
          this.renderSystemModal(Service.state);
        }
      });
    });

    const insp = body.querySelector('[data-blk-inspector]');
    if (insp) {
      this.bindBlockInspectorEvents(insp, insp.dataset.blkInspector);
    }
  }
};
