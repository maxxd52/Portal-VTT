/* ==========================================================================
   DICE VIEW: DOCK, HISTORIAL, OVERLAY 3D Y PERSONALIZACIÓN DE DADOS
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { Dice3DEngine } from '../services/dice3dEngine.js?v=20261227a1';
import { resolveDiceBarContextAction } from '../utils/contextMenuModel.js?v=20261227a1';
import { summarizeDiceModifiers } from '../utils/diceTermModel.js?v=20261227a1';
import {
  computeHorizontalWheelScrollDelta,
  shouldAutoSwitchToMobileDice
} from '../utils/mobileShellModel.js?v=20261227a1';

export const DiceViewMethods = {
  positionDiceHandCursor(clientX, clientY) {
    if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
      this._lastPointerClient = { x: clientX, y: clientY };
    }
    if (!this.els?.diceHandCursor || !this._lastPointerClient) return;
    const scale = typeof Service.getUiScale === 'function' ? Service.getUiScale() : 1;
    const tx = Math.min(window.innerWidth / scale - 76, this._lastPointerClient.x / scale + 14);
    const ty = Math.max(10, this._lastPointerClient.y / scale - 36);
    this.els.diceHandCursor.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
  },

  shouldAutoHideRollCard(state = Service.state) {
    if (state?.activeSequence || state?.activeRollRequest || state?.dice?.armedRoll || state?.pendingSequenceCompose) {
      return false;
    }
    const lastRoll = state?.dice?.lastRoll;
    if (
      Array.isArray(lastRoll?.afterAlerts) &&
      lastRoll.afterAlerts.some((a) => a && !a.applied) &&
      (state.role === 'gm' || lastRoll.rollerClientId === Service.clientId)
    ) {
      return false;
    }
    return true;
  },

  clearRollCardAutoHide() {
    if (this._rollCardAutoHideTimer) {
      clearTimeout(this._rollCardAutoHideTimer);
      this._rollCardAutoHideTimer = null;
    }
  },

  dismissFreeRollCard() {
    if (!this.shouldAutoHideRollCard(Service.state)) return false;
    this.clearRollCardAutoHide();
    this.dismissedRoll = Service.state.dice?.lastRoll || null;
    this.els?.dice3dOverlay?.classList?.remove('is-open');
    Dice3DEngine.clear({ localOnly: true });
    return true;
  },

  scheduleRollCardAutoHide(delayMs = 3500) {
    this.clearRollCardAutoHide();
    if (!this.shouldAutoHideRollCard(Service.state) || this._rollCardHovered) return;
    this._rollCardAutoHideTimer = setTimeout(() => {
      this._rollCardAutoHideTimer = null;
      if (!this.shouldAutoHideRollCard(Service.state) || this._rollCardHovered) return;
      this.dismissFreeRollCard();
    }, delayMs);
  },

  triggerDieLoadAnimation(dieBtn) {
    if (!dieBtn?.classList) return;
    dieBtn.classList.remove('is-die-loaded');
    clearTimeout(dieBtn._loadAnimTimer);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => dieBtn.classList.add('is-die-loaded'));
    } else {
      dieBtn.classList.add('is-die-loaded');
    }
    dieBtn._loadAnimTimer = setTimeout(() => {
      dieBtn.classList.remove('is-die-loaded');
    }, 220);
  },

  bindDiceEvents() {
    const parseDieKey = (raw) => (raw === 'fudge' || raw === 'card' ? raw : Number(raw));
    this.els.diceTrayBar.addEventListener('click', (e) => {
      const dieBtn = e.target.closest('[data-die]');
      if (dieBtn) {
        if (this.els.dice3dOverlay?.classList?.contains('is-open')) {
          this.dismissFreeRollCard();
        }
        this.triggerDieLoadAnimation(dieBtn);
        this.positionDiceHandCursor(e.clientX, e.clientY);
        Service.addDieToHand(parseDieKey(dieBtn.dataset.die));
      }
    });
    this.els.diceTrayBar.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const dieBtn = e.target.closest('[data-die]');
      const dieKey = dieBtn ? parseDieKey(dieBtn.dataset.die) : null;
      const action = resolveDiceBarContextAction(dieKey, Service.state.dice?.hand || []);
      if (action.kind === 'remove-from-hand') {
        Service.removeDieFromHand(action.die);
      } else if (action.kind === 'die-menu') {
        this.openDiceBarContextMenu?.(e.clientX, e.clientY, action.die);
      } else {
        this.openDiceBarContextMenu?.(e.clientX, e.clientY, null);
      }
    });
    if (typeof this.bindHorizontalWheelScroll === 'function') {
      this.bindHorizontalWheelScroll(this.els.diceTrayBar);
    } else if (!this.els.diceTrayBar._hscrollWheelBound) {
      this.els.diceTrayBar._hscrollWheelBound = true;
      this.els.diceTrayBar.addEventListener(
        'wheel',
        (e) => {
          const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
          if (activeEl && e.target === activeEl && activeEl.tagName === 'INPUT' && activeEl.type === 'number') {
            return;
          }
          const bar = this.els.diceTrayBar;
          const delta = computeHorizontalWheelScrollDelta({
            deltaX: e.deltaX,
            deltaY: e.deltaY,
            deltaMode: e.deltaMode,
            clientWidth: bar.clientWidth,
            scrollWidth: bar.scrollWidth
          });
          if (!delta) return;
          e.preventDefault();
          e.stopPropagation();
          bar.scrollLeft += delta;
        },
        { passive: false }
      );
    }
    const shuffleBtn = this.els.btnDiceShuffleDeck || document.getElementById('btnDiceShuffleDeck');
    if (shuffleBtn) {
      shuffleBtn.addEventListener('click', () => {
        Service.shuffleDeck();
        if (typeof this.showActionToast === 'function') this.showActionToast('🔀 Baraja mezclada (54/54)');
      });
    }
    window.addEventListener('pointermove', (e) => {
      this._lastPointerClient = { x: e.clientX, y: e.clientY };
      if (this.els.diceHandCursor && Array.isArray(Service.state.dice.hand) && Service.state.dice.hand.length > 0) {
        this.positionDiceHandCursor(e.clientX, e.clientY);
      }
    });
    this.els.btnDiceModMinus.addEventListener('click', () => {
      Service.state.dice.modifier -= 1;
      Service.notify();
    });
    this.els.btnDiceModPlus.addEventListener('click', () => {
      Service.state.dice.modifier += 1;
      Service.notify();
    });
    if (this.els.diceResultSeg) {
      this.els.diceResultSeg.querySelectorAll('[data-result-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          Service.setDiceResultMode(btn.dataset.resultMode);
        });
      });
    }
    if (this.els.inpDiceThreshold) {
      this.els.inpDiceThreshold.addEventListener('change', (e) => {
        Service.setDiceSuccessThreshold(e.target.value);
      });
    }
    if (this.els.diceVisibilitySeg) {
      this.els.diceVisibilitySeg.querySelectorAll('[data-dice-vis]').forEach((btn) => {
        btn.addEventListener('click', () => {
          Service.setDiceVisibility(btn.dataset.diceVis);
        });
      });
    }
    this.els.btnCloseDice3d.addEventListener('click', () => {
      this.clearRollCardAutoHide();
      this.dismissedRoll = Service.state.dice.lastRoll || null;
      this.els.dice3dOverlay.classList.remove('is-open');
      Dice3DEngine.clear({ localOnly: true });
      if (Service.state.dice?.armedRoll) {
        Service.clearArmedRoll({ clearHand: true });
      }
      if (Service.state.activeSequence || Service.state.activeRollRequest) {
        Service.clearActiveSequence();
      }
    });
    this.els.dice3dOverlay?.addEventListener('pointerenter', () => {
      this._rollCardHovered = true;
      this.clearRollCardAutoHide();
    });
    this.els.dice3dOverlay?.addEventListener('pointerleave', () => {
      this._rollCardHovered = false;
      if (this.els.dice3dOverlay?.classList?.contains('is-open') && this.shouldAutoHideRollCard(Service.state)) {
        this.scheduleRollCardAutoHide(2200);
      }
    });
    this.els.stage?.addEventListener('pointerdown', () => {
      if (
        this.els.dice3dOverlay?.classList?.contains('is-open') &&
        !Dice3DEngine.isFlying &&
        !(Service.state.dice?.hand?.length > 0) &&
        this.shouldAutoHideRollCard(Service.state)
      ) {
        this.dismissFreeRollCard();
      }
    });
    this.els.dice3dOverlay?.addEventListener(
      'wheel',
      (e) => {
        e.stopPropagation();
      },
      { passive: true }
    );

    this.activeDiceSymbolTab = 'maxSymbol';
    const dismissRollCard = () => {
      this.clearRollCardAutoHide();
      this.dismissedRoll = Service.state.dice.lastRoll || null;
      this.els.dice3dOverlay?.classList.remove('is-open');
      Dice3DEngine.clear({ localOnly: true });
      if (Service.state.dice?.armedRoll) {
        Service.clearArmedRoll({ clearHand: true });
      }
      if (Service.state.activeSequence || Service.state.activeRollRequest) {
        Service.clearActiveSequence();
      }
    };
    this.setDicePopoverOpen = (open) => {
      if (!this.els.diceStylePopover) return;
      if (open) {
        dismissRollCard();
        this.closeFloatingOverlays?.({ except: 'diceStylePopover' });
      }
      this.els.diceStylePopover.classList.toggle('is-open', open);
      if (open) {
        this.syncDiceStyleUI(Service.state.dice.style);
      } else {
        Dice3DEngine.stopPreview();
      }
      this.syncPopoverTriggerStates?.();
    };

    this.setDiceHistoryOpen = (open) => {
      if (!this.els.diceHistoryPopover) return;
      if (open) {
        dismissRollCard();
        this.closeFloatingOverlays?.({ except: 'diceHistoryPopover' });
      }
      this.els.diceHistoryPopover.classList.toggle('is-open', open);
      if (this.els.btnDiceHistory) {
        this.els.btnDiceHistory.classList.toggle('opacity-100', open);
        this.els.btnDiceHistory.classList.toggle('opacity-80', !open);
      }
      this.syncPopoverTriggerStates?.();
    };

    if (this.els.btnDiceHistory && this.els.diceHistoryPopover) {
      this.els.btnDiceHistory.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = !this.els.diceHistoryPopover.classList.contains('is-open');
        this.setDiceHistoryOpen(willOpen);
      });
      if (this.els.btnCloseDiceHistory) {
        this.els.btnCloseDiceHistory.addEventListener('click', () => this.setDiceHistoryOpen(false));
      }
      if (this.els.btnClearDiceHistory) {
        this.els.btnClearDiceHistory.addEventListener('click', () => Service.clearDiceHistory());
      }
    }

    if (this.els.btnDiceCustomize && this.els.diceStylePopover) {
      this.els.btnDiceCustomize.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = !this.els.diceStylePopover.classList.contains('is-open');
        this.setDicePopoverOpen(willOpen);
      });
      this.els.btnCloseDiceStyle.addEventListener('click', () => this.setDicePopoverOpen(false));
      this.els.btnResetDiceStyle.addEventListener('click', () => Service.resetDiceStyle());

      let diceColorPreviewTimer = null;
      const bindLiveColorInput = (inputEl, key) => {
        if (!inputEl) return;
        inputEl.addEventListener('input', (e) => {
          const val = e.target.value;
          if (this.els.btnDiceCustomize) {
            if (key === 'bodyColor') this.els.btnDiceCustomize.style.backgroundColor = val;
            if (key === 'bevelColor') this.els.btnDiceCustomize.style.borderColor = val;
          }
          if (key === 'numberColor' && this.els.diceStyleDot) {
            this.els.diceStyleDot.style.backgroundColor = val;
          }
          if (!diceColorPreviewTimer && this.els.dicePreviewCanvas) {
            diceColorPreviewTimer = setTimeout(() => {
              diceColorPreviewTimer = null;
              requestAnimationFrame(() => {
                if (this.els.diceStylePopover?.classList.contains('is-open')) {
                  Dice3DEngine.clearTextureCache();
                  Dice3DEngine.updatePreview(
                    this.els.dicePreviewCanvas,
                    {
                      ...(Service.state.dice.style || {}),
                      bodyColor: this.els.inpDiceBodyColor.value,
                      bevelColor: this.els.inpDiceBevelColor.value,
                      numberColor: this.els.inpDiceNumberColor.value
                    },
                    this.activeDiceSymbolTab === 'minSymbol'
                  );
                }
              });
            }, 90);
          }
        });
        inputEl.addEventListener('change', (e) => {
          if (diceColorPreviewTimer) {
            clearTimeout(diceColorPreviewTimer);
            diceColorPreviewTimer = null;
          }
          Service.updateDiceStyle({ [key]: e.target.value });
        });
      };

      bindLiveColorInput(this.els.inpDiceBodyColor, 'bodyColor');
      bindLiveColorInput(this.els.inpDiceBevelColor, 'bevelColor');
      bindLiveColorInput(this.els.inpDiceNumberColor, 'numberColor');

      const bindSwatches = (attr, key) => {
        this.els.diceStylePopover.querySelectorAll(`[${attr}]`).forEach((btn) => {
          btn.addEventListener('click', () => Service.updateDiceStyle({ [key]: btn.getAttribute(attr) }));
        });
      };
      bindSwatches('data-body-swatch', 'bodyColor');
      bindSwatches('data-bevel-swatch', 'bevelColor');
      bindSwatches('data-number-swatch', 'numberColor');

      this.els.diceStylePopover.querySelectorAll('[data-dice-size]').forEach((btn) => {
        btn.addEventListener('click', () => Service.updateDiceStyle({ sizeScale: Number(btn.dataset.diceSize) }));
      });
      this.els.diceStylePopover.querySelectorAll('[data-dice-bevel]').forEach((btn) => {
        btn.addEventListener('click', () => Service.updateDiceStyle({ bevelSize: Number(btn.dataset.diceBevel) }));
      });

      this.els.diceStylePopover.querySelectorAll('[data-symbol-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.activeDiceSymbolTab = btn.dataset.symbolTab;
          this.syncDiceStyleUI(Service.state.dice.style);
        });
      });

      this.els.diceStylePopover.querySelectorAll('[data-dice-glyph]').forEach((btn) => {
        btn.addEventListener('click', () => {
          Service.updateDiceStyle({ [this.activeDiceSymbolTab]: btn.dataset.diceGlyph });
        });
      });

      this.els.inpDiceCustomSymbol.addEventListener('input', (e) => {
        Service.updateDiceStyle({ [this.activeDiceSymbolTab]: e.target.value });
      });
    }
  },

  syncDiceStyleUI(st) {
    if (!st || !this.els.diceStylePopover) return;
    const pop = this.els.diceStylePopover;
    const body = (st.bodyColor || '#8b5cf6').toLowerCase();
    const bevel = (st.bevelColor || '#0f172a').toLowerCase();
    const num = (st.numberColor || '#ffffff').toLowerCase();

    this.els.inpDiceBodyColor.value = body;
    this.els.inpDiceBevelColor.value = bevel;
    this.els.inpDiceNumberColor.value = num;

    const markSwatch = (attr, val) => {
      pop.querySelectorAll(`[${attr}]`).forEach((btn) => {
        btn.classList.toggle('is-active', (btn.getAttribute(attr) || '').toLowerCase() === val);
      });
    };
    markSwatch('data-body-swatch', body);
    markSwatch('data-bevel-swatch', bevel);
    markSwatch('data-number-swatch', num);

    const sz = Number(st.sizeScale) || 1;
    pop.querySelectorAll('[data-dice-size]').forEach((btn) => {
      btn.classList.toggle('is-active', Math.abs(Number(btn.dataset.diceSize) - sz) < 0.06);
    });

    const bv = st.bevelSize !== undefined ? Number(st.bevelSize) : 1;
    pop.querySelectorAll('[data-dice-bevel]').forEach((btn) => {
      btn.classList.toggle('is-active', Math.abs(Number(btn.dataset.diceBevel) - bv) < 0.25);
    });

    const tab = this.activeDiceSymbolTab || 'maxSymbol';
    pop.querySelectorAll('[data-symbol-tab]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.symbolTab === tab);
    });

    const activeSym = st[tab] || '';
    let matchedGlyph = false;
    pop.querySelectorAll('[data-dice-glyph]').forEach((btn) => {
      const hit = btn.dataset.diceGlyph === activeSym;
      if (hit) matchedGlyph = true;
      btn.classList.toggle('is-active', hit);
    });
    if (document.activeElement !== this.els.inpDiceCustomSymbol) {
      this.els.inpDiceCustomSymbol.value = matchedGlyph ? '' : activeSym;
    }

    if (pop.classList.contains('is-open') && this.els.dicePreviewCanvas) {
      Dice3DEngine.updatePreview(this.els.dicePreviewCanvas, st, tab === 'minSymbol');
    }
  },

  renderDiceHistory(history) {
    const listEl = this.els.diceHistoryList;
    if (!listEl) return;

    const entries = Array.isArray(history) ? history : [];
    listEl.replaceChildren();

    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'text-[11px] opacity-55 text-center py-6';
      empty.textContent = 'Sin tiradas recientes.';
      listEl.appendChild(empty);
      return;
    }

    for (const entry of entries) {
      const row = document.createElement('div');
      row.className = 'portal-subpanel rounded-xl px-2.5 py-2 flex flex-col gap-1.5 cursor-pointer transition-colors hover:bg-white/5';

      const summaryLine = document.createElement('div');
      summaryLine.className = 'flex items-center justify-between gap-2 min-w-0';

      const left = document.createElement('div');
      left.className = 'flex-1 min-w-0 flex flex-col gap-0.5';

      const titleLine = document.createElement('div');
      titleLine.className = 'flex items-center gap-1.5 min-w-0';

      const title = document.createElement('span');
      title.className = 'font-medium text-[11px] truncate';
      title.textContent = entry.label || `1d${entry.sides || 20}`;
      titleLine.appendChild(title);

      if (entry.visibility === 'private') {
        const privBadge = document.createElement('span');
        privBadge.className = 'text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 shrink-0 font-medium';
        privBadge.textContent = entry.rollerRole === 'gm' ? 'Solo DJ' : 'Privada · DJ';
        titleLine.appendChild(privBadge);
      }

      if (entry.time) {
        const time = document.createElement('span');
        time.className = 'text-[10px] opacity-45 shrink-0 tabular-nums';
        time.textContent = entry.time;
        titleLine.appendChild(time);
      }
      left.appendChild(titleLine);

      const diceValues = Array.isArray(entry.dice) ? entry.dice.map((d) => d.chosen) : [entry.chosen];
      const mod = Number(entry.mod) || 0;
      const modStr = mod !== 0 ? (mod > 0 ? ` +${mod}` : ` ${mod}`) : '';
      const detailParts = [`[${diceValues.join(', ')}]${modStr}`];
      if (entry.message) detailParts.push(entry.message);

      const detail = document.createElement('div');
      detail.className = 'text-[10px] opacity-60 truncate font-mono-tech';
      detail.textContent = detailParts.join(' · ');
      left.appendChild(detail);

      const rightWrap = document.createElement('div');
      rightWrap.className = 'flex items-center gap-1.5 shrink-0 max-w-[112px]';

      const total = document.createElement('span');
      let totalTone = '';
      if (entry.isCrit) totalTone = 'text-emerald-400';
      else if (entry.isFumble) totalTone = 'text-rose-400';
      total.className = `font-mono-tech font-bold text-sm tabular-nums truncate ${totalTone}`;
      total.textContent = entry.headline || String(entry.total ?? entry.chosen ?? '');

      const chevron = document.createElement('span');
      chevron.className = 'text-[9px] opacity-45 shrink-0 transition-transform';
      chevron.textContent = '▾';

      rightWrap.appendChild(total);
      rightWrap.appendChild(chevron);

      summaryLine.appendChild(left);
      summaryLine.appendChild(rightWrap);
      row.appendChild(summaryLine);

      const expandedBox = document.createElement('div');
      expandedBox.className = 'hidden flex-col gap-1 pt-1.5 border-t text-[10.5px] leading-snug';
      expandedBox.style.borderColor = 'var(--hairline)';

      const fullTitle = document.createElement('div');
      fullTitle.className = 'font-semibold break-words';
      fullTitle.textContent = entry.label || `1d${entry.sides || 20}`;
      expandedBox.appendChild(fullTitle);

      const fullRoll = document.createElement('div');
      fullRoll.className = 'font-mono-tech opacity-80 break-words';
      const modeTag = entry.resultMode === 'each' ? 'c/u · ' : entry.resultMode === 'max' ? 'Mayor · ' : entry.resultMode === 'min' ? 'Menor · ' : '';
      const critTag = entry.isCrit ? ' · Crítico' : entry.isFumble ? ' · Pifia' : '';
      fullRoll.textContent = `${modeTag}[${diceValues.join(', ')}]${modStr} → ${entry.headline || String(entry.total ?? entry.chosen ?? '')}${critTag}`;
      expandedBox.appendChild(fullRoll);

      if (entry.message) {
        const fullMsg = document.createElement('p');
        fullMsg.className = 'opacity-85 whitespace-pre-wrap break-words';
        fullMsg.textContent = entry.message;
        expandedBox.appendChild(fullMsg);
      }

      row.appendChild(expandedBox);
      row.addEventListener('click', () => {
        const isHidden = expandedBox.classList.contains('hidden');
        expandedBox.classList.toggle('hidden', !isHidden);
        expandedBox.classList.toggle('flex', isHidden);
        chevron.style.transform = isHidden ? 'rotate(180deg)' : '';
      });

      listEl.appendChild(row);
    }
  },

  renderDiceReadout(state) {
    const mod = state.dice.modifier;
    this.els.lblDiceMod.textContent = mod >= 0 ? `+${mod}` : `${mod}`;
    this.els.lblDiceMod.style.color = mod !== 0 ? 'var(--accent-primary)' : '';

    const allowedModes = Selector.getSystemResultModes(state);
    const allowedSet = new Set(allowedModes);
    const activeMode = allowedSet.has(state.dice.resultMode) ? state.dice.resultMode : allowedModes[0];
    if (this.els.diceResultSeg) {
      this.els.diceResultSeg.classList.toggle('hidden', allowedModes.length <= 1);
      this.els.diceResultSeg.style.gridTemplateColumns = `repeat(${Math.max(1, allowedModes.length)}, minmax(0, 1fr))`;
      this.els.diceResultSeg.querySelectorAll('[data-result-mode]').forEach((btn) => {
        const enabled = allowedSet.has(btn.dataset.resultMode);
        btn.classList.toggle('hidden', !enabled);
        btn.classList.toggle('is-active', btn.dataset.resultMode === activeMode);
      });
    }
    if (this.els.diceThresholdWrap) {
      const isSuccess = activeMode === 'success';
      this.els.diceThresholdWrap.classList.toggle('hidden', !isSuccess);
      this.els.diceThresholdWrap.classList.toggle('flex', isSuccess);
    }
    if (this.els.inpDiceThreshold && document.activeElement !== this.els.inpDiceThreshold) {
      this.els.inpDiceThreshold.value = String(state.dice.successThreshold || 6);
    }

    const activeVis = state.dice.visibility || 'public';
    if (this.els.diceVisibilitySeg) {
      this.els.diceVisibilitySeg.querySelectorAll('[data-dice-vis]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.diceVis === activeVis);
      });
    }

    if (this.els.btnDiceCustomize && state.dice.style) {
      this.els.btnDiceCustomize.style.backgroundColor = state.dice.style.bodyColor || '#8b5cf6';
      this.els.btnDiceCustomize.style.borderColor = state.dice.style.bevelColor || '#0f172a';
      if (this.els.diceStyleDot) {
        this.els.diceStyleDot.style.backgroundColor = state.dice.style.numberColor || '#ffffff';
      }
    }

    this.syncDiceStyleUI(state.dice.style);
    this.renderDiceHistory(state.dice.history);

    const hand = Array.isArray(state.dice.hand) ? state.dice.hand : [];
    const handCounts = new Map();
    for (const sides of hand) {
      handCounts.set(sides, (handCounts.get(sides) || 0) + 1);
    }
    if (this.els.diceTrayBar) {
      const trayTools = Selector.getSystemTrayTools(state);
      const allowedDice = new Set(trayTools.dice);
      for (const btn of this.els.diceTrayBar.querySelectorAll('[data-die]')) {
        if (!btn.dataset.trayExtra) {
          btn.classList.toggle('hidden', !allowedDice.has(String(btn.dataset.die)));
        }
        const dieKey = btn.dataset.die === 'fudge' || btn.dataset.die === 'card' ? btn.dataset.die : Number(btn.dataset.die);
        const count = handCounts.get(dieKey) || 0;
        if (count > 0) {
          btn.dataset.count = String(count);
        } else {
          delete btn.dataset.count;
        }
      }
      for (const btn of this.els.diceTrayBar.querySelectorAll('[data-tray-extra]')) {
        const key = btn.dataset.trayExtra;
        btn.classList.toggle('hidden', !trayTools[key]);
      }
    }
    if (this.els.diceHandCursor) {
      if (hand.length > 0) {
        this.positionDiceHandCursor();
        this.els.diceHandCursor.classList.remove('hidden');
        this.els.diceHandCursor.classList.add('flex');
        this.els.lblDiceHandCount.textContent = String(hand.length);
        if (hand.length !== this._lastDiceHandCount) {
          this.els.diceHandCursor.classList.remove('is-rattling');
          clearTimeout(this._diceHandRattleTimer);
          requestAnimationFrame(() => {
            this.els.diceHandCursor?.classList.add('is-rattling');
          });
          this._diceHandRattleTimer = setTimeout(() => {
            this.els.diceHandCursor?.classList.remove('is-rattling');
          }, 240);
        }
        this._lastDiceHandCount = hand.length;
        this.els.stage.style.cursor = 'grabbing';
      } else {
        this._lastDiceHandCount = 0;
        clearTimeout(this._diceHandRattleTimer);
        this.els.diceHandCursor.classList.remove('is-rattling');
        this.els.diceHandCursor.classList.add('hidden');
        this.els.diceHandCursor.classList.remove('flex');
        this.els.stage.style.cursor = '';
      }
    }

    const seq = state.activeSequence;
    const armed = state.dice?.armedRoll || null;
    if (!armed) {
      this._lastMobileArmedRollId = '';
    } else {
      const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768;
      if (
        isMobileViewport &&
        armed.id !== this._lastMobileArmedRollId &&
        (state.sheetOpen || state.gmScreenOpen || state.journalOpen || state.drawerOpen)
      ) {
        this._lastMobileArmedRollId = armed.id;
        this.switchToMobileDiceForRoll?.();
      } else {
        this._lastMobileArmedRollId = armed.id;
      }
    }

    if (!seq && armed) {
      this._wasArmedStandalone = true;
      this._lastRollAtArm = state.dice?.lastRoll || null;
      this.els.lblDiceFormula.textContent = armed.label || 'Tirada';
      if (this.els.lblDiceBadge) {
        this.els.lblDiceBadge.className = 'portal-roll-pill hidden shrink-0';
        this.els.lblDiceBadge.textContent = '';
      }
      this.els.lblDiceTotal.classList.add('hidden');
      this.els.lblDiceDetail.classList.add('hidden');
      if (this.els.diceRollChips) {
        this.els.diceRollChips.classList.add('hidden');
        this.els.diceRollChips.classList.remove('flex');
      }
      const deckActionsEl = this.els.diceDeckActions || document.getElementById('diceDeckActions');
      if (deckActionsEl) {
        deckActionsEl.classList.add('hidden');
        deckActionsEl.classList.remove('flex');
      }
      if (this.els.lblDiceMessage) {
        const msgText = String(armed.message || '').trim();
        this.els.lblDiceMessage.textContent = msgText;
        this.els.lblDiceMessage.classList.toggle('hidden', !msgText);
      }
      if (this.els.dice3dOverlay.dataset) this.els.dice3dOverlay.dataset.rollOutcome = 'neutral';
      this.els.dice3dOverlay.style.setProperty('--roll-glow', 'var(--accent-soft)');
      this.clearRollCardAutoHide();
      this.els.dice3dOverlay.classList.add('is-open');
      return;
    }

    if (!seq && !armed && state.pendingSequenceCompose) {
      this._wasManualCompose = true;
      this.els.lblDiceFormula.textContent = 'En mano';
      if (this.els.lblDiceBadge) {
        this.els.lblDiceBadge.className = 'portal-roll-pill shrink-0';
        this.els.lblDiceBadge.textContent = 'Combinar';
      }
      this.els.lblDiceTotal.classList.add('hidden');
      this.els.lblDiceDetail.classList.add('hidden');
      this.els.diceRollChips?.classList.add('hidden');
      this.els.lblDiceMessage?.classList.add('hidden');
      if (this.els.dice3dOverlay.dataset) this.els.dice3dOverlay.dataset.rollOutcome = 'neutral';
      this.els.dice3dOverlay.style.setProperty('--roll-glow', 'var(--accent-soft)');
      this.clearRollCardAutoHide();
      this.els.dice3dOverlay.classList.add('is-open');
      return;
    }

    if (this._wasManualCompose && !state.pendingSequenceCompose) {
      this._wasManualCompose = false;
      if (!seq && !armed && !state.activeRollRequest) {
        this.clearRollCardAutoHide();
        this.els.dice3dOverlay?.classList?.remove('is-open');
        return;
      }
    }

    if (this._wasArmedStandalone && !armed) {
      this._wasArmedStandalone = false;
      const unchangedRoll = state.dice?.lastRoll === this._lastRollAtArm;
      this._lastRollAtArm = null;
      if (!seq && unchangedRoll) {
        this.dismissedRoll = state.dice?.lastRoll || null;
        this.clearRollCardAutoHide();
        this.els.dice3dOverlay?.classList?.remove('is-open');
        return;
      }
    }

    if (!state.activeRollRequest) {
      this._lastMobileRollReqKey = '';
    }
    if (!seq && state.activeRollRequest) {
      const req = state.activeRollRequest;
      const reqKey = String(req.id || req.label || 'req');
      const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768;
      if (
        isMobileViewport &&
        reqKey !== this._lastMobileRollReqKey &&
        (state.sheetOpen || state.gmScreenOpen || state.journalOpen || state.drawerOpen)
      ) {
        this._lastMobileRollReqKey = reqKey;
        this.switchToMobileDiceForRoll?.();
      } else {
        this._lastMobileRollReqKey = reqKey;
      }
      this.els.lblDiceFormula.textContent = req.label || 'Tirada solicitada';
      if (this.els.lblDiceBadge) {
        this.els.lblDiceBadge.className = 'portal-roll-pill shrink-0';
        this.els.lblDiceBadge.textContent = 'Solicitud';
      }
      this.els.lblDiceTotal.classList.add('hidden');
      this.els.lblDiceDetail.classList.add('hidden');
      this.els.diceRollChips?.classList.add('hidden');
      this.els.lblDiceMessage?.classList.add('hidden');
      if (this.els.dice3dOverlay.dataset) this.els.dice3dOverlay.dataset.rollOutcome = 'neutral';
      this.els.dice3dOverlay.style.setProperty('--roll-glow', 'var(--accent-soft)');
      this.clearRollCardAutoHide();
      this.els.dice3dOverlay.classList.add('is-open');
      return;
    }

    if (seq && seq.mode !== 'roll') {
      const curStep = Array.isArray(seq.steps) && seq.currentIndex >= 0 ? seq.steps[seq.currentIndex] : null;
      const modeTitle = curStep ? curStep.label || seq.itemName : seq.itemName;
      const prefix = seq.casterName ? `${seq.casterName} · ` : '';
      this.els.lblDiceFormula.textContent = `${prefix}${modeTitle}`;
      if (this.els.lblDiceBadge) {
        const shapeNames = { circle: 'Círculo', cube: 'Cubo', cone: 'Cono', line: 'Línea', targets: 'Objetivos', self: 'A sí mismo' };
        const badgeLbl = seq.mode === 'roll_armed'
          ? 'En mano'
          : seq.mode === 'targets' || seq.mode === 'area'
          ? shapeNames[state.areaSelectConfig?.shape || curStep?.shape] || 'Objetivos'
          : seq.mode === 'roll_request' || seq.mode === 'save_request'
            ? 'Solicitud'
            : seq.mode === 'modify' || seq.mode === 'apply_hp'
              ? 'Modificar'
              : (Array.isArray(seq.steps) && seq.steps.length > 0 ? 'Presentación' : 'Descripción');
        this.els.lblDiceBadge.className = 'portal-roll-pill shrink-0';
        this.els.lblDiceBadge.textContent = badgeLbl;
      }
      this.els.lblDiceTotal.classList.add('hidden');
      this.els.lblDiceDetail.classList.add('hidden');
      if (this.els.diceRollChips) {
        this.els.diceRollChips.classList.add('hidden');
        this.els.diceRollChips.classList.remove('flex');
      }
      const deckActionsEl = this.els.diceDeckActions || document.getElementById('diceDeckActions');
      if (deckActionsEl) {
        deckActionsEl.classList.add('hidden');
        deckActionsEl.classList.remove('flex');
      }
      if (this.els.lblDiceMessage) {
        const msgText = String(seq.stepMessage || seq.itemMessage || '').trim();
        this.els.lblDiceMessage.textContent = msgText;
        this.els.lblDiceMessage.classList.toggle('hidden', !msgText);
      }
      const glowColor = seq.itemColor
        ? `color-mix(in srgb, ${seq.itemColor} 30%, transparent)`
        : 'var(--accent-soft)';
      if (this.els.dice3dOverlay.dataset) this.els.dice3dOverlay.dataset.rollOutcome = 'neutral';
      this.els.dice3dOverlay.style.setProperty('--roll-glow', glowColor);
      this.clearRollCardAutoHide();
      this.els.dice3dOverlay.classList.add('is-open');
      return;
    }

    const roll = state.dice.lastRoll;
    if (!this._mobileRollSwitchInitialized) {
      this._mobileRollSwitchInitialized = true;
      this._lastMobileAutoSwitchRollId = roll?.rollId || '';
    }
    if (!roll) return;
    const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768;
    if (
      shouldAutoSwitchToMobileDice({
        isMobile: isMobileViewport,
        roll,
        lastHandledRollId: this._lastMobileAutoSwitchRollId,
        localSeatId: Service.getSelfSeatKey?.() || '',
        hasOpenDrawer: Boolean(state.sheetOpen || state.gmScreenOpen || state.journalOpen || state.drawerOpen)
      })
    ) {
      this._lastMobileAutoSwitchRollId = roll.rollId;
      this.switchToMobileDiceForRoll?.();
    } else if (roll.rollId) {
      this._lastMobileAutoSwitchRollId = roll.rollId;
    }
    this.els.lblDiceDetail.classList.remove('hidden');
    if (!Dice3DEngine.isFlying && roll !== this.dismissedRoll) {
      this.els.dice3dOverlay.classList.add('is-open');
      if (!this.shouldAutoHideRollCard(state)) {
        this.clearRollCardAutoHide();
      } else if (roll !== this._lastAutoHideRoll) {
        this._lastAutoHideRoll = roll;
        this.scheduleRollCardAutoHide(3500);
      }
    }
    const diceList = Array.isArray(roll.dice) && roll.dice.length > 0
      ? roll.dice
      : [{ sides: roll.sides, chosen: roll.chosen }];
    const rollMode = roll.resultMode || activeMode;
    const rollThr = Number(roll.successThreshold) || Number(state.dice.successThreshold) || 6;
    const summary = Service.computeRollSummary(diceList, roll.mod, rollMode, rollThr, {
      target: roll.target,
      critThreshold: roll.critThreshold,
      fumbleThreshold: roll.fumbleThreshold
    });
    this.currentRollTotal = Math.max(0, Number(summary.total) || 0);
    const deckActionsEl = this.els.diceDeckActions || document.getElementById('diceDeckActions');
    if (deckActionsEl) {
      const showDeck = Boolean(roll.isDeckRoll);
      deckActionsEl.classList.toggle('hidden', !showDeck);
      deckActionsEl.classList.toggle('flex', showDeck);
      const shuffleBtn = this.els.btnDiceShuffleDeck || document.getElementById('btnDiceShuffleDeck');
      if (shuffleBtn && showDeck) {
        const rem = Number.isFinite(Number(roll.deckRemaining))
          ? Number(roll.deckRemaining)
          : (state.deck?.cards?.length ?? 54);
        shuffleBtn.textContent = `🔀 Barajar (${rem}/54)`;
      }
    }
    const modTxt = roll.mod === 0 ? '' : roll.mod > 0 ? ` + ${roll.mod}` : ` − ${Math.abs(roll.mod)}`;
    this.els.lblDiceFormula.textContent = `${roll.label || '1d' + roll.sides}${modTxt}`;
    if (this.els.lblDiceMessage) {
      const tableText = roll.tableOutcome?.text
        ? `${roll.tableOutcome.rangeLabel ? `[${roll.tableOutcome.rangeLabel}] ` : ''}${roll.tableOutcome.text}`
        : '';
      const rawMsg = String(roll.message || '').trim();
      const msgText = [tableText, rawMsg].filter(Boolean).join(' · ');
      this.els.lblDiceMessage.textContent = msgText;
      this.els.lblDiceMessage.classList.toggle('hidden', !msgText);
    }

    if (this.els.lblDiceBadge) {
      const modeNames = {
        each: 'c/u',
        max: 'Mayor',
        min: 'Menor',
        success: `Éxitos ≥${rollThr}`,
        ...(roll.target !== undefined ? { rollUnder: `≤ ${roll.target}` } : {})
      };
      let badgeText = '';
      let badgeClass = 'portal-roll-pill';
      if (summary.isCrit) {
        badgeText = summary.critLabel || 'Crítico';
        badgeClass = 'portal-roll-pill is-crit';
      } else if (summary.isFumble) {
        badgeText = summary.fumbleLabel || 'Pifia';
        badgeClass = 'portal-roll-pill is-fumble';
      } else if (summary.outcomeTag) {
        badgeText = summary.outcomeTag;
        badgeClass = summary.outcomeTone === 'success'
          ? 'portal-roll-pill is-crit'
          : summary.outcomeTone === 'fail'
            ? 'portal-roll-pill is-fumble'
            : 'portal-roll-pill';
      } else if (modeNames[rollMode]) {
        badgeText = modeNames[rollMode];
      }
      if (roll.visibility === 'private') {
        const privLabel = roll.rollerRole === 'gm' ? 'Solo DJ' : 'Privada · DJ';
        badgeText = badgeText ? `${badgeText} · ${privLabel}` : privLabel;
      }
      this.els.lblDiceBadge.className = badgeText ? badgeClass : 'portal-roll-pill hidden';
      this.els.lblDiceBadge.textContent = badgeText;
    }

    const isPositive = summary.isCrit || summary.outcomeTone === 'success';
    const isNegative = summary.isFumble || summary.outcomeTone === 'fail';
    const isPartial = summary.outcomeTone === 'partial';
    const glowColor = seq?.itemColor
      ? `color-mix(in srgb, ${seq.itemColor} 30%, transparent)`
      : isPositive
        ? 'rgba(16, 185, 129, 0.28)'
        : isNegative
          ? 'rgba(239, 68, 68, 0.28)'
          : isPartial
            ? 'rgba(245, 158, 11, 0.26)'
            : 'var(--accent-soft)';
    if (this.els.dice3dOverlay.dataset) {
      this.els.dice3dOverlay.dataset.rollOutcome = isPositive
        ? 'crit'
        : isNegative
          ? 'fumble'
          : isPartial
            ? 'partial'
            : 'neutral';
    }
    this.els.dice3dOverlay.style.setProperty('--roll-glow', glowColor);

    const isEachMulti = rollMode === 'each' && diceList.length > 1;
    const modMeta = summarizeDiceModifiers(diceList);
    const showModChips = !isEachMulti && (modMeta.hasDropped || modMeta.hasExploded);
    this.els.lblDiceTotal.classList.toggle('hidden', isEachMulti);
    this.els.lblDiceTotal.textContent = summary.headline;
    this.els.lblDiceTotal.style.color = isPositive
      ? 'var(--crit-text)'
      : isNegative
        ? 'var(--fumble-text)'
        : isPartial
          ? '#fbbf24'
          : 'var(--text-primary)';

    if (this.els.diceRollChips) {
      if (isEachMulti) {
        this.els.diceRollChips.classList.remove('hidden');
        this.els.diceRollChips.classList.add('flex');
        this.els.diceRollChips.innerHTML = diceList
          .map((d) => {
            const val = d.chosen + roll.mod;
            return `<span class="portal-roll-chip is-hero" title="d${d.sides}: ${d.chosen}">${val}</span>`;
          })
          .join('');
      } else if (showModChips) {
        this.els.diceRollChips.classList.remove('hidden');
        this.els.diceRollChips.classList.add('flex');
        this.els.diceRollChips.innerHTML = diceList
          .map((d) => {
            const cls = [
              'portal-roll-chip',
              d.dropped ? 'is-dropped' : '',
              d.exploded || d.isExplosion ? 'is-exploded' : ''
            ]
              .filter(Boolean)
              .join(' ');
            const text = `${d.isExplosion ? '+' : ''}${d.chosen}${d.exploded ? '💥' : ''}`;
            const notes = [
              d.roleLabel || d.roleKey || '',
              d.exploded ? 'explotó' : '',
              d.isExplosion ? 'explosivo' : '',
              d.dropped ? 'descartado' : ''
            ]
              .filter(Boolean)
              .join(', ');
            const title = `d${d.sides}: ${d.chosen}${notes ? ` (${notes})` : ''}`;
            const escAttr = (v) => (this.escapeHtml ? this.escapeHtml(v) : String(v || '').replace(/"/g, '&quot;'));
            const roleStyle = d.roleColor ? ` style="border-color:${escAttr(d.roleColor)}; color:${escAttr(d.roleColor)};"` : '';
            return `<span class="${cls}"${roleStyle} title="${escAttr(title)}">${text}</span>`;
          })
          .join('');
      } else {
        this.els.diceRollChips.classList.add('hidden');
        this.els.diceRollChips.classList.remove('flex');
        this.els.diceRollChips.innerHTML = '';
      }
    }

    if (rollMode === 'success') {
      this.els.lblDiceDetail.textContent = summary.detail;
    } else if (showModChips) {
      if (modMeta.hasDropped) {
        this.els.lblDiceDetail.textContent = `Mantenidos: ${modMeta.keptCount}/${modMeta.totalCount}${modMeta.explosionCount ? ` · ${modMeta.explosionCount}💥` : ''}`;
      } else {
        this.els.lblDiceDetail.textContent = `Suma de ${modMeta.totalCount} dados · ${modMeta.explosionCount}💥`;
      }
    } else if (diceList.length === 1) {
      this.els.lblDiceDetail.textContent = roll.mod !== 0
        ? `Natural ${diceList[0].chosen}${modTxt}`
        : `Natural ${diceList[0].chosen}`;
    } else if (isEachMulti) {
      this.els.lblDiceDetail.textContent = roll.mod !== 0
        ? `Base: ${diceList.map((d) => d.chosen).join(' · ')}`
        : `${diceList.length} dados individuales`;
    } else {
      this.els.lblDiceDetail.textContent = rollMode === 'max'
        ? `Mayor de ${diceList.length} dados`
        : rollMode === 'min'
          ? `Menor de ${diceList.length} dados`
          : `Suma de ${diceList.length} dados`;
    }
  }
};
