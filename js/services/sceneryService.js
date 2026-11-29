/* ==========================================================================
   SCENERY SERVICE: MAP LIGHTS, MAP ZONES & SCENERY SELECTION
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261129a5';
import { normalizeMapLight } from '../utils/lightingModel.js?v=20261129a5';
import { normalizeMapZone, translateMapZone } from '../utils/mapZoneModel.js?v=20261129a5';

export const SceneryServiceMethods = {
  addMapLight(x, y, opts = {}) {
    if (this.state.role !== 'gm') return null;
    const key = String(opts.sceneKey || '').trim() || this.getActiveSceneKey();
    if (!Array.isArray(this.state.mapLights)) this.state.mapLights = [];
    const light = normalizeMapLight(
      {
        id: opts.id || `ml-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        sceneKey: key,
        x,
        y,
        radiusMeters: opts.radiusMeters ?? 9,
        tone: opts.tone || 'warm',
        enabled: opts.enabled === true,
        flicker: opts.flicker !== false
      },
      key
    );
    this.state.mapLights.push(light);
    this.syncWorldToPeers();
    this.notify({ redrawFog: true });
    return light;
  },

  updateMapLight(lightId, patch = {}) {
    if (this.state.role !== 'gm') return null;
    const list = Array.isArray(this.state.mapLights) ? this.state.mapLights : [];
    const idx = list.findIndex((l) => l && l.id === lightId);
    if (idx < 0) return null;
    const prev = list[idx];
    const next = normalizeMapLight({ ...prev, ...patch, id: prev.id, sceneKey: prev.sceneKey }, prev.sceneKey);
    list[idx] = next;
    this.syncWorldToPeers();
    this.notify({ redrawFog: true });
    return next;
  },

  deleteMapLight(lightId) {
    if (this.state.role !== 'gm') return false;
    const list = Array.isArray(this.state.mapLights) ? this.state.mapLights : [];
    const idx = list.findIndex((l) => l && l.id === lightId);
    if (idx < 0) return false;
    list.splice(idx, 1);
    this.syncWorldToPeers();
    this.notify({ redrawFog: true });
    return true;
  },

  setStageLayer(layer) {
    const next = layer === 'lights' ? 'lights' : layer === 'zones' ? 'zones' : layer === 'select' ? 'select' : 'walls';
    this.state.stageLayer = next;
    this.state.wallAnchor = null;
    this.state.wallSelectBox = null;
    if (next === 'select') {
      this.state.wallMode = 'select';
    } else {
      this.state.selectedWallIds = [];
      this.state.selectedMapLightIds = [];
      this.state.selectedMapZoneIds = [];
      if (next === 'walls' && this.state.wallMode === 'select') {
        this.state.wallMode = 'draw';
      }
    }
    this.notify({ redrawFog: true, skipVaultSave: true, skipPeerSync: true });
    return next;
  },

  setZoneDrawShape(shape = 'rect') {
    const clean = shape === 'poly' ? 'poly' : 'rect';
    this.state.zoneDrawShape = clean;
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return clean;
  },

  addMapZone(spec = {}, opts = {}) {
    if (this.state.role !== 'gm') return null;
    const key = String(opts.sceneKey || spec.sceneKey || '').trim() || this.getActiveSceneKey();
    if (!Array.isArray(this.state.mapZones)) this.state.mapZones = [];
    this.pushUndoSnapshot();
    const zone = normalizeMapZone(
      {
        ...spec,
        id: spec.id || opts.id || `mz-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        sceneKey: key
      },
      key
    );
    this.state.mapZones.push(zone);
    this.syncWorldToPeers();
    this.notify({ redrawZones: true });
    return zone;
  },

  updateMapZone(zoneId, patch = {}, opts = {}) {
    if (this.state.role !== 'gm') return null;
    const list = Array.isArray(this.state.mapZones) ? this.state.mapZones : [];
    const idx = list.findIndex((z) => z && z.id === zoneId);
    if (idx < 0) return null;
    if (!opts.skipUndo) this.pushUndoSnapshot();
    const prev = list[idx];
    const next = normalizeMapZone({ ...prev, ...patch, id: prev.id, sceneKey: prev.sceneKey }, prev.sceneKey);
    list[idx] = next;
    this.syncWorldToPeers();
    this.notify({ redrawZones: true });
    return next;
  },

  deleteMapZone(zoneId) {
    if (this.state.role !== 'gm') return false;
    const list = Array.isArray(this.state.mapZones) ? this.state.mapZones : [];
    const idx = list.findIndex((z) => z && z.id === zoneId);
    if (idx < 0) return false;
    this.pushUndoSnapshot();
    list.splice(idx, 1);
    if (Array.isArray(this.state.selectedMapZoneIds)) {
      this.state.selectedMapZoneIds = this.state.selectedMapZoneIds.filter((id) => id !== zoneId);
    }
    this.syncWorldToPeers();
    this.notify({ redrawZones: true });
    return true;
  },

  duplicateMapZone(zoneId) {
    if (this.state.role !== 'gm') return null;
    const list = Array.isArray(this.state.mapZones) ? this.state.mapZones : [];
    const src = list.find((z) => z && z.id === zoneId);
    if (!src) return null;
    this.pushUndoSnapshot();
    const shifted = translateMapZone(src, 32, 32) || src;
    const copy = normalizeMapZone(
      {
        ...shifted,
        id: `mz-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      },
      src.sceneKey
    );
    this.state.mapZones.push(copy);
    this.syncWorldToPeers();
    this.notify({ redrawZones: true });
    return copy;
  },

  translateMapZonesBatch(origZones = [], dx = 0, dy = 0) {
    if (this.state.role !== 'gm') return 0;
    if (!Array.isArray(origZones) || origZones.length === 0) return 0;
    const byId = new Map((this.state.mapZones || []).filter(Boolean).map((z) => [z.id, z]));
    let moved = 0;
    for (const origZ of origZones) {
      if (!origZ || !origZ.id) continue;
      const live = byId.get(origZ.id);
      const shifted = translateMapZone(origZ, dx, dy);
      if (!live || !shifted) continue;
      live.x = shifted.x;
      live.y = shifted.y;
      live.w = shifted.w;
      live.h = shifted.h;
      live.points = shifted.points;
      moved += 1;
    }
    return moved;
  },

  setSelectedMapZoneIds(ids = []) {
    const validSet = new Set(Selector.getActiveMapZones(this.state, { includeHidden: true }).map((z) => z.id));
    this.state.selectedMapZoneIds = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => validSet.has(id)))];
    this.notify({ skipVaultSave: true, skipPeerSync: true });
  },

  setStageSelectFilter(filter = 'all') {
    const clean = filter === 'walls' ? 'walls' : filter === 'lights' ? 'lights' : filter === 'zones' ? 'zones' : 'all';
    this.state.stageSelectFilter = clean;
    if (clean === 'lights') {
      this.state.selectedWallIds = [];
      this.state.selectedMapZoneIds = [];
    } else if (clean === 'walls') {
      this.state.selectedMapLightIds = [];
      this.state.selectedMapZoneIds = [];
    } else if (clean === 'zones') {
      this.state.selectedWallIds = [];
      this.state.selectedMapLightIds = [];
    }
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return clean;
  },

  setSelectedMapLightIds(ids = []) {
    const validSet = new Set(Selector.getActiveMapLights(this.state, { includeDisabled: true }).map((l) => l.id));
    this.state.selectedMapLightIds = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => validSet.has(id)))];
    this.notify({ skipVaultSave: true, skipPeerSync: true });
  },

  setSelectedMapLightsEnabled(enabled, ids = null) {
    if (this.state.role !== 'gm') return 0;
    const rawIds = Array.isArray(ids) ? ids : this.state.selectedMapLightIds;
    const idSet = new Set(Array.isArray(rawIds) ? rawIds : []);
    if (idSet.size === 0) return 0;
    const list = Array.isArray(this.state.mapLights) ? this.state.mapLights : [];
    const targets = list.filter((l) => l && idSet.has(l.id));
    if (targets.length === 0) return 0;
    this.pushUndoSnapshot();
    const nextEnabled = Boolean(enabled);
    for (const l of targets) {
      l.enabled = nextEnabled;
    }
    this.syncWorldToPeers();
    this.notify({ redrawFog: true });
    return targets.length;
  },

  removeMapLightsByIds(ids = []) {
    if (this.state.role !== 'gm') return 0;
    const idSet = new Set(Array.isArray(ids) ? ids : []);
    if (idSet.size === 0 || !Array.isArray(this.state.mapLights)) return 0;
    const before = this.state.mapLights.length;
    const remaining = this.state.mapLights.filter((l) => !l || !idSet.has(l.id));
    const removed = before - remaining.length;
    if (removed === 0) return 0;
    this.pushUndoSnapshot();
    this.state.mapLights = remaining;
    if (Array.isArray(this.state.selectedMapLightIds)) {
      this.state.selectedMapLightIds = this.state.selectedMapLightIds.filter((id) => !idSet.has(id));
    }
    this.syncWorldToPeers();
    this.notify({ redrawFog: true });
    return removed;
  },

  deleteSelectedScenery() {
    if (this.state.role !== 'gm') {
      return { walls: 0, lights: 0, zones: 0, total: 0 };
    }
    const wallIds = Array.isArray(this.state.selectedWallIds) ? [...this.state.selectedWallIds] : [];
    const lightIds = Array.isArray(this.state.selectedMapLightIds) ? [...this.state.selectedMapLightIds] : [];
    const zoneIds = Array.isArray(this.state.selectedMapZoneIds) ? [...this.state.selectedMapZoneIds] : [];
    if (wallIds.length === 0 && lightIds.length === 0 && zoneIds.length === 0) {
      return { walls: 0, lights: 0, zones: 0, total: 0 };
    }
    this.pushUndoSnapshot();
    let walls = 0;
    if (wallIds.length > 0 && Array.isArray(this.state.walls)) {
      const wSet = new Set(wallIds);
      const beforeW = this.state.walls.length;
      this.state.walls = this.state.walls.filter((w) => !w || !wSet.has(w.id));
      walls = beforeW - this.state.walls.length;
      this.state.selectedWallIds = [];
    }
    let lights = 0;
    if (lightIds.length > 0 && Array.isArray(this.state.mapLights)) {
      const lSet = new Set(lightIds);
      const beforeL = this.state.mapLights.length;
      this.state.mapLights = this.state.mapLights.filter((l) => !l || !lSet.has(l.id));
      lights = beforeL - this.state.mapLights.length;
      this.state.selectedMapLightIds = [];
    }
    let zones = 0;
    if (zoneIds.length > 0 && Array.isArray(this.state.mapZones)) {
      const zSet = new Set(zoneIds);
      const beforeZ = this.state.mapZones.length;
      this.state.mapZones = this.state.mapZones.filter((z) => !z || !zSet.has(z.id));
      zones = beforeZ - this.state.mapZones.length;
      this.state.selectedMapZoneIds = [];
    }
    const total = walls + lights + zones;
    if (total > 0) {
      this.recordEvent('ESCENOGRAFIA', `${total} elemento${total > 1 ? 's' : ''} eliminado${total > 1 ? 's' : ''}`);
      this.syncWorldToPeers();
      this.notify({ redrawFog: true, redrawZones: zones > 0 });
    }
    return { walls, lights, zones, total };
  },

  setAllSceneMapLightsEnabled(enabled) {
    if (this.state.role !== 'gm') return 0;
    const key = this.getActiveSceneKey();
    const list = Array.isArray(this.state.mapLights) ? this.state.mapLights : [];
    const nextEnabled = Boolean(enabled);
    let count = 0;
    for (const l of list) {
      if (!l || (l.sceneKey && l.sceneKey !== key)) continue;
      l.enabled = nextEnabled;
      count += 1;
    }
    if (count > 0) {
      this.syncWorldToPeers();
      this.notify({ redrawFog: true });
    }
    return count;
  }
};
