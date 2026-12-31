/* ==========================================================================
   COMBAT TRACKER VIEW: POPOVER DE INICIATIVA, TURNOS Y ANILLOS DE HP
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { buildTurnConditionReminder } from '../utils/conditionMetaModel.js?v=20261227a1';

export const CombatTrackerViewMethods = {
  setCombatPopoverOpen(open) {
    const pop = this.els.combatTrackerPopover;
    if (!pop) return;
    const isAllowed = Service.state.role === 'gm' || Service.state.systemConfig?.combatTrackerPublic !== false;
    const next = Boolean(open) && isAllowed && Boolean(Service.state.combat?.active);
    if (next) {
      this.closeFloatingOverlays?.({ except: 'combatTrackerPopover' });
    } else {
      this.combatAddOpen = false;
    }
    pop.classList.toggle('is-open', next);
    this.syncPopoverTriggerStates?.();
  },

  getCombatHpRingColor(tokens) {
    const withHp = tokens.filter((t) => t._redacted || Number(t.maxHp) > 0);
    if (!withHp.length) return { color: '#10b981', defeated: false, pct: 100 };
    const hasRedacted = withHp.some((t) => t._redacted);
    let pct = 100;
    let defeated = false;
    if (hasRedacted) {
      const avg = Math.round(
        withHp.reduce((sum, t) => sum + (t._redacted ? (Number(t.hpPct) || 0) : (Number(t.maxHp) > 0 ? Math.round((Math.max(0, Number(t.hp) || 0) / Number(t.maxHp)) * 100) : 0)), 0) / withHp.length
      );
      pct = Math.max(0, Math.min(100, avg));
      defeated = withHp.every((t) => (t._redacted ? Boolean(t.defeated) : (Number(t.hp) || 0) <= 0));
    } else {
      const totalHp = withHp.reduce((sum, t) => sum + Math.max(0, Number(t.hp) || 0), 0);
      const totalMax = withHp.reduce((sum, t) => sum + (Number(t.maxHp) || 0), 0);
      pct = totalMax > 0 ? Math.round((totalHp / totalMax) * 100) : 0;
      defeated = totalHp <= 0;
    }
    if (defeated) return { color: '#64748b', defeated: true, pct: 0 };
    if (pct <= 20) return { color: '#ef4444', defeated: false, pct };
    if (pct <= 50) return { color: '#f59e0b', defeated: false, pct };
    return { color: '#10b981', defeated: false, pct };
  },

  setBoardTokensCombatHover(tokenIds, active) {
    const layer = this.els.tokensLayer;
    if (!layer || !Array.isArray(tokenIds)) return;
    tokenIds.forEach((id) => {
      const el = layer.querySelector(`.vtt-token[data-token-id="${CSS.escape(id)}"]`);
      if (el) el.classList.toggle('is-combat-hover', active);
    });
  },

  renderCombatOrderRowHtml(item, state) {
    const esc = (v) => this.escapeHtml(v || '');
    const entryTokens = item.tokens;
    const aliveTokens = entryTokens.filter((t) => (t._redacted ? !t.defeated : !(Number(t.maxHp) > 0 && (Number(t.hp) || 0) <= 0)));
    const repTok = aliveTokens[0] || entryTokens[0];
    const hpInfo = this.getCombatHpRingColor(entryTokens);

    const condKeys = [...new Set(
      (aliveTokens.length ? aliveTokens : entryTokens).flatMap((t) => (Array.isArray(t.conditions) ? t.conditions : []))
    )];
    const firstCondDef = condKeys.length ? Selector.getStatusDef(state, condKeys[0]) : null;
    const condLabels = condKeys.map((k) => Selector.getStatusDef(state, k)?.label || k);

    const initials = esc(repTok.name.slice(0, 2).toUpperCase());
    const avatarHtml = repTok.imageUrl
      ? `<img src="${esc(repTok.imageUrl)}" alt="${esc(item.label)}" class="w-full h-full object-contain pointer-events-none" />`
      : `<span class="text-[9.5px] font-bold text-white pointer-events-none select-none">${initials}</span>`;

    const hpSummary = item.isGroup
      ? `Vivos ${aliveTokens.length}/${entryTokens.length}`
      : (repTok._redacted ? '' : (Number(repTok.maxHp) > 0 ? `HP ${Math.max(0, Number(repTok.hp) || 0)}/${repTok.maxHp}` : ''));
    const subParts = [
      item.isTurn ? 'Turno actual' : '',
      hpSummary,
      condLabels.length ? condLabels.join(', ') : ''
    ].filter(Boolean);

    const isGm = state.role === 'gm';
    const entryId = item.entry?.id || repTok.id;
    const gmRowActionsHtml = isGm
      ? `
        <span class="combat-row-actions">
          ${!item.isTurn ? `<button type="button" class="combat-row-act-btn" data-combat-act="jump" data-combat-entry="${esc(entryId)}" title="Pasar turno aquí" aria-label="Pasar turno aquí"><svg class="w-2.5 h-2.5" viewBox="0 0 16 16" fill="currentColor"><polygon points="4,3 13,8 4,13"/></svg></button>` : ''}
          <button type="button" class="combat-row-act-btn" data-combat-act="up" data-combat-entry="${esc(entryId)}" title="Subir en el orden" aria-label="Subir en el orden"><svg class="w-2.5 h-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 10l4-4 4 4"/></svg></button>
          <button type="button" class="combat-row-act-btn" data-combat-act="down" data-combat-entry="${esc(entryId)}" title="Bajar en el orden" aria-label="Bajar en el orden"><svg class="w-2.5 h-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6l4 4 4-4"/></svg></button>
          <button type="button" class="combat-row-act-btn" data-combat-act="remove" data-combat-entry="${esc(entryId)}" title="Quitar del combate" aria-label="Quitar del combate"><svg class="w-2.5 h-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>
        </span>
      `
      : '';
    const isPopcorn = state.combat?.mode === 'popcorn';
    const initControlHtml = isGm && !isPopcorn && !item.entry?.label
      ? `<input type="text" inputmode="numeric" data-combat-init-entry="${esc(entryId)}" value="${item.pending ? '' : esc(String(item.entry?.init ?? 0))}" placeholder="⏳" class="combat-order-init combat-order-init-input" title="Editar iniciativa (Enter para aplicar)" aria-label="Iniciativa de ${esc(item.label)}" />`
      : `<span class="combat-order-init">${esc(item.initBadge)}</span>`;
    const actedDimCls = isPopcorn && item.entry?.acted && !item.isTurn ? 'opacity-60' : '';

    return `
      <div
        role="button"
        tabindex="0"
        data-combat-tok="${esc(repTok.id)}"
        data-combat-entry-id="${esc(entryId)}"
        data-combat-ids="${esc(entryTokens.map((t) => t.id).join(','))}"
        class="combat-order-row ${item.isTurn ? 'is-active' : ''} ${hpInfo.defeated ? 'is-defeated' : ''} ${actedDimCls}"
        title="${esc([item.label, ...subParts].join(' · '))}"
      >
        <span
          class="combat-token-avatar ${repTok.imageUrl ? 'has-image' : ''} shrink-0"
          style="background:${repTok.imageUrl ? 'transparent' : esc(repTok.color || '#475569')}; --hp-ring:${hpInfo.color};"
        >
          ${avatarHtml}
          ${firstCondDef ? `<span class="combat-token-cond" style="background:${esc(firstCondDef.color)};"></span>` : ''}
          ${item.isGroup ? `<span class="combat-token-group-badge">×${aliveTokens.length}</span>` : ''}
        </span>
        <span class="flex-1 min-w-0 text-left">
          <span class="block text-[11.5px] font-semibold truncate">${esc(item.label)}</span>
          ${subParts.length ? `<span class="block text-[9.5px] opacity-65 truncate">${esc(subParts.join(' · '))}</span>` : ''}
        </span>
        ${gmRowActionsHtml}
        ${initControlHtml}
      </div>
    `;
  },

  renderCombatTracker(state) {
    this.renderTableSeats(state);

    const pop = this.els.combatTrackerPopover;
    const orderEl = this.els.combatOrderList;
    if (!pop || !orderEl) return;

    const c = state.combat;
    const isGm = state.role === 'gm';
    const trackerPublic = state.systemConfig?.combatTrackerPublic !== false;
    const canSeeTracker = isGm || trackerPublic;
    const combatActive = Boolean(c && c.active);

    if (this.els.btnToggleCombatVisibility) {
      this.els.btnToggleCombatVisibility.classList.toggle('hidden', !isGm);
      this.els.btnToggleCombatVisibility.classList.toggle('portal-btn-active', !trackerPublic);
      this.els.btnToggleCombatVisibility.title = trackerPublic
        ? 'Tracker visible para jugadores (clic para ocultar)'
        : 'Tracker oculto para jugadores (clic para mostrar)';
      this.els.btnToggleCombatVisibility.innerHTML = trackerPublic
        ? '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>'
        : '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
    }
    const showQuickNext = isGm && combatActive;
    this.els.btnNextTurn?.classList.toggle('hidden', !showQuickNext);
    this.els.btnNextTurn?.classList.toggle('flex', showQuickNext);
    this.els.btnPrevTurn?.classList.toggle('hidden', !isGm);
    this.els.btnToggleAddCombatant?.classList.toggle('hidden', !isGm);
    this.els.btnToggleAddCombatant?.classList.toggle('portal-btn-accent', Boolean(isGm && this.combatAddOpen));
    this.els.btnEndCombat?.classList.toggle('hidden', !isGm);

    if (!canSeeTracker || !combatActive || !Array.isArray(c.order)) {
      this._lastCombatTurnSig = '';
      this.combatAddOpen = false;
      pop.classList.remove('is-open');
      orderEl.innerHTML = '';
      if (this.els.combatAddList) {
        this.els.combatAddList.classList.add('hidden');
        this.els.combatAddList.classList.remove('flex');
        this.els.combatAddList.innerHTML = '';
      }
      return;
    }

    if (!isGm && c.order.length === 0) {
      this._lastCombatTurnSig = '';
      pop.classList.remove('is-open');
      orderEl.innerHTML = '';
      return;
    }

    if (this.els.lblCombatRound) {
      this.els.lblCombatRound.textContent = `Ronda ${c.round || 1}`;
    }

    const tokensById = new Map((state.tokens || []).map((t) => [t.id, t]));
    const inCombatIds = new Set(
      c.order.flatMap((entry) => (Array.isArray(entry.tokenIds) && entry.tokenIds.length ? entry.tokenIds : [entry.tokenId]))
    );

    if (this.els.combatAddList) {
      const showAdd = Boolean(isGm && this.combatAddOpen);
      this.els.combatAddList.classList.toggle('hidden', !showAdd);
      this.els.combatAddList.classList.toggle('flex', showAdd);
      if (showAdd) {
        const missing = (state.tokens || []).filter((t) => t && !inCombatIds.has(t.id));
        const esc = (v) => this.escapeHtml(v || '');
        this.els.combatAddList.innerHTML = missing.length
          ? missing
              .map(
                (t) => `
                  <button type="button" data-combat-add-tok="${esc(t.id)}" class="combat-add-chip">
                    <span class="truncate">${esc(t.name)}${t.hidden ? ' · Oculta' : ''}</span>
                    <span class="text-[10px] opacity-70 shrink-0">+ Añadir</span>
                  </button>
                `
              )
              .join('')
          : '<span class="text-[10.5px] opacity-60 px-1 py-0.5">Todas las fichas del mapa ya están en combate.</span>';

        this.els.combatAddList.querySelectorAll('[data-combat-add-tok]').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const tokId = btn.dataset.combatAddTok;
            if (!tokId) return;
            Service.addTokenToCombat(tokId, { roll: true, silent: true });
          });
        });
      } else {
        this.els.combatAddList.innerHTML = '';
      }
    }

    const len = c.order.length;
    const rawTurnIdx = Number.isFinite(Number(c.turnIndex)) ? Math.trunc(Number(c.turnIndex)) : -1;
    const hasValidTurn = rawTurnIdx >= 0 && rawTurnIdx < len;
    if (hasValidTurn) {
      const activeEntry = c.order[rawTurnIdx];
      const turnSig = `${c.round || 1}:${rawTurnIdx}:${activeEntry?.id || activeEntry?.tokenId || ''}:${activeEntry?.pending ? 'p' : 'r'}`;
      if (turnSig !== this._lastCombatTurnSig) {
        this._lastCombatTurnSig = turnSig;
        if (!activeEntry?.pending) {
          const activeIds = Array.isArray(activeEntry.tokenIds) && activeEntry.tokenIds.length
            ? activeEntry.tokenIds
            : (activeEntry.tokenId ? [activeEntry.tokenId] : []);
          const activeTokens = activeIds.map((id) => tokensById.get(id)).filter(Boolean);
          const statusDefs = Selector.getSystemStatuses(state);
          const reminder = buildTurnConditionReminder(activeTokens, statusDefs, {
            entryLabel: activeEntry.isGroup ? activeEntry.groupName : '',
            includeHidden: isGm
          });
          if (reminder?.message) {
            this.showActionToast(reminder.message, 4600);
          }
        }
      }
    } else {
      this._lastCombatTurnSig = '';
    }
    const startIdx = hasValidTurn ? rawTurnIdx : 0;
    const rotatedOrder = [];
    for (let offset = 0; offset < len; offset++) {
      rotatedOrder.push({ entry: c.order[(startIdx + offset) % len], isTurn: hasValidTurn && offset === 0 });
    }

    orderEl.innerHTML = rotatedOrder.length
      ? rotatedOrder
          .map(({ entry, isTurn }) => {
            const entryIds = Array.isArray(entry.tokenIds) && entry.tokenIds.length
              ? entry.tokenIds
              : [entry.tokenId];
            const entryTokens = entryIds.map((id) => tokensById.get(id)).filter(Boolean);
            if (!entryTokens.length) return '';
            if (!isGm && entryTokens.every((t) => t.hidden)) return '';
            return this.renderCombatOrderRowHtml(
              {
                entry,
                tokens: entryTokens,
                label: entry.groupName || entryTokens[0].name,
                isGroup: Boolean(entry.isGroup && entryTokens.length > 1),
                initBadge: c.mode === 'popcorn'
                  ? (entry.acted ? '✓' : (isTurn ? '▶' : '•'))
                  : (entry.pending ? '⏳' : String(entry.label || entry.init)),
                pending: Boolean(entry.pending),
                isTurn
              },
              state
            );
          })
          .join('')
      : '<span class="text-[11px] opacity-60 px-1 py-1 text-center">Sin fichas en combate. Usa + para añadir.</span>';

    orderEl.querySelectorAll('[data-combat-init-entry]').forEach((inp) => {
      inp.addEventListener('click', (e) => {
        e.stopPropagation();
        inp.select?.();
      });
      const commitInit = () => {
        const raw = inp.value.trim();
        if (raw === '') return;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) return;
        Service.updateEntryInitiative(inp.dataset.combatInitEntry, parsed);
      };
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          commitInit();
          inp.blur?.();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          inp.blur?.();
        }
      });
      inp.addEventListener('change', () => commitInit());
    });

    orderEl.querySelectorAll('[data-combat-act]').forEach((actBtn) => {
      actBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = actBtn.dataset.combatAct;
        const entryId = actBtn.dataset.combatEntry;
        if (!entryId) return;
        if (act === 'jump') Service.setCombatTurn(entryId);
        else if (act === 'up') Service.reorderCombatEntry(entryId, -1);
        else if (act === 'down') Service.reorderCombatEntry(entryId, 1);
        else if (act === 'remove') Service.removeCombatEntry(entryId);
      });
    });

    orderEl.querySelectorAll('[data-combat-tok]').forEach((row) => {
      const hoverIds = (row.dataset.combatIds || '').split(',').filter(Boolean);
      row.addEventListener('mouseenter', () => this.setBoardTokensCombatHover(hoverIds, true));
      row.addEventListener('mouseleave', () => this.setBoardTokensCombatHover(hoverIds, false));
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-combat-act]') || e.target.closest('[data-combat-init-entry]')) return;
        const tok = tokensById.get(row.dataset.combatTok);
        if (!tok) return;
        const entry = c.order.find((o) => o.tokenId === tok.id || (Array.isArray(o.tokenIds) && o.tokenIds.includes(tok.id)));
        const canControl = Service.canControlToken(tok);
        const pendingInit = entry?.pending && canControl
          ? (Service.state.pendingRollRequests || []).find((q) => q.isInitiative && (q.tokenId === tok.id || q.tokenId === entry.tokenId))
          : null;
        if (pendingInit) {
          Service.respondToRollRequest(pendingInit.requestId, pendingInit.tokenId);
        } else if (entry?.pending && canControl) {
          Service.rollTokenInitiative(tok);
        } else {
          Service.focusToken(tok.id);
          if (canControl) Service.selectToken(tok.id, true);
        }
      });
    });
  }
};
