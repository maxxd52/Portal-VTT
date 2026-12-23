/* ==========================================================================
   SCENE SERVICE: SCENES, MAPS, GRIDS, EXPLORED FOG, LIGHTING & WEATHER
   ========================================================================== */

import { BrowserVault } from './browserVault.js?v=20261223a3';
import { Selector } from '../core/selector.js?v=20261223a3';
import { DriveUrlHelper } from '../utils/driveUrlHelper.js';
import { WebPConverter } from '../utils/webpConverter.js?v=20261223a3';
import { normalizeGridConfig } from '../utils/gridGeometry.js?v=20261223a3';
import { normalizeAmbientLight, normalizeSceneLighting } from '../utils/lightingModel.js?v=20261223a3';
import { mergeAssignedTokensForScene } from '../utils/scenePartySync.js?v=20261223a3';
import { normalizeWalls } from '../utils/wallGeometry.js?v=20261223a3';
import { normalizeWeatherType } from '../utils/weatherEngine.js?v=20261223a3';

export const SceneServiceMethods = {
  loadExternalMapImage(url) {
    const direct = DriveUrlHelper.toDirectImageUrl(url);
    if (!direct || typeof Image === 'undefined') return;
    const isInline = direct.startsWith('data:') || direct.startsWith('blob:');
    const loadOnce = (useCors) => {
      const img = new Image();
      if (useCors) img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.loadedMapImage = img;
        this.notify({ redrawMap: true, skipVaultSave: true, skipPeerSync: true });
      };
      img.onerror = () => {
        if (useCors) loadOnce(false);
      };
      img.src = direct;
    };
    loadOnce(!isInline);
  },

  async applyExternalMapUrl(rawUrl, { sceneKey = '', converter = WebPConverter } = {}) {
    const direct = DriveUrlHelper.toDirectImageUrl(rawUrl);
    if (!direct) return { cached: false, url: '', sourceUrl: '' };

    const isInline = direct.startsWith('data:') || direct.startsWith('blob:');
    if (isInline) {
      this.state.customMapSourceUrl = '';
      this.loadExternalMapImage(direct);
      await this.changeMap('custom', direct, sceneKey);
      return { cached: true, url: direct, sourceUrl: '' };
    }

    try {
      const webpDataUrl = await converter.sourceToWebPDataUrl(direct, WebPConverter.MAP_MAX_DIM, WebPConverter.MAP_QUALITY);
      this.state.customMapSourceUrl = direct;
      this.loadExternalMapImage(webpDataUrl);
      await this.changeMap('custom', webpDataUrl, sceneKey);
      return { cached: true, url: webpDataUrl, sourceUrl: direct };
    } catch (_) {
      const hasExistingCache =
        this.state.mapId === 'custom' &&
        this.state.customMapSourceUrl === direct &&
        typeof this.state.customMapUrl === 'string' &&
        this.state.customMapUrl.startsWith('data:');
      if (hasExistingCache) {
        return { cached: true, preservedFallback: true, url: this.state.customMapUrl, sourceUrl: direct };
      }
      this.state.customMapSourceUrl = direct;
      this.loadExternalMapImage(direct);
      await this.changeMap('custom', direct, sceneKey);
      return { cached: false, corsBlocked: true, url: direct, sourceUrl: direct };
    }
  },

  async refreshExternalMapFromSource({ converter = WebPConverter } = {}) {
    const sourceUrl = String(this.state?.customMapSourceUrl || '').trim();
    if (this.state?.mapId !== 'custom' || !sourceUrl) {
      return { updated: false, preservedCache: false };
    }
    const prevUrl = String(this.state.customMapUrl || '');
    const hadCache = prevUrl.startsWith('data:');
    try {
      const freshWebp = await converter.sourceToWebPDataUrl(sourceUrl, WebPConverter.MAP_MAX_DIM, WebPConverter.MAP_QUALITY);
      if (!freshWebp || freshWebp === prevUrl) {
        return { updated: false, preservedCache: hadCache };
      }
      this.state.customMapUrl = freshWebp;
      this.loadExternalMapImage(freshWebp);
      this.notify({ redrawMap: true, flushVault: true, skipSceneTransition: true });
      return { updated: true, preservedCache: false };
    } catch (_) {
      return { updated: false, preservedCache: hadCache };
    }
  },

  getActiveSceneKey() {
    if (this.state.activeMapKey) return this.state.activeMapKey;
    if (this.state.mapId === 'custom' && this.state.customMapUrl) {
      return `url:${this.state.customMapUrl}`;
    }
    return this.state.mapId || 'bastion';
  },

  saveActiveMapGrid() {
    const key = this.getActiveSceneKey();
    if (!this.state.mapGrids || typeof this.state.mapGrids !== 'object') {
      this.state.mapGrids = {};
    }
    const snapshot = normalizeGridConfig(this.state.grid);
    this.state.grid = { ...snapshot };
    this.state.mapGrids[key] = snapshot;
    const customMap = (this.state.customMaps || []).find((m) => m.key === key);
    if (customMap) customMap.grid = { ...snapshot };
  },

  setExploredMaskCapture(fn) {
    this.exploredMaskCaptureFn = typeof fn === 'function' ? fn : null;
  },

  flushExploredMask() {
    if (typeof this.exploredMaskCaptureFn !== 'function') return '';
    const mask = String(this.exploredMaskCaptureFn() || '');
    if (this.state.rememberExplored === false) return this.state.exploredMask || '';
    if (!mask && this.state.exploredMask) return this.state.exploredMask;
    this.state.exploredMask = mask;
    if (this.state.role === 'gm') {
      const key = this.getActiveSceneKey();
      if (!this.state.sceneLighting || typeof this.state.sceneLighting !== 'object') {
        this.state.sceneLighting = {};
      }
      const prev = this.state.sceneLighting[key] || {};
      this.state.sceneLighting[key] = normalizeSceneLighting({
        ...prev,
        dynamicLighting: this.state.dynamicLighting,
        rememberExplored: this.state.rememberExplored,
        exploredMask: mask,
        exploredRev: this.state.exploredRev
      });
    }
    return mask;
  },

  saveActiveExploredMask(dataUrl) {
    if (!this.state) return;
    const clean = String(dataUrl || '');
    if (this.state.exploredMask === clean) return;
    this.state.exploredMask = clean;
    if (this.state.role === 'gm') {
      const key = this.getActiveSceneKey();
      if (!this.state.sceneLighting || typeof this.state.sceneLighting !== 'object') {
        this.state.sceneLighting = {};
      }
      const prev = this.state.sceneLighting[key] || {};
      this.state.sceneLighting[key] = normalizeSceneLighting({
        ...prev,
        dynamicLighting: this.state.dynamicLighting,
        rememberExplored: this.state.rememberExplored,
        exploredMask: clean,
        exploredRev: this.state.exploredRev
      });
      BrowserVault.scheduleRoomSave(
        this.state.room.code,
        () => Selector.extractSerializableWorld(this.state, { includePrivateGm: true }),
        { immediate: true }
      );
    }
  },

  getSceneLighting(sceneKey = this.getActiveSceneKey()) {
    const key = String(sceneKey || '').trim() || this.getActiveSceneKey();
    const isActive = key === this.getActiveSceneKey();
    const visCfg = Selector.getSystemVisionConfig(this.state);
    const customMap = (this.state.customMaps || []).find((m) => m.key === key);
    const raw =
      this.state.sceneLighting?.[key] ||
      (isActive
        ? {
            dynamicLighting: this.state.dynamicLighting,
            rememberExplored: this.state.rememberExplored,
            exploredMask: this.state.exploredMask,
            exploredRev: this.state.exploredRev,
            ambient: this.state.sceneAmbientLight
          }
        : customMap?.lighting) ||
      {};
    return normalizeSceneLighting(raw, {
      dynamicLighting: Boolean(this.state.dynamicLighting),
      rememberExplored: visCfg.rememberExplored,
      exploredMask: '',
      exploredRev: 0,
      ambient: isActive ? this.state.sceneAmbientLight : 'day'
    });
  },

  updateSceneLighting(sceneKey, patch = {}, { broadcast = true } = {}) {
    const key = String(sceneKey || '').trim() || this.getActiveSceneKey();
    if (!this.state.sceneLighting || typeof this.state.sceneLighting !== 'object') {
      this.state.sceneLighting = {};
    }
    const prev = this.getSceneLighting(key);
    const next = normalizeSceneLighting({ ...prev, ...patch });
    this.state.sceneLighting[key] = next;

    const customMap = (this.state.customMaps || []).find((m) => m.key === key);
    if (customMap) {
      customMap.lighting = {
        dynamicLighting: next.dynamicLighting,
        rememberExplored: next.rememberExplored,
        ambient: next.ambient
      };
    }

    if (key === this.getActiveSceneKey()) {
      this.state.dynamicLighting = next.dynamicLighting;
      this.state.sceneAmbientLight = next.ambient;
      this.state.rememberExplored = next.rememberExplored;
      this.state.exploredMask = next.exploredMask;
      this.state.exploredRev = next.exploredRev;
      if (broadcast && this.state.role === 'gm') {
        this.syncWorldToPeers();
      }
      this.notify({ syncExplored: true, redrawFog: true, redrawMap: Selector.isNarrativeScene(this.state) });
    } else {
      this.notify();
    }
    return next;
  },

  resetSceneExploredFog(sceneKey = this.getActiveSceneKey(), { broadcast = true } = {}) {
    const key = String(sceneKey || '').trim() || this.getActiveSceneKey();
    if (!this.state.sceneLighting || typeof this.state.sceneLighting !== 'object') {
      this.state.sceneLighting = {};
    }
    const cur = this.getSceneLighting(key);
    const next = normalizeSceneLighting({
      ...cur,
      exploredMask: '',
      exploredRev: (cur.exploredRev || 0) + 1
    });
    this.state.sceneLighting[key] = next;
    this.recordEvent('EXPLORACION', 'Área descubierta reseteada', { broadcast: false });

    if (key === this.getActiveSceneKey()) {
      this.state.exploredMask = '';
      this.state.exploredRev = next.exploredRev;
      if (broadcast && this.state.role === 'gm') {
        this.syncWorldToPeers();
      }
      this.notify({ clearExplored: true, redrawFog: true });
    } else {
      this.notify();
    }
    return next;
  },

  updateGrid(patch, { broadcast = false } = {}) {
    this.state.grid = normalizeGridConfig({ ...this.state.grid, ...patch });
    this.saveActiveMapGrid();
    if (broadcast && this.state.role === 'gm') {
      this.syncWorldToPeers();
    }
    this.notify({ redrawGrid: true, redrawFog: true });
  },

  updateMapGridForScene(sceneKey, patch, { broadcast = true } = {}) {
    const key = String(sceneKey || '').trim();
    if (!key) return null;
    if (!this.state.mapGrids || typeof this.state.mapGrids !== 'object') {
      this.state.mapGrids = {};
    }
    const customMap = (this.state.customMaps || []).find((m) => m.key === key);
    const prev = this.state.mapGrids[key] || customMap?.grid || {};
    const normalized = normalizeGridConfig({ ...prev, ...patch });
    this.state.mapGrids[key] = normalized;
    if (customMap) customMap.grid = { ...normalized };
    if (key === this.getActiveSceneKey()) {
      this.state.grid = { ...normalized };
      if (broadcast && this.state.role === 'gm') {
        this.syncWorldToPeers();
      }
      this.notify({ redrawGrid: true, redrawFog: true });
    } else {
      this.notify();
    }
    return normalized;
  },

  saveActiveSceneLayers() {
    this.flushExploredMask();
    const key = this.getActiveSceneKey();
    if (!this.state.sceneLayers || typeof this.state.sceneLayers !== 'object') {
      this.state.sceneLayers = {};
    }
    this.state.sceneLayers[key] = {
      tokens: Array.isArray(this.state.tokens) ? JSON.parse(JSON.stringify(this.state.tokens)) : [],
      walls: Array.isArray(this.state.walls) ? this.state.walls.map((w) => ({ ...w })) : [],
      strokes: Array.isArray(this.state.strokes)
        ? this.state.strokes.map((s) => ({
            ...s,
            points: Array.isArray(s.points) ? s.points.map((p) => ({ ...p })) : []
          }))
        : []
    };
    if (!this.state.sceneLighting || typeof this.state.sceneLighting !== 'object') {
      this.state.sceneLighting = {};
    }
    this.state.sceneLighting[key] = normalizeSceneLighting({
      dynamicLighting: this.state.dynamicLighting,
      rememberExplored: this.state.rememberExplored,
      exploredMask: this.state.exploredMask,
      exploredRev: this.state.exploredRev,
      ambient: this.state.sceneAmbientLight
    });
  },

  setSceneAmbientLight(ambient, sceneKey = '') {
    if (this.state.role !== 'gm') return null;
    const key = String(sceneKey || '').trim() || this.getActiveSceneKey();
    const next = normalizeAmbientLight(ambient, 'day');
    this.updateSceneLighting(key, { ambient: next }, { broadcast: true });
    return next;
  },

  setSceneWeather(weather, sceneKey = '') {
    const next = normalizeWeatherType(weather);
    const key = sceneKey || this.getActiveSceneKey();
    if (!this.state.sceneWeathers || typeof this.state.sceneWeathers !== 'object') {
      this.state.sceneWeathers = {};
    }
    if (key) {
      this.state.sceneWeathers[key] = next;
      const custom = (this.state.customMaps || []).find((m) => m.key === key);
      if (custom) custom.weather = next;
    }
    const isActive = !sceneKey || sceneKey === this.getActiveSceneKey();
    if (isActive) {
      this.state.sceneWeather = next;
    }
    this.notify({ redrawMap: isActive });
    return next;
  },

  async changeMap(mapId, customUrl = '', sceneKey = '') {
    this.cancelAllTokenGlides();
    const nextKey = sceneKey || (mapId === 'custom' && customUrl ? `url:${customUrl}` : mapId);
    const isSameScene =
      nextKey === this.getActiveSceneKey() &&
      mapId === this.state.mapId &&
      String(customUrl || '') === String(this.state.customMapUrl || '');
    const customMapPreview = (this.state.customMaps || []).find((m) => m.key === nextKey);
    const nextModePreview = customMapPreview?.sceneMode === 'narrative' ? 'narrative' : 'tactical';
    if (!isSameScene && typeof this.onBeforeSceneChange === 'function') {
      await this.onBeforeSceneChange({
        activeMapKey: nextKey,
        mapId,
        customMapUrl: mapId === 'custom' ? String(customUrl || '') : '',
        sceneMode: nextModePreview,
        customMaps: this.state.customMaps,
        room: this.state.room
      });
    }
    const prevTokens = Array.isArray(this.state.tokens) ? JSON.parse(JSON.stringify(this.state.tokens)) : [];
    const prevSelectedId = this.state.selectedTokenId;
    this.saveActiveMapGrid();
    this.saveActiveSceneLayers();
    this.state.mapId = mapId;
    this.state.activeMapKey = nextKey;
    const savedLayers = this.state.sceneLayers && this.state.sceneLayers[nextKey];
    if (mapId === 'custom' && customUrl) {
      this.state.customMapUrl = customUrl;
      this.state.walls = savedLayers && Array.isArray(savedLayers.walls)
        ? normalizeWalls(savedLayers.walls)
        : [];
      this.loadExternalMapImage(customUrl);
    } else {
      this.state.customMapUrl = '';
      this.state.customMapSourceUrl = '';
      this.loadedMapImage = null;
      this.state.walls = savedLayers && Array.isArray(savedLayers.walls)
        ? normalizeWalls(savedLayers.walls)
        : [];
    }
    this.state.strokes = savedLayers && Array.isArray(savedLayers.strokes)
      ? savedLayers.strokes.map((s) => ({
          ...s,
          points: Array.isArray(s.points) ? s.points.map((p) => ({ ...p })) : []
        }))
      : [];
    const customMap = (this.state.customMaps || []).find((m) => m.key === nextKey);
    const nextMode = customMap?.sceneMode === 'narrative' ? 'narrative' : 'tactical';
    this.state.sceneMode = nextMode;
    this.state.sceneWeather = normalizeWeatherType(this.state.sceneWeathers?.[nextKey] || customMap?.weather || 'none');
    this.state.sceneBgColor = String(customMap?.bgColor || '');
    if (nextMode === 'narrative') {
      this.state.tool = 'select';
      this.state.ruler = null;
      this.state.wallAnchor = null;
    }
    const savedGrid = (this.state.mapGrids && this.state.mapGrids[nextKey]) || customMap?.grid || null;
    this.state.grid = normalizeGridConfig(savedGrid || {});

    const visCfg = Selector.getSystemVisionConfig(this.state);
    const savedLighting =
      this.state.sceneLighting?.[nextKey] ||
      customMap?.lighting ||
      {
        dynamicLighting: Boolean(this.state.dynamicLighting),
        rememberExplored: visCfg.rememberExplored,
        exploredMask: '',
        exploredRev: 0,
        ambient: 'day'
      };
    const nextLighting = normalizeSceneLighting(savedLighting, {
      dynamicLighting: Boolean(this.state.dynamicLighting),
      rememberExplored: visCfg.rememberExplored,
      ambient: 'day'
    });
    this.state.dynamicLighting = nextLighting.dynamicLighting;
    this.state.sceneAmbientLight = nextLighting.ambient;
    this.state.rememberExplored = nextLighting.rememberExplored;
    this.state.exploredMask = nextLighting.exploredMask;
    this.state.exploredRev = nextLighting.exploredRev;
    if (!this.state.sceneLighting || typeof this.state.sceneLighting !== 'object') {
      this.state.sceneLighting = {};
    }
    this.state.sceneLighting[nextKey] = nextLighting;

    const targetLayerTokens = savedLayers && Array.isArray(savedLayers.tokens) ? savedLayers.tokens : [];
    this.state.tokens = mergeAssignedTokensForScene({
      targetTokens: targetLayerTokens,
      sourceTokens: prevTokens,
      sceneLayers: this.state.sceneLayers,
      playerInvites: Selector.getPlayerInvites(this.state),
      grid: this.state.grid,
      snapFn: (wx, wy, sz) => Selector.snapPosition(this.state, wx, wy, sz)
    });
    this.state.selectedTokenId = prevSelectedId && this.state.tokens.some((t) => t.id === prevSelectedId)
      ? prevSelectedId
      : (this.state.tokens[0] ? this.state.tokens[0].id : null);
    this.recordEvent('MAPA', mapId);
    this.notify({ syncExplored: true, redrawMap: true, redrawGrid: true, redrawDraw: true, redrawFog: true });
  }
};
