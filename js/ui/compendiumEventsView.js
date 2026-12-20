/* ==========================================================================
   COMPENDIUM EVENTS VIEW: FORMULARIOS, PICKERS Y DRAG-AND-DROP DE CARPETAS
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261218a1';
import { Service } from '../core/service.js?v=20261218a1';
import { normalizeGridConfig } from '../utils/gridGeometry.js?v=20261218a1';
import {
  displayValueToMeters,
  normalizeSceneLighting
} from '../utils/lightingModel.js?v=20261218a1';
import { clampTokenSize } from '../utils/tokenTemplateSync.js?v=20261218a1';
import { parseDragSpec } from '../utils/compendiumDragModel.js?v=20261218a1';
import { isUvttFileName } from '../utils/uvttImporter.js?v=20261218a1';
import { WebPConverter } from '../utils/webpConverter.js?v=20261218a1';
import { CompendiumTouchDragViewMethods } from './compendiumTouchDragView.js?v=20261218a1';

export const CompendiumEventsViewMethods = {
  ...CompendiumTouchDragViewMethods,
  bindCompendiumEvents() {
    const setCompendiumBrowseVisible = (visible) => {
      [this.els.compendiumTabs, this.els.inpCompendiumSearch, this.els.tokenTemplatesGrid, this.els.btnNewCompendiumFolder].forEach((el) => {
        if (!el) return;
        el.classList.toggle('hidden', !visible);
      });
    };

    // 5. Compendio Derecho Tabs, Carpetas & Formularios
    this.closeAllCompendiumForms = () => {
      this.editingCompendiumKey = null;
      this.pendingCustomPropImageUrl = '';
      [this.els.compendiumFolderForm, this.els.customTokenForm, this.els.customItemForm, this.els.customMapForm, this.els.customPropForm].forEach((f) => {
        if (!f) return;
        f.classList.add('hidden');
        f.classList.remove('flex');
      });
      if (this.els.customItemIconGrid) {
        this.els.customItemIconGrid.classList.add('hidden');
        this.renderCustomItemIconGrid();
      }
      this.setCustomTokenItemsPickerOpen(false);
      if (this.els.lblCustomItemFormTitle) this.els.lblCustomItemFormTitle.textContent = 'Nuevo complemento';
      if (this.els.lblCustomFormTitle) this.els.lblCustomFormTitle.textContent = 'Nuevo personaje';
      if (this.els.lblCustomMapFormTitle) this.els.lblCustomMapFormTitle.textContent = 'Nuevo escenario';
      if (this.els.lblCustomPropFormTitle) this.els.lblCustomPropFormTitle.textContent = 'Nuevo prop / tile';
      if (this.els.imgCustomPropPreview) {
        this.els.imgCustomPropPreview.src = '';
        this.els.imgCustomPropPreview.classList.add('hidden');
      }
      this.els.svgCustomPropPlaceholder?.classList.remove('hidden');
      this.pendingCustomMapGrid = normalizeGridConfig({});
      this.pendingCustomMapLighting = normalizeSceneLighting({});
      this.selectedCustomSceneryKind = 'map';
      this.pendingPropPackSeedFiles = [];
      if (this.els.lblPropPackSeedSummary) {
        this.els.lblPropPackSeedSummary.textContent = 'Añadir imágenes iniciales (opcional)';
      }
      this.syncCustomSceneryKindSeg?.();
      this.selectedCustomMapMode = 'tactical';
      this.syncCustomMapModeSeg();
      this.syncCustomTokenSheetTypeSelect?.('default');
      this.selectedItemUsageMode = 'permanent';
      this.syncCustomItemUsageSeg(true);
      if (this.els.selCustomMapWeather) this.els.selCustomMapWeather.value = 'none';
      if (this.els.inpCustomMapBgColor) this.els.inpCustomMapBgColor.value = '#0f172a';
      this.renderCustomMapGridSummary();
      if (this.els.btnToggleCustomToken) this.els.btnToggleCustomToken.classList.remove('portal-btn-accent');
      if (this.els.btnNewCompendiumFolder) this.els.btnNewCompendiumFolder.classList.remove('portal-btn-accent');
      setCompendiumBrowseVisible(true);
    };
    const closeAllCompendiumForms = this.closeAllCompendiumForms;

    this.openCompendiumForm = (formEl, triggerBtn, focusEl, keepEditKey = false) => {
      const wasOpen = !keepEditKey && formEl && !formEl.classList.contains('hidden');
      const prevEditKey = keepEditKey ? this.editingCompendiumKey : null;
      closeAllCompendiumForms();
      this.editingCompendiumKey = prevEditKey;
      if (!wasOpen && formEl) {
        formEl.classList.remove('hidden');
        formEl.classList.add('flex');
        if (formEl !== this.els.compendiumFolderForm) {
          setCompendiumBrowseVisible(false);
        }
        if (triggerBtn) triggerBtn.classList.add('portal-btn-accent');
        if (focusEl) focusEl.focus();
      }
    };
    const openCompendiumForm = this.openCompendiumForm;

    const openFormTokenEditor = (file = null) => {
      const curUrl = this.els.inpCustomTokenImg?.value.trim() || '';
      this.openTokenEditor?.({
        initialUrl: file ? '' : curUrl,
        file,
        defaultColor: this.selectedTokenColor || '#8b5cf6',
        canRemove: Boolean(curUrl),
        onApply: (dataUrl) => {
          if (this.els.inpCustomTokenImg) this.els.inpCustomTokenImg.value = dataUrl;
          this.renderCustomTokenPreview();
          this.showActionToast('Token listo.');
        },
        onRemove: () => {
          if (this.els.inpCustomTokenImg) this.els.inpCustomTokenImg.value = '';
          this.renderCustomTokenPreview();
        }
      });
    };

    if (this.els.fileCustomTokenImg) {
      this.els.fileCustomTokenImg.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        openFormTokenEditor(file);
      });
    }
    this.els.btnOpenTokenStudioForm?.addEventListener('click', () => openFormTokenEditor());
    this.els.btnEditCustomTokenImg?.addEventListener('click', () => openFormTokenEditor());
    this.els.btnCustomTokenPreview?.addEventListener('click', () => openFormTokenEditor());
    this.els.btnCustomTokenPreview?.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.els.btnCustomTokenPreview.classList.add('ring-2', 'ring-violet-400');
    });
    this.els.btnCustomTokenPreview?.addEventListener('dragleave', (e) => {
      e.stopPropagation();
      this.els.btnCustomTokenPreview.classList.remove('ring-2', 'ring-violet-400');
    });
    this.els.btnCustomTokenPreview?.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.els.btnCustomTokenPreview.classList.remove('ring-2', 'ring-violet-400');
      const file = e.dataTransfer?.files?.[0];
      if (file && file.type?.startsWith('image/')) {
        openFormTokenEditor(file);
      }
    });
    this.els.inpCustomTokenImg?.addEventListener('input', () => this.renderCustomTokenPreview());
    this.els.inpCustomTokenName?.addEventListener('input', () => this.renderCustomTokenPreview());
    const openCustomMapGridCalibrator = () => {
      const title = this.els.inpCustomMapName?.value.trim() || 'Nuevo escenario';
      const imageUrl = this.els.inpCustomMapImg?.value.trim() || '';
      const editingKey = this.editingCompendiumKey || '';
      const isEditingActive = Boolean(editingKey && Service.getActiveSceneKey() === editingKey);
      this.openMapGridEditor?.({
        title,
        mapId: imageUrl ? 'custom' : 'empty',
        sceneKey: editingKey,
        isActiveScene: isEditingActive,
        imageUrl,
        initialGrid: this.pendingCustomMapGrid || normalizeGridConfig({}),
        initialLighting: this.pendingCustomMapLighting || normalizeSceneLighting({}),
        walls: editingKey ? (isEditingActive ? Service.state.walls : Service.state.sceneLayers?.[editingKey]?.walls || []) : [],
        onApply: ({ grid, lighting }) => {
          this.pendingCustomMapGrid = grid;
          this.pendingCustomMapLighting = lighting;
          this.renderCustomMapGridSummary();
        }
      });
    };

    this.els.customMapModeSeg?.querySelectorAll('[data-map-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedCustomMapMode = btn.dataset.mapMode === 'narrative' ? 'narrative' : 'tactical';
        this.syncCustomMapModeSeg();
      });
    });
    this.els.customMapBgRow?.querySelectorAll('[data-map-bg-swatch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.els.inpCustomMapBgColor) {
          this.els.inpCustomMapBgColor.value = btn.dataset.mapBgSwatch || '#0f172a';
        }
      });
    });

    if (this.els.fileCustomMapImg) {
      this.els.fileCustomMapImg.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          if (isUvttFileName(file.name)) {
            const rawText = await file.text();
            const res = await Service.importUvttMap(rawText, file.name, { activate: true });
            closeAllCompendiumForms();
            if (res?.entry) {
              const wallTotal = (res.stats?.wallCount || 0) + (res.stats?.terrainCount || 0);
              this.showActionToast(
                `Mapa "${res.entry.name}" importado (${wallTotal} muros, ${res.stats?.doorCount || 0} puertas, ${res.stats?.lightCount || 0} luces).`
              );
            }
          } else {
            this.els.inpCustomMapImg.value = await Service.compressImageFile(file);
            if (this.selectedCustomMapMode !== 'narrative') {
              openCustomMapGridCalibrator();
            }
          }
        } catch (err) {
          this.showActionToast(err.message);
        }
        e.target.value = '';
      });
    }
    this.els.btnCustomMapGridConfig?.addEventListener('click', openCustomMapGridCalibrator);

    this.els.compendiumTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-comp-tab]');
      if (!btn) return;
      this.openPropPackKey = null;
      closeAllCompendiumForms();
      Service.state.compendiumTab = btn.dataset.compTab;
      Service.notify();
    });

    this.els.inpCompendiumSearch.addEventListener('input', (e) => {
      Service.state.compendiumSearch = e.target.value;
      Service.notify();
    });

    if (this.els.btnNewCompendiumFolder) {
      this.els.btnNewCompendiumFolder.addEventListener('click', () => {
        openCompendiumForm(this.els.compendiumFolderForm, this.els.btnNewCompendiumFolder, this.els.inpNewFolderName);
      });
    }
    this.els.compendiumFolderForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = this.els.inpNewFolderName.value.trim();
      if (!name) return;
      const tab = Service.state.compendiumTab || 'actors';
      Service.ensureCompendiumFolder(tab, name, false);
      this.els.inpNewFolderName.value = '';
      closeAllCompendiumForms();
      this.showActionToast(`Carpeta "${name}" creada.`);
    });

    if (this.els.tokenTemplatesGrid) {
      let springTimer = null;
      let springFolderKey = '';
      const clearFolderDropVisuals = () => {
        if (springTimer) {
          clearTimeout(springTimer);
          springTimer = null;
        }
        springFolderKey = '';
        this.els.tokenTemplatesGrid.classList.remove('is-root-drop-target');
        this.els.tokenTemplatesGrid.querySelectorAll('.is-folder-drop-target').forEach((el) => {
          el.classList.remove('is-folder-drop-target');
        });
      };

      this.els.tokenTemplatesGrid.addEventListener('dragover', (e) => {
        const spec = parseDragSpec(this._activeDragSpec);
        const tab = Service.state.compendiumTab || 'actors';
        if (!spec || spec.tab !== tab) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';

        const folderEl = e.target?.closest?.('[data-folder-drop]');
        this.els.tokenTemplatesGrid.querySelectorAll('.is-folder-drop-target').forEach((el) => {
          if (el !== folderEl) el.classList.remove('is-folder-drop-target');
        });
        if (folderEl) {
          this.els.tokenTemplatesGrid.classList.remove('is-root-drop-target');
          folderEl.classList.add('is-folder-drop-target');
          const folderName = folderEl.dataset.folderDrop || '';
          const fKey = `${tab}:${folderName}`;
          if (this.collapsedFolders?.has(fKey)) {
            if (springFolderKey !== fKey) {
              if (springTimer) clearTimeout(springTimer);
              springFolderKey = fKey;
              springTimer = setTimeout(() => {
                this.collapsedFolders?.delete(fKey);
                this.renderCompendium(Service.state);
              }, 500);
            }
          } else if (springTimer) {
            clearTimeout(springTimer);
            springTimer = null;
            springFolderKey = '';
          }
        } else {
          if (springTimer) {
            clearTimeout(springTimer);
            springTimer = null;
            springFolderKey = '';
          }
          this.els.tokenTemplatesGrid.classList.add('is-root-drop-target');
        }
      });

      this.els.tokenTemplatesGrid.addEventListener('dragleave', (e) => {
        if (!this.els.tokenTemplatesGrid.contains(e.relatedTarget)) {
          clearFolderDropVisuals();
        }
      });

      this.els.tokenTemplatesGrid.addEventListener('drop', (e) => {
        const rawSpec =
          (e.dataTransfer && (e.dataTransfer.getData('application/x-portal-drag') || e.dataTransfer.getData('text/plain'))) ||
          this._activeDragSpec ||
          '';
        const spec = parseDragSpec(rawSpec);
        const tab = Service.state.compendiumTab || 'actors';
        const folderEl = e.target?.closest?.('[data-folder-drop]');
        const targetFolder = folderEl ? folderEl.dataset.folderDrop || '' : '';
        clearFolderDropVisuals();
        if (!spec || spec.tab !== tab) return;
        e.preventDefault();
        e.stopPropagation();
        this._isInternalDrag = false;
        this._activeDragSpec = '';
        const moved = Service.moveCompendiumEntryToFolder(tab, spec.key, targetFolder);
        if (moved) {
          this.showActionToast(targetFolder ? `Movido a "${targetFolder}".` : 'Movido a la raíz del Baúl.');
        }
      });

      window.addEventListener('dragend', clearFolderDropVisuals);
    }

    if (this.els.btnToggleCustomToken) {
      this.els.btnToggleCustomToken.addEventListener('click', () => {
        const tab = Service.state.compendiumTab || 'actors';
        if (tab === 'items') {
          this.resetItemCreatorBlocks();
          this.selectedItemUsageMode = 'permanent';
          this.syncCustomItemUsageSeg(true);
          openCompendiumForm(this.els.customItemForm, this.els.btnToggleCustomToken, this.els.inpCustomItemName);
        }
        else if (tab === 'maps') {
          if (this.openPropPackKey) {
            if (this.els.customPropForm && !this.els.customPropForm.classList.contains('hidden')) {
              closeAllCompendiumForms();
            } else {
              this.openCustomPropFormForCreate?.(this.openPropPackKey);
            }
          } else {
            this.pendingCustomMapGrid = normalizeGridConfig({});
            this.pendingCustomMapLighting = normalizeSceneLighting({});
            this.renderCustomMapGridSummary();
            openCompendiumForm(this.els.customMapForm, this.els.btnToggleCustomToken, this.els.inpCustomMapName);
          }
        }
        else {
          this.resetCustomTokenFormDraft(Service.state);
          openCompendiumForm(this.els.customTokenForm, this.els.btnToggleCustomToken, this.els.inpCustomTokenName);
        }
      });
    }
    if (this.els.btnCancelCustomToken) this.els.btnCancelCustomToken.addEventListener('click', closeAllCompendiumForms);
    if (this.els.btnCancelCustomItem) this.els.btnCancelCustomItem.addEventListener('click', closeAllCompendiumForms);
    if (this.els.btnCancelCustomMap) this.els.btnCancelCustomMap.addEventListener('click', closeAllCompendiumForms);
    if (this.els.btnCancelCustomProp) this.els.btnCancelCustomProp.addEventListener('click', closeAllCompendiumForms);
    this._openCompendiumForm = openCompendiumForm;

    this.els.btnCustomPropPreview?.addEventListener('click', () => {
      this.els.inpCustomPropFile?.click();
    });
    this.els.inpCustomPropFile?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const webpUrl = await WebPConverter.fileToWebPDataUrl(file, 1024, 0.88);
        this.pendingCustomPropImageUrl = webpUrl;
        if (this.els.imgCustomPropPreview) {
          this.els.imgCustomPropPreview.src = webpUrl;
          this.els.imgCustomPropPreview.classList.remove('hidden');
          this.els.svgCustomPropPlaceholder?.classList.add('hidden');
        }
        if (this.els.inpCustomPropName && !this.els.inpCustomPropName.value.trim()) {
          this.els.inpCustomPropName.value = file.name.replace(/\.[^/.]+$/, '');
        }
      } catch (err) {
        this.showActionToast(err.message || 'Error al procesar imagen.');
      }
      e.target.value = '';
    });

    this.els.customTokenSizeSeg?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-token-size]');
      if (!btn) return;
      this.selectedTokenSize = clampTokenSize(btn.dataset.tokenSize, 1);
      this.syncCustomTokenSizeSeg();
    });

    this.els.customItemUsageSeg?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-item-usage]');
      if (!btn) return;
      const nextMode = btn.dataset.itemUsage;
      const changed = nextMode !== this.selectedItemUsageMode;
      this.selectedItemUsageMode = nextMode;
      this.syncCustomItemUsageSeg(changed);
    });
    this.els.customTokenAllySeg?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-token-ally]');
      if (!btn) return;
      this.selectedTokenAlly = btn.dataset.tokenAlly === 'enemy' ? 'enemy' : 'ally';
      this.syncCustomTokenAllyHint();
    });
    this.els.customTokenDetailsToggle?.addEventListener('click', () => {
      const isOpen = this.els.customTokenDetailsBody && !this.els.customTokenDetailsBody.classList.contains('hidden');
      this.setCustomTokenDetailsOpen(!isOpen);
    });
    this.els.btnToggleCustomTokenItemsPicker?.addEventListener('click', () => {
      this.setCustomTokenItemsPickerOpen(!this.customTokenItemsPickerOpen);
    });
    this.els.btnCloseCustomTokenItemsPicker?.addEventListener('click', () => {
      this.setCustomTokenItemsPickerOpen(false);
    });
    this.els.inpCustomTokenItemSearch?.addEventListener('input', (e) => {
      this.customTokenItemsPickerQuery = e.target.value;
      this.renderCustomTokenItemsPickerList(Service.state);
    });
    this.els.customTokenItemsPickerList?.addEventListener('click', (e) => {
      const folderBtn = e.target.closest('[data-picker-toggle-folder]');
      if (folderBtn) {
        if (!this.expandedPickerFolders) this.expandedPickerFolders = new Set();
        const id = folderBtn.dataset.pickerToggleFolder;
        if (this.expandedPickerFolders.has(id)) this.expandedPickerFolders.delete(id);
        else this.expandedPickerFolders.add(id);
        this.renderCustomTokenItemsPickerList(Service.state);
        return;
      }
      const decBtn = e.target.closest('[data-picker-dec-item]');
      if (decBtn && Array.isArray(this.pendingCustomTokenItems)) {
        const key = decBtn.dataset.pickerDecItem;
        const idx = this.pendingCustomTokenItems.lastIndexOf(key);
        if (idx >= 0) {
          this.pendingCustomTokenItems.splice(idx, 1);
          this.renderCustomTokenStarterItems(Service.state);
        }
        return;
      }
      const addBtn = e.target.closest('[data-picker-add-item]');
      if (addBtn) {
        const key = addBtn.dataset.pickerAddItem;
        if (!key) return;
        if (!Array.isArray(this.pendingCustomTokenItems)) this.pendingCustomTokenItems = [];
        this.pendingCustomTokenItems.push(key);
        this.renderCustomTokenStarterItems(Service.state);
      }
    });
    this.els.customTokenStarterItems?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove-starter-idx]');
      if (!btn || !Array.isArray(this.pendingCustomTokenItems)) return;
      const idx = Number(btn.dataset.removeStarterIdx);
      if (Number.isInteger(idx) && idx >= 0 && idx < this.pendingCustomTokenItems.length) {
        this.pendingCustomTokenItems.splice(idx, 1);
        this.renderCustomTokenStarterItems(Service.state);
      }
    });

    this.bindItemCreatorEvents();
    this.renderCreatorBlocks();
    this.renderCustomItemIconGrid();
    this.renderCustomColorGrids();

    if (this.els.btnToggleItemIconPicker && this.els.customItemIconGrid) {
      this.els.btnToggleItemIconPicker.addEventListener('click', () => {
        this.els.customItemIconGrid.classList.toggle('hidden');
        this.renderCustomItemIconGrid();
      });
    }

    this.els.customTokenForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = this.els.inpCustomTokenName.value.trim();
      if (!name) return;
      const isAlly = this.selectedTokenAlly !== 'enemy';
      const stats = {};
      this.els.customTokenStatsGrid?.querySelectorAll('[data-custom-stat-key]').forEach((inp) => {
        const k = inp.dataset.customStatKey;
        if (k) stats[k] = Number(inp.value) || 0;
      });
      const vUnit = Selector.getSystemVisionConfig(Service.state).distanceUnit;
      const rawVision = String(this.els.inpCustomTokenVision?.value ?? '').trim();
      const visionMeters = rawVision === '' ? null : displayValueToMeters(Number(rawVision), vUnit);
      const rawLight = String(this.els.inpCustomTokenLight?.value ?? '').trim();
      const lightMeters = rawLight === '' ? 0 : displayValueToMeters(Number(rawLight), vUnit);

      const saved = Service.saveCustomActor({
        key: this.editingCompendiumKey || undefined,
        name,
        role: this.els.inpCustomTokenRole.value.trim() || (isAlly ? 'Protagonista' : 'Secundario'),
        folder: this.els.inpCustomTokenFolder.value.trim(),
        isAlly,
        sheetTypeId: this.els.selCustomTokenSheetType?.value || 'default',
        size: clampTokenSize(this.selectedTokenSize, 1),
        visionMeters,
        lightMeters,
        imageUrl: this.els.inpCustomTokenImg.value.trim(),
        publicDescription: this.els.inpCustomTokenPublicDesc ? this.els.inpCustomTokenPublicDesc.value.trim() : '',
        color: this.selectedTokenColor || '#8b5cf6',
        hp: Number(this.els.inpCustomTokenHp.value) || 16,
        ac: Number(this.els.inpCustomTokenAc.value) || 13,
        stats,
        starterItems: Array.isArray(this.pendingCustomTokenItems) ? [...this.pendingCustomTokenItems] : []
      });
      this.resetCustomTokenFormDraft(Service.state);
      closeAllCompendiumForms();
      this.showActionToast(`${saved.name} guardado en Personajes.`);
    });

    this.els.customItemForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = this.els.inpCustomItemName.value.trim();
      if (!name) return;
      const kind = this.els.selCustomItemKind.value;
      const usageMode = this.selectedItemUsageMode || 'permanent';
      const maxUses = usageMode === 'permanent' ? 0 : Math.max(1, Math.min(999, Math.trunc(Number(this.els.inpCustomItemMaxUses?.value) || 1)));
      const { passives, steps } = this.getCreatorPayload();
      const firstRoll = steps.find((s) => s.type === 'roll' && s.rollKind !== 'request');
      const saved = Service.saveCustomItem({
        key: this.editingCompendiumKey || undefined,
        name,
        kind,
        usageMode,
        maxUses,
        folder: this.els.inpCustomItemFolder.value.trim(),
        formula: firstRoll ? firstRoll.formula : '',
        message: this.els.inpCustomItemMsg ? this.els.inpCustomItemMsg.value.trim() : '',
        passives,
        steps,
        icon: this.selectedItemIcon,
        color: this.selectedItemColor || '#8b5cf6'
      });
      this.els.inpCustomItemName.value = '';
      this.els.inpCustomItemFolder.value = '';
      this.resetItemCreatorBlocks();
      closeAllCompendiumForms();
      this.showActionToast(`${saved.name} guardado en Complementos.`);
    });

    this.bindPropPackFormEvents?.();
    this.els.customMapForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = this.els.inpCustomMapName.value.trim();
      if (!name) return;
      if (this.selectedCustomSceneryKind === 'propPack') {
        await this.submitCustomPropPackFromForm?.(name, closeAllCompendiumForms);
        return;
      }
      const sceneMode = this.selectedCustomMapMode || 'tactical';
      const imageUrl = this.els.inpCustomMapImg.value.trim();
      if (sceneMode === 'narrative' && !imageUrl) {
        this.showActionToast('Los escenarios narrativos requieren una imagen.');
        return;
      }
      const saved = Service.saveCustomMap({
        key: this.editingCompendiumKey || undefined,
        name,
        imageUrl,
        bgColor: this.els.inpCustomMapBgColor?.value || '#0f172a',
        desc: this.els.inpCustomMapDesc.value.trim() || 'Escenario personalizado',
        folder: this.els.inpCustomMapFolder.value.trim(),
        sceneMode,
        weather: this.els.selCustomMapWeather?.value || 'none',
        grid: this.pendingCustomMapGrid,
        lighting: this.pendingCustomMapLighting
      });
      this.els.inpCustomMapName.value = '';
      this.els.inpCustomMapImg.value = '';
      if (this.els.inpCustomMapBgColor) this.els.inpCustomMapBgColor.value = '#0f172a';
      this.els.inpCustomMapDesc.value = '';
      this.els.inpCustomMapFolder.value = '';
      closeAllCompendiumForms();
      this.showActionToast(`${saved.name} guardado en Escenarios.`);
    });

    this.els.customPropForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = this.els.inpCustomPropName?.value.trim() || '';
      const imageUrl = String(this.pendingCustomPropImageUrl || '').trim();
      if (!name || !imageUrl) {
        this.showActionToast('Elige una imagen y nombre para el prop.');
        return;
      }
      const packKey = this.els.selCustomPropMapKey?.value || '';
      const saved = Service.saveCustomProp({
        key: this.editingCompendiumKey || undefined,
        name,
        imageUrl,
        layer: this.els.selCustomPropLayer?.value || 'under',
        cellsW: Number(this.els.inpCustomPropCellsW?.value) || 2,
        cellsH: Number(this.els.inpCustomPropCellsH?.value) || 2,
        packKey
      });
      closeAllCompendiumForms();
      if (saved) {
        this.openPropPackKey = saved.packKey || this.openPropPackKey;
        this.showActionToast(`${saved.name} guardado en Props.`);
        this.renderCompendium(Service.state);
      }
    });

    this.bindMobileCompendiumTouchDrag();
  }
};
