/* ==========================================================================
   SYSTEM PACKAGE VIEW: LIBRARY, LOCKED BANNER & EXPORT / IMPORT .rattle-system.json
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261218a1';
import { Service } from '../core/service.js?v=20261218a1';
import { makeSystemPackageFilename } from '../utils/systemPackageModel.js?v=20261218a1';

export const SystemPackageViewMethods = {
  renderSystemLockedBanner(state) {
    if (!state?.systemConfig?.locked) return '';
    const esc = (s) => this.escapeHtml(s);
    const sysName = state.systemConfig?.packageMeta?.name || 'Sistema';
    return `
      <div class="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
        <div class="min-w-0">
          <span class="font-semibold text-amber-200 block truncate">🔒 Sistema en modo solo lectura · ${esc(sysName)}</span>
          <span class="text-[10px] opacity-75 block">Las fichas y estados están protegidos contra cambios accidentales.</span>
        </div>
        <button type="button" id="btnSysUnlockClone" class="portal-btn portal-btn-accent px-2.5 py-1 rounded-lg text-[10.5px] font-semibold shrink-0">
          Clonar para editar
        </button>
      </div>
    `;
  },

  renderSystemPackageCard(state) {
    const esc = (s) => this.escapeHtml(s);
    const hasVault =
      (Array.isArray(state?.customActors) && state.customActors.length > 0) ||
      (Array.isArray(state?.customItems) && state.customItems.length > 0);
    const checked = this.sysExportIncludeCompendium !== undefined
      ? Boolean(this.sysExportIncludeCompendium)
      : hasVault;
    const library = typeof Service.listSystemLibrary === 'function' ? Service.listSystemLibrary() : [];
    const activePkgId = state?.systemConfig?.packageMeta?.id || '';

    const libraryRows = library.map((entry) => {
      const isCurrent = activePkgId && activePkgId === entry.id;
      const badge = entry.isBuiltin ? 'Oficial' : 'Local';
      const lockIcon = entry.locked ? ' · 🔒' : '';
      return `
        <div class="portal-settings-row gap-2">
          <div class="min-w-0 flex-1">
            <div class="text-xs font-semibold truncate">${esc(entry.name || 'Sistema')}</div>
            <div class="text-[10px] opacity-60 truncate">${badge}${lockIcon}${isCurrent ? ' · Activo' : ''}</div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" data-sys-lib-apply="${esc(entry.id)}" class="portal-btn ${isCurrent ? 'portal-panel opacity-75' : 'portal-btn-accent'} px-2.5 py-1 rounded-lg text-[10.5px] font-semibold">
              ${isCurrent ? 'Reaplicar' : 'Aplicar'}
            </button>
            ${
              !entry.isBuiltin
                ? `<button type="button" data-sys-lib-del="${esc(entry.id)}" class="portal-btn portal-panel w-7 h-7 p-0 rounded-lg text-rose-400 opacity-80 hover:opacity-100" title="Eliminar de biblioteca">✕</button>`
                : ''
            }
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="flex flex-col gap-1.5">
        <span class="portal-settings-label">Biblioteca de Sistemas</span>
        <div class="portal-settings-group">
          ${libraryRows}
        </div>
      </div>

      <div class="flex flex-col gap-1.5">
        <span class="portal-settings-label">Paquete de Sistema (.json)</span>
        <div class="portal-settings-group">
          <label class="portal-settings-row cursor-pointer select-none">
            <span class="flex flex-col min-w-0">
              <span class="text-xs font-medium leading-tight">Incluir Baúl (personajes y complementos)</span>
              <span class="text-[10.5px] opacity-60 leading-snug mt-0.5">Empaqueta reglas, fichas, estados y Pantalla GM sin mapas ni partida</span>
            </span>
            <span class="portal-switch">
              <input type="checkbox" id="chkSysExportCompendium" ${checked ? 'checked' : ''} class="portal-switch-input" />
              <span class="portal-switch-track"></span>
            </span>
          </label>
          <div class="portal-settings-row">
            <div class="flex flex-wrap items-center gap-1.5 w-full">
              <button type="button" id="btnSysSaveToLibrary" class="portal-btn portal-panel flex-1 min-w-[120px] px-2.5 py-1.5 rounded-xl text-[11px] font-semibold">
                Guardar en biblioteca
              </button>
              <button type="button" id="btnSysExportPackage" class="portal-btn portal-panel flex-1 min-w-[110px] px-2.5 py-1.5 rounded-xl text-[11px] font-semibold">
                Exportar .json
              </button>
              <button type="button" id="btnSysImportPackage" class="portal-btn portal-btn-accent flex-1 min-w-[110px] px-2.5 py-1.5 rounded-xl text-[11px] font-semibold">
                Importar .json
              </button>
              <input type="file" id="fileSysImportPackage" accept=".json,application/json" class="hidden" />
            </div>
          </div>
        </div>
      </div>
    `;
  },

  bindSystemPackageEvents(body) {
    if (!body) return;

    body.querySelector('#btnSysUnlockClone')?.addEventListener('click', () => {
      if (Service.unlockSystemForEditing()) {
        this.renderSystemModal(Service.state);
        this.showActionToast('Copia desbloqueada para editar.');
      }
    });

    const chk = body.querySelector('#chkSysExportCompendium');
    chk?.addEventListener('change', (e) => {
      this.sysExportIncludeCompendium = e.target.checked;
    });

    body.querySelector('#btnSysSaveToLibrary')?.addEventListener('click', () => {
      const includeCompendium = Boolean(chk?.checked);
      const saved = Service.saveCurrentSystemToLibrary({ includeCompendium });
      if (saved) {
        this.renderSystemModal(Service.state);
        this.showActionToast(`"${saved.name}" guardado en la biblioteca.`);
      }
    });

    body.querySelectorAll('[data-sys-lib-apply]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = Service.applySystemFromLibrary(btn.dataset.sysLibApply, { mergeCompendium: true });
        if (!res.ok) {
          this.showActionToast(res.error || 'No se pudo aplicar el sistema.');
          return;
        }
        this.selectedSysBlockId = null;
        this.sysPreviewTabId = Selector.getSystemSheetTabs(Service.state, 'default')[0]?.id || 'attrs';
        this.renderSystemModal(Service.state);
        this.showActionToast(`Sistema "${res.pkg.name}" aplicado.`);
      });
    });

    body.querySelectorAll('[data-sys-lib-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (Service.deleteSystemFromLibrary(btn.dataset.sysLibDel)) {
          this.renderSystemModal(Service.state);
          this.showActionToast('Sistema eliminado de la biblioteca.');
        }
      });
    });

    body.querySelector('#btnSysExportPackage')?.addEventListener('click', () => {
      const includeCompendium = Boolean(chk?.checked);
      const name = Service.state.systemConfig?.packageMeta?.name || Service.state.room?.moduleTitle || 'Sistema';
      const pkg = Service.exportSystemPackage({ name, includeCompendium });
      const json = JSON.stringify(pkg, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = makeSystemPackageFilename(name);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.showActionToast(`Sistema "${pkg.name}" exportado (.json).`);
    });

    const fileInp = body.querySelector('#fileSysImportPackage');
    body.querySelector('#btnSysImportPackage')?.addEventListener('click', () => {
      fileInp?.click();
    });
    fileInp?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const res = Service.importSystemPackage(text, { mergeCompendium: true });
        if (!res.ok) {
          this.showActionToast(res.error || 'No se pudo importar el sistema.');
          return;
        }
        this.selectedSysBlockId = null;
        this.sysPreviewTabId = Selector.getSystemSheetTabs(Service.state, 'default')[0]?.id || 'attrs';
        this.renderSystemModal(Service.state);
        const extra = (res.importedActors || res.importedItems)
          ? ` (+${res.importedActors} PJs, +${res.importedItems} comp.)`
          : '';
        this.showActionToast(`Sistema "${res.pkg.name}" importado${extra}.`);
      } catch (_) {
        this.showActionToast('Error al leer el archivo de sistema.');
      }
    });
  }
};
