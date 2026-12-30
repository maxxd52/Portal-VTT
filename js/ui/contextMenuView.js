/* ==========================================================================
   CONTEXT MENU VIEW: APPLE-STYLE UNIFIED CONTEXTUAL MENU ENGINE
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import {
  AMBIENT_LIGHT_META,
  MAP_LIGHT_ANIMATION_META,
  MAP_LIGHT_ANIMATIONS,
  MAP_LIGHT_TONE_META,
  MAP_LIGHT_TONES,
  formatDistance,
  stepDistanceMeters
} from '../utils/lightingModel.js?v=20261227a1';
import {
  MAP_ZONE_FX,
  MAP_ZONE_FX_META,
  MAP_ZONE_TONES,
  MAP_ZONE_TONE_META,
  normalizeZoneFx
} from '../utils/mapZoneModel.js?v=20261227a1';
import {
  computeContextMenuPosition,
  buildDiceDieMenuSpec,
  buildDiceBarMenuSpec,
  buildMapMenuSpec,
  buildMapLightMenuSpec,
  buildClearTemplatesMenuSpec,
  buildMapZoneMenuSpec,
  buildWallMenuSpec
} from '../utils/contextMenuModel.js?v=20261227a1';
import { WEATHER_META, normalizeWeatherType } from '../utils/weatherEngine.js?v=20261227a1';
import { renderUiLineIcon, hasUiLineIcon } from '../utils/uiIcons.js?v=20261227a1';

export const ContextMenuViewMethods = {
  positionContextMenu(clientX, clientY) {
    this.closeFloatingOverlays?.({ except: 'contextMenu' });
    const menu = this.els.contextIconMenu;
    if (!menu) return;
    const scale = typeof Service.getUiScale === 'function' ? Service.getUiScale() : 1;
    // Measure actual rendered size before clamping/flipping
    const menuWidth = menu.offsetWidth || 248;
    const menuHeight = menu.offsetHeight || 190;
    const pos = computeContextMenuPosition({
      clientX,
      clientY,
      menuWidth,
      menuHeight,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      scale
    });
    menu.style.left = `${pos.left}px`;
    menu.style.top = `${pos.top}px`;
    menu.style.transformOrigin = pos.origin;
    menu.classList.add('is-open');
  },

  renderContextMenuSections(container, sections = [], onAction) {
    const safeSections = (Array.isArray(sections) ? sections : []).filter((s) => Array.isArray(s) && s.length > 0);
    const itemsFlat = [];
    const htmlParts = [];

    safeSections.forEach((sec, sIdx) => {
      if (sIdx > 0) htmlParts.push('<div class="portal-ctx-sep" role="separator"></div>');
      sec.forEach((item) => {
        const idx = itemsFlat.length;
        itemsFlat.push(item);
        const dangerCls = item.danger ? ' is-danger' : '';
        const rightMeta = [];
        if (item.value) rightMeta.push(`<span>${this.escapeHtml(String(item.value))}</span>`);
        if (item.shortcut) rightMeta.push(`<span class="portal-ctx-shortcut">${this.escapeHtml(String(item.shortcut))}</span>`);
        if (item.checked) rightMeta.push('<span class="portal-ctx-check" aria-hidden="true">✓</span>');
        htmlParts.push(`
          <button
            type="button"
            role="menuitem"
            data-ctx-item-idx="${idx}"
            class="portal-ctx-item${dangerCls}"
            ${item.title ? `title="${this.escapeHtml(item.title)}"` : ''}
          >
            <span class="portal-ctx-item-left">
              <span class="portal-ctx-icon" aria-hidden="true">${hasUiLineIcon(item.icon) ? renderUiLineIcon(item.icon, 'w-3.5 h-3.5') : this.escapeHtml(item.icon || '•')}</span>
              <span class="portal-ctx-label">${this.escapeHtml(item.label || '')}</span>
            </span>
            ${rightMeta.length > 0 ? `<span class="portal-ctx-meta">${rightMeta.join('')}</span>` : ''}
          </button>
        `);
      });
    });

    container.className = 'portal-ctx-list pt-1 border-t';
    container.style.borderColor = 'var(--hairline)';
    container.innerHTML = htmlParts.join('');

    container.querySelectorAll('[data-ctx-item-idx]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = itemsFlat[Number(btn.dataset.ctxItemIdx)];
        if (!item) return;
        if (!item.keepOpen) this.hideContextMenu();
        if (typeof item.onClick === 'function') {
          await item.onClick();
        } else if (typeof onAction === 'function') {
          await onAction(item.id, item);
        }
      });
    });
  },

  openContextMenu(clientX, clientY) {
    this._lastCtxClientPos = { x: clientX, y: clientY };
    const state = Service.state;
    const isTokenCtx = Boolean(this.ctxTargetTokenId);
    const tok = isTokenCtx ? state.tokens.find((t) => t.id === this.ctxTargetTokenId) : null;

    if (isTokenCtx && tok) {
      this.renderTokenContextMenu(tok, state);
    } else {
      this.renderMapContextMenu(state);
    }

    this.positionContextMenu(clientX, clientY);
  },

  renderMapContextMenu(state) {
    if (this.els.contextTokenHeader) {
      this.els.contextTokenHeader.style.order = '';
      this.els.contextTokenHeader.className = 'hidden';
      this.els.contextTokenHeader.innerHTML = '';
    }
    this.els.contextSubOptionsRow.style.order = '';
    this.els.contextDynamicRow.style.order = '';

    const ownedToken = state.role !== 'gm'
      ? (state.tokens || []).find((t) => Service.canControlToken(t))
      : null;

    const isNarrative = Selector.isNarrativeScene(state);
    const spec = buildMapMenuSpec({
      role: state.role,
      dynamicLighting: Boolean(state.dynamicLighting),
      hasOwnedToken: Boolean(ownedToken),
      isNarrative
    });

    if (this.els.contextToolsRow) {
      if (spec.showToolsRow) {
        this.els.contextToolsRow.classList.remove('hidden');
        this.els.contextToolsRow.classList.add('grid');
        this.els.contextIconMenu.querySelectorAll('[data-ctx-tool]').forEach((btn) => {
          btn.classList.toggle('portal-btn-active', btn.dataset.ctxTool === state.tool);
        });
      } else {
        this.els.contextToolsRow.classList.add('hidden');
        this.els.contextToolsRow.classList.remove('grid');
      }
    }

    this.renderContextMenuSections(this.els.contextDynamicRow, spec.sections, async (act) => {
      if (act === 'ping-here') {
        Service.triggerPing(this.ctxWorldPos.x, this.ctxWorldPos.y);
      } else if (act === 'measure-here') {
        Service.setTool('ruler');
      } else if (act === 'focus-my-token' && ownedToken) {
        this.centerCameraOnToken(ownedToken);
      } else if (act === 'reset-zoom') {
        Service.setZoom(1);
      } else if (act === 'add-note') {
        this.openNoteModal(null, this.ctxWorldPos.x, this.ctxWorldPos.y);
      } else if (act === 'toggle-dynlight') {
        Service.toggleDynamicLighting();
        this.showActionToast(
          Service.state.dynamicLighting ? '💡 Luz dinámica activada en este escenario' : '☀️ Luz ambiental activada en este escenario'
        );
      } else if (act === 'open-grid') {
        this.openMapGridEditorForActiveScene?.();
      }
    });

    if (!spec.showToolsRow) {
      this.els.contextDynamicRow.style.borderTopWidth = '0px';
      this.els.contextDynamicRow.classList.remove('pt-1', 'border-t');
    } else {
      this.els.contextDynamicRow.style.borderTopWidth = '';
    }

    if (state.role === 'gm' && this.els.contextSubOptionsRow) {
      const curAmbient = Selector.getActiveAmbientLight(state);
      const ambientIconMap = { day: 'sun', night: 'moon', darkness: 'eclipse' };
      const ambientPills = AMBIENT_LIGHT_META.map(
        (a) =>
          `<button type="button" data-ctx-ambient="${a.id}" class="portal-seg-btn py-1 px-1.5 text-[10px] font-semibold flex items-center justify-center gap-0.5 ${curAmbient === a.id ? 'is-active' : ''}" title="Luz ambiental: ${a.label}">${renderUiLineIcon(ambientIconMap[a.id] || 'sun', 'w-3.5 h-3.5')}</button>`
      ).join('');
      const curWeather = normalizeWeatherType(state.sceneWeather);
      const weatherIconMap = { none: 'ban', rain: 'cloud-rain', snow: 'snowflake', embers: 'flame', mist: 'wind' };
      const pills = WEATHER_META.map(
        (w) =>
          `<button type="button" data-ctx-weather="${w.id}" class="portal-seg-btn py-1 px-1.5 text-[10px] font-semibold flex items-center justify-center gap-0.5 ${curWeather === w.id ? 'is-active' : ''}" title="Clima: ${w.label}">${renderUiLineIcon(weatherIconMap[w.id] || 'ban', 'w-3.5 h-3.5')}</button>`
      ).join('');
      this.els.contextSubOptionsRow.className = 'pt-1.5 border-t flex flex-col gap-1.5';
      this.els.contextSubOptionsRow.style.borderColor = 'var(--hairline)';
      this.els.contextSubOptionsRow.innerHTML = `
        <div class="flex flex-col gap-1">
          <div class="flex items-center justify-between px-1 text-[10px] opacity-65">
            <span>Luz ambiental</span>
            <span class="font-semibold opacity-90">${AMBIENT_LIGHT_META.find((a) => a.id === curAmbient)?.label || 'Día'}</span>
          </div>
          <div class="portal-seg grid grid-cols-3 gap-0.5">${ambientPills}</div>
        </div>
        <div class="flex flex-col gap-1">
          <div class="flex items-center justify-between px-1 text-[10px] opacity-65">
            <span>Clima · ${isNarrative ? 'Narrativo' : 'Táctico'}</span>
            <span class="font-semibold opacity-90">${WEATHER_META.find((w) => w.id === curWeather)?.label || 'Sin'}</span>
          </div>
          <div class="portal-seg grid grid-cols-5 gap-0.5">${pills}</div>
        </div>
      `;
      this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-ambient]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const next = Service.setSceneAmbientLight(btn.dataset.ctxAmbient);
          this.hideContextMenu();
          const label = AMBIENT_LIGHT_META.find((a) => a.id === next)?.label || 'Día';
          this.showActionToast(`Luz ambiental: ${label}`);
        });
      });
      this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-weather]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const next = Service.setSceneWeather(btn.dataset.ctxWeather);
          this.hideContextMenu();
          const label = WEATHER_META.find((w) => w.id === next)?.label || 'Sin';
          this.showActionToast(next === 'none' ? 'Clima desactivado.' : `Clima: ${label}`);
        });
      });
    } else {
      this.els.contextSubOptionsRow.className = 'hidden';
      this.els.contextSubOptionsRow.innerHTML = '';
    }
  },

  openWallContextMenu(clientX, clientY, walls = []) {
    const list = Array.isArray(walls) ? walls.filter(Boolean) : [];
    if (list.length === 0) return;
    const ids = list.map((w) => w.id);
    const spec = buildWallMenuSpec(list);

    if (this.els.contextToolsRow) {
      this.els.contextToolsRow.classList.add('hidden');
      this.els.contextToolsRow.classList.remove('grid');
    }
    if (this.els.contextTokenHeader) {
      this.els.contextTokenHeader.style.order = '';
      this.els.contextTokenHeader.className = 'flex items-center justify-between gap-2 px-2 py-1 rounded-xl text-[11px]';
      this.els.contextTokenHeader.innerHTML = `
        <span class="font-semibold truncate max-w-[175px]">${this.escapeHtml(spec.header.title)}</span>
        ${spec.header.subtitle ? `<span class="opacity-65 text-[10px] font-mono-tech truncate max-w-[75px]">${this.escapeHtml(spec.header.subtitle)}</span>` : ''}
      `;
    }
    this.els.contextSubOptionsRow.style.order = '';
    this.els.contextDynamicRow.style.order = '';
    this.els.contextSubOptionsRow.className = 'hidden';
    this.els.contextSubOptionsRow.innerHTML = '';

    this.renderContextMenuSections(this.els.contextDynamicRow, spec.sections, (act) => {
      if (act === 'kind-wall') Service.setWallsKind(ids, 'wall');
      else if (act === 'kind-terrain') Service.setWallsKind(ids, 'terrain');
      else if (act === 'kind-invisible') Service.setWallsKind(ids, 'invisible');
      else if (act === 'door-none') Service.setWallsDoor(ids, 'none');
      else if (act === 'door-normal') Service.setWallsDoor(ids, 'normal');
      else if (act === 'door-secret') Service.setWallsDoor(ids, 'secret');
      else if (act === 'toggle-open') {
        ids.forEach((id) => Service.toggleDoor(id));
      } else if (act === 'toggle-lock') {
        const res = Service.toggleSelectedDoorsLocked(ids);
        if (res > 0) this.showActionToast?.(res > 1 ? `🔒 ${res} puertas bloqueadas` : '🔒 Puerta bloqueada');
        else if (res < 0) this.showActionToast?.(Math.abs(res) > 1 ? `🔓 ${Math.abs(res)} puertas desbloqueadas` : '🔓 Puerta desbloqueada');
      } else if (act === 'duplicate-walls') {
        const dup = Service.duplicateWalls(ids);
        if (dup.length > 0) {
          this.showActionToast?.(dup.length > 1 ? `⧉ ${dup.length} muros duplicados` : '⧉ Muro duplicado');
        }
      } else if (act === 'delete-walls') {
        const count = Service.removeWallsByIds(ids);
        if (count > 0) {
          this.showActionToast?.(count > 1 ? `🗑 ${count} muros eliminados` : '🗑 Muro eliminado');
        }
      }
    });

    this.positionContextMenu(clientX, clientY);
  },

  openDiceBarContextMenu(clientX, clientY, dieKey = null) {
    const dice = Service.state.dice || {};
    const hand = Array.isArray(dice.hand) ? dice.hand : [];
    const modifier = Number(dice.modifier) || 0;
    const visibility = dice.visibility || 'public';
    const historyCount = Array.isArray(dice.history) ? dice.history.length : 0;
    const deckRemaining = Array.isArray(dice.deck) ? dice.deck.length : 54;

    const spec = dieKey !== null && dieKey !== undefined
      ? buildDiceDieMenuSpec(dieKey, { modifier, deckRemaining })
      : buildDiceBarMenuSpec({ hand, modifier, visibility, historyCount });

    if (this.els.contextToolsRow) {
      this.els.contextToolsRow.classList.add('hidden');
      this.els.contextToolsRow.classList.remove('grid');
    }
    if (this.els.contextTokenHeader) {
      this.els.contextTokenHeader.style.order = '';
      this.els.contextTokenHeader.className = 'flex items-center justify-between gap-2 px-2 py-1 rounded-xl text-[11px]';
      this.els.contextTokenHeader.innerHTML = `
        <span class="font-semibold truncate max-w-[165px]">${this.escapeHtml(spec.header?.title || 'Dados')}</span>
        ${spec.header?.subtitle ? `<span class="opacity-65 text-[10px] font-mono-tech truncate max-w-[85px]">${this.escapeHtml(spec.header.subtitle)}</span>` : ''}
      `;
    }
    this.els.contextSubOptionsRow.style.order = '';
    this.els.contextDynamicRow.style.order = '';
    this.els.contextSubOptionsRow.className = 'hidden';
    this.els.contextSubOptionsRow.innerHTML = '';

    const rollTwoWithMode = (sides, mode) => {
      Service.clearArmedRoll?.({ clearHand: true, silent: true });
      const prevMode = Service.state.dice.resultMode || 'sum';
      Service.state.dice.resultMode = mode;
      Service.state.dice.hand = [sides, sides];
      Service.throwDiceHand();
      Service.state.dice.resultMode = prevMode;
      Service.notify({ skipVaultSave: true });
    };

    this.renderContextMenuSections(this.els.contextDynamicRow, spec.sections, (act) => {
      if (act === 'roll-now') {
        Service.rollDice(Number(dieKey) || 20);
      } else if (act === 'roll-adv') {
        rollTwoWithMode(Number(dieKey) || 20, 'max');
      } else if (act === 'roll-dis') {
        rollTwoWithMode(Number(dieKey) || 20, 'min');
      } else if (act === 'add-two') {
        Service.addDieToHand(dieKey);
        Service.addDieToHand(dieKey);
      } else if (act === 'add-one') {
        Service.addDieToHand(dieKey);
      } else if (act === 'roll-coin') {
        Service.rollCoin();
      } else if (act === 'roll-fudge-4') {
        Service.rollFudge(4);
      } else if (act === 'draw-card') {
        Service.clearArmedRoll?.({ clearHand: true, silent: true });
        Service.state.dice.hand = ['card'];
        Service.throwDiceHand();
      } else if (act === 'shuffle-deck') {
        Service.shuffleDeck();
        this.showActionToast?.('🔀 Baraja mezclada (54/54)');
      } else if (act === 'clear-hand') {
        Service.clearDiceHand();
      } else if (act === 'reset-mod') {
        Service.state.dice.modifier = 0;
        Service.notify();
      } else if (act === 'vis-public') {
        Service.setDiceVisibility('public');
      } else if (act === 'vis-private') {
        Service.setDiceVisibility('private');
      } else if (act === 'open-customize') {
        this.setDicePopoverOpen?.(true);
      } else if (act === 'open-history') {
        this.setDiceHistoryOpen?.(true);
      } else if (act === 'clear-history') {
        Service.clearDiceHistory();
      }
    });

    this.positionContextMenu(clientX, clientY);
  },

  centerCameraOnToken(tok) {
    if (!tok || !this.els.viewport) return;
    const vp = this.els.viewport.getBoundingClientRect();
    const z = Service.state.camera.zoom || 1;
    Service.state.camera.x = vp.width / 2 - tok.x * z;
    Service.state.camera.y = vp.height / 2 - tok.y * z;
    Service.notify({ skipVaultSave: true });
  },

  hideContextMenu() {
    this.els.contextIconMenu?.classList.remove('is-open');
  },

  openListContextMenu(clientX, clientY, title, subtitle = '', actions = []) {
    if (this.els.contextToolsRow) {
      this.els.contextToolsRow.classList.add('hidden');
      this.els.contextToolsRow.classList.remove('grid');
    }
    if (this.els.contextTokenHeader) {
      this.els.contextTokenHeader.style.order = '';
      this.els.contextTokenHeader.className = 'flex items-center justify-between gap-2 px-2 py-1 rounded-xl text-[11px]';
      this.els.contextTokenHeader.innerHTML = `
        <span class="font-semibold truncate max-w-[165px]">${this.escapeHtml(title)}</span>
        ${subtitle ? `<span class="opacity-65 text-[10px] truncate max-w-[85px]">${this.escapeHtml(subtitle)}</span>` : ''}
      `;
    }
    this.els.contextSubOptionsRow.style.order = '';
    this.els.contextDynamicRow.style.order = '';
    this.els.contextSubOptionsRow.className = 'hidden';
    this.els.contextSubOptionsRow.innerHTML = '';

    const normal = actions.filter((a) => !a.danger);
    const dangerous = actions.filter((a) => a.danger);
    const sections = [];
    if (normal.length > 0) sections.push(normal);
    if (dangerous.length > 0) sections.push(dangerous);

    this.renderContextMenuSections(this.els.contextDynamicRow, sections);
    this.positionContextMenu(clientX, clientY);
  },

  openMapLightContextMenu(clientX, clientY, light) {
    if (!light || !light.id) return;
    const renderLightMenu = (curLight) => {
      const spec = buildMapLightMenuSpec(curLight);
      const visionCfg = Selector.getSystemVisionConfig(Service.state);
      const unit = visionCfg.distanceUnit || 'm';
      const radiusSteps = [3, 6, 9, 12, 18, 24, 30];
      const radiusTxt = formatDistance(curLight.radiusMeters, unit);
      const triLeft = '<svg class="w-2.5 h-2.5" viewBox="0 0 16 16" fill="currentColor"><polygon points="10.5,3.5 4.5,8 10.5,12.5"/></svg>';
      const triRight = '<svg class="w-2.5 h-2.5" viewBox="0 0 16 16" fill="currentColor"><polygon points="5.5,3.5 11.5,8 5.5,12.5"/></svg>';

      if (this.els.contextToolsRow) {
        this.els.contextToolsRow.classList.add('hidden');
        this.els.contextToolsRow.classList.remove('grid');
      }
      if (this.els.contextTokenHeader) {
        this.els.contextTokenHeader.style.order = '0';
        this.els.contextTokenHeader.className = 'flex items-center justify-between gap-2 px-2 py-1 rounded-xl text-[11px]';
        this.els.contextTokenHeader.innerHTML = `
          <span class="font-semibold truncate max-w-[165px]">${this.escapeHtml(spec.header.title)}</span>
          <span class="opacity-65 text-[10px] font-mono-tech">${this.escapeHtml(spec.header.subtitle)}</span>
        `;
      }

      const tonePills = MAP_LIGHT_TONES.map((tId) => {
        const meta = MAP_LIGHT_TONE_META[tId];
        const active = (curLight.tone || 'warm') === tId;
        return `<button type="button" data-ctx-light-tone="${tId}" title="${this.escapeHtml(meta.label)}" aria-label="${this.escapeHtml(meta.label)}" class="portal-seg-btn py-1.5 px-1 flex items-center justify-center ${active ? 'is-active' : ''}">
          <span class="w-3 h-3 rounded-full shrink-0 border border-black/20" style="background:${meta.color};"></span>
        </button>`;
      }).join('');

      const activeAnim = curLight.animation || 'steady';
      const animPills = MAP_LIGHT_ANIMATIONS.map((animId) => {
        const meta = MAP_LIGHT_ANIMATION_META[animId];
        const active = activeAnim === animId;
        return `<button type="button" data-ctx-light-anim="${animId}" class="portal-seg-btn py-1 px-1 text-[10px] font-semibold flex items-center justify-center ${active ? 'is-active' : ''}">${this.escapeHtml(meta.label)}</button>`;
      }).join('');

      this.els.contextSubOptionsRow.className = 'flex flex-col gap-1.5 pt-1';
      this.els.contextSubOptionsRow.style.order = '1';
      this.els.contextDynamicRow.style.order = '2';
      this.els.contextSubOptionsRow.innerHTML = `
        <div class="portal-subpanel rounded-xl px-2 py-1.5 flex items-center justify-between gap-2">
          <span class="opacity-75 font-medium flex items-center gap-1.5 text-[10.5px]">${renderUiLineIcon('bulb', 'w-3.5 h-3.5')}<span>Radio</span></span>
          <div class="flex items-center gap-1.5">
            <button type="button" data-ctx-light-radius="-1" class="portal-btn w-5 h-5 p-0 rounded-full flex items-center justify-center opacity-70 hover:opacity-100" aria-label="Reducir radio" title="±1 (Shift: ±5)">${triLeft}</button>
            <span class="font-mono-tech text-[10.5px] font-semibold tabular-nums min-w-[38px] text-center">${this.escapeHtml(radiusTxt)}</span>
            <button type="button" data-ctx-light-radius="1" class="portal-btn w-5 h-5 p-0 rounded-full flex items-center justify-center opacity-70 hover:opacity-100" aria-label="Aumentar radio" title="±1 (Shift: ±5)">${triRight}</button>
          </div>
        </div>
        <div class="portal-seg grid grid-cols-5 gap-0.5">${tonePills}</div>
        <div class="portal-seg grid grid-cols-4 gap-0.5">${animPills}</div>
      `;

      const refresh = () => {
        const latest = (Service.state.mapLights || []).find((l) => l && l.id === curLight.id);
        if (latest) renderLightMenu(latest);
      };

      this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-light-radius]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const dir = Number(btn.dataset.ctxLightRadius) || 1;
          const nextR = stepDistanceMeters(curLight.radiusMeters, dir, { unit, shiftKey: e.shiftKey, min: 1, max: 40 });
          Service.updateMapLight(curLight.id, { radiusMeters: nextR });
          refresh();
        });
      });

      this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-light-tone]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          Service.updateMapLight(curLight.id, { tone: btn.dataset.ctxLightTone });
          refresh();
        });
      });

      this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-light-anim]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const anim = btn.dataset.ctxLightAnim;
          Service.updateMapLight(curLight.id, { animation: anim, flicker: anim === 'flame' });
          refresh();
        });
      });

      this.renderContextMenuSections(this.els.contextDynamicRow, spec.sections, (act) => {
        if (act === 'toggle-enabled') {
          Service.updateMapLight(curLight.id, { enabled: curLight.enabled === false });
        } else if (act === 'delete-light') {
          Service.deleteMapLight(curLight.id);
          this.showActionToast?.('Luz eliminada');
        }
      });
    };

    renderLightMenu(light);
    this.positionContextMenu(clientX, clientY);
  },

  openMapZoneContextMenu(clientX, clientY, zone) {
    if (!zone || !zone.id) return;
    const isHost = Service.isHostNetwork?.() ?? Service.state.role === 'gm';
    const renderZoneMenu = (curZone) => {
      const activeKey = Service.getActiveSceneKey?.() || '';
      const ownerSeat = String(curZone.ownerSeatId || '').trim();
      const ownerTemplateCount = (Service.state.mapZones || []).filter(
        (z) =>
          z &&
          z.sceneKey === activeKey &&
          z.category === 'template' &&
          String(z.ownerSeatId || '').trim() === ownerSeat
      ).length;
      const spec = buildMapZoneMenuSpec(curZone, { isHost, ownerTemplateCount });
      if (this.els.contextToolsRow) {
        this.els.contextToolsRow.classList.add('hidden');
        this.els.contextToolsRow.classList.remove('grid');
      }
      if (this.els.contextTokenHeader) {
        this.els.contextTokenHeader.style.order = '0';
        this.els.contextTokenHeader.className = 'flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-[11px]';
        this.els.contextTokenHeader.innerHTML = `
          <span class="font-semibold truncate max-w-[165px]">${this.escapeHtml(spec.header.title)}</span>
          <span class="opacity-65 text-[10px] font-mono-tech shrink-0">${curZone.shape === 'poly' ? 'Polígono' : 'Rect'}</span>
        `;
      }

      const tonePills = MAP_ZONE_TONES.map((tId) => {
        const meta = MAP_ZONE_TONE_META[tId];
        const active = (curZone.tone || 'slate') === tId;
        return `<button type="button" data-ctx-zone-tone="${tId}" title="${this.escapeHtml(meta.label)}" aria-label="${this.escapeHtml(meta.label)}" class="portal-seg-btn py-1.5 px-1 flex items-center justify-center ${active ? 'is-active' : ''}">
          <span class="w-3 h-3 rounded-full shrink-0 border border-black/20" style="background:${meta.color};"></span>
        </button>`;
      }).join('');

      const curFx = normalizeZoneFx(curZone.fx);
      const fxPills = MAP_ZONE_FX.map((fxId) => {
        const meta = MAP_ZONE_FX_META[fxId];
        const active = curFx === fxId;
        return `<button type="button" data-ctx-zone-fx="${fxId}" class="portal-seg-btn py-1 px-1 text-[9.5px] font-semibold flex items-center justify-center ${active ? 'is-active' : ''}">${this.escapeHtml(meta.label)}</button>`;
      }).join('');

      const curBorder = curZone.borderWall || 'none';
      const borderOptions = [
        ['none', 'Sin muro'],
        ['wall', 'Sólido'],
        ['terrain', 'Relieve'],
        ['invisible', 'Invisible']
      ];
      const borderPills = isHost
        ? `<div class="portal-seg grid grid-cols-4 gap-0.5">${borderOptions
            .map(
              ([bId, bLabel]) =>
                `<button type="button" data-ctx-zone-border="${bId}" class="portal-seg-btn py-1 px-1 text-[9.5px] font-semibold flex items-center justify-center ${curBorder === bId ? 'is-active' : ''}">${bLabel}</button>`
            )
            .join('')}</div>`
        : '';
      const unit = Selector.getSystemVisionConfig(Service.state).distanceUnit;
      const curLightRadius = Number(curZone.lightRadiusMeters) || 9;
      const lightRow = isHost
        ? `<div class="flex items-center gap-1">
            <button type="button" data-ctx-zone-light class="portal-seg-btn flex-1 py-1 px-2 text-[10px] font-semibold flex items-center justify-center rounded-lg ${curZone.emitLight ? 'is-active' : ''}">Emite luz</button>
            ${
              curZone.emitLight
                ? `<div class="portal-seg flex items-center gap-0.5 px-1 py-0.5 shrink-0" title="Radio de luz (Shift: ±5)">
                    <button type="button" data-ctx-zone-light-step="-1" class="portal-seg-btn px-1.5 py-0.5 text-[10.5px] font-bold">−</button>
                    <span class="font-mono-tech text-[10px] font-semibold px-1 min-w-[34px] text-center">${this.escapeHtml(formatDistance(curLightRadius, unit))}</span>
                    <button type="button" data-ctx-zone-light-step="1" class="portal-seg-btn px-1.5 py-0.5 text-[10.5px] font-bold">+</button>
                  </div>`
                : ''
            }
          </div>`
        : '';

      this.els.contextSubOptionsRow.className = 'flex flex-col gap-1.5 pt-1';
      this.els.contextSubOptionsRow.style.order = '1';
      this.els.contextDynamicRow.style.order = '2';
      this.els.contextSubOptionsRow.innerHTML = `
        <div class="portal-seg grid grid-cols-6 gap-0.5">${tonePills}</div>
        <div class="portal-seg grid grid-cols-3 gap-0.5">${fxPills}</div>
        ${borderPills}
        ${lightRow}
      `;

      const refresh = () => {
        const latest = (Service.state.mapZones || []).find((z) => z && z.id === curZone.id);
        if (latest) renderZoneMenu(latest);
      };

      this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-zone-tone]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          Service.updateMapZone(curZone.id, { tone: btn.dataset.ctxZoneTone });
          refresh();
        });
      });

      this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-zone-fx]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          Service.updateMapZone(curZone.id, { fx: btn.dataset.ctxZoneFx });
          refresh();
        });
      });

      this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-zone-border]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          Service.updateMapZone(curZone.id, { borderWall: btn.dataset.ctxZoneBorder });
          refresh();
        });
      });

      this.els.contextSubOptionsRow.querySelector('[data-ctx-zone-light]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        Service.updateMapZone(curZone.id, { emitLight: !curZone.emitLight });
        refresh();
      });

      this.els.contextSubOptionsRow.querySelectorAll('[data-ctx-zone-light-step]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const dir = Number(btn.dataset.ctxZoneLightStep) || 0;
          const nextR = stepDistanceMeters(curLightRadius, dir, { unit, shift: Boolean(e.shiftKey), min: 1, max: 40 });
          Service.updateMapZone(curZone.id, { lightRadiusMeters: nextR });
          refresh();
        });
      });

      this.renderContextMenuSections(this.els.contextDynamicRow, spec.sections, (act) => {
        if (act === 'toggle-hidden') {
          Service.updateMapZone(curZone.id, { hidden: !curZone.hidden });
          refresh();
        } else if (act === 'duplicate-zone') {
          const copy = Service.duplicateMapZone(curZone.id);
          if (copy) this.showActionToast?.('⧉ Zona duplicada');
        } else if (act === 'delete-zone') {
          Service.deleteMapZone(curZone.id);
          this.showActionToast?.('🗑 Eliminada');
        } else if (act === 'clear-owner-templates') {
          const count = Service.clearTacticalTemplates({ ownerSeatId: curZone.ownerSeatId || '' });
          this.showActionToast?.(`🗑 ${count} plantilla(s) eliminada(s)`);
        }
      });
    };

    renderZoneMenu(zone);
    this.positionContextMenu(clientX, clientY);
  },

  openClearTemplatesContextMenu(clientX, clientY) {
    const activeTemplates = Selector.getActiveMapZones(Service.state, { includeHidden: true }).filter(
      (z) => z && z.category === 'template'
    );
    if (activeTemplates.length === 0) return;
    const spec = buildClearTemplatesMenuSpec(activeTemplates);
    if (this.els.contextToolsRow) {
      this.els.contextToolsRow.classList.add('hidden');
      this.els.contextToolsRow.classList.remove('grid');
    }
    if (this.els.contextSubOptionsRow) {
      this.els.contextSubOptionsRow.className = 'hidden';
      this.els.contextSubOptionsRow.innerHTML = '';
    }
    if (this.els.contextTokenHeader) {
      this.els.contextTokenHeader.style.order = '0';
      this.els.contextTokenHeader.className = 'flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-[11px]';
      this.els.contextTokenHeader.innerHTML = `
        <span class="font-semibold truncate max-w-[165px]">${this.escapeHtml(spec.header.title)}</span>
        <span class="opacity-65 text-[10px] font-mono-tech shrink-0">${this.escapeHtml(spec.header.subtitle)}</span>
      `;
    }
    this.els.contextDynamicRow.style.order = '1';
    this.renderContextMenuSections(this.els.contextDynamicRow, spec.sections, (act) => {
      if (act === 'clear-all-templates') {
        const count = Service.clearTacticalTemplates();
        this.showActionToast?.(`🗑 ${count} plantilla(s) eliminada(s)`);
      } else if (act.startsWith('clear-owner:')) {
        const seatId = act.slice('clear-owner:'.length);
        const count = Service.clearTacticalTemplates({ ownerSeatId: seatId });
        this.showActionToast?.(`🗑 ${count} plantilla(s) eliminada(s)`);
      }
    });
    this.positionContextMenu(clientX, clientY);
  },

  openMapNoteContextMenu(clientX, clientY, pin) {
    if (!pin || !pin.id || Service.state.role !== 'gm') return;
    const isLinked = Boolean(pin.journalNoteId);
    const visLabel = pin.gmOnly ? 'Solo DJ' : 'Visible';
    const subtitle = isLinked ? `${visLabel} · Diario` : visLabel;

    if (this.els.contextToolsRow) {
      this.els.contextToolsRow.classList.add('hidden');
      this.els.contextToolsRow.classList.remove('grid');
    }
    if (this.els.contextSubOptionsRow) {
      this.els.contextSubOptionsRow.className = 'hidden';
      this.els.contextSubOptionsRow.innerHTML = '';
    }
    if (this.els.contextTokenHeader) {
      this.els.contextTokenHeader.style.order = '0';
      this.els.contextTokenHeader.className = 'flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-[11px]';
      this.els.contextTokenHeader.innerHTML = `
        <span class="font-semibold truncate max-w-[165px]">${this.escapeHtml(pin.title || 'Pin')}</span>
        <span class="opacity-65 text-[10px] font-mono-tech shrink-0">${this.escapeHtml(subtitle)}</span>
      `;
    }

    const primaryItems = isLinked
      ? [
          { id: 'open-journal-pin', icon: 'file-text', label: 'Abrir en Diario' },
          { id: 'share-journal-pin', icon: 'eye', label: 'Mostrar a jugadores' }
        ]
      : [{ id: 'edit-legacy-pin', icon: 'edit', label: 'Editar nota' }];

    const sections = [
      primaryItems,
      [
        {
          id: 'toggle-pin-visibility',
          icon: pin.gmOnly ? 'eye' : 'eye-off',
          label: pin.gmOnly ? 'Hacer visible en mesa' : 'Ocultar (solo DJ)'
        },
        { id: 'delete-pin', icon: 'trash', label: 'Quitar pin del mapa', danger: true }
      ]
    ];

    this.els.contextDynamicRow.style.order = '1';
    this.renderContextMenuSections(this.els.contextDynamicRow, sections, (act) => {
      if (act === 'open-journal-pin') {
        this.handleMapNoteClick?.(pin);
      } else if (act === 'share-journal-pin') {
        this.openJournalShareModal?.(pin.journalNoteId);
      } else if (act === 'edit-legacy-pin') {
        this.openNoteModal?.(pin);
      } else if (act === 'toggle-pin-visibility') {
        const nextGmOnly = !pin.gmOnly;
        Service.updateMapNote(pin.id, { gmOnly: nextGmOnly });
        this.showActionToast?.(nextGmOnly ? 'Pin oculto (solo DJ)' : 'Pin visible en la mesa');
      } else if (act === 'delete-pin') {
        Service.deleteMapNote(pin.id);
        this.showActionToast?.('Pin quitado del mapa');
      }
    });
    this.positionContextMenu(clientX, clientY);
  }
};
