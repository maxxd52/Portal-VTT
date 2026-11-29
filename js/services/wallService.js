/* ==========================================================================
   WALL SERVICE: WALLS, DOORS, CLIPBOARD & GEOMETRY MUTATIONS
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261129a4';
import { TabletopAudio } from './tabletopAudio.js?v=20261129a4';
import { normalizeGridConfig } from '../utils/gridGeometry.js?v=20261129a4';
import {
  cloneWallsAtPoint,
  computeDoorPlacementOnWall,
  getWallDoorMode,
  isWallDoor,
  isWallSecretDoor,
  normalizeDoorMode,
  normalizeWall,
  normalizeWallKind,
  splitWallForDoor
} from '../utils/wallGeometry.js?v=20261129a4';

export const WallServiceMethods = {
  setWallMode(mode) {
    const clean = mode === 'select' ? 'select' : mode === 'door' ? 'door' : 'draw';
    this.state.wallMode = clean;
    this.state.wallAnchor = null;
    this.state.wallSelectBox = null;
    if (clean === 'select') {
      this.state.stageLayer = 'select';
    } else {
      this.state.selectedWallIds = [];
      this.state.selectedMapLightIds = [];
      this.state.selectedMapZoneIds = [];
      if (this.state.stageLayer === 'select') {
        this.state.stageLayer = 'walls';
      }
    }
    this.notify({ skipVaultSave: true, skipPeerSync: true });
  },

  setWallDoorStampMode(door = 'normal') {
    const clean = door === 'secret' ? 'secret' : 'normal';
    this.state.wallDoorStampMode = clean;
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return clean;
  },

  insertDoorOnWall(wallId, anchorPt, currentPt = null, { doorMode = null, freehand = false } = {}) {
    if (!this.isHostNetwork() || !Array.isArray(this.state.walls)) return null;
    const idx = this.state.walls.findIndex((w) => w && w.id === wallId);
    if (idx < 0) return null;
    const wall = this.state.walls[idx];
    const grid = normalizeGridConfig(this.state.grid);
    const placement = computeDoorPlacementOnWall(wall, anchorPt, currentPt, {
      cellSize: grid.cellSize,
      snap: grid.snap && grid.type !== 'none',
      freehand
    });
    if (!placement) return null;
    const targetDoor = doorMode || this.state.wallDoorStampMode || 'normal';
    const { segments, doorId } = splitWallForDoor(wall, placement, { doorMode: targetDoor });
    if (segments.length === 0) return null;

    this.pushUndoSnapshot();
    this.state.walls.splice(idx, 1, ...segments);
    const doorSeg = segments.find((s) => s.id === doorId) || null;
    const isSecret = doorSeg && isWallSecretDoor(doorSeg);
    this.recordEvent(isSecret ? 'PUERTA SECRETA' : 'PUERTA', isSecret ? 'Puerta secreta insertada' : 'Puerta insertada');
    this.notify({ redrawFog: true });
    return { door: doorSeg, segments };
  },

  setWallDrawKind(kind = 'wall') {
    const cleanKind = normalizeWallKind(kind);
    this.state.wallDrawKind = cleanKind;
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return cleanKind;
  },

  applyWallKind(kind = 'wall') {
    const cleanKind = normalizeWallKind(kind);
    this.state.wallDrawKind = cleanKind;
    const selIds = Array.isArray(this.state.selectedWallIds) ? this.state.selectedWallIds : [];
    if (this.state.wallMode === 'select' && selIds.length > 0) {
      const count = this.setWallsKind(selIds, cleanKind);
      return { mode: 'transform', kind: cleanKind, count };
    }
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return { mode: 'draw', kind: cleanKind, count: 0 };
  },

  setWallDrawDoor(door = 'none') {
    const cleanDoor = normalizeDoorMode(door);
    this.state.wallDrawDoor = cleanDoor;
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return cleanDoor;
  },

  applyWallDoor(door = 'none') {
    const cleanDoor = normalizeDoorMode(door);
    this.state.wallDrawDoor = cleanDoor;
    const selIds = Array.isArray(this.state.selectedWallIds) ? this.state.selectedWallIds : [];
    if (this.state.wallMode === 'select' && selIds.length > 0) {
      const count = this.setWallsDoor(selIds, cleanDoor);
      return { mode: 'transform', door: cleanDoor, count };
    }
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return { mode: 'draw', door: cleanDoor, count: 0 };
  },

  deleteSelectedWalls() {
    const selIds = Array.isArray(this.state.selectedWallIds) ? [...this.state.selectedWallIds] : [];
    if (selIds.length === 0) return 0;
    return this.removeWallsByIds(selIds);
  },

  copySelectedWalls(wallIds = null) {
    const rawIds = Array.isArray(wallIds) ? wallIds : this.state.selectedWallIds;
    const idSet = new Set(Array.isArray(rawIds) ? rawIds : []);
    const picked = (this.state.walls || []).filter((w) => w && idSet.has(w.id));
    if (picked.length === 0) return 0;
    this._wallClipboard = picked.map((w) => ({ ...w }));
    return this._wallClipboard.length;
  },

  pasteWallsAt(wx, wy) {
    if (!this.isHostNetwork()) return [];
    const clip = Array.isArray(this._wallClipboard) ? this._wallClipboard : [];
    if (clip.length === 0) return [];
    const cloned = cloneWallsAtPoint(clip, wx, wy);
    if (cloned.length === 0) return [];
    this.pushUndoSnapshot();
    if (!Array.isArray(this.state.walls)) this.state.walls = [];
    this.state.walls.push(...cloned);
    this.state.selectedWallIds = cloned.map((w) => w.id);
    this.recordEvent('MURO', cloned.length > 1 ? `${cloned.length} muros pegados` : 'Muro pegado');
    this.notify({ redrawFog: true });
    return cloned;
  },

  duplicateWalls(wallIds = null, offset = 40) {
    if (!this.isHostNetwork()) return [];
    const rawIds = Array.isArray(wallIds) ? wallIds : this.state.selectedWallIds;
    const idSet = new Set(Array.isArray(rawIds) ? rawIds : []);
    const picked = (this.state.walls || []).filter((w) => w && idSet.has(w.id));
    if (picked.length === 0) return [];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const w of picked) {
      minX = Math.min(minX, w.x1, w.x2);
      maxX = Math.max(maxX, w.x1, w.x2);
      minY = Math.min(minY, w.y1, w.y2);
      maxY = Math.max(maxY, w.y1, w.y2);
    }
    const cx = (minX + maxX) / 2 + offset;
    const cy = (minY + maxY) / 2 + offset;
    this._wallClipboard = picked.map((w) => ({ ...w }));
    return this.pasteWallsAt(cx, cy);
  },

  moveWallsByDelta(wallIds = [], dx = 0, dy = 0, { commit = true, skipUndo = false } = {}) {
    if (!this.isHostNetwork() || !Array.isArray(this.state.walls)) return 0;
    const idSet = new Set(Array.isArray(wallIds) ? wallIds : []);
    const targets = this.state.walls.filter((w) => w && idSet.has(w.id));
    if (targets.length === 0) return 0;
    const rx = Math.round(Number(dx) || 0);
    const ry = Math.round(Number(dy) || 0);
    if (commit && !skipUndo) this.pushUndoSnapshot();
    for (const w of targets) {
      w.x1 = Math.max(0, Math.min(2400, Math.round((Number(w.x1) || 0) + rx)));
      w.y1 = Math.max(0, Math.min(1600, Math.round((Number(w.y1) || 0) + ry)));
      w.x2 = Math.max(0, Math.min(2400, Math.round((Number(w.x2) || 0) + rx)));
      w.y2 = Math.max(0, Math.min(1600, Math.round((Number(w.y2) || 0) + ry)));
    }
    if (commit) {
      this.recordEvent('MURO', targets.length > 1 ? `${targets.length} muros movidos` : 'Muro movido');
      this.notify({ redrawFog: true });
    }
    return targets.length;
  },

  moveWallEndpoint(wallId, endKey, wx, wy, { commit = true, skipUndo = false, linkedEndpoints = null } = {}) {
    if (!this.isHostNetwork() || !Array.isArray(this.state.walls)) return null;
    const w = this.state.walls.find((x) => x && x.id === wallId);
    if (!w) return null;
    const nx = Math.max(0, Math.min(2400, Math.round(Number(wx) || 0)));
    const ny = Math.max(0, Math.min(1600, Math.round(Number(wy) || 0)));
    if (commit && !skipUndo) this.pushUndoSnapshot();
    if (endKey === 'start') {
      w.x1 = nx;
      w.y1 = ny;
    } else {
      w.x2 = nx;
      w.y2 = ny;
    }
    if (Array.isArray(linkedEndpoints) && linkedEndpoints.length > 0) {
      for (const link of linkedEndpoints) {
        if (!link || !link.wallId) continue;
        const lw = this.state.walls.find((x) => x && x.id === link.wallId);
        if (!lw) continue;
        if (link.endKey === 'start') {
          lw.x1 = nx;
          lw.y1 = ny;
        } else {
          lw.x2 = nx;
          lw.y2 = ny;
        }
      }
    }
    if (commit) {
      this.recordEvent('MURO', 'Vértice ajustado');
      this.notify({ redrawFog: true });
    }
    return w;
  },

  setSelectedWallIds(ids = []) {
    const validSet = new Set((this.state.walls || []).map((w) => w.id));
    this.state.selectedWallIds = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => validSet.has(id)))];
    this.notify({ skipVaultSave: true, skipPeerSync: true });
  },

  setWallsKind(wallIds = [], kind = 'wall') {
    if (!Array.isArray(this.state.walls) || !Array.isArray(wallIds) || wallIds.length === 0) return 0;
    const cleanKind = normalizeWallKind(kind);
    const idSet = new Set(wallIds);
    const targets = this.state.walls.filter((w) => w && idSet.has(w.id));
    if (targets.length === 0) return 0;
    this.pushUndoSnapshot();
    for (const w of targets) {
      const norm = normalizeWall(w);
      w.kind = cleanKind;
      w.door = norm.door;
      w.open = norm.open;
      w.locked = norm.locked;
    }
    const labels = {
      wall: 'Muro sólido',
      terrain: 'Relieve',
      invisible: 'Translúcido'
    };
    this.recordEvent('MURO', `${targets.length} → ${labels[cleanKind] || 'Muro'}`);
    this.notify({ redrawFog: true });
    return targets.length;
  },

  setWallsDoor(wallIds = [], door = 'none') {
    if (!Array.isArray(this.state.walls) || !Array.isArray(wallIds) || wallIds.length === 0) return 0;
    const cleanDoor = normalizeDoorMode(door);
    const idSet = new Set(wallIds);
    const targets = this.state.walls.filter((w) => w && idSet.has(w.id));
    if (targets.length === 0) return 0;
    this.pushUndoSnapshot();
    const isDoor = cleanDoor !== 'none';
    for (const w of targets) {
      w.kind = normalizeWallKind(w.kind);
      w.door = cleanDoor;
      if (!isDoor) {
        w.open = false;
        w.locked = false;
      } else {
        w.open = Boolean(w.open);
        w.locked = Boolean(w.locked);
      }
    }
    const labels = {
      none: 'Sin puerta',
      normal: 'Puerta',
      secret: 'Puerta secreta'
    };
    this.recordEvent('MURO', `${targets.length} → ${labels[cleanDoor] || 'Sin puerta'}`);
    this.notify({ redrawFog: true });
    return targets.length;
  },

  removeWallsByIds(wallIds = []) {
    if (!Array.isArray(this.state.walls) || !Array.isArray(wallIds) || wallIds.length === 0) return 0;
    const idSet = new Set(wallIds);
    const before = this.state.walls.length;
    const remaining = this.state.walls.filter((w) => !w || !idSet.has(w.id));
    const removedCount = before - remaining.length;
    if (removedCount === 0) return 0;
    this.pushUndoSnapshot();
    this.state.walls = remaining;
    if (Array.isArray(this.state.selectedWallIds)) {
      this.state.selectedWallIds = this.state.selectedWallIds.filter((id) => !idSet.has(id));
    }
    this.recordEvent('MURO', removedCount > 1 ? `${removedCount} muros eliminados` : 'Muro eliminado');
    this.notify({ redrawFog: true });
    return removedCount;
  },

  addWallSegment(x1, y1, x2, y2, kind = null, door = null) {
    if (Math.hypot(x2 - x1, y2 - y1) < 10) return;
    const rawKind = kind || this.state.wallDrawKind || 'wall';
    const cleanKind = normalizeWallKind(rawKind);
    const inferredLegacyDoor = !door && (rawKind === 'door' ? 'normal' : rawKind === 'secret' ? 'secret' : null);
    const rawDoor = door ?? inferredLegacyDoor ?? this.state.wallDrawDoor ?? 'none';
    const cleanDoor = normalizeDoorMode(rawDoor);
    this.pushUndoSnapshot();
    this.state.walls.push({
      id: `wall-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5)}`,
      x1,
      y1,
      x2,
      y2,
      kind: cleanKind,
      door: cleanDoor,
      open: false,
      locked: false
    });
    const labels = {
      wall: 'Muro sólido añadido',
      terrain: 'Relieve añadido',
      invisible: 'Translúcido añadido'
    };
    const doorSuffix = cleanDoor === 'secret' ? ' con puerta secreta' : cleanDoor === 'normal' ? ' con puerta' : '';
    this.recordEvent('MURO', `${labels[cleanKind] || 'Muro añadido'}${doorSuffix}`);
    this.notify({ redrawFog: true });
  },

  toggleDoor(wallId) {
    const isGm = this.state.role === 'gm';
    const door = (this.state.walls || []).find(
      (w) => w && w.id === wallId && isWallDoor(w) && (isGm || getWallDoorMode(w) === 'normal')
    );
    if (!door) return null;
    if (door.locked && !isGm) {
      TabletopAudio.playDoorSfx('locked', this.state.theme);
      return null;
    }
    if (!isGm && !Selector.canPlayerReachDoor(this.state, door)) return null;
    this.pushUndoSnapshot();
    const norm = normalizeWall(door);
    door.kind = norm.kind;
    door.door = norm.door;
    if (door.locked && isGm) {
      door.locked = false;
      door.open = true;
    } else {
      door.open = !door.open;
    }
    const prefix = isWallSecretDoor(door) ? 'PUERTA SECRETA' : 'PUERTA';
    this.recordEvent(prefix, door.open ? 'Abierta' : 'Cerrada');
    TabletopAudio.playDoorSfx(door.open ? 'open' : 'close', this.state.theme);
    this.notify({ redrawFog: true });
    return door;
  },

  toggleDoorLocked(wallId) {
    if (this.state.role !== 'gm') return null;
    const door = (this.state.walls || []).find((w) => w && w.id === wallId && isWallDoor(w));
    if (!door) return null;
    this.pushUndoSnapshot();
    const norm = normalizeWall(door);
    door.kind = norm.kind;
    door.door = norm.door;
    door.locked = !door.locked;
    if (door.locked) door.open = false;
    const prefix = isWallSecretDoor(door) ? 'PUERTA SECRETA' : 'PUERTA';
    this.recordEvent(prefix, door.locked ? 'Bloqueada' : 'Desbloqueada');
    TabletopAudio.playDoorSfx('locked', this.state.theme);
    this.notify({ redrawFog: true });
    return door;
  },

  toggleSelectedDoorsLocked(wallIds = null) {
    if (this.state.role !== 'gm') return 0;
    const rawIds = Array.isArray(wallIds) ? wallIds : this.state.selectedWallIds;
    const idSet = new Set(Array.isArray(rawIds) ? rawIds : []);
    const doors = (this.state.walls || []).filter((w) => w && idSet.has(w.id) && isWallDoor(w));
    if (doors.length === 0) return 0;
    this.pushUndoSnapshot();
    const allLocked = doors.every((d) => Boolean(d.locked));
    const nextLocked = !allLocked;
    for (const d of doors) {
      const norm = normalizeWall(d);
      d.kind = norm.kind;
      d.door = norm.door;
      d.locked = nextLocked;
      if (nextLocked) d.open = false;
    }
    this.recordEvent('PUERTA', `${doors.length} ${nextLocked ? 'bloqueadas' : 'desbloqueadas'}`);
    this.notify({ redrawFog: true });
    return nextLocked ? doors.length : -doors.length;
  },

  removeWallById(wallId) {
    if (!wallId || !Array.isArray(this.state.walls)) return null;
    const idx = this.state.walls.findIndex((w) => w && w.id === wallId);
    if (idx < 0) return null;
    this.pushUndoSnapshot();
    const [removed] = this.state.walls.splice(idx, 1);
    this.recordEvent('MURO', 'Muro eliminado');
    this.notify({ redrawFog: true });
    return removed;
  },

  removeLastWall() {
    if (!this.state.walls || this.state.walls.length === 0) return;
    this.pushUndoSnapshot();
    this.state.walls.pop();
    this.notify({ redrawFog: true });
  }
};
