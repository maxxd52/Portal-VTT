/* ==========================================================================
   COMPENDIUM FORMS VIEW: ICON PICKER, PALETAS DE COLOR Y FORMULA CHIPS
   ========================================================================== */

import { COMPENDIUM_ITEMS, COMPENDIUM_MAPS } from '../data/compendium.js?v=20261224c2';
import { Selector } from '../core/selector.js?v=20261224c2';
import { Service } from '../core/service.js?v=20261224c2';
import { normalizeGridConfig } from '../utils/gridGeometry.js?v=20261224c2';
import { metersToDisplayValue, normalizeSceneLighting } from '../utils/lightingModel.js?v=20261224c2';
import { clampTokenSize } from '../utils/tokenTemplateSync.js?v=20261224c2';
import { groupCompendiumItemsForPicker } from '../utils/pickerModel.js?v=20261224c2';

const CURATED_COLORS = [
  ['#ef4444', 'Rojo'],
  ['#f97316', 'Naranja'],
  ['#d97706', 'Ámbar'],
  ['#65a30d', 'Lima'],
  ['#10b981', 'Esmeralda'],
  ['#0891b2', 'Cian'],
  ['#3b82f6', 'Azul'],
  ['#6366f1', 'Índigo'],
  ['#8b5cf6', 'Violeta'],
  ['#c026d3', 'Fucsia'],
  ['#db2777', 'Rosa'],
  ['#64748b', 'Acero']
];

const ITEM_COLORS = [
  ['#ef4444', 'Rojo'],
  ['#f97316', 'Naranja'],
  ['#eab308', 'Dorado'],
  ['#d97706', 'Ámbar'],
  ['#65a30d', 'Lima'],
  ['#10b981', 'Esmeralda'],
  ['#14b8a6', 'Turquesa'],
  ['#0891b2', 'Cian'],
  ['#3b82f6', 'Azul'],
  ['#6366f1', 'Índigo'],
  ['#8b5cf6', 'Violeta'],
  ['#c026d3', 'Fucsia'],
  ['#db2777', 'Rosa'],
  ['#be123c', 'Carmesí'],
  ['#64748b', 'Acero'],
  ['#e2e8f0', 'Perla']
];

