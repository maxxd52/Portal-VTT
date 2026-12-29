import {
  COMPENDIUM_ACTORS,
  COMPENDIUM_ITEMS,
  COMPENDIUM_MAPS,
  buildPresetWallsForMap
} from '../data/compendium.js?v=20261227a1';
import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { normalizeGridConfig } from '../utils/gridGeometry.js?v=20261227a1';
import {
  metersToDisplayValue,
  normalizeSceneLighting
} from '../utils/lightingModel.js?v=20261227a1';
import { clampTokenSize, normalizeItemUsage } from '../utils/tokenTemplateSync.js?v=20261227a1';
import {
  matchesCompendiumSearch,
  resolveMapCardDescriptor
} from '../utils/compendiumCardModel.js?v=20261227a1';
import { resolveEntryFolder } from '../utils/compendiumDragModel.js?v=20261227a1';
import { buildFolderTree, normalizeFolderPath } from '../utils/compendiumFolderTree.js?v=20261227a1';
import { groupPropsByPackKey } from '../utils/mapTileModel.js?v=20261227a1';
import { drawPresetMapBackground } from './canvasView.js?v=20261227a1';

export const CompendiumViewMethods = {
  getPresetMapThumbnail(mapId) {
    if (!mapId) return '';
    if (!this._presetMapThumbCache) this._presetMapThumbCache = new Map();
    if (this._presetMapThumbCache.has(mapId)) return this._presetMapThumbCache.get(mapId);
    if (typeof document === 'undefined') return '';
    try {
      const w = 320;
      const h = 213;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return '';
      ctx.save();
      ctx.scale(w / 2400, h / 1600);
      drawPresetMapBackground(ctx, mapId);
      ctx.restore();
      let url = canvas.toDataURL('image/webp', 0.82);
      if (!url || !url.startsWith('data:image/webp')) {
        url = canvas.toDataURL('image/png');
      }
      this._presetMapThumbCache.set(mapId, url);
      return url;
    } catch {
      return '';
    }
  },

  renderCompendium(state) {
    const tab = state.compendiumTab || 'actors';
    const q = (state.compendiumSearch || '').toLowerCase().trim();
    if (!this.expandedFolders) this.expandedFolders = new Set();

    this._syncCustomItemKindOptions(state);
    if (this.els.selCustomItemConsumeRes) {
      const resBlocks = Selector.getSystemSheetBlocks(state).filter((b) => b && b.kind === 'resource');
      const prevRes = this.els.selCustomItemConsumeRes.value;
      this.els.selCustomItemConsumeRes.innerHTML = [
        '<option value="">Sin gasto de recurso de ficha</option>',
        ...resBlocks.map((b) => `<option value="${this.escapeHtml(b.key)}">Gasta 1 · ${this.escapeHtml(b.label)}</option>`)
      ].join('');
      if (resBlocks.some((b) => b.key === prevRes)) {
        this.els.selCustomItemConsumeRes.value = prevRes;
      }
    }

    this.els.compendiumTabs.querySelectorAll('[data-comp-tab]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.compTab === tab);
    });

    const renderWithFolders = (entries, renderRowFn) => {
      const savedFolders = (state.compendiumFolders && state.compendiumFolders[tab]) || [];
      const folderSet = new Set(savedFolders);
      const getFolder = (entry) => resolveEntryFolder(entry, tab, state.compendiumFolderOverrides);
      entries.forEach((entry) => {
        const f = getFolder(entry);
        if (f) folderSet.add(f);
      });
      const folders = Array.from(folderSet);

      if (this.els.compendiumFolderList) {
        this.els.compendiumFolderList.innerHTML = folders.map((f) => `<option value="${this.escapeHtml(f)}"></option>`).join('');
      }

      const tree = buildFolderTree(folders, entries, getFolder);
      const renderFolderNode = (node) => {
        if (q && node.totalCount === 0 && !node.path.toLowerCase().includes(q)) return '';
        const folderKey = `${tab}:${node.path}`;
        const isOpen = Boolean(q) || this.expandedFolders.has(folderKey);
        const childFoldersHtml = node.children.map(renderFolderNode).join('');
        const directItemsHtml = node.items.map(renderRowFn).join('');
        const bodyHtml = childFoldersHtml + directItemsHtml;
        return `
          <div class="flex flex-col portal-folder-group rounded-xl transition-colors" data-folder-drop="${this.escapeHtml(node.path)}">
            <div data-toggle-folder="${this.escapeHtml(node.path)}" class="group portal-list-row px-2 py-1.5 flex items-center justify-between gap-2 cursor-pointer select-none">
              <div class="flex items-center gap-2 min-w-0">
                <svg class="w-3 h-3 opacity-60 transition-transform ${isOpen ? 'rotate-90' : ''}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4l4 4-4 4" /></svg>
                <svg class="w-3.5 h-3.5 opacity-75 flex-shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.7l1.2 1.5h5.1A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5V4.5z" /></svg>
                <span class="font-semibold text-xs truncate">${this.escapeHtml(node.name)}</span>
                <span class="text-[10px] opacity-50 tabular-nums">${node.totalCount}</span>
              </div>
              <button type="button" data-folder-menu="${this.escapeHtml(node.path)}" class="portal-btn w-5 h-5 p-0 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity" title="Opciones de carpeta">
                <span class="text-xs leading-none">⋯</span>
              </button>
            </div>
            ${
              isOpen
                ? `<div class="pl-3 ml-2 border-l flex flex-col" style="border-color: var(--hairline);">
                    ${bodyHtml || `<div class="text-[10px] opacity-45 px-2 py-1.5">Carpeta vacía</div>`}
                  </div>`
                : ''
            }
          </div>
        `;
      };
      const folderHtml = tree.map(renderFolderNode).join('');

      const rootHtml = entries
        .filter((e) => !normalizeFolderPath(getFolder(e)))
        .map(renderRowFn)
        .join('');

      this.els.tokenTemplatesGrid.innerHTML =
        folderHtml + rootHtml || `<div class="text-[11px] opacity-55 text-center py-6">Sin resultados en el compendio.</div>`;

      const openFolderMenu = (folderName, cx, cy) => {
        this.openListContextMenu(cx, cy, folderName, 'Carpeta', [
          {
            icon: 'plus',
            label: 'Nueva subcarpeta',
            onClick: () => {
              const subName = typeof window !== 'undefined' && typeof window.prompt === 'function'
                ? window.prompt('Nombre de la subcarpeta:', '')
                : '';
              const cleanSub = normalizeFolderPath(subName);
              if (!cleanSub) return;
              const nextPath = `${folderName}/${cleanSub}`;
              this.expandedFolders.add(`${tab}:${folderName}`);
              Service.ensureCompendiumFolder(tab, nextPath);
              this.showActionToast(`Subcarpeta "${cleanSub}" creada.`);
            }
          },
          {
            icon: 'edit',
            label: 'Renombrar carpeta',
            onClick: () => {
              const slashIdx = folderName.lastIndexOf('/');
              const parentPrefix = slashIdx >= 0 ? folderName.slice(0, slashIdx) : '';
              const leafName = slashIdx >= 0 ? folderName.slice(slashIdx + 1) : folderName;
              const nextName = typeof window !== 'undefined' && typeof window.prompt === 'function'
                ? window.prompt('Nuevo nombre para la carpeta:', leafName)
                : '';
              const cleanInput = normalizeFolderPath(nextName);
              if (!cleanInput) return;
              const cleanNext = parentPrefix && !String(nextName || '').includes('/')
                ? `${parentPrefix}/${cleanInput}`
                : cleanInput;
              if (!cleanNext || cleanNext === folderName) return;
              const prevKey = `${tab}:${folderName}`;
              const nextKey = `${tab}:${cleanNext}`;
              if (this.expandedFolders?.has(prevKey)) {
                this.expandedFolders.delete(prevKey);
                this.expandedFolders.add(nextKey);
              }
              Service.renameCompendiumFolder(tab, folderName, cleanNext);
              this.showActionToast(`Carpeta renombrada a "${cleanNext}".`);
            }
          },
          {
            icon: 'trash',
            label: 'Eliminar carpeta',
            danger: true,
            onClick: () => Service.deleteCompendiumFolder(tab, folderName)
          }
        ]);
      };

      this.els.tokenTemplatesGrid.querySelectorAll('[data-toggle-folder]').forEach((row) => {
        row.addEventListener('click', (e) => {
          if (e.target.closest('[data-folder-menu]')) return;
          const fKey = `${tab}:${row.dataset.toggleFolder}`;
          if (this.expandedFolders.has(fKey)) this.expandedFolders.delete(fKey);
          else this.expandedFolders.add(fKey);
          this.renderCompendium(Service.state);
        });
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openFolderMenu(row.dataset.toggleFolder, e.clientX, e.clientY);
        });
      });

      this.els.tokenTemplatesGrid.querySelectorAll('[data-folder-menu]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const r = btn.getBoundingClientRect();
          openFolderMenu(btn.dataset.folderMenu, r.right, r.bottom + 4);
        });
      });
    };

    const moreDotsBtn = (attr, val) => `
      <button type="button" ${attr}="${val}" class="portal-btn w-6 h-6 p-0 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity flex-shrink-0" title="Opciones">
        <span class="text-xs leading-none">⋯</span>
      </button>
    `;

    const editCustomActor = (key) => {
      const a = (Service.state.customActors || []).find((x) => x.key === key);
      if (!a) return;
      const visionCfg = Selector.getSystemVisionConfig(Service.state);
      const vUnit = visionCfg.distanceUnit;
      this.editingCompendiumKey = a.key;
      if (this.els.lblCustomFormTitle) this.els.lblCustomFormTitle.textContent = 'Editar personaje';
      this.els.inpCustomTokenName.value = a.name || '';
      this.els.inpCustomTokenRole.value = a.role || '';
      this.els.inpCustomTokenHp.value = String(a.maxHp || a.hp || 16);
      this.els.inpCustomTokenAc.value = String(a.ac || 13);
      this.selectedTokenAlly = a.isAlly === false ? 'enemy' : 'ally';
      this.selectedTokenSize = clampTokenSize(a.size, 1);
      this.expandedPickerFolders = new Set();
      this.setCustomTokenItemsPickerOpen(false);
      this.syncCustomTokenSizeSeg();
      this.syncCustomTokenAllyHint();
      this.syncCustomTokenSheetTypeSelect?.(a.sheetTypeId || 'default');
      this.renderCustomTokenStatsGrid(Service.state, a.stats || {});
      this.pendingCustomTokenItems = Array.isArray(a.starterItems)
        ? [...a.starterItems]
        : Array.isArray(a.inventory)
          ? a.inventory.map((it) => it?.key).filter((k) => k && k !== 'custom_item')
          : [];
      this.renderCustomTokenStarterItems(Service.state);
      this.els.inpCustomTokenImg.value = a.imageUrl || '';
      if (this.els.inpCustomTokenVision) {
        const hasVis = a.visionMeters !== null && a.visionMeters !== undefined && Number.isFinite(Number(a.visionMeters));
        this.els.inpCustomTokenVision.value = hasVis ? String(metersToDisplayValue(a.visionMeters, vUnit)) : '';
        this.els.inpCustomTokenVision.placeholder = String(metersToDisplayValue(visionCfg.defaultVisionMeters, vUnit));
        this.els.inpCustomTokenVision.step = vUnit === 'ft' ? '5' : '0.5';
      }
      if (this.els.lblCustomTokenVisionUnit) this.els.lblCustomTokenVisionUnit.textContent = vUnit;
      if (this.els.inpCustomTokenLight) {
        const hasLight = Number(a.lightMeters) > 0;
        this.els.inpCustomTokenLight.value = hasLight ? String(metersToDisplayValue(a.lightMeters, vUnit)) : '';
        this.els.inpCustomTokenLight.step = vUnit === 'ft' ? '5' : '0.5';
      }
      if (this.els.lblCustomTokenLightUnit) this.els.lblCustomTokenLightUnit.textContent = vUnit;
      if (this.els.inpCustomTokenPublicDesc) this.els.inpCustomTokenPublicDesc.value = a.publicDescription || '';
      this.els.inpCustomTokenFolder.value = a.folder || '';
      const hasDetails = Boolean(
        (a.visionMeters !== null && a.visionMeters !== undefined) ||
          Number(a.lightMeters) > 0 ||
          a.publicDescription ||
          a.folder
      );
      this.setCustomTokenDetailsOpen(hasDetails);
      this.selectedTokenColor = a.color || '#8b5cf6';
      this.renderCustomColorGrids();
      this.renderCustomTokenPreview();
      this.openCompendiumForm(this.els.customTokenForm, this.els.btnToggleCustomToken, this.els.inpCustomTokenName, true);
    };

    const editCustomItem = (key) => {
      const it = (Service.state.customItems || []).find((x) => x.key === key);
      if (!it) return;
      this.editingTokenItem = null;
      this.editingCompendiumKey = it.key;
      this.openCompendiumForm(this.els.customItemForm, this.els.btnToggleCustomToken, this.els.inpCustomItemName, true);
      this._populateCustomItemForm(it, { title: 'Editar complemento', hideFolder: false });
    };

    const editCustomMap = (key) => {
      const m = (Service.state.customMaps || []).find((x) => x.key === key);
      if (!m) return;
      this.editingCompendiumKey = m.key;
      this.openCompendiumForm(this.els.customMapForm, this.els.btnToggleCustomToken, this.els.inpCustomMapName, true);
      this.selectedCustomSceneryKind = 'map';
      this.syncCustomSceneryKindSeg?.();
      if (this.els.lblCustomMapFormTitle) this.els.lblCustomMapFormTitle.textContent = 'Editar escenario';
      this.els.inpCustomMapName.value = m.name || '';
      this.els.inpCustomMapImg.value = m.imageUrl || '';
      if (this.els.inpCustomMapBgColor) this.els.inpCustomMapBgColor.value = m.bgColor || '#0f172a';
      this.els.inpCustomMapDesc.value = m.desc || '';
      this.els.inpCustomMapFolder.value = m.folder || '';
      this.pendingCustomMapGrid = normalizeGridConfig(m.grid || Service.state.mapGrids?.[m.key] || {});
      this.pendingCustomMapLighting = normalizeSceneLighting(m.lighting || Service.getSceneLighting(m.key));
      this.selectedCustomMapMode = m.sceneMode === 'narrative' ? 'narrative' : 'tactical';
      this.syncCustomMapModeSeg();
      if (this.els.selCustomMapWeather) this.els.selCustomMapWeather.value = m.weather || 'none';
      this.renderCustomMapGridSummary();
    };

    const buildGmPinActions = (kind, key, label) => {
      if (Service.state.role !== 'gm') return [];
      const tabs = Selector.getGmStagingTabs(Service.state);
      if (tabs.length <= 1) {
        const target = tabs[0];
        return [
          {
            icon: 'pin',
            label: 'Agregar a la Pantalla',
            onClick: () => {
              const res = Service.pinToGmScreen({ kind, key, tabId: target?.id, title: label });
              if (res?.alreadyPinned) this.showActionToast(`"${label}" ya está en ${res.tab.label}.`);
              else if (res) this.showActionToast(`"${label}" agregado a ${res.tab.label}.`);
            }
          }
        ];
      }
      return tabs.slice(0, 4).map((t) => ({
        icon: 'pin',
        label: `Pantalla · ${t.label}`,
        onClick: () => {
          const res = Service.pinToGmScreen({ kind, key, tabId: t.id, title: label });
          if (res?.alreadyPinned) this.showActionToast(`"${label}" ya está en ${res.tab.label}.`);
          else if (res) this.showActionToast(`"${label}" agregado a ${res.tab.label}.`);
        }
      }));
    };

    if (tab === 'actors') {
      const allActors = [...(state.customActors || []), ...COMPENDIUM_ACTORS];
      const list = allActors.filter((a) => matchesCompendiumSearch(a, q, 'role'));
      renderWithFolders(
        list,
        (a) => {
          const size = clampTokenSize(a.size, 1);
          const maxHp = Math.max(1, Number(a.maxHp ?? a.hp) || 16);
          const curHp = Number.isFinite(Number(a.hp)) ? Number(a.hp) : maxHp;
          const hpLabel = a.isAlly !== false && curHp < maxHp ? `HP ${curHp}/${maxHp}` : `HP ${maxHp}`;
          const itemCount = Array.isArray(a.inventory)
            ? a.inventory.length
            : Array.isArray(a.starterItems)
              ? a.starterItems.length
              : 0;
          const categoryLabel = a.isAlly === false ? 'Secundario' : 'Protagonista';
          const roleLabel =
            a.role && String(a.role).trim().toLowerCase() !== categoryLabel.toLowerCase()
              ? String(a.role).trim()
              : '';
          const metaParts = [
            categoryLabel,
            size > 1 ? `${size}×${size}` : '',
            roleLabel,
            hpLabel,
            `CA ${a.ac || 12}`,
            itemCount > 0 ? `${itemCount} obj` : ''
          ].filter(Boolean);
          return `
          <div
            draggable="true"
            data-drag-spec="actor:${a.key}"
            data-actor-key="${a.key}"
            class="group portal-list-row px-2 py-1.5 flex items-center justify-between gap-2 cursor-grab"
          >
            <div class="flex items-center gap-3 min-w-0">
              <span class="w-11 h-11 ${a.imageUrl ? '' : 'rounded-full overflow-hidden'} flex items-center justify-center font-bold text-xs text-white flex-shrink-0" style="background:${a.imageUrl ? 'transparent' : a.color};">
                ${a.imageUrl ? `<img src="${this.escapeHtml(a.imageUrl)}" alt="${this.escapeHtml(a.name)}" draggable="false" class="w-full h-full object-contain pointer-events-none select-none drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)]" />` : this.escapeHtml(String(a.name || '?').slice(0, 2).toUpperCase())}
              </span>
              <div class="min-w-0">
                <div class="font-semibold text-xs truncate">${this.escapeHtml(a.name)}</div>
                <div class="text-[11px] opacity-65 truncate">${this.escapeHtml(metaParts.join(' · '))}</div>
              </div>
            </div>
            ${moreDotsBtn('data-actor-menu', a.key)}
          </div>
        `;
        }
      );

      const openActorMenu = (key, cx, cy) => {
        const a = allActors.find((x) => x.key === key);
        if (!a) return;
        const actions = [
          ...buildGmPinActions('actor', a.key, a.name),
          {
            icon: 'copy',
            label: 'Duplicar para editar',
            onClick: () => {
              const copy = Service.saveCustomActor({
                ...a,
                key: undefined,
                name: `${a.name} (Copia)`,
                isCustom: true
              });
              editCustomActor(copy.key);
              this.showActionToast(`Copia "${copy.name}" lista para editar.`);
            }
          }
        ];
        if (a.isCustom) {
          actions.push(
            { icon: 'edit', label: 'Editar personaje', onClick: () => editCustomActor(a.key) },
            {
              icon: 'trash',
              label: 'Eliminar personaje',
              danger: true,
              onClick: () => {
                Service.deleteCustomActor(a.key);
                this.showActionToast('Personaje eliminado.');
              }
            }
          );
        }
        this.openListContextMenu(cx, cy, a.name, a.role || 'Personaje', actions);
      };

      this.els.tokenTemplatesGrid.querySelectorAll('[data-actor-key]').forEach((row) => {
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openActorMenu(row.dataset.actorKey, e.clientX, e.clientY);
        });
      });
      this.els.tokenTemplatesGrid.querySelectorAll('[data-actor-menu]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const r = btn.getBoundingClientRect();
          openActorMenu(btn.dataset.actorMenu, r.right, r.bottom + 4);
        });
      });
    } else if (tab === 'items') {
      const allItems = [...(state.customItems || []), ...COMPENDIUM_ITEMS];
      const list = allItems.filter((i) => matchesCompendiumSearch(i, q, 'badge'));
      renderWithFolders(
        list,
        (it) => `
          <div
            draggable="true"
            data-drag-spec="item:${this.escapeHtml(it.key)}"
            data-item-key="${this.escapeHtml(it.key)}"
            class="group portal-list-row px-2 py-1.5 flex items-center justify-between gap-2 cursor-grab"
          >
            <div class="flex items-center gap-3 min-w-0">
              ${this.renderItemIconBadge(it, { size: 'lg' })}
              <div class="min-w-0">
                <div class="font-semibold text-xs truncate">${this.escapeHtml(it.name)}</div>
                <div class="text-[11px] opacity-65 truncate">${this.escapeHtml(it.badge || '')}</div>
              </div>
            </div>
            ${moreDotsBtn('data-item-menu', it.key)}
          </div>
        `
      );

      const openItemMenu = (key, cx, cy) => {
        const it = allItems.find((x) => x.key === key);
        if (!it) return;
        const actions = [...buildGmPinActions('item', it.key, it.name)];
        if (Service.state.selectedTokenId) {
          actions.push({
            icon: 'package',
            label: 'Equipar en ficha seleccionada',
            onClick: () => {
              const targetTok = (Service.state.tokens || []).find((t) => t.id === Service.state.selectedTokenId) || null;
              const destId = this.getItemCategory(it.kind, targetTok);
              const destObj = Selector.getSystemItemTabs(Service.state, targetTok).find((x) => x.id === destId);
              this.activeSheetTab = destObj?.mode === 'container' ? (destObj.tabId || 'attrs') : destId;
              const res = Service.equipItemToToken(Service.state.selectedTokenId, it);
              if (res) this.showActionToast(`${it.name} equipado en ${res.token.name}.`);
            }
          });
        }
        if (it.isCustom) {
          actions.push(
            {
              icon: 'copy',
              label: 'Duplicar para editar',
              onClick: () => {
                const copy = Service.duplicateCustomItem(it.key);
                if (!copy) return;
                editCustomItem(copy.key);
                this.showActionToast(`Copia "${copy.name}" lista para editar.`);
              }
            },
            { icon: 'edit', label: 'Editar complemento', onClick: () => editCustomItem(it.key) },
            {
              icon: 'trash',
              label: 'Eliminar complemento',
              danger: true,
              onClick: () => {
                Service.deleteCustomItem(it.key);
                this.showActionToast('Complemento eliminado.');
              }
            }
          );
        }
        if (!actions.length) {
          actions.push({
            icon: 'info',
            label: 'Seleccioná un token para equipar',
            onClick: () => {}
          });
        }
        this.openListContextMenu(cx, cy, it.name, it.badge || 'Complemento', actions);
      };

      this.els.tokenTemplatesGrid.querySelectorAll('[data-item-key]').forEach((row) => {
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openItemMenu(row.dataset.itemKey, e.clientX, e.clientY);
        });
      });
      this.els.tokenTemplatesGrid.querySelectorAll('[data-item-menu]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const r = btn.getBoundingClientRect();
          openItemMenu(btn.dataset.itemMenu, r.right, r.bottom + 4);
        });
      });
    } else {
      const allMaps = [...(state.customMaps || []), ...COMPENDIUM_MAPS];
      const allPacks = Array.isArray(state.customPropPacks) ? state.customPropPacks : [];
      const allProps = Array.isArray(state.customProps) ? state.customProps : [];
      const openPack = this.openPropPackKey
        ? allPacks.find((p) => p && p.key === this.openPropPackKey)
        : null;
      if (openPack) {
        this.renderPropPackReadView(state, openPack, allProps, q);
        return;
      }

      const { byPackKey } = groupPropsByPackKey(allProps, allPacks);
      const packEntries = allPacks.map((p) => ({ ...p, _sceneryKind: 'propPack' }));
      const mapEntries = allMaps.map((m) => ({ ...m, _sceneryKind: 'map' }));
      const list = [...packEntries, ...mapEntries].filter((entry) => {
        if (!q) return true;
        if ((entry.name || '').toLowerCase().includes(q) || (entry.desc || '').toLowerCase().includes(q)) return true;
        if (entry._sceneryKind === 'propPack') {
          const pProps = byPackKey.get(entry.key) || [];
          return pProps.some((p) => (p.name || '').toLowerCase().includes(q));
        }
        return false;
      });
      const activeSceneKey = Service.getActiveSceneKey();
      const esc = (s) => this.escapeHtml(s);

      renderWithFolders(
        list,
        (entry) => {
          if (entry._sceneryKind === 'propPack') {
            return this.renderPropPackCardHtml(entry, byPackKey.get(entry.key) || [], state);
          }
          const m = entry;
          const card = resolveMapCardDescriptor(m, activeSceneKey);
          const thumbSrc =
            card.kind === 'image'
              ? card.src
              : card.kind === 'preset'
                ? this.getPresetMapThumbnail(card.presetId)
                : '';
          const rawBg = String(m.bgColor || '').trim();
          const previewBg = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(rawBg) ? rawBg : '#0f172a';
          const previewHtml = thumbSrc
            ? `<img src="${esc(thumbSrc)}" alt="${esc(card.name)}" loading="lazy" draggable="false" class="w-full h-full object-cover pointer-events-none select-none" />`
            : `<div class="w-full h-full flex items-center justify-center relative" style="background-color:${previewBg};background-image:linear-gradient(to right, rgba(255,255,255,0.08) 1px, transparent 1px),linear-gradient(to bottom, rgba(255,255,255,0.08) 1px, transparent 1px);background-size:18px 18px;"><span class="px-2 py-0.5 rounded-full text-[9.5px] font-semibold bg-black/40 text-white/80 border border-white/15">Lienzo</span></div>`;
          const activePill = card.isActive
            ? `<span class="portal-map-active-pill"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>Activo</span>`
            : '';
          const modePill = card.sceneMode === 'narrative'
            ? `<span class="portal-map-mode-pill">Narrativo</span>`
            : '';
          const badgesHtml = (activePill || modePill)
            ? `<div class="portal-map-badges">${activePill}${modePill}</div>`
            : '';

          return `
          <div
            draggable="true"
            data-drag-spec="map:${esc(m.key)}"
            data-map-key="${esc(m.key)}"
            class="group portal-map-card cursor-grab${card.isActive ? ' is-active' : ''}"
          >
            <div class="portal-map-card-preview">
              ${previewHtml}
              <div class="portal-map-card-scrim"></div>
              ${badgesHtml}
              <button type="button" data-map-menu="${esc(m.key)}" class="portal-map-card-menu" title="Opciones">
                <span class="text-xs leading-none">⋯</span>
              </button>
            </div>
            <div class="px-2.5 py-2 min-w-0">
              <div class="font-semibold text-xs truncate">${esc(card.name)}</div>
              <div class="text-[11px] opacity-65 truncate">${esc(card.desc || 'Escenario personalizado')}</div>
            </div>
          </div>
        `;
        }
      );

      this.els.tokenTemplatesGrid.querySelectorAll('[data-prop-pack-key]').forEach((card) => {
        card.addEventListener('click', (e) => {
          if (e.target.closest('[data-prop-pack-menu]')) return;
          e.stopPropagation();
          this.openPropPackKey = card.dataset.propPackKey;
          this.renderCompendium(Service.state);
        });
        card.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.openPropPackMenu(card.dataset.propPackKey, e.clientX, e.clientY);
        });
      });
      this.els.tokenTemplatesGrid.querySelectorAll('[data-prop-pack-menu]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const r = btn.getBoundingClientRect();
          this.openPropPackMenu(btn.dataset.propPackMenu, r.right, r.bottom + 4);
        });
      });

      const openMapMenu = (key, cx, cy) => {
        const m = allMaps.find((x) => x.key === key);
        if (!m) return;
        const isNarrative = m.sceneMode === 'narrative';
        const actions = [
          ...buildGmPinActions('map', m.key, m.name),
          {
            icon: 'map',
            label: 'Activar escenario',
            onClick: async () => {
              await Service.activateMapTemplate(m);
              this.showActionToast(`Escenario "${m.name}" activado.`);
            }
          }
        ];
        if (!isNarrative) {
          actions.push(
            {
              icon: 'sliders',
              label: 'Opciones del escenario',
              onClick: () => {
                const isActive = Service.getActiveSceneKey() === m.key;
                if (isActive) Service.flushExploredMask();
                const curGrid = Service.state.mapGrids?.[m.key] || m.grid || (isActive ? Service.state.grid : {});
                const curLighting = Service.getSceneLighting(m.key);
                const walls = isActive
                  ? Service.state.walls
                  : (Service.state.sceneLayers?.[m.key]?.walls || (m.isCustom ? [] : buildPresetWallsForMap(m.key)));
                this.openMapGridEditor?.({
                  title: m.name,
                  mapId: m.isCustom ? 'custom' : m.key,
                  sceneKey: m.key,
                  isActiveScene: isActive,
                  imageUrl: m.isCustom ? (m.imageUrl || '') : '',
                  initialGrid: curGrid,
                  initialLighting: curLighting,
                  walls,
                  onApply: ({ grid, lighting }) => {
                    Service.updateMapGridForScene(m.key, grid);
                    Service.updateSceneLighting(m.key, {
                      dynamicLighting: lighting.dynamicLighting,
                      rememberExplored: lighting.rememberExplored
                    });
                    this.showActionToast(`Escenario "${m.name}" actualizado.`);
                  }
                });
              }
            },
            {
              icon: 'rotate-ccw',
              label: 'Resetear área descubierta',
              onClick: () => {
                Service.resetSceneExploredFog(m.key);
                this.showActionToast(`Área descubierta de "${m.name}" reseteada.`);
              }
            }
          );
        }
        if (m.isCustom) {
          actions.push(
            {
              icon: 'copy',
              label: 'Duplicar para editar',
              onClick: () => {
                const copy = Service.duplicateCustomMap(m.key);
                if (!copy) return;
                editCustomMap(copy.key);
                this.showActionToast(`Copia "${copy.name}" lista para editar.`);
              }
            },
            { icon: 'edit', label: 'Editar escenario', onClick: () => editCustomMap(m.key) },
            {
              icon: 'trash',
              label: 'Eliminar escenario',
              danger: true,
              onClick: () => {
                Service.deleteCustomMap(m.key);
                this.showActionToast('Escenario eliminado.');
              }
            }
          );
        }
        this.openListContextMenu(cx, cy, m.name, 'Escenario', actions);
      };

      this.els.tokenTemplatesGrid.querySelectorAll('[data-map-key]').forEach((row) => {
        row.addEventListener('dblclick', async (e) => {
          if (e.target.closest('[data-map-menu]')) return;
          const m = allMaps.find((x) => x.key === row.dataset.mapKey);
          if (!m) return;
          await Service.activateMapTemplate(m);
          this.showActionToast(`Escenario "${m.name}" activado.`);
        });
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openMapMenu(row.dataset.mapKey, e.clientX, e.clientY);
        });
      });
      this.els.tokenTemplatesGrid.querySelectorAll('[data-map-menu]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const r = btn.getBoundingClientRect();
          openMapMenu(btn.dataset.mapMenu, r.right, r.bottom + 4);
        });
      });
    }

    this.els.tokenTemplatesGrid.querySelectorAll('[data-drag-spec]').forEach((card) => {
      card.addEventListener('dragstart', (e) => {
        e.stopPropagation();
        if (e.dataTransfer) {
          e.dataTransfer.setData('text/plain', card.dataset.dragSpec);
          e.dataTransfer.setData('application/x-portal-drag', card.dataset.dragSpec);
        }
      });
    });
  },

  _syncCustomItemKindOptions(state = Service.state) {
    if (!this.els.selCustomItemKind) return;
    const esc = typeof this.escapeHtml === 'function'
      ? (v) => this.escapeHtml(v)
      : (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const itemTypes = Selector.getSystemItemTypes(state);
    const typeKeys = new Set(itemTypes.map((t) => t.key));
    const itemTabs = Selector.getSystemItemTabs(state);
    const extraTabs = itemTabs.filter((it) => !typeKeys.has(it.id));
    const prevVal = this.els.selCustomItemKind.value;
    const options = [
      ...itemTypes.map((t) => `<option value="${esc(t.key)}">${esc(t.label)}</option>`),
      ...extraTabs.map((it) => `<option value="${esc(it.id)}">${esc(it.label)}</option>`)
    ];
    this.els.selCustomItemKind.innerHTML = options.join('');
    const allKeys = new Set([...typeKeys, ...extraTabs.map((it) => it.id)]);
    if (allKeys.has(prevVal)) {
      this.els.selCustomItemKind.value = prevVal;
    } else if (itemTypes[0]) {
      this.els.selCustomItemKind.value = itemTypes[0].key;
    }
  },

  _populateCustomItemForm(it, { title = 'Editar complemento', hideFolder = false } = {}) {
    if (!it) return;
    this._syncCustomItemKindOptions(Service.state);
    if (this.els.lblCustomItemFormTitle) this.els.lblCustomItemFormTitle.textContent = title;
    if (this.els.inpCustomItemName) this.els.inpCustomItemName.value = it.name || '';
    if (this.els.selCustomItemKind) {
      const rawKind = String(it.kind || '').trim();
      const hasOpt = Array.from(this.els.selCustomItemKind.options || []).some((o) => o.value === rawKind);
      this.els.selCustomItemKind.value = hasOpt ? rawKind : this.getItemCategory(it.kind);
    }
    const normUsage = normalizeItemUsage(it);
    this.selectedItemUsageMode = normUsage.usageMode;
    if (this.els.inpCustomItemMaxUses) {
      this.els.inpCustomItemMaxUses.value = normUsage.maxUsesFormula || String(normUsage.maxUses || (normUsage.usageMode === 'charges' ? 3 : 1));
    }
    this.syncCustomItemUsageSeg(false);
    this.loadItemIntoCreatorBlocks(it);
    if (this.els.inpCustomItemFolder) {
      this.els.inpCustomItemFolder.value = hideFolder ? '' : (it.folder || '');
      this.els.inpCustomItemFolder.classList.toggle('hidden', Boolean(hideFolder));
    }
    if (this.els.selCustomItemConsumeRes) {
      this.els.selCustomItemConsumeRes.value = it.consumeResourceKey || '';
    }
    this.selectedItemColor = it.color || '#8b5cf6';
    this.selectedItemIcon = it.icon && this.itemIconDefs[it.icon] ? it.icon : this.getDefaultItemIcon(it.kind);
    this.renderCustomColorGrids();
    this.renderCustomItemIconGrid();
  },

  openNewItemForTokenContainer(tokenId, containerId) {
    if (Service.state.role !== 'gm') return;
    const tok = (Service.state.tokens || []).find((t) => t.id === tokenId);
    if (!tok) return;
    this.editingCompendiumKey = null;
    this.editingTokenItem = null;
    this.creatingTokenContainer = { tokenId, containerId };
    this.compendiumTab = 'items';
    this.openCompendiumForm?.(this.els.customItemForm, this.els.btnToggleCustomToken, this.els.inpCustomItemName, true);
    if (this.els.lblCustomItemFormTitle) this.els.lblCustomItemFormTitle.textContent = `Nuevo complemento (${tok.name})`;
    this._syncCustomItemKindOptions(Service.state);
    if (this.els.selCustomItemKind) {
      const blk = Selector.getSystemSheetBlocks(Service.state, tok).find((b) => b.id === containerId);
      const firstAccepted = Array.isArray(blk?.acceptedKinds) && blk.acceptedKinds.length > 0 ? blk.acceptedKinds[0] : '';
      this.els.selCustomItemKind.value = firstAccepted || containerId;
      this.applyStarterTemplateForKind?.(this.els.selCustomItemKind.value, { onlyIfEmpty: true });
    }
    if (this.els.inpCustomItemFolder) {
      this.els.inpCustomItemFolder.value = '';
      this.els.inpCustomItemFolder.classList.add('hidden');
    }
    if (this.els.selCustomItemConsumeRes) this.els.selCustomItemConsumeRes.value = '';
  },

  openTokenItemEditor(tokenId, invUid) {
    if (Service.state.role !== 'gm') return;
    const tok = (Service.state.tokens || []).find((t) => t.id === tokenId);
    const it = tok && Array.isArray(tok.inventory) ? tok.inventory.find((x) => x.uid === invUid) : null;
    if (!tok || !it) return;
    this.editingCompendiumKey = null;
    this.creatingTokenContainer = null;
    this.editingTokenItem = { tokenId, invUid };
    this.compendiumTab = 'items';
    this.openCompendiumForm?.(this.els.customItemForm, this.els.btnToggleCustomToken, this.els.inpCustomItemName, true);
    this._populateCustomItemForm(it, { title: `Editar en ${tok.name}`, hideFolder: true });
  },

  submitCustomItemForm(closeAllCompendiumForms) {
    const name = this.els.inpCustomItemName?.value.trim() || '';
    if (!name) return;
    if (this.validateCreatorBlocks && !this.validateCreatorBlocks()) return;
    const kind = this.els.selCustomItemKind.value;
    const { usageMode, maxUses, maxUsesFormula } = this.parseMaxUsesInput();
    const { passives, steps, tags } = this.getCreatorPayload();
    const firstRoll = steps.find((s) => s.type === 'roll' && s.rollKind !== 'request');
    const consumeResourceKey = this.els.selCustomItemConsumeRes?.value?.trim() || '';
    const itemPayload = {
      name,
      kind,
      usageMode,
      maxUses,
      ...(maxUsesFormula ? { maxUsesFormula } : {}),
      ...(consumeResourceKey ? { consumeResourceKey } : {}),
      formula: firstRoll ? firstRoll.formula : '',
      message: this.els.inpCustomItemMsg ? this.els.inpCustomItemMsg.value.trim() : '',
      tags,
      passives,
      steps,
      icon: this.selectedItemIcon,
      color: this.selectedItemColor || '#8b5cf6'
    };
    const tokenEdit = this.editingTokenItem;
    const createTarget = this.creatingTokenContainer;
    this.creatingTokenContainer = null;
    const saved = tokenEdit
      ? Service.updateTokenInventoryItem(tokenEdit.tokenId, tokenEdit.invUid, itemPayload)
      : Service.saveCustomItem({
          key: this.editingCompendiumKey || undefined,
          ...itemPayload,
          folder: this.els.inpCustomItemFolder.value.trim()
        });
    if (!tokenEdit && createTarget && saved) {
      Service.equipItemToToken(createTarget.tokenId, saved);
    }
    this.els.inpCustomItemName.value = '';
    this.els.inpCustomItemFolder.value = '';
    if (this.els.selCustomItemConsumeRes) this.els.selCustomItemConsumeRes.value = '';
    this.resetItemCreatorBlocks();
    closeAllCompendiumForms?.();
    if (saved) {
      this.showActionToast(
        tokenEdit
          ? `${saved.name} actualizado en ficha.`
          : createTarget
            ? `${saved.name} creado y añadido a la ficha.`
            : `${saved.name} guardado en Complementos.`
      );
    }
  }
};
