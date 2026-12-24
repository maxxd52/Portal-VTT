/* ==========================================================================
   COMPENDIUM PROP PACKS VIEW: MOSAIC CARDS, 3xN DRILL-DOWN & BATCH DROP
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261224c2';
import { Service } from '../core/service.js?v=20261224c2';
import { WebPConverter } from '../utils/webpConverter.js?v=20261224c2';

function measureImageCells(dataUrl) {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve({ cellsW: 2, cellsH: 2 });
      return;
    }
    const img = new Image();
    img.onload = () => {
      const w = Math.max(1, img.naturalWidth || 1);
      const h = Math.max(1, img.naturalHeight || 1);
      const snapHalf = (v) => Math.max(0.5, Math.min(20, Math.round(v * 2) / 2));
      if (w >= h) {
        resolve({ cellsW: 2, cellsH: snapHalf((2 * h) / w) });
      } else {
        resolve({ cellsW: snapHalf((2 * w) / h), cellsH: 2 });
      }
    };
    img.onerror = () => resolve({ cellsW: 2, cellsH: 2 });
    img.src = dataUrl;
  });
}

export const CompendiumPropPacksViewMethods = {
  bindPropPackFormEvents() {
    this.els.customSceneryKindSeg?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-scenery-kind]');
      if (!btn) return;
      this.selectedCustomSceneryKind = btn.dataset.sceneryKind === 'propPack' ? 'propPack' : 'map';
      this.syncCustomSceneryKindSeg?.();
    });
    this.els.btnPropPackSeedFiles?.addEventListener('click', () => {
      this.els.inpPropPackSeedFiles?.click();
    });
    this.els.inpPropPackSeedFiles?.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (!files.length) return;
      this.pendingPropPackSeedFiles = files;
      if (this.els.lblPropPackSeedSummary) {
        this.els.lblPropPackSeedSummary.textContent = files.length === 1
          ? `1 imagen lista: ${files[0].name}`
          : `${files.length} imágenes listas para importar`;
      }
    });
  },

  async submitCustomPropPackFromForm(name, closeAllCompendiumForms) {
    const seedFiles = Array.isArray(this.pendingPropPackSeedFiles) ? [...this.pendingPropPackSeedFiles] : [];
    const savedPack = Service.saveCustomPropPack({
      key: this.editingCompendiumKey || undefined,
      name,
      desc: this.els.inpCustomMapDesc.value.trim(),
      folder: this.els.inpCustomMapFolder.value.trim()
    });
    this.els.inpCustomMapName.value = '';
    this.els.inpCustomMapDesc.value = '';
    this.els.inpCustomMapFolder.value = '';
    closeAllCompendiumForms();
    if (savedPack) {
      this.openPropPackKey = savedPack.key;
      if (seedFiles.length > 0) {
        await this.importPropFilesToPack?.(seedFiles, savedPack.key);
      } else {
        this.showActionToast(`${savedPack.name} guardado en Escenarios.`);
      }
      this.renderCompendium(Service.state);
    }
  },

  renderPropPackCardHtml(pack, packProps = [], state = Service.state) {
    const esc = (s) => this.escapeHtml(s);
    const previewProps = packProps.slice(0, 4);
    const mosaicHtml = previewProps.length
      ? `<div class="w-full h-full grid grid-cols-2 grid-rows-2 gap-1 p-1.5 bg-black/25">
          ${Array.from({ length: 4 }, (_, idx) => {
            const p = previewProps[idx];
            if (!p) return `<div class="rounded bg-white/5"></div>`;
            const url = p.imageUrl || state.mediaAssets?.[p.mediaId]?.url || '';
            return url
              ? `<div class="rounded bg-black/25 flex items-center justify-center overflow-hidden p-0.5"><img src="${esc(url)}" alt="${esc(p.name)}" loading="lazy" draggable="false" class="w-full h-full object-contain pointer-events-none select-none" /></div>`
              : `<div class="rounded bg-white/5"></div>`;
          }).join('')}
        </div>`
      : `<div class="w-full h-full flex items-center justify-center bg-black/20 opacity-40">
          <svg class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
        </div>`;

    const countLabel = `Props · ${packProps.length}`;
    return `
      <div
        draggable="true"
        data-drag-spec="propPack:${esc(pack.key)}"
        data-prop-pack-key="${esc(pack.key)}"
        class="group portal-map-card cursor-pointer"
      >
        <div class="portal-map-card-preview">
          ${mosaicHtml}
          <div class="portal-map-card-scrim"></div>
          <div class="portal-map-badges">
            <span class="portal-map-mode-pill">${countLabel}</span>
          </div>
          <button type="button" data-prop-pack-menu="${esc(pack.key)}" class="portal-map-card-menu" title="Opciones">
            <span class="text-xs leading-none">⋯</span>
          </button>
        </div>
        <div class="px-2.5 py-2 min-w-0">
          <div class="font-semibold text-xs truncate">${esc(pack.name)}</div>
          <div class="text-[11px] opacity-65 truncate">${esc(pack.desc || 'Pack de props')}</div>
        </div>
      </div>
    `;
  },

  async importPropFilesToPack(files, packKey) {
    const list = Array.from(files || []).filter((f) => f && (!f.type || f.type.startsWith('image/')));
    if (!list.length || !packKey) return 0;
    let imported = 0;
    for (const file of list) {
      try {
        const webpUrl = await WebPConverter.toWebPDataUrl(file, { maxDim: 1024, quality: 0.88 });
        const { cellsW, cellsH } = await measureImageCells(webpUrl);
        const name = file.name.replace(/\.[^/.]+$/, '') || 'Prop';
        const saved = Service.saveCustomProp({
          name,
          imageUrl: webpUrl,
          layer: 'under',
          cellsW,
          cellsH,
          packKey
        });
        if (saved) imported += 1;
      } catch {
        // Ignore non-decodable files in batch drop
      }
    }
    if (imported > 0) {
      this.showActionToast(imported === 1 ? '1 prop añadido al pack.' : `${imported} props añadidos al pack.`);
    } else {
      this.showActionToast('No se pudieron importar las imágenes.');
    }
    return imported;
  },

  openPropPackMenu(packKey, cx, cy) {
    const pack = (Service.state.customPropPacks || []).find((p) => p && p.key === packKey);
    if (!pack) return;
    const actions = [
      {
        icon: 'map',
        label: 'Abrir pack',
        onClick: () => {
          this.openPropPackKey = pack.key;
          this.renderCompendium(Service.state);
        }
      },
      {
        icon: 'plus',
        label: 'Añadir prop',
        onClick: () => {
          this.openCustomPropFormForCreate?.(pack.key);
        }
      },
      {
        icon: 'copy',
        label: 'Duplicar pack',
        onClick: () => {
          const copy = Service.duplicateCustomPropPack(pack.key);
          if (copy) this.showActionToast(`Pack "${copy.name}" duplicado.`);
        }
      },
      {
        icon: 'edit',
        label: 'Editar pack',
        onClick: () => {
          this.openCustomPropPackFormForEdit?.(pack);
        }
      },
      {
        icon: 'trash',
        label: 'Eliminar pack',
        danger: true,
        onClick: () => {
          if (this.openPropPackKey === pack.key) this.openPropPackKey = null;
          Service.deleteCustomPropPack(pack.key);
          this.showActionToast('Pack de props eliminado.');
        }
      }
    ];
    this.openListContextMenu(cx, cy, pack.name, 'Pack de Props', actions);
  },

  renderPropPackReadView(state, pack, allProps, q) {
    const esc = (s) => this.escapeHtml(s);
    const packProps = (allProps || []).filter((p) => {
      if (!p || p.packKey !== pack.key) return false;
      if (!q) return true;
      return (p.name || '').toLowerCase().includes(q);
    });
    const layerTag = { over: 'Sobre', roof: 'Techo' };

    const cardsHtml = packProps.length
      ? packProps
          .map((p) => {
            const url = p.imageUrl || state.mediaAssets?.[p.mediaId]?.url || '';
            const badge = layerTag[p.layer]
              ? `<span class="absolute top-1 left-1 px-1 py-0.2 rounded text-[8.5px] font-semibold bg-black/65 text-white/90 pointer-events-none">${layerTag[p.layer]}</span>`
              : '';
            return `
              <div
                draggable="true"
                data-drag-spec="prop:${esc(p.key)}"
                data-prop-key="${esc(p.key)}"
                class="group relative aspect-square rounded-xl portal-subpanel border overflow-hidden flex flex-col items-center justify-center p-1.5 cursor-grab hover:border-white/25 transition-colors"
                style="border-color: var(--hairline);"
                title="${esc(p.name)} (${p.cellsW || 2}×${p.cellsH || 2})"
              >
                ${badge}
                <button type="button" data-prop-menu="${esc(p.key)}" class="portal-btn w-5 h-5 p-0 rounded-full flex items-center justify-center absolute top-1 right-1 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity bg-black/65" title="Opciones">
                  <span class="text-[11px] leading-none">⋯</span>
                </button>
                ${
                  url
                    ? `<img src="${esc(url)}" alt="${esc(p.name)}" loading="lazy" draggable="false" class="w-full h-full object-contain pointer-events-none select-none" />`
                    : `<div class="w-full h-full rounded bg-white/5"></div>`
                }
                <div class="absolute inset-x-0 bottom-0 px-1.5 py-0.5 bg-gradient-to-t from-black/80 via-black/45 to-transparent pointer-events-none">
                  <div class="text-[10px] font-medium truncate text-center text-white/95">${esc(p.name)}</div>
                </div>
              </div>
            `;
          })
          .join('')
      : `<div class="col-span-3 portal-subpanel rounded-xl px-3 py-6 text-center text-[11px] opacity-65 border border-dashed" style="border-color: var(--hairline);">
          Suelta imágenes PNG/WebP aquí o pulsa <strong>+</strong> para añadir props.
        </div>`;

    this.els.tokenTemplatesGrid.innerHTML = `
      <div class="flex flex-col gap-2 min-h-0" data-prop-pack-dropzone="${esc(pack.key)}">
        <div class="flex items-center justify-between gap-1.5 shrink-0 pb-1 border-b" style="border-color: var(--hairline);">
          <button type="button" data-close-prop-pack="1" class="portal-btn px-2 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 shrink-0" title="Volver a Escenarios">
            <svg class="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3L5 8l5 5" /></svg>
            <span>Escenarios</span>
          </button>
          <div class="min-w-0 flex-1 text-center">
            <div class="text-xs font-semibold truncate">${esc(pack.name)}</div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" data-pack-batch-upload="1" class="portal-btn portal-subpanel w-6 h-6 p-0 rounded-full flex items-center justify-center" title="Importar varias imágenes">
              <svg class="w-3 h-3 opacity-80" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 10V3M5 6l3-3 3 3M3 12.5h10" /></svg>
            </button>
            <input type="file" data-pack-batch-input="1" accept="image/*" multiple class="hidden" />
            <button type="button" data-prop-pack-menu="${esc(pack.key)}" class="portal-btn portal-subpanel w-6 h-6 p-0 rounded-full flex items-center justify-center" title="Opciones del pack">
              <span class="text-xs leading-none">⋯</span>
            </button>
          </div>
        </div>
        <div class="grid grid-cols-3 gap-1.5">
          ${cardsHtml}
        </div>
      </div>
    `;

    const grid = this.els.tokenTemplatesGrid;
    grid.querySelector('[data-close-prop-pack]')?.addEventListener('click', () => {
      this.openPropPackKey = null;
      this.renderCompendium(Service.state);
    });
    const batchInput = grid.querySelector('[data-pack-batch-input]');
    grid.querySelector('[data-pack-batch-upload]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      batchInput?.click();
    });
    batchInput?.addEventListener('change', async (e) => {
      const files = e.target.files;
      e.target.value = '';
      await this.importPropFilesToPack(files, pack.key);
    });
    grid.querySelector('[data-prop-pack-menu]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect();
      this.openPropPackMenu(pack.key, r.right, r.bottom + 4);
    });

    const dropzone = grid.querySelector('[data-prop-pack-dropzone]');
    dropzone?.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add('ring-2', 'ring-violet-400/60', 'rounded-xl');
      }
    });
    dropzone?.addEventListener('dragleave', () => {
      dropzone.classList.remove('ring-2', 'ring-violet-400/60', 'rounded-xl');
    });
    dropzone?.addEventListener('drop', async (e) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove('ring-2', 'ring-violet-400/60', 'rounded-xl');
      await this.importPropFilesToPack(e.dataTransfer.files, pack.key);
    });

    const openPropMenu = (key, cx, cy) => {
      const p = (Service.state.customProps || []).find((x) => x && x.key === key);
      if (!p) return;
      const actions = [
        {
          icon: 'plus',
          label: 'Colocar en centro del mapa',
          onClick: () => {
            const cellSize = Service.state.grid?.cellSize || 80;
            const center = Selector.screenToWorld(Service.state, window.innerWidth / 2, window.innerHeight / 2);
            Service.addMapTile({
              label: p.name,
              imageUrl: p.imageUrl || Service.state.mediaAssets?.[p.mediaId]?.url || '',
              mediaId: p.mediaId,
              x: Math.round(center.x),
              y: Math.round(center.y),
              width: Math.round((p.cellsW || 2) * cellSize),
              height: Math.round((p.cellsH || 2) * cellSize),
              layer: p.layer || 'under'
            });
            this.showActionToast(`"${p.name}" colocado en el mapa.`);
          }
        },
        {
          icon: 'edit',
          label: 'Editar prop',
          onClick: () => {
            this.openCustomPropFormForEdit?.(p);
          }
        },
        {
          icon: 'trash',
          label: 'Eliminar prop',
          danger: true,
          onClick: () => {
            Service.deleteCustomProp(p.key);
            this.showActionToast('Prop eliminado.');
          }
        }
      ];
      this.openListContextMenu(cx, cy, p.name, 'Prop / Tile', actions);
    };

    grid.querySelectorAll('[data-prop-menu]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const r = btn.getBoundingClientRect();
        openPropMenu(btn.dataset.propMenu, r.right, r.bottom + 4);
      });
    });
    grid.querySelectorAll('[data-prop-key]').forEach((tileEl) => {
      tileEl.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openPropMenu(tileEl.dataset.propKey, e.clientX, e.clientY);
      });
    });
    grid.querySelectorAll('[data-drag-spec]').forEach((card) => {
      card.addEventListener('dragstart', (e) => {
        e.stopPropagation();
        if (e.dataTransfer) {
          e.dataTransfer.setData('text/plain', card.dataset.dragSpec);
          e.dataTransfer.setData('application/x-portal-drag', card.dataset.dragSpec);
        }
      });
    });
  }
};