export const CompendiumFormsViewMethods = {
  renderCustomItemIconGrid() {
    const grid = this.els.customItemIconGrid;
    const activeColor = this.selectedItemColor || '#8b5cf6';
    const curIcon = this.selectedItemIcon && this.itemIconDefs[this.selectedItemIcon] ? this.selectedItemIcon : 'shield';
    const isOpen = grid ? !grid.classList.contains('hidden') : false;
    if (this.els.btnToggleItemIconPicker) {
      this.els.btnToggleItemIconPicker.innerHTML = `
        <span class="w-11 h-11 rounded-xl flex items-center justify-center border transition-colors" style="background:${activeColor}26; color:${activeColor}; border-color:${activeColor}55;">
          ${this.renderItemIconSvg(curIcon, 'w-6 h-6', 2.2)}
        </span>
        <span class="flex flex-col items-center justify-center gap-0.5 pr-1 opacity-75">
          <svg class="w-3 h-3 transition-transform ${isOpen ? 'rotate-180' : ''}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"/></svg>
        </span>
      `;
    }
    if (!grid) return;
    grid.innerHTML = Object.entries(this.itemIconDefs)
      .map(([key, [title]]) => {
        const active = curIcon === key;
        return `<button type="button" data-item-icon="${key}" title="${title}" class="portal-seg-btn portal-subpanel h-7 p-0 flex items-center justify-center rounded-lg ${active ? 'is-active' : ''}" style="${active ? `color:${activeColor};` : ''}">${this.renderItemIconSvg(key, 'w-4 h-4', 2.1)}</button>`;
      })
      .join('');
    grid.querySelectorAll('[data-item-icon]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedItemIcon = btn.dataset.itemIcon;
        grid.classList.add('hidden');
        this.renderCustomItemIconGrid();
      });
    });
  },

  renderColorSwatchGrid(grid, selectedColor, onSelect, palette = CURATED_COLORS) {
    if (!grid) return;
    const activeHex = (selectedColor || '#8b5cf6').toLowerCase();
    grid.innerHTML = palette.map(([hex, label]) => {
      const active = activeHex === hex.toLowerCase();
      return `<button type="button" data-swatch-color="${hex}" title="${label}" aria-label="${label}" class="w-5 h-5 rounded-full transition-transform ${active ? 'scale-110 ring-2 ring-white/90' : 'opacity-80 hover:opacity-100 hover:scale-105'}" style="background:${hex};"></button>`;
    }).join('');
    grid.querySelectorAll('[data-swatch-color]').forEach((btn) => {
      btn.addEventListener('click', () => onSelect(btn.dataset.swatchColor));
    });
  },

  renderCustomColorGrids() {
    this.renderColorSwatchGrid(this.els.customTokenColorGrid, this.selectedTokenColor, (hex) => {
      this.selectedTokenColor = hex;
      this.renderCustomColorGrids();
      this.renderCustomTokenPreview?.();
    });
    this.renderColorSwatchGrid(this.els.customItemColorGrid, this.selectedItemColor, (hex) => {
      this.selectedItemColor = hex;
      this.renderCustomColorGrids();
      this.renderCustomItemIconGrid();
    }, ITEM_COLORS);
  },

  serializeFormulaTokens() {
    if (!Array.isArray(this.formulaTokens) || this.formulaTokens.length === 0) return '';
    return this.formulaTokens
      .map((t, idx) => {
        if (t.type === 'die') return `${idx > 0 ? '+ ' : ''}${t.count}d${t.sides}`;
        if (t.type === 'stat') return `${idx > 0 ? '+ ' : ''}@${t.key}`;
        const v = Number(t.value) || 0;
        if (v < 0) return `- ${Math.abs(v)}`;
        return `${idx > 0 ? '+ ' : ''}${v}`;
      })
      .join(' ')
      .trim();
  },

  loadFormulaToTokens(str) {
    this.formulaTokens = [];
    const raw = String(str || '').trim();
    if (!raw) {
      this.renderFormulaChips();
      return;
    }
    const parts = raw.replace(/\s+/g, '').match(/[+-]?(?:\d*d\d+|@[a-z]+|\d+)/gi) || [];
    for (const part of parts) {
      const dieMatch = part.match(/^\+?(\d*)d(\d+)$/i);
      if (dieMatch) {
        this.formulaTokens.push({ type: 'die', count: Number(dieMatch[1]) || 1, sides: Number(dieMatch[2]) });
        continue;
      }
      const statMatch = part.match(/^\+?@([a-z]+)$/i);
      if (statMatch) {
        const key = statMatch[1].toLowerCase();
        this.formulaTokens.push({ type: 'stat', key, label: key.toUpperCase() });
        continue;
      }
      const num = Number(part);
      if (Number.isFinite(num) && num !== 0) {
        this.formulaTokens.push({ type: 'flat', value: num });
      }
    }
    this.renderFormulaChips();
  },

  renderFormulaChips() {
    const box = this.els.formulaChipsPreview;
    if (!box) return;
    if (!this.formulaTokens.length) {
      box.innerHTML = `<span class="text-[10px] opacity-50">Toca dados o atributos abajo...</span>`;
      return;
    }
    box.innerHTML = this.formulaTokens
      .map((t, idx) => {
        const text =
          t.type === 'die'
            ? `${t.count}d${t.sides}`
            : t.type === 'stat'
              ? t.label
              : t.value >= 0
                ? `+${t.value}`
                : `${t.value}`;
        const plusPrefix = idx > 0 && !(t.type === 'flat') ? '<span class="opacity-45 text-[10px]">+</span>' : '';
        return `${plusPrefix}<button type="button" data-fb-rm="${idx}" class="portal-seg-btn is-active px-1.5 py-0.5 rounded-full text-[10px] font-mono-tech flex items-center gap-1" title="Quitar">${text}<span class="opacity-60">×</span></button>`;
      })
      .join('');
    box.querySelectorAll('[data-fb-rm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.fbRm);
        const target = this.formulaTokens[idx];
        if (!target) return;
        if (target.type === 'die' && target.count > 1) target.count -= 1;
        else this.formulaTokens.splice(idx, 1);
        this.renderFormulaChips();
      });
    });
  },

  setCustomTokenDetailsOpen(open) {
    const isOpen = Boolean(open);
    this.els.customTokenDetailsBody?.classList.toggle('hidden', !isOpen);
    this.els.customTokenDetailsBody?.classList.toggle('flex', isOpen);
    this.els.customTokenDetailsToggle?.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    if (this.els.customTokenDetailsChevron) {
      this.els.customTokenDetailsChevron.textContent = isOpen ? '▾' : '▸';
    }
  },

  setCustomTokenItemsPickerOpen(open) {
    const isOpen = Boolean(open);
    this.customTokenItemsPickerOpen = isOpen;
    this.els.customTokenItemsPicker?.classList.toggle('hidden', !isOpen);
    this.els.customTokenItemsPicker?.classList.toggle('flex', isOpen);
    this.els.btnToggleCustomTokenItemsPicker?.classList.toggle('portal-btn-accent', isOpen);
    this.els.btnToggleCustomTokenItemsPicker?.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    if (isOpen) {
      this.renderCustomTokenItemsPickerList(Service.state);
      this.els.inpCustomTokenItemSearch?.focus();
    } else {
      this.customTokenItemsPickerQuery = '';
      if (this.els.inpCustomTokenItemSearch) this.els.inpCustomTokenItemSearch.value = '';
    }
  },

  syncCustomTokenSizeSeg() {
    const size = clampTokenSize(this.selectedTokenSize, 1);
    this.selectedTokenSize = size;
    this.els.customTokenSizeSeg?.querySelectorAll('[data-token-size]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.tokenSize) === size);
    });
  },

  syncCustomTokenAllyHint() {
    const mode = this.selectedTokenAlly === 'enemy' ? 'enemy' : 'ally';
    this.selectedTokenAlly = mode;
    this.els.customTokenAllySeg?.querySelectorAll('[data-token-ally]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tokenAlly === mode);
    });
    const el = this.els.lblCustomTokenAllyHint;
    if (!el) return;
    el.textContent =
      mode === 'ally'
        ? 'Protagonista: identidad única que conserva HP y equipo en partida.'
        : 'Secundario: molde fijo que crea instancias independientes en cada despliegue.';
  },

  syncCustomItemUsageSeg(applyDefaultCount = false) {
    const mode = ['consumable', 'charges'].includes(this.selectedItemUsageMode)
      ? this.selectedItemUsageMode
      : 'permanent';
    this.selectedItemUsageMode = mode;
    this.els.customItemUsageSeg?.querySelectorAll('[data-item-usage]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.itemUsage === mode);
    });
    const showCount = mode !== 'permanent';
    this.els.customItemUsageCountRow?.classList.toggle('hidden', !showCount);
    this.els.customItemUsageCountRow?.classList.toggle('flex', showCount);
    if (this.els.lblCustomItemUsageHint) {
      this.els.lblCustomItemUsageHint.textContent =
        mode === 'charges'
          ? 'Cargas máximas (recargable al llegar a 0)'
          : 'Usos disponibles (se elimina al llegar a 0)';
    }
    if (applyDefaultCount && this.els.inpCustomItemMaxUses) {
      this.els.inpCustomItemMaxUses.value = mode === 'charges' ? '3' : '1';
    }
    if (!showCount && this.activeFormulaHelperKey === 'item:maxUses') {
      this.activeFormulaHelperKey = null;
    }
    this.renderMaxUsesFormulaHelper?.();
  },

  renderCustomTokenStatsGrid(state, presetStats = null) {
    const grid = this.els.customTokenStatsGrid;
    if (!grid) return;
    const defs = Selector.getSheetStatsDef(state);
    const statList = defs.length > 0 ? defs.slice(0, 9) : [
      { key: 'str', label: 'FUE' },
      { key: 'dex', label: 'DES' },
      { key: 'con', label: 'CON' },
      { key: 'int', label: 'INT' },
      { key: 'wis', label: 'SAB' },
      { key: 'cha', label: 'CAR' }
    ];
    const currentVals = {};
    if (!presetStats) {
      grid.querySelectorAll('[data-custom-stat-key]').forEach((inp) => {
        currentVals[inp.dataset.customStatKey] = Number(inp.value) || 0;
      });
    }
    const esc = (s) => this.escapeHtml(s);
    grid.innerHTML = statList
      .map((def, idx) => {
        const val = presetStats
          ? Number(presetStats[def.key] ?? 0)
          : currentVals[def.key] !== undefined
            ? currentVals[def.key]
            : idx < 3
              ? 1
              : 0;
        return `
          <label class="portal-input px-1.5 py-1 flex flex-col items-center text-[9px]">
            <span class="opacity-55 truncate max-w-full">${esc(def.label || def.key.toUpperCase())}</span>
            <input type="number" data-custom-stat-key="${esc(def.key)}" value="${val}" min="-99" max="999" class="portal-num-input w-full text-[11px] font-semibold" />
          </label>
        `;
      })
      .join('');
  },

  getAvailableCompendiumItems(state) {
    return {
      custom: Array.isArray(state.customItems) ? state.customItems : [],
      base: COMPENDIUM_ITEMS
    };
  },

  renderCustomTokenItemsPickerList(state) {
    const listEl = this.els.customTokenItemsPickerList;
    if (!listEl) return;
    if (!this.expandedPickerFolders) this.expandedPickerFolders = new Set();
    const { custom, base } = this.getAvailableCompendiumItems(state);
    const { groups, totalMatches, hasQuery } = groupCompendiumItemsForPicker({
      customItems: custom,
      baseItems: base,
      query: this.customTokenItemsPickerQuery || '',
      selectedKeys: this.pendingCustomTokenItems || []
    });
    const esc = (s) => this.escapeHtml(s);

    if (totalMatches === 0) {
      listEl.innerHTML = `<div class="text-[10.5px] opacity-55 text-center py-4">Sin complementos que coincidan.</div>`;
      return;
    }

    listEl.innerHTML = groups
      .map((grp) => {
        const isOpen = hasQuery || this.expandedPickerFolders.has(grp.id);
        const selBadge =
          grp.selectedTotal > 0
            ? `<span class="text-[9px] font-mono-tech px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-300 shrink-0">${grp.selectedTotal}✓</span>`
            : '';
        const itemsHtml = isOpen
          ? `<div class="pl-2.5 ml-2 border-l flex flex-col gap-0.5 my-0.5" style="border-color: var(--hairline);">
              ${grp.items
                .map((it) => {
                  const cnt = it.selectedCount || 0;
                  const iconColor = esc(it.color || '#8b5cf6');
                  return `
                    <div class="portal-ctx-item justify-between gap-1.5 rounded-lg !min-h-[28px] !py-1 !px-1.5">
                      <button type="button" data-picker-add-item="${esc(it.key)}" class="flex items-center gap-2 min-w-0 flex-1 text-left" title="Añadir ${esc(it.name)}">
                        <span class="w-2 h-2 rounded-full shrink-0" style="background:${iconColor};"></span>
                        <span class="min-w-0 flex-1">
                          <span class="block text-[11px] font-medium truncate leading-tight">${esc(it.name)}</span>
                          ${it.badge ? `<span class="block text-[9.5px] opacity-55 truncate leading-tight">${esc(it.badge)}</span>` : ''}
                        </span>
                      </button>
                      <div class="flex items-center gap-1 shrink-0">
                        ${
                          cnt > 0
                            ? `<button type="button" data-picker-dec-item="${esc(it.key)}" class="w-5 h-5 rounded-full portal-subpanel flex items-center justify-center text-[10px] opacity-80 hover:opacity-100" title="Quitar 1">−</button>
                               <span class="text-[10px] font-mono-tech font-semibold text-violet-300 min-w-[16px] text-center">×${cnt}</span>`
                            : ''
                        }
                        <button type="button" data-picker-add-item="${esc(it.key)}" class="w-5 h-5 rounded-full ${cnt > 0 ? 'portal-btn-accent' : 'portal-subpanel'} flex items-center justify-center text-[11px] font-semibold" title="Añadir">+</button>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>`
          : '';
        return `
          <div class="flex flex-col">
            <button
              type="button"
              data-picker-toggle-folder="${esc(grp.id)}"
              class="portal-list-row px-1.5 py-1 flex items-center justify-between gap-2 text-left rounded-lg select-none"
            >
              <span class="flex items-center gap-1.5 min-w-0">
                <svg class="w-3 h-3 opacity-60 shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4l4 4-4 4" /></svg>
                <svg class="w-3.5 h-3.5 opacity-70 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.7l1.2 1.5h5.1A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5V4.5z" /></svg>
                <span class="text-[11px] font-semibold truncate">${esc(grp.label)}</span>
                <span class="text-[9.5px] opacity-50 tabular-nums shrink-0">${grp.items.length}</span>
              </span>
              ${selBadge}
            </button>
            ${itemsHtml}
          </div>
        `;
      })
      .join('');
  },

  renderCustomTokenStarterItems(state) {
    const chips = this.els.customTokenStarterItems;
    const countBadge = this.els.lblCustomTokenItemsCount;
    if (!Array.isArray(this.pendingCustomTokenItems)) this.pendingCustomTokenItems = [];
    const { custom, base } = this.getAvailableCompendiumItems(state);
    const allByKey = new Map();
    [...custom, ...base].forEach((it) => {
      if (it?.key && !allByKey.has(it.key)) allByKey.set(it.key, it);
    });
    const esc = (s) => this.escapeHtml(s);

    if (countBadge) {
      const n = this.pendingCustomTokenItems.length;
      countBadge.textContent = String(n);
      countBadge.classList.toggle('hidden', n === 0);
    }

    if (chips) {
      chips.innerHTML = this.pendingCustomTokenItems
        .map((key, idx) => {
          const item = allByKey.get(key);
          const label = item ? item.name : key;
          const dotColor = esc(item?.color || '#8b5cf6');
          return `
            <span class="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium bg-white/10 border border-white/10 max-w-full">
              <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${dotColor};"></span>
              <span class="truncate max-w-[130px]">${esc(label)}</span>
              <button type="button" data-remove-starter-idx="${idx}" class="opacity-65 hover:opacity-100 leading-none" title="Quitar complemento" aria-label="Quitar ${esc(label)}">×</button>
            </span>
          `;
        })
        .join('');
    }

    if (this.customTokenItemsPickerOpen) {
      this.renderCustomTokenItemsPickerList(state);
    }
  },

  resetCustomTokenFormDraft(state) {
    const visionCfg = Selector.getSystemVisionConfig(state);
    const vUnit = visionCfg.distanceUnit;
    if (this.els.inpCustomTokenName) this.els.inpCustomTokenName.value = '';
    if (this.els.inpCustomTokenRole) this.els.inpCustomTokenRole.value = '';
    if (this.els.inpCustomTokenHp) this.els.inpCustomTokenHp.value = '16';
    if (this.els.inpCustomTokenAc) this.els.inpCustomTokenAc.value = '13';
    this.selectedTokenAlly = 'ally';
    this.selectedTokenSize = 1;
    this.pendingCustomTokenItems = [];
    this.expandedPickerFolders = new Set();
    this.setCustomTokenItemsPickerOpen(false);
    if (this.els.inpCustomTokenImg) this.els.inpCustomTokenImg.value = '';
    if (this.els.inpCustomTokenVision) {
      this.els.inpCustomTokenVision.value = '';
      this.els.inpCustomTokenVision.placeholder = String(metersToDisplayValue(visionCfg.defaultVisionMeters, vUnit));
      this.els.inpCustomTokenVision.step = vUnit === 'ft' ? '5' : '0.5';
    }
    if (this.els.lblCustomTokenVisionUnit) this.els.lblCustomTokenVisionUnit.textContent = vUnit;
    if (this.els.inpCustomTokenLight) {
      this.els.inpCustomTokenLight.value = '';
      this.els.inpCustomTokenLight.step = vUnit === 'ft' ? '5' : '0.5';
    }
    if (this.els.lblCustomTokenLightUnit) this.els.lblCustomTokenLightUnit.textContent = vUnit;
    if (this.els.inpCustomTokenPublicDesc) this.els.inpCustomTokenPublicDesc.value = '';
    if (this.els.inpCustomTokenFolder) this.els.inpCustomTokenFolder.value = '';
    this.syncCustomTokenSizeSeg();
    this.syncCustomTokenAllyHint();
    this.renderCustomTokenStatsGrid(state, {});
    this.renderCustomTokenStarterItems(state);
    this.renderCustomTokenPreview();
    this.setCustomTokenDetailsOpen(false);
  },

  renderCustomMapGridSummary() {
    const el = this.els.lblCustomMapGridSummary;
    if (!el) return;
    const g = normalizeGridConfig(this.pendingCustomMapGrid || {});
    const l = normalizeSceneLighting(this.pendingCustomMapLighting || {});
    const label =
      g.type === 'none'
        ? 'Sin grilla'
        : g.type === 'hex-v'
          ? 'Hex (punta)'
          : g.type === 'hex-h'
            ? 'Hex (lado)'
            : 'Cuadrada';
    const lightLabel = l.dynamicLighting ? 'Luz dinámica' : 'Luz ambiental';
    el.textContent = `${label} · ${Number(g.cellSize.toFixed(1))}px · ${lightLabel}`;
  },

  syncCustomSceneryKindSeg() {
    const kind = this.selectedCustomSceneryKind === 'propPack' ? 'propPack' : 'map';
    this.selectedCustomSceneryKind = kind;
    this.els.customSceneryKindSeg?.classList.toggle('hidden', Boolean(this.editingCompendiumKey));
    this.els.customSceneryKindSeg?.querySelectorAll('[data-scenery-kind]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.sceneryKind === kind);
    });
    this.els.customMapOnlyFields?.classList.toggle('hidden', kind === 'propPack');
    this.els.customPropPackFields?.classList.toggle('hidden', kind !== 'propPack');
    this.els.customPropPackFields?.classList.toggle('flex', kind === 'propPack');
    if (this.els.inpCustomMapImg) {
      this.els.inpCustomMapImg.required = false;
    }
    if (this.els.inpCustomMapName) {
      this.els.inpCustomMapName.placeholder = kind === 'propPack' ? 'Nombre del pack de props...' : 'Nombre del escenario...';
    }
    if (!this.editingCompendiumKey && this.els.lblCustomMapFormTitle) {
      this.els.lblCustomMapFormTitle.textContent = kind === 'propPack' ? 'Nuevo pack de props' : 'Nuevo escenario';
    }
  },

  openCustomPropPackFormForEdit(pack) {
    if (!pack) return;
    this.editingCompendiumKey = pack.key;
    this._openCompendiumForm?.(this.els.customMapForm, this.els.btnToggleCustomToken, this.els.inpCustomMapName, true);
    this.selectedCustomSceneryKind = 'propPack';
    this.syncCustomSceneryKindSeg();
    if (this.els.lblCustomMapFormTitle) this.els.lblCustomMapFormTitle.textContent = 'Editar pack de props';
    if (this.els.inpCustomMapName) this.els.inpCustomMapName.value = pack.name || '';
    if (this.els.inpCustomMapDesc) this.els.inpCustomMapDesc.value = pack.desc || '';
    if (this.els.inpCustomMapFolder) this.els.inpCustomMapFolder.value = pack.folder || '';
    this.pendingPropPackSeedFiles = [];
    if (this.els.lblPropPackSeedSummary) {
      this.els.lblPropPackSeedSummary.textContent = 'Añadir imágenes adicionales (opcional)';
    }
  },

  syncCustomMapModeSeg() {
    const mode = this.selectedCustomMapMode === 'narrative' ? 'narrative' : 'tactical';
    this.selectedCustomMapMode = mode;
    this.els.customMapModeSeg?.querySelectorAll('[data-map-mode]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.mapMode === mode);
    });
    this.els.customMapGridSection?.classList.toggle('hidden', mode === 'narrative');
    this.els.customMapBgRow?.classList.toggle('hidden', mode === 'narrative');
  },

  syncCustomTokenSheetTypeSelect(selectedId = 'default') {
    const row = this.els.customTokenSheetTypeRow;
    const sel = this.els.selCustomTokenSheetType;
    if (!row || !sel) return;
    const types = Selector.getSystemSheetTypes(Service.state);
    const show = types.length > 1;
    row.classList.toggle('hidden', !show);
    row.classList.toggle('flex', show);
    const resolved = Selector.resolveSheetTypeId(Service.state, selectedId || 'default');
    sel.innerHTML = types
      .map((t) => `<option value="${this.escapeHtml(t.id)}">${this.escapeHtml(t.label)}</option>`)
      .join('');
    sel.value = resolved;
  },

  renderCustomTokenPreview() {
    const preview = this.els.btnCustomTokenPreview;
    if (!preview) return;
    const url = String(this.els.inpCustomTokenImg?.value || '').trim();
    const color = this.selectedTokenColor || '#8b5cf6';
    const name = String(this.els.inpCustomTokenName?.value || '').trim();
    const hasImg = Boolean(url);
    preview.style.backgroundColor = hasImg ? 'transparent' : color;
    preview.classList.toggle('rounded-full', !hasImg);
    preview.classList.toggle('overflow-hidden', !hasImg);
    preview.classList.toggle('rounded-xl', hasImg);
    preview.classList.toggle('border-transparent', hasImg);
    preview.classList.toggle('border-white/15', !hasImg);
    preview.innerHTML = hasImg
      ? `<img src="${this.escapeHtml(url)}" alt="Token" class="w-full h-full object-contain pointer-events-none" />`
      : `<span>${this.escapeHtml((name || 'PJ').slice(0, 2).toUpperCase())}</span>`;
    this.els.btnEditCustomTokenImg?.classList.toggle('hidden', !hasImg);
  },

  populateCustomPropMapSelect(selectedPackKey = '') {
    const sel = this.els.selCustomPropMapKey;
    if (!sel) return;
    const packs = Array.isArray(Service.state.customPropPacks) ? Service.state.customPropPacks : [];
    const opts = packs.length
      ? packs.map((p) => `<option value="${this.escapeHtml(p.key)}">${this.escapeHtml(p.name || 'Props')}</option>`)
      : [`<option value="">Props (nuevo pack)</option>`];
    sel.innerHTML = opts.join('');
    sel.value = packs.some((p) => p.key === selectedPackKey) ? selectedPackKey : (packs[0]?.key || '');
  },

  openCustomPropFormForCreate(packKey = '') {
    this.editingCompendiumKey = null;
    if (this.els.lblCustomPropFormTitle) this.els.lblCustomPropFormTitle.textContent = 'Nuevo prop / tile';
    if (this.els.inpCustomPropName) this.els.inpCustomPropName.value = '';
    if (this.els.selCustomPropLayer) this.els.selCustomPropLayer.value = 'under';
    if (this.els.inpCustomPropCellsW) this.els.inpCustomPropCellsW.value = '2';
    if (this.els.inpCustomPropCellsH) this.els.inpCustomPropCellsH.value = '2';
    this.populateCustomPropMapSelect(packKey);
    this.pendingCustomPropImageUrl = '';
    if (this.els.imgCustomPropPreview) {
      this.els.imgCustomPropPreview.src = '';
      this.els.imgCustomPropPreview.classList.add('hidden');
    }
    this.els.svgCustomPropPlaceholder?.classList.remove('hidden');
    this._openCompendiumForm?.(this.els.customPropForm, this.els.btnToggleCustomToken, this.els.inpCustomPropName);
  },

  openCustomPropFormForEdit(prop) {
    if (!prop) return;
    this.editingCompendiumKey = prop.key;
    this._openCompendiumForm?.(this.els.customPropForm, this.els.btnToggleCustomToken, this.els.inpCustomPropName, true);
    if (this.els.lblCustomPropFormTitle) this.els.lblCustomPropFormTitle.textContent = 'Editar prop';
    if (this.els.inpCustomPropName) this.els.inpCustomPropName.value = prop.name || '';
    if (this.els.selCustomPropLayer) this.els.selCustomPropLayer.value = prop.layer || 'under';
    if (this.els.inpCustomPropCellsW) this.els.inpCustomPropCellsW.value = String(prop.cellsW || 2);
    if (this.els.inpCustomPropCellsH) this.els.inpCustomPropCellsH.value = String(prop.cellsH || 2);
    this.populateCustomPropMapSelect(prop.packKey || '');
    const url = prop.imageUrl || Service.state.mediaAssets?.[prop.mediaId]?.url || '';
    this.pendingCustomPropImageUrl = url;
    if (url && this.els.imgCustomPropPreview) {
      this.els.imgCustomPropPreview.src = url;
      this.els.imgCustomPropPreview.classList.remove('hidden');
      this.els.svgCustomPropPlaceholder?.classList.add('hidden');
    }
  }
};
