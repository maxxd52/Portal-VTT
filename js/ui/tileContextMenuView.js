/* ==========================================================================
   TILE CONTEXT MENU VIEW: LAYER, OPACITY, FLIP, ROTATE, VISIBILITY & DELETE
   ========================================================================== */

import { Service } from '../core/service.js?v=20261218a1';
import { MAP_TILE_LAYERS, normalizeRotationDeg } from '../utils/mapTileModel.js?v=20261218a1';

const LAYER_LABELS = {
  under: 'Bajo',
  over: 'Sobre',
  roof: 'Techo'
};

export const TileContextMenuViewMethods = {
  openMapTileContextMenu(clientX, clientY, tile) {
    if (!tile || !tile.id || Service.state.role !== 'gm') return;

    const renderTileMenu = (curTile) => {
      if (!curTile) return;
      if (this.els.contextToolsRow) {
        this.els.contextToolsRow.classList.add('hidden');
        this.els.contextToolsRow.classList.remove('grid');
      }
      if (this.els.contextTokenHeader) {
        this.els.contextTokenHeader.style.order = '0';
        this.els.contextTokenHeader.className = 'flex items-center justify-between gap-2 px-2 py-1 rounded-xl text-[11px]';
        this.els.contextTokenHeader.innerHTML = `
          <span class="font-semibold truncate max-w-[165px]">${this.escapeHtml(curTile.label || 'Prop / Tile')}</span>
          <span class="opacity-65 text-[10px] font-mono-tech">${Math.round(curTile.width)}×${Math.round(curTile.height)}</span>
        `;
      }

      const layerBtns = MAP_TILE_LAYERS.map((layerId) => {
        const active = (curTile.layer || 'under') === layerId;
        return `<button type="button" data-ctx-tile-layer="${layerId}" class="portal-seg-btn py-1 px-1.5 text-[10px] font-semibold ${active ? 'is-active' : ''}">${LAYER_LABELS[layerId]}</button>`;
      }).join('');

      const opacityPct = Math.round((Number(curTile.opacity) || 1) * 100);
      this.els.contextSubOptionsRow.style.order = '1';
      this.els.contextSubOptionsRow.innerHTML = `
        <div class="flex flex-col gap-2 px-1 py-1">
          <div class="flex flex-col gap-1">
            <span class="text-[10px] opacity-65 font-medium">Capa</span>
            <div class="portal-seg grid-cols-3 w-full">${layerBtns}</div>
          </div>
          <label class="flex items-center justify-between gap-2 text-[10.5px]">
            <span class="opacity-75 font-medium">Opacidad</span>
            <div class="flex items-center gap-1.5">
              <input type="range" min="10" max="100" step="5" value="${opacityPct}" data-ctx-tile-opacity class="w-24 accent-purple-500 cursor-pointer" />
              <span data-ctx-tile-opacity-lbl class="font-mono-tech text-[10px] w-8 text-right tabular-nums">${opacityPct}%</span>
            </div>
          </label>
        </div>
      `;

      this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-tile-layer]').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const updated = Service.updateMapTile(curTile.id, { layer: btn.dataset.ctxTileLayer }, { pushUndo: true });
          if (updated) renderTileMenu(updated);
        });
      });

      const opInput = this.els.contextSubOptionsRow.querySelector('[data-ctx-tile-opacity]');
      const opLbl = this.els.contextSubOptionsRow.querySelector('[data-ctx-tile-opacity-lbl]');
      if (opInput) {
        opInput.addEventListener('input', (ev) => {
          ev.stopPropagation();
          const pct = Number(opInput.value) || 100;
          if (opLbl) opLbl.textContent = `${pct}%`;
          Service.updateMapTile(curTile.id, { opacity: pct / 100 }, { skipPeerSync: true });
        });
        opInput.addEventListener('change', (ev) => {
          ev.stopPropagation();
          const pct = Number(opInput.value) || 100;
          Service.updateMapTile(curTile.id, { opacity: pct / 100 });
        });
      }

      const isLocked = Boolean(curTile.locked);
      const actions = [
        {
          id: 'lock',
          label: isLocked ? 'Desbloquear posición' : 'Bloquear posición',
          icon: isLocked ? 'unlock' : 'lock',
          checked: isLocked,
          keepOpen: true,
          onClick: () => {
            const updated = Service.updateMapTile(curTile.id, { locked: !curTile.locked }, { pushUndo: true });
            if (updated) renderTileMenu(updated);
          }
        },
        ...(!isLocked
          ? [
              {
                id: 'rot90',
                label: 'Rotar 90°',
                icon: 'refresh-cw',
                keepOpen: true,
                onClick: () => {
                  const nextRot = normalizeRotationDeg((Number(curTile.rotation) || 0) + 90);
                  const updated = Service.updateMapTile(curTile.id, { rotation: nextRot }, { pushUndo: true });
                  if (updated) renderTileMenu(updated);
                }
              },
              {
                id: 'flipX',
                label: curTile.flipX ? 'Voltear H (Activo)' : 'Voltear H',
                icon: 'rotate-ccw',
                keepOpen: true,
                onClick: () => {
                  const updated = Service.updateMapTile(curTile.id, { flipX: !curTile.flipX }, { pushUndo: true });
                  if (updated) renderTileMenu(updated);
                }
              },
              {
                id: 'flipY',
                label: curTile.flipY ? 'Voltear V (Activo)' : 'Voltear V',
                icon: 'rotate-ccw',
                keepOpen: true,
                onClick: () => {
                  const updated = Service.updateMapTile(curTile.id, { flipY: !curTile.flipY }, { pushUndo: true });
                  if (updated) renderTileMenu(updated);
                }
              }
            ]
          : []),
        {
          id: 'hidden',
          label: curTile.hidden ? 'Mostrar a jugadores' : 'Ocultar a jugadores',
          icon: curTile.hidden ? 'eye' : 'eye-off',
          keepOpen: true,
          onClick: () => {
            const updated = Service.updateMapTile(curTile.id, { hidden: !curTile.hidden }, { pushUndo: true });
            if (updated) renderTileMenu(updated);
          }
        },
        {
          id: 'saveProp',
          label: 'Guardar en Baúl (Props)',
          icon: 'plus',
          onClick: () => {
            const cellSize = Service.state.grid?.cellSize || 80;
            const snapHalf = (px) => Math.max(0.5, Math.min(20, Math.round((px / cellSize) * 2) / 2));
            const packKey = this.openPropPackKey || Service.ensureDefaultPropPack()?.key || '';
            const url = curTile.imageUrl || Service.state.mediaAssets?.[curTile.mediaId]?.url || '';
            const saved = Service.saveCustomProp({
              name: curTile.label || 'Prop',
              imageUrl: url,
              mediaId: curTile.mediaId,
              layer: curTile.layer || 'under',
              cellsW: snapHalf(curTile.width),
              cellsH: snapHalf(curTile.height),
              packKey
            });
            this.hideContextMenu();
            if (saved) {
              this.showActionToast(`"${saved.name}" guardado en Pack de Props.`);
            }
          }
        },
        {
          id: 'duplicate',
          label: 'Duplicar',
          icon: 'copy',
          onClick: () => {
            Service.duplicateMapTile(curTile.id);
            this.hideContextMenu();
          }
        },
        ...(!isLocked
          ? [
              {
                id: 'delete',
                label: 'Eliminar tile',
                icon: 'trash',
                danger: true,
                onClick: () => {
                  Service.deleteMapTile(curTile.id);
                  this.hideContextMenu();
                }
              }
            ]
          : [])
      ];

      const normal = actions.filter((a) => !a.danger);
      const dangerous = actions.filter((a) => a.danger);
      const sections = [];
      if (normal.length > 0) sections.push(normal);
      if (dangerous.length > 0) sections.push(dangerous);
      this.renderContextMenuSections(this.els.contextDynamicRow, sections);
      this.positionContextMenu(clientX, clientY);
    };

    renderTileMenu(tile);
  }
};
