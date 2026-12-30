/* ==========================================================================
   ITEM VARIANTS EDITOR VIEW: SEQUENCE VARIANTS + OPTIONAL REQUIREMENT GATING
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { normalizeVariantMode, normalizeVariantRequires } from '../utils/sequenceVariantsModel.js?v=20261227a1';

const isPassiveBlock = (b) => b && b.type === 'modify' && b.effectMode === 'passive';

export const ItemVariantsEditorViewMethods = {
  creatorVariants: [],
  activeCreatorVariantIdx: 0,
  creatorVariantMode: 'choose',

  _syncActiveVariantStepsFromBlocks() {
    if (!Array.isArray(this.creatorVariants) || this.creatorVariants.length === 0) return;
    const idx = Math.max(0, Math.min(this.activeCreatorVariantIdx || 0, this.creatorVariants.length - 1));
    const activeSteps = (Array.isArray(this.creatorBlocks) ? this.creatorBlocks : [])
      .filter((b) => !isPassiveBlock(b))
      .map((b) => ({ ...b }));
    this.creatorVariants[idx].steps = activeSteps;
  },

  _loadActiveVariantStepsIntoBlocks() {
    const passives = (Array.isArray(this.creatorBlocks) ? this.creatorBlocks : []).filter(isPassiveBlock);
    const idx = Math.max(0, Math.min(this.activeCreatorVariantIdx || 0, (this.creatorVariants || []).length - 1));
    const variantSteps = Array.isArray(this.creatorVariants?.[idx]?.steps)
      ? JSON.parse(JSON.stringify(this.creatorVariants[idx].steps))
      : [];
    this.creatorBlocks = [...passives, ...variantSteps];
    this.activeAdvBlockIdx = null;
  },

  addCreatorVariant() {
    const activeSteps = (Array.isArray(this.creatorBlocks) ? this.creatorBlocks : [])
      .filter((b) => !isPassiveBlock(b));

    if (!Array.isArray(this.creatorVariants) || this.creatorVariants.length === 0) {
      this.creatorVariants = [
        { id: 'base', label: 'Base', steps: JSON.parse(JSON.stringify(activeSteps)), requires: null },
        { id: 'var-2', label: 'Variante 2', steps: JSON.parse(JSON.stringify(activeSteps)), requires: null }
      ];
      this.activeCreatorVariantIdx = 1;
    } else {
      this._syncActiveVariantStepsFromBlocks();
      const curIdx = Math.max(0, Math.min(this.activeCreatorVariantIdx || 0, this.creatorVariants.length - 1));
      const curSteps = this.creatorVariants[curIdx]?.steps || [];
      const nextNum = this.creatorVariants.length + 1;
      this.creatorVariants.push({
        id: `var-${nextNum}`,
        label: `Variante ${nextNum}`,
        steps: JSON.parse(JSON.stringify(curSteps)),
        requires: null
      });
      this.activeCreatorVariantIdx = this.creatorVariants.length - 1;
    }

    this._loadActiveVariantStepsIntoBlocks();
    this.renderCreatorVariants();
    this.renderCreatorBlocks();
    this.els?.customItemVariantsBar?.querySelector?.('[data-v-label]')?.focus?.();
  },

  switchCreatorVariant(idx) {
    if (!Array.isArray(this.creatorVariants) || this.creatorVariants.length < 2) return;
    const nextIdx = Math.max(0, Math.min(Number(idx) || 0, this.creatorVariants.length - 1));
    if (nextIdx === this.activeCreatorVariantIdx) return;
    this._syncActiveVariantStepsFromBlocks();
    this.activeCreatorVariantIdx = nextIdx;
    this._loadActiveVariantStepsIntoBlocks();
    this.renderCreatorVariants();
    this.renderCreatorBlocks();
  },

  removeCreatorVariant(idx) {
    if (!Array.isArray(this.creatorVariants) || this.creatorVariants.length === 0) return;
    this._syncActiveVariantStepsFromBlocks();
    const removeIdx = Math.max(0, Math.min(Number(idx) || 0, this.creatorVariants.length - 1));
    this.creatorVariants.splice(removeIdx, 1);

    if (this.creatorVariants.length <= 1) {
      const passives = (Array.isArray(this.creatorBlocks) ? this.creatorBlocks : []).filter(isPassiveBlock);
      const remainingSteps = Array.isArray(this.creatorVariants[0]?.steps)
        ? JSON.parse(JSON.stringify(this.creatorVariants[0].steps))
        : [];
      this.creatorBlocks = [...passives, ...remainingSteps];
      this.creatorVariants = [];
      this.activeCreatorVariantIdx = 0;
      this.activeAdvBlockIdx = null;
    } else {
      this.activeCreatorVariantIdx = Math.min(this.activeCreatorVariantIdx || 0, this.creatorVariants.length - 1);
      this._loadActiveVariantStepsIntoBlocks();
    }

    this.renderCreatorVariants();
    this.renderCreatorBlocks();
  },

  renderCreatorVariants() {
    const bar = this.els?.customItemVariantsBar;
    if (!bar) return;
    const list = Array.isArray(this.creatorVariants) ? this.creatorVariants : [];
    if (list.length <= 1) {
      bar.innerHTML = '';
      bar.classList.add('hidden');
      bar.classList.remove('flex');
      return;
    }

    const esc = (v) => this.escapeHtml(v || '');
    const activeIdx = Math.max(0, Math.min(this.activeCreatorVariantIdx || 0, list.length - 1));
    const curVar = list[activeIdx];
    const mode = normalizeVariantMode(this.creatorVariantMode);

    const stats = Selector.getSheetStatsDef(Service.state);
    const sysBlocks = Selector.getSystemSheetBlocks(Service.state);
    const resources = sysBlocks.filter((b) => b && b.kind === 'resource' && b.key !== 'hp');
    const reqKey = String(curVar?.requires?.key || '').trim();
    const reqMin = Number(curVar?.requires?.min) || 1;

    const reqOptions = [
      { key: '', label: 'Siempre visible' },
      { key: '__uses__', label: 'Cargas del ítem' },
      { key: 'hp', label: 'HP' },
      ...stats.map((s) => ({ key: s.key, label: s.label })),
      ...resources.map((r) => ({ key: r.key, label: r.label }))
    ];

    const lockSvg = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="inline-block shrink-0 opacity-75"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
    const tabsHtml = list
      .map((v, i) => {
        const isActive = i === activeIdx;
        const lbl = String(v.label || '').trim() || (i === 0 ? 'Base' : `Variante ${i + 1}`);
        return `<button type="button" data-v-tab="${i}" aria-pressed="${isActive ? 'true' : 'false'}" class="portal-btn h-6 px-2 rounded-full text-[10px] font-semibold inline-flex items-center gap-1 ${isActive ? 'portal-btn-accent' : 'portal-subpanel opacity-75 hover:opacity-100'}"><span>${esc(lbl)}</span>${v.requires?.key ? lockSvg : ''}</button>`;
      })
      .join('');

    const modeSwitchHtml = `
      <span class="portal-seg p-0.5 inline-flex shrink-0 ml-auto" title="Cómo se elige la variante">
        <button type="button" data-v-mode="choose" aria-pressed="${mode === 'choose' ? 'true' : 'false'}" class="portal-seg-btn px-1.5 py-0.5 text-[9.5px] font-semibold ${mode === 'choose' ? 'is-active' : ''}">Al lanzar</button>
        <button type="button" data-v-mode="select" aria-pressed="${mode === 'select' ? 'true' : 'false'}" class="portal-seg-btn px-1.5 py-0.5 text-[9.5px] font-semibold ${mode === 'select' ? 'is-active' : ''}">En ficha</button>
      </span>`;

    bar.innerHTML = `
      <div class="portal-subpanel rounded-xl p-2 flex flex-col gap-1.5">
        <div class="flex items-center gap-1 flex-wrap">
          ${tabsHtml}
          ${modeSwitchHtml}
        </div>
        <div class="flex items-center gap-1 flex-wrap">
          <input type="text" data-v-label value="${esc(curVar?.label || '')}" placeholder="Nombre de variante..." class="portal-input px-2 py-0.5 text-[10.5px] font-semibold flex-1 min-w-[100px]" />
          <select data-v-req-key class="portal-input px-1.5 py-0.5 text-[10px] font-medium cursor-pointer max-w-[130px]" title="Requisito opcional para mostrar esta variante">
            ${reqOptions.map((o) => `<option value="${esc(o.key)}" ${reqKey === o.key ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
          </select>
          ${reqKey
            ? `<span class="text-[10px] opacity-65 shrink-0">≥</span><input type="number" data-v-req-min value="${reqMin}" min="1" max="999" class="portal-num-input w-12 py-0.5 text-center text-[10px] font-mono-tech shrink-0" />`
            : ''}
          <button type="button" data-v-del="${activeIdx}" class="portal-btn w-6 h-6 p-0 rounded-full hover:bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0" title="Quitar variante">
            <svg class="w-2.5 h-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>
          </button>
        </div>
      </div>`;
    bar.classList.remove('hidden');
    bar.classList.add('flex');

    bar.querySelectorAll('[data-v-tab]').forEach((btn) => {
      btn.addEventListener('click', () => this.switchCreatorVariant(Number(btn.dataset.vTab)));
    });
    bar.querySelectorAll('[data-v-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.creatorVariantMode = normalizeVariantMode(btn.dataset.vMode);
        this.renderCreatorVariants();
      });
    });
    const lblEl = bar.querySelector('[data-v-label]');
    if (lblEl) {
      lblEl.addEventListener('input', () => {
        if (!curVar) return;
        curVar.label = lblEl.value;
        if (lblEl.value.trim()) {
          lblEl.removeAttribute('aria-invalid');
          lblEl.classList.remove('ring-1', 'ring-rose-400');
        }
        const tabBtn = bar.querySelector(`[data-v-tab="${activeIdx}"]`);
        if (tabBtn) {
          const clean = lblEl.value.trim() || (activeIdx === 0 ? 'Base' : `Variante ${activeIdx + 1}`);
          const spanEl = tabBtn.querySelector('span');
          if (spanEl) spanEl.textContent = clean;
          else tabBtn.textContent = clean;
        }
      });
    }
    const reqKeyEl = bar.querySelector('[data-v-req-key]');
    if (reqKeyEl) {
      reqKeyEl.addEventListener('change', () => {
        if (!curVar) return;
        const key = String(reqKeyEl.value || '').trim();
        curVar.requires = key ? normalizeVariantRequires({ key, min: Number(curVar.requires?.min) || 1 }) : null;
        this.renderCreatorVariants();
      });
    }
    const reqMinEl = bar.querySelector('[data-v-req-min]');
    if (reqMinEl) {
      reqMinEl.addEventListener('input', () => {
        if (!curVar || !curVar.requires?.key) return;
        curVar.requires = normalizeVariantRequires({ key: curVar.requires.key, min: Number(reqMinEl.value) || 1 });
      });
    }
    const delBtn = bar.querySelector('[data-v-del]');
    if (delBtn) {
      delBtn.addEventListener('click', () => this.removeCreatorVariant(Number(delBtn.dataset.vDel)));
    }
  }
};
