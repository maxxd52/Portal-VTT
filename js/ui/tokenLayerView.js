/* ==========================================================================
   TOKEN LAYER VIEW: TOKEN DOM RENDERING, COIN RIMS, AURAS, SHADOWS & HP BARS
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { formatConditionMetaSummary, formatConditionPipLabel } from '../utils/conditionMetaModel.js?v=20261227a1';
import {
  metersToPixels,
  resolveAmbientShadowVector,
  resolveTokenLightMeters
} from '../utils/lightingModel.js?v=20261227a1';
import {
  computeTokenRimSpec,
  shouldApplyRuntimeCoinRim
} from '../utils/tokenComposer.js?v=20261227a1';
import { collectVisibleLightSources } from '../utils/tokenShadowModel.js?v=20261227a1';

export const TokenLayerViewMethods = {
  renderTokensLayer(state) {
    const cs = state.grid.cellSize;
    const visibleTokens =
      this.draggingTokenId && this._dragFrozenVisibleIds instanceof Set
        ? (state.tokens || []).filter((t) => t && this._dragFrozenVisibleIds.has(t.id))
        : Selector.getVisibleTokensForSeat(state);
    const visibleLightSources = collectVisibleLightSources(visibleTokens, state.grid);

    const existingNodes = new Map();
    this.els.tokensLayer.querySelectorAll('[data-token-id]').forEach((node) => {
      existingNodes.set(node.dataset.tokenId, node);
    });

    const visibleIds = new Set(visibleTokens.map((t) => t.id));
    existingNodes.forEach((node, id) => {
      if (!visibleIds.has(id)) node.remove();
    });

    const selSet = new Set(
      Array.isArray(state.selectedTokenIds) && state.selectedTokenIds.length > 0
        ? state.selectedTokenIds
        : state.selectedTokenId
          ? [state.selectedTokenId]
          : []
    );

    const ambientLightId = Selector.getActiveAmbientLight(state);
    const lightSig = visibleLightSources.map((s) => `${s.id}:${s.x},${s.y},${s.radiusPx}`).join(';');
    const wallList = Array.isArray(state.walls) ? state.walls : [];
    const openDoorCount = wallList.reduce((acc, w) => acc + (w?.open ? 1 : 0), 0);
    const wallsSig = `${wallList.length}:${openDoorCount}`;
    const gfxTier = this.getGraphicsProfile?.()?.tier || 'high';

    for (const tok of visibleTokens) {
      const diameter = Math.round(cs * (tok.size || 1) * 0.84);
      const isSel = selSet.has(tok.id);
      const isDrag = tok.id === this.draggingTokenId;
      const glideVis = Service.getTokenGlideVisual?.(tok.id) || null;
      const isGlide = Boolean(glideVis);
      const left = isGlide ? Number((tok.x - diameter / 2).toFixed(2)) : Math.round(tok.x - diameter / 2);
      const top = isGlide ? Number((tok.y - diameter / 2).toFixed(2)) : Math.round(tok.y - diameter / 2);
      const initials = tok.name.slice(0, 2).toUpperCase();
      const hpPct = tok._redacted
        ? Math.max(0, Math.min(100, Number(tok.hpPct) || 0))
        : (tok.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((tok.hp / tok.maxHp) * 100))) : 0);

      let el = existingNodes.get(tok.id);
      const isNewNode = !el;
      if (!el) {
        el = document.createElement('div');
        el.dataset.tokenId = tok.id;
        el.innerHTML = `
          <div class="vtt-token-cast-shadow pointer-events-none"></div>
          <div class="vtt-token-shadow pointer-events-none"></div>
          <div class="vtt-token-piece w-full h-full flex items-center justify-center rounded-full pointer-events-none">
            <div class="vtt-token-avatar w-full h-full flex items-center justify-center rounded-full overflow-hidden pointer-events-none"></div>
          </div>
          <div class="vtt-token-name absolute -bottom-3.5 left-1/2 -translate-x-1/2 px-1.5 py-0.2 rounded-full bg-slate-950/90 text-white text-[10px] font-mono-tech whitespace-nowrap pointer-events-none"></div>
          <div class="absolute -top-2 left-1/2 -translate-x-1/2 w-4/5 h-1.5 rounded-full bg-black/70 overflow-hidden pointer-events-none">
            <div class="vtt-token-hp-fill h-full bg-emerald-400 transition-all duration-150"></div>
          </div>
        `;
        el.addEventListener('dragover', (e) => {
          if (!String(this._activeDragSpec || '').startsWith('item:')) return;
          e.preventDefault();
          el.classList.add('is-drop-hover');
        });
        el.addEventListener('dragleave', () => el.classList.remove('is-drop-hover'));
        this.els.tokensLayer.appendChild(el);
      }

      const activeEntry = state.combat?.active ? state.combat.order?.[state.combat.turnIndex] : null;
      const isTurn = Boolean(activeEntry && (activeEntry.tokenId === tok.id || (Array.isArray(activeEntry.tokenIds) && activeEntry.tokenIds.includes(tok.id))));
      const isAreaTarget = Boolean(
        state.activeSequence &&
        Array.isArray(state.activeSequence.targetTokenIds) &&
        state.activeSequence.targetTokenIds.includes(tok.id)
      );
      const hasImage = Boolean(tok.imageUrl);
      const useCoinRim = shouldApplyRuntimeCoinRim(tok);
      const conds = Array.isArray(tok.conditions) ? tok.conditions : [];
      const condMetaSig = tok.conditionMeta ? conds.map((c) => `${c}:${tok.conditionMeta[c]?.stacks || 0}/${tok.conditionMeta[c]?.rounds || 0}`).join(',') : '';
      const condKey = `${conds.join(',')}|${condMetaSig}`;
      const auraPx = Number(tok.auraRadius) || 0;
      const lightPx = metersToPixels(resolveTokenLightMeters(tok), state.grid);
      const isHiddenTok = Boolean(tok.hidden || conds.includes('hidden') || conds.includes('invisible'));
      const tokSig = `${left}|${top}|${diameter}|${isSel ? 1 : 0}|${isTurn ? 1 : 0}|${isAreaTarget ? 1 : 0}|${isDrag ? 1 : 0}|${isGlide ? 1 : 0}|${useCoinRim ? 1 : 0}|${isHiddenTok ? 1 : 0}|${hasImage ? tok.imageUrl : initials}|${tok.color}|${tok.name}|${tok.hp}/${tok.maxHp}|${hpPct}|${Number(tok.elevation) || 0}|${tok._redacted ? 1 : 0}|${condKey}|${auraPx}|${lightPx}|${state.dynamicLighting ? 1 : 0}|${ambientLightId}|${wallsSig}|${lightSig}|${gfxTier}|${state.tool === 'areaSelect' ? 1 : 0}`;
      if (!isNewNode && !isDrag && !isGlide && el.dataset.renderSig === tokSig) {
        continue;
      }
      el.dataset.renderSig = tokSig;

      el.classList.add('vtt-token');
      el.classList.toggle('has-image', hasImage);
      el.classList.toggle('has-coin-rim', useCoinRim);
      el.classList.toggle('is-selected', isSel);
      el.classList.toggle('is-turn', isTurn);
      el.classList.toggle('is-area-target', isAreaTarget);
      if (state.tool !== 'areaSelect') el.classList.remove('is-area-hit');
      el.classList.toggle('is-dragging', isDrag);
      el.classList.toggle('is-gliding', isGlide);
      el.classList.toggle('opacity-55', isHiddenTok);
      el.style.setProperty('--tx', `${left}px`);
      el.style.setProperty('--ty', `${top}px`);
      el.style.width = `${diameter}px`;
      el.style.height = `${diameter}px`;
      if (useCoinRim) {
        const rim = computeTokenRimSpec(tok.color || '#8b5cf6', diameter);
        el.style.setProperty('--rim-depth', `${rim.depthPx}px`);
        el.style.setProperty('--rim-color', rim.rimColor);
        el.style.setProperty('--rim-deep', rim.rimDeepColor);
      } else {
        el.style.removeProperty('--rim-depth');
        el.style.removeProperty('--rim-color');
        el.style.removeProperty('--rim-deep');
      }
      const pieceBox = el.querySelector('.vtt-token-piece');
      if (pieceBox) {
        if (hasImage) {
          pieceBox.style.backgroundColor = 'transparent';
          pieceBox.style.border = 'none';
          pieceBox.style.boxShadow = 'none';
        } else {
          pieceBox.style.backgroundColor = tok.color;
          pieceBox.style.border = isTurn || isAreaTarget ? '3px solid #f59e0b' : '2px solid rgba(255, 255, 255, 0.92)';
          pieceBox.style.boxShadow = '';
        }
      }
      el.style.isolation = 'isolate';
      el.title = tok._redacted ? tok.name : `${tok.name} (${tok.hp}/${tok.maxHp} HP)`;
      this.applyTokenPhysicsToElement?.(el, tok.id, glideVis);
      this.applyTokenDualShadows?.(el, tok, {
        diameterPx: diameter,
        lightSources: visibleLightSources,
        walls: state.walls,
        ambientDir: resolveAmbientShadowVector(Selector.getActiveAmbientLight(state))
      });

      let condRow = el.querySelector('.vtt-token-conds');
      if (!condRow) {
        condRow = document.createElement('div');
        condRow.className = 'vtt-token-conds absolute -right-1.5 -top-1.5 flex flex-wrap max-w-[54px] justify-end gap-0.5 pointer-events-none';
        el.appendChild(condRow);
      }

      let auraEl = el.querySelector('.vtt-token-aura');
      if (auraPx > 0) {
        if (!auraEl) {
          auraEl = document.createElement('div');
          auraEl.className = 'vtt-token-aura absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none';
          auraEl.style.zIndex = '-1';
          el.prepend(auraEl);
        }
        const auraDiam = auraPx * 2;
        auraEl.style.width = `${auraDiam}px`;
        auraEl.style.height = `${auraDiam}px`;
        auraEl.style.border = `1.5px dashed ${tok.color || '#8b5cf6'}`;
        auraEl.style.background = `${tok.color || '#8b5cf6'}14`;
      } else if (auraEl) {
        auraEl.remove();
      }

      let lightEl = el.querySelector('.vtt-token-light');
      if (lightPx > 0 && !state.dynamicLighting) {
        if (!lightEl) {
          lightEl = document.createElement('div');
          lightEl.className = 'vtt-token-light absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none';
          lightEl.style.zIndex = '-1';
          el.prepend(lightEl);
        }
        const lightDiam = lightPx * 2;
        lightEl.style.width = `${lightDiam}px`;
        lightEl.style.height = `${lightDiam}px`;
        lightEl.style.background = 'radial-gradient(circle, rgba(255,228,164,0.22) 0%, rgba(251,176,59,0.08) 52%, rgba(234,118,32,0) 75%)';
      } else if (lightEl) {
        lightEl.remove();
      }
      if (condRow.dataset.condKey !== condKey) {
        condRow.dataset.condKey = condKey;
        condRow.innerHTML = conds
          .map((c) => {
            const def = Selector.getStatusDef(state, c);
            const meta = tok.conditionMeta?.[c];
            const pipLbl = formatConditionPipLabel(meta);
            const metaSummary = formatConditionMetaSummary(meta);
            const titleTxt = metaSummary ? `${def.label} (${metaSummary})` : def.label;
            const badgeHtml = pipLbl
              ? `<span class="absolute -bottom-1 -right-1 px-0.5 rounded bg-black/85 text-[7px] font-mono-tech leading-tight text-white pointer-events-none">${this.escapeHtml(pipLbl)}</span>`
              : '';
            return `<span class="relative w-4 h-4 rounded-full border border-white/85 text-white flex items-center justify-center shadow-sm" style="background:${def.color};" title="${this.escapeHtml(titleTxt)}">${this.renderStatusSymbolSvg(def.icon, 'w-2.5 h-2.5', state)}${badgeHtml}</span>`;
          })
          .join('');
      }

      const avatarBox = el.querySelector('.vtt-token-avatar');
      avatarBox.classList.toggle('rounded-full', !hasImage);
      avatarBox.classList.toggle('overflow-hidden', !hasImage);
      const avatarKey = tok.imageUrl ? `img:${tok.imageUrl}` : `txt:${initials}`;
      if (avatarBox.dataset.avatarKey !== avatarKey) {
        avatarBox.dataset.avatarKey = avatarKey;
        avatarBox.innerHTML = tok.imageUrl
          ? `<img src="${this.escapeHtml(tok.imageUrl)}" alt="${this.escapeHtml(tok.name)}" class="w-full h-full object-contain pointer-events-none select-none" draggable="false" />`
          : `<span class="font-bold text-white text-sm pointer-events-none">${this.escapeHtml(initials)}</span>`;
      }

      const nameBox = el.querySelector('.vtt-token-name');
      if (nameBox.textContent !== tok.name) {
        nameBox.textContent = tok.name;
      }

      const hpFill = el.querySelector('.vtt-token-hp-fill');
      hpFill.style.width = `${hpPct}%`;
    }
  }
};
