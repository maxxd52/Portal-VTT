/* ==========================================================================
   SCENERY SERVICE: MAP LIGHTS, MAP ZONES & SCENERY SELECTION
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261223b7';
import { normalizeMapLight } from '../utils/lightingModel.js?v=20261223b7';
import {
  MAX_PLAYER_TEMPLATES_PER_SCENE,
  buildTacticalTemplateZoneSpec,
  canEditMapZone,
  normalizeMapZone,
  translateMapZone
} from '../utils/mapZoneModel.js?v=20261223b7';
import { RealtimeBridge } from './realtimeBridge.js?v=20261223b7';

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
      this.state.selectedMapTileIds = [];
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

  _resolveLocalZoneActor() {
    const isHost = this.isHostNetwork();
    if (isHost) return { isHost: true, seatId: '', label: 'DJ' };
    const seatId = String(this.state.activeInviteId || '').trim();
    const inv = Array.isArray(this.state.playerInvites)
      ? this.state.playerInvites.find((p) => p && p.id === seatId)
      : null;
    const label = String(inv?.label || '').trim() || 'Jugador';
    return { isHost: false, seatId, label };
  },

  setRulerPinMode(enabled) {
    this.state.rulerPinMode = Boolean(enabled);
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return this.state.rulerPinMode;
  },

  pinTacticalTemplate({ shape = 'circle', x1 = 0, y1 = 0, x2 = 0, y2 = 0, tone = 'amber', fx = 'perimeter' } = {}) {
    const actor = this._resolveLocalZoneActor();
    const spec = buildTacticalTemplateZoneSpec({
      shape,
      x1,
      y1,
      x2,
      y2,
      cellSize: this.state.grid?.cellSize || 80,
      tone,
      fx,
      ownerSeatId: actor.seatId,
      ownerLabel: actor.label
    });
    if (!spec) return null;

    if (actor.isHost) {
      return this.addMapZone(spec);
    }

    if (!actor.seatId) return null;
    const key = this.getActiveSceneKey();
    if (!Array.isArray(this.state.mapZones)) this.state.mapZones = [];
    const ownCount = this.state.mapZones.filter(
      (z) => z && z.sceneKey === key && z.category === 'template' && z.ownerSeatId === actor.seatId
    ).length;
    if (ownCount >= MAX_PLAYER_TEMPLATES_PER_SCENE) return null;

    const zone = normalizeMapZone(
      {
        ...spec,
        id: `mz-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        sceneKey: key
      },
      key
    );
    this.state.mapZones.push(zone);
    RealtimeBridge.send({
      kind: 'ZONE_TEMPLATE_OP',
      op: 'add',
      clientId: this.clientId,
      seatId: actor.seatId,
      ownerLabel: actor.label,
      spec: zone
    });
    this.notify({ redrawZones: true, skipVaultSave: true, skipPeerSync: true });
    return zone;
  },

  clearTacticalTemplates({ ownerSeatId = null } = {}) {
    const actor = this._resolveLocalZoneActor();
    const key = this.getActiveSceneKey();
    if (!Array.isArray(this.state.mapZones)) return 0;

    if (!actor.isHost) {
      if (!actor.seatId) return 0;
      const before = this.state.mapZones.length;
      this.state.mapZones = this.state.mapZones.filter(
        (z) => !(z && z.sceneKey === key && z.category === 'template' && z.ownerSeatId === actor.seatId)
      );
      const removed = before - this.state.mapZones.length;
      if (removed > 0) {
        RealtimeBridge.send({ kind: 'ZONE_TEMPLATE_OP', op: 'clear', clientId: this.clientId, seatId: actor.seatId });
        this.notify({ redrawZones: true, skipVaultSave: true, skipPeerSync: true });
      }
      return removed;
    }

    const filterOwner = ownerSeatId !== null && ownerSeatId !== undefined;
    const targetOwner = filterOwner ? String(ownerSeatId) : null;
    const matching = this.state.mapZones.filter(
      (z) =>
        z &&
        z.sceneKey === key &&
        z.category === 'template' &&
        (!filterOwner || (z.ownerSeatId || '') === targetOwner)
    );
    if (matching.length === 0) return 0;
    this.pushUndoSnapshot();
    const removeIds = new Set(matching.map((z) => z.id));
    this.state.mapZones = this.state.mapZones.filter((z) => !z || !removeIds.has(z.id));
    if (Array.isArray(this.state.selectedMapZoneIds)) {
      this.state.selectedMapZoneIds = this.state.selectedMapZoneIds.filter((id) => !removeIds.has(id));
    }
    this.syncWorldToPeers();
    this.notify({ redrawZones: true, redrawFog: true });
    return matching.length;
  },

  applyRemoteZoneTemplateOp(msg = {}, senderSeatId = '') {
    if (!this.isHostNetwork() || !msg || typeof msg !== 'object') return false;
    const peer = msg.clientId && this.peers instanceof Map ? this.peers.get(msg.clientId) : null;
    if (peer && peer.inviteId && msg.seatId && String(msg.seatId).trim() !== String(peer.inviteId).trim()) {
      return false;
    }
    const seatId = String(senderSeatId || peer?.inviteId || msg.seatId || '').trim();
    if (!seatId) return false;
    const key = this.getActiveSceneKey();
    if (!Array.isArray(this.state.mapZones)) this.state.mapZones = [];

    if (msg.op === 'add' && msg.spec) {
      const ownCount = this.state.mapZones.filter(
        (z) => z && z.sceneKey === key && z.category === 'template' && z.ownerSeatId === seatId
      ).length;
      if (ownCount >= MAX_PLAYER_TEMPLATES_PER_SCENE) return false;
      const zone = normalizeMapZone(
        {
          ...msg.spec,
          id: msg.spec.id || `mz-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          sceneKey: key,
          category: 'template',
          ownerSeatId: seatId,
          ownerLabel: String(msg.ownerLabel || msg.spec.ownerLabel || 'Jugador').trim() || 'Jugador',
          hidden: false,
          borderWall: 'none',
          emitLight: false
        },
        key
      );
      this.state.mapZones.push(zone);
      this.syncWorldToPeers();
      this.notify({ redrawZones: true });
      return true;
    }

    if (msg.op === 'update' && msg.zoneId && msg.patch) {
      const idx = this.state.mapZones.findIndex(
        (z) => z && z.id === msg.zoneId && z.category === 'template' && z.ownerSeatId === seatId
      );
      if (idx < 0) return false;
      const prev = this.state.mapZones[idx];
      const safePatch = {};
      for (const k of ['tone', 'fx', 'x', 'y', 'w', 'h', 'points']) {
        if (msg.patch[k] !== undefined) safePatch[k] = msg.patch[k];
      }
      this.state.mapZones[idx] = normalizeMapZone({ ...prev, ...safePatch, id: prev.id, sceneKey: prev.sceneKey }, prev.sceneKey);
      this.syncWorldToPeers();
      this.notify({ redrawZones: true });
      return true;
    }

    if (msg.op === 'delete' && msg.zoneId) {
      const idx = this.state.mapZones.findIndex(
        (z) => z && z.id === msg.zoneId && z.category === 'template' && z.ownerSeatId === seatId
      );
      if (idx < 0) return false;
      this.state.mapZones.splice(idx, 1);
      this.syncWorldToPeers();
      this.notify({ redrawZones: true, redrawFog: true });
      return true;
    }

    if (msg.op === 'clear') {
      const before = this.state.mapZones.length;
      this.state.mapZones = this.state.mapZones.filter(
        (z) => !(z && z.sceneKey === key && z.category === 'template' && z.ownerSeatId === seatId)
      );
      if (this.state.mapZones.length === before) return false;
      this.syncWorldToPeers();
      this.notify({ redrawZones: true, redrawFog: true });
      return true;
    }

    return false;
  },

  addMapZone(spec = {}, opts = {}) {
    if (!this.isHostNetwork()) return null;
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
    const actor = this._resolveLocalZoneActor();
    const list = Array.isArray(this.state.mapZones) ? this.state.mapZones : [];
    const idx = list.findIndex((z) => z && z.id === zoneId);
    if (idx < 0) return null;
    const prev = list[idx];
    if (!canEditMapZone(prev, actor)) return null;

    let cleanPatch = patch;
    if (!actor.isHost) {
      cleanPatch = {};
      for (const k of ['tone', 'fx', 'x', 'y', 'w', 'h', 'points']) {
        if (patch[k] !== undefined) cleanPatch[k] = patch[k];
      }
      const next = normalizeMapZone({ ...prev, ...cleanPatch, id: prev.id, sceneKey: prev.sceneKey }, prev.sceneKey);
      list[idx] = next;
      RealtimeBridge.send({ kind: 'ZONE_TEMPLATE_OP', op: 'update', zoneId, patch: cleanPatch, clientId: this.clientId, seatId: actor.seatId });
      this.notify({ redrawZones: true, skipVaultSave: true, skipPeerSync: true });
      return next;
    }

    if (!opts.skipUndo) this.pushUndoSnapshot();
    const next = normalizeMapZone({ ...prev, ...cleanPatch, id: prev.id, sceneKey: prev.sceneKey }, prev.sceneKey);
    list[idx] = next;
    const affectsVision =
      prev.borderWall !== next.borderWall ||
      prev.emitLight !== next.emitLight ||
      prev.lightRadiusMeters !== next.lightRadiusMeters ||
      prev.hidden !== next.hidden ||
      prev.tone !== next.tone;
    this.syncWorldToPeers();
    this.notify({ redrawZones: true, redrawFog: affectsVision });
    return next;
  },

  deleteMapZone(zoneId) {
    const actor = this._resolveLocalZoneActor();
    const list = Array.isArray(this.state.mapZones) ? this.state.mapZones : [];
    const idx = list.findIndex((z) => z && z.id === zoneId);
    if (idx < 0) return false;
    const prev = list[idx];
    if (!canEditMapZone(prev, actor)) return false;

    if (!actor.isHost) {
      list.splice(idx, 1);
      RealtimeBridge.send({ kind: 'ZONE_TEMPLATE_OP', op: 'delete', zoneId, clientId: this.clientId, seatId: actor.seatId });
      this.notify({ redrawZones: true, skipVaultSave: true, skipPeerSync: true });
      return true;
    }

    this.pushUndoSnapshot();
    list.splice(idx, 1);
    if (Array.isArray(this.state.selectedMapZoneIds)) {
      this.state.selectedMapZoneIds = this.state.selectedMapZoneIds.filter((id) => id !== zoneId);
    }
    this.syncWorldToPeers();
    this.notify({ redrawZones: true, redrawFog: prev.borderWall !== 'none' || prev.emitLight });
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
    this.notify({ redrawZones: true, redrawFog: copy.borderWall !== 'none' || copy.emitLight });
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
    const clean =
      filter === 'walls'
        ? 'walls'
        : filter === 'lights'
          ? 'lights'
          : filter === 'zones'
            ? 'zones'
            : filter === 'tiles'
              ? 'tiles'
              : 'all';
    this.state.stageSelectFilter = clean;
    if (clean === 'lights') {
      this.state.selectedWallIds = [];
      this.state.selectedMapZoneIds = [];
      this.state.selectedMapTileIds = [];
    } else if (clean === 'walls') {
      this.state.selectedMapLightIds = [];
      this.state.selectedMapZoneIds = [];
      this.state.selectedMapTileIds = [];
    } else if (clean === 'zones') {
      this.state.selectedWallIds = [];
      this.state.selectedMapLightIds = [];
      this.state.selectedMapTileIds = [];
    } else if (clean === 'tiles') {
      this.state.selectedWallIds = [];
      this.state.selectedMapLightIds = [];
      this.state.selectedMapZoneIds = [];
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
    const tileIds = Array.isArray(this.state.selectedMapTileIds) ? [...this.state.selectedMapTileIds] : [];
    const tSet = new Set(tileIds);
    const removableTileIds = new Set(
      (Array.isArray(this.state.mapTiles) ? this.state.mapTiles : [])
        .filter((t) => t && tSet.has(t.id) && !t.locked)
        .map((t) => t.id)
    );
    if (wallIds.length === 0 && lightIds.length === 0 && zoneIds.length === 0 && removableTileIds.size === 0) {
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
    let tiles = 0;
    if (tileIds.length > 0 && Array.isArray(this.state.mapTiles)) {
      if (removableTileIds.size > 0) {
        const beforeT = this.state.mapTiles.length;
        this.state.mapTiles = this.state.mapTiles.filter((t) => !t || !removableTileIds.has(t.id));
        tiles = beforeT - this.state.mapTiles.length;
      }
      this.state.selectedMapTileIds = tileIds.filter((id) => !removableTileIds.has(id));
    }
    const total = walls + lights + zones + tiles;
    if (total > 0) {
      this.recordEvent('ESCENOGRAFIA', `${total} elemento${total > 1 ? 's' : ''} eliminado${total > 1 ? 's' : ''}`);
      this.syncWorldToPeers();
      this.notify({ redrawMap: tiles > 0, redrawFog: true, redrawZones: zones > 0 });
    }
    return tiles > 0 ? { walls, lights, zones, tiles, total } : { walls, lights, zones, total };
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
