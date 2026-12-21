/* ==========================================================================
   TILE SERVICE: PLACEABLE MAP TILES / PROPS / OVERHEAD ROOFS (GM-ONLY)
   ========================================================================== */

import { normalizeMapTile, normalizePropPack } from '../utils/mapTileModel.js?v=20261220a1';

export const TileServiceMethods = {
  addMapTile(spec = {}, opts = {}) {
    if (this.state.role !== 'gm') return null;
    const key = String(spec.sceneKey || opts.sceneKey || '').trim() || this.getActiveSceneKey();
    if (!Array.isArray(this.state.mapTiles)) this.state.mapTiles = [];
    if (!opts.skipUndo && typeof this.pushUndoSnapshot === 'function') {
      this.pushUndoSnapshot();
    }
    const rawUrl = String(spec.imageUrl || '').trim();
    const mediaId =
      String(spec.mediaId || '').trim() ||
      (rawUrl && typeof this.registerMediaAsset === 'function'
        ? this.registerMediaAsset(rawUrl, { label: spec.label || 'Prop', kind: 'tile' })
        : '');
    const maxZ = this.state.mapTiles.reduce((m, t) => (t && t.sceneKey === key ? Math.max(m, Number(t.zIndex) || 0) : m), 0);
    const tile = normalizeMapTile(
      {
        ...spec,
        id: spec.id || `tile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        sceneKey: key,
        mediaId,
        imageUrl: rawUrl,
        zIndex: Number.isFinite(Number(spec.zIndex)) ? Number(spec.zIndex) : maxZ + 1
      },
      key
    );
    this.state.mapTiles.push(tile);
    if (opts.select !== false) {
      this.state.selectedMapTileIds = [tile.id];
    }
    if (!opts.skipPeerSync) this.syncWorldToPeers();
    this.notify({ redrawMap: true, skipPeerSync: true });
    return tile;
  },

  updateMapTile(tileId, patch = {}, opts = {}) {
    if (this.state.role !== 'gm') return null;
    const list = Array.isArray(this.state.mapTiles) ? this.state.mapTiles : [];
    const idx = list.findIndex((t) => t && t.id === tileId);
    if (idx < 0) return null;
    if (opts.pushUndo && typeof this.pushUndoSnapshot === 'function') {
      this.pushUndoSnapshot();
    }
    const prev = list[idx];
    const nextUrl = patch.imageUrl !== undefined ? String(patch.imageUrl || '').trim() : prev.imageUrl;
    const nextMediaId =
      patch.mediaId !== undefined
        ? String(patch.mediaId || '').trim()
        : nextUrl && nextUrl !== prev.imageUrl && typeof this.registerMediaAsset === 'function'
          ? this.registerMediaAsset(nextUrl, { label: patch.label || prev.label || 'Prop', kind: 'tile' })
          : prev.mediaId;
    const next = normalizeMapTile(
      {
        ...prev,
        ...patch,
        id: prev.id,
        sceneKey: prev.sceneKey,
        imageUrl: nextUrl,
        mediaId: nextMediaId
      },
      prev.sceneKey
    );
    list[idx] = next;
    if (!opts.skipPeerSync) this.syncWorldToPeers();
    this.notify({ redrawMap: true, skipPeerSync: true });
    return next;
  },

  duplicateMapTile(tileId) {
    if (this.state.role !== 'gm') return null;
    const list = Array.isArray(this.state.mapTiles) ? this.state.mapTiles : [];
    const orig = list.find((t) => t && t.id === tileId);
    if (!orig) return null;
    return this.addMapTile({
      ...orig,
      id: '',
      locked: false,
      x: (Number(orig.x) || 0) + 32,
      y: (Number(orig.y) || 0) + 32,
      zIndex: (Number(orig.zIndex) || 0) + 1
    });
  },

  deleteMapTile(tileId, opts = {}) {
    if (this.state.role !== 'gm') return false;
    const list = Array.isArray(this.state.mapTiles) ? this.state.mapTiles : [];
    const idx = list.findIndex((t) => t && t.id === tileId);
    if (idx < 0) return false;
    if (list[idx].locked && !opts.force) return false;
    if (!opts.skipUndo && typeof this.pushUndoSnapshot === 'function') {
      this.pushUndoSnapshot();
    }
    list.splice(idx, 1);
    if (Array.isArray(this.state.selectedMapTileIds)) {
      this.state.selectedMapTileIds = this.state.selectedMapTileIds.filter((id) => id !== tileId);
    }
    if (!opts.skipPeerSync) this.syncWorldToPeers();
    this.notify({ redrawMap: true, skipPeerSync: true });
    return true;
  },

  deleteSelectedMapTiles() {
    if (this.state.role !== 'gm') return 0;
    const ids = Array.isArray(this.state.selectedMapTileIds) ? [...this.state.selectedMapTileIds] : [];
    if (!ids.length) return 0;
    const idSet = new Set(ids);
    const list = Array.isArray(this.state.mapTiles) ? this.state.mapTiles : [];
    const removableIds = new Set(
      list.filter((t) => t && idSet.has(t.id) && !t.locked).map((t) => t.id)
    );
    if (!removableIds.size) return 0;
    if (typeof this.pushUndoSnapshot === 'function') {
      this.pushUndoSnapshot();
    }
    const before = list.length;
    this.state.mapTiles = list.filter((t) => t && !removableIds.has(t.id));
    this.state.selectedMapTileIds = ids.filter((id) => !removableIds.has(id));
    const removed = before - this.state.mapTiles.length;
    if (removed > 0) {
      this.syncWorldToPeers();
      this.notify({ redrawMap: true, skipPeerSync: true });
    }
    return removed;
  },

  setSelectedMapTiles(tileIds = []) {
    const clean = Array.from(new Set((Array.isArray(tileIds) ? tileIds : []).map((id) => String(id || '').trim()).filter(Boolean)));
    this.state.selectedMapTileIds = clean;
    this.notify({ skipVaultSave: true, skipPeerSync: true });
    return clean;
  },

  ensureDefaultPropPack(name = 'Props') {
    if (this.state.role !== 'gm') return null;
    if (!Array.isArray(this.state.customPropPacks)) this.state.customPropPacks = [];
    if (this.state.customPropPacks.length > 0) return this.state.customPropPacks[0];
    return this.saveCustomPropPack({ name });
  },

  saveCustomPropPack(spec = {}) {
    if (this.state.role !== 'gm') return null;
    if (!Array.isArray(this.state.customPropPacks)) this.state.customPropPacks = [];
    const rawKey = String(spec.key || spec.id || '').trim();
    const existingIdx = rawKey
      ? this.state.customPropPacks.findIndex((p) => p && (p.key === rawKey || p.id === rawKey))
      : -1;
    const prev = existingIdx >= 0 ? this.state.customPropPacks[existingIdx] : null;
    const id = prev?.id || String(spec.id || `pack-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
    const key = prev?.key || String(spec.key || id);
    const entry = normalizePropPack({
      ...prev,
      ...spec,
      id,
      key
    });
    if (existingIdx >= 0) this.state.customPropPacks[existingIdx] = entry;
    else this.state.customPropPacks.unshift(entry);
    if (entry.folder && typeof this.ensureCompendiumFolder === 'function') {
      this.ensureCompendiumFolder('maps', entry.folder, true);
    }
    this.notify({ skipPeerSync: true, flushVault: true });
    return entry;
  },

  duplicateCustomPropPack(packKey) {
    if (this.state.role !== 'gm') return null;
    const packs = Array.isArray(this.state.customPropPacks) ? this.state.customPropPacks : [];
    const target = String(packKey || '').trim();
    const orig = packs.find((p) => p && (p.key === target || p.id === target));
    if (!orig) return null;
    const copy = this.saveCustomPropPack({
      name: `${orig.name} (Copia)`,
      desc: orig.desc || '',
      folder: orig.folder || ''
    });
    if (!copy) return null;
    if (Array.isArray(this.state.customProps)) {
      const childProps = this.state.customProps.filter((p) => p && p.packKey === orig.key);
      for (let i = 0; i < childProps.length; i++) {
        const p = childProps[i];
        const nextId = `prop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}-${i}`;
        this.state.customProps.push({
          ...p,
          id: nextId,
          key: nextId,
          packKey: copy.key
        });
      }
    }
    this.notify({ skipPeerSync: true, flushVault: true });
    return copy;
  },

  deleteCustomPropPack(packKey) {
    if (this.state.role !== 'gm') return false;
    if (!Array.isArray(this.state.customPropPacks)) return false;
    const target = String(packKey || '').trim();
    if (!target) return false;
    const before = this.state.customPropPacks.length;
    this.state.customPropPacks = this.state.customPropPacks.filter((p) => p && p.key !== target && p.id !== target);
    const removed = this.state.customPropPacks.length < before;
    if (removed) {
      if (Array.isArray(this.state.customProps)) {
        this.state.customProps = this.state.customProps.filter((p) => p && p.packKey !== target);
      }
      this.pruneUnusedMediaAssets?.();
      this.notify({ skipPeerSync: true, flushVault: true });
    }
    return removed;
  },

  saveCustomProp(spec = {}) {
    if (this.state.role !== 'gm') return null;
    if (!Array.isArray(this.state.customProps)) this.state.customProps = [];
    const rawKey = String(spec.key || spec.id || '').trim();
    const existingIdx = rawKey
      ? this.state.customProps.findIndex((p) => p && (p.key === rawKey || p.id === rawKey))
      : -1;
    const prev = existingIdx >= 0 ? this.state.customProps[existingIdx] : null;
    const id = prev?.id || String(spec.id || `prop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
    const key = prev?.key || String(spec.key || id);
    const imageUrl = String(spec.imageUrl ?? prev?.imageUrl ?? '').trim();
    if (!imageUrl) return null;
    const mediaId =
      String(spec.mediaId || '').trim() ||
      (typeof this.registerMediaAsset === 'function'
        ? this.registerMediaAsset(imageUrl, { label: spec.name || 'Prop', kind: 'tile' })
        : '');
    const layer = ['under', 'over', 'roof'].includes(spec.layer) ? spec.layer : (prev?.layer || 'under');
    const cellsW = Math.max(0.5, Math.min(20, Number(spec.cellsW ?? prev?.cellsW) || 2));
    const cellsH = Math.max(0.5, Math.min(20, Number(spec.cellsH ?? prev?.cellsH) || 2));
    let packKey = String(spec.packKey ?? prev?.packKey ?? '').trim();
    if (!packKey) {
      packKey = this.ensureDefaultPropPack()?.key || '';
    }
    const entry = {
      id,
      key,
      name: String(spec.name || prev?.name || 'Prop').trim() || 'Prop',
      imageUrl,
      mediaId,
      layer,
      cellsW,
      cellsH,
      packKey,
      isCustom: true
    };
    if (existingIdx >= 0) this.state.customProps[existingIdx] = entry;
    else this.state.customProps.unshift(entry);
    this.notify({ skipPeerSync: true });
    return entry;
  },

  deleteCustomProp(propKey) {
    if (this.state.role !== 'gm') return false;
    if (!Array.isArray(this.state.customProps)) return false;
    const target = String(propKey || '').trim();
    if (!target) return false;
    const before = this.state.customProps.length;
    this.state.customProps = this.state.customProps.filter((p) => p && p.key !== target && p.id !== target);
    const removed = this.state.customProps.length < before;
    if (removed) this.notify({ skipPeerSync: true });
    return removed;
  }
};
