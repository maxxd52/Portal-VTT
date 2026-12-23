/* ==========================================================================
   EMPAQUETADOR BINARIO .PORTAL (ZIP + WEBP)
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261223a3';
import { WebPConverter } from '../utils/webpConverter.js?v=20261223a3';

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export const CartridgePacker = {
  async buildPortalBlob(state) {
    const world = Selector.extractSerializableWorld(state, { includePrivateGm: true });
    const canZip = typeof window !== 'undefined' && Boolean(window.fflate?.zipSync);
    if (!canZip) {
      return new Blob([JSON.stringify({ format: 'portal-module-v1', world }, null, 2)], {
        type: 'application/json'
      });
    }

    const zipTree = {};
    const strEnc = (txt) => new TextEncoder().encode(txt);

    const packedBySrc = new Map();
    const packImageAsset = async (src, relPath, maxDim = 384, quality = 0.86) => {
      if (!src || (!src.startsWith('data:') && !src.startsWith('blob:'))) return src;
      if (packedBySrc.has(src)) return packedBySrc.get(src);
      try {
        const directBytes = WebPConverter.dataUrlToWebPBytes(src);
        const bytes = directBytes || (await WebPConverter.sourceToWebPBytes(src, maxDim, quality));
        zipTree[relPath] = bytes;
        const uri = `portal://${relPath}`;
        packedBySrc.set(src, uri);
        return uri;
      } catch (_) {
        return src;
      }
    };

    if (world.customMapUrl) {
      world.customMapUrl = await packImageAsset(world.customMapUrl, 'assets/maps/map.webp', WebPConverter.MAP_MAX_DIM, WebPConverter.MAP_QUALITY);
    }

    if (world.mediaAssets && typeof world.mediaAssets === 'object') {
      for (const [id, asset] of Object.entries(world.mediaAssets)) {
        if (asset?.url) {
          const maxDim = asset.kind === 'map' ? WebPConverter.MAP_MAX_DIM : asset.kind === 'handout' || asset.kind === 'journal' ? 1600 : 384;
          const q = asset.kind === 'map' ? WebPConverter.MAP_QUALITY : 0.86;
          asset.url = await packImageAsset(asset.url, `assets/media/${id}.webp`, maxDim, q);
        }
      }
    }

    for (const tok of world.tokens) {
      if (tok.imageUrl) {
        tok.imageUrl = await packImageAsset(tok.imageUrl, `assets/tokens/${tok.id}.webp`);
      }
    }

    if (Array.isArray(world.customActors)) {
      for (let i = 0; i < world.customActors.length; i++) {
        const actor = world.customActors[i];
        if (actor?.imageUrl) {
          actor.imageUrl = await packImageAsset(actor.imageUrl, `assets/actors/${i}.webp`);
        }
      }
    }

    if (Array.isArray(world.customMaps)) {
      for (let i = 0; i < world.customMaps.length; i++) {
        const map = world.customMaps[i];
        if (map?.imageUrl) {
          map.imageUrl = await packImageAsset(map.imageUrl, `assets/maps/custom_${i}.webp`, WebPConverter.MAP_MAX_DIM, WebPConverter.MAP_QUALITY);
        }
      }
    }

    if (Array.isArray(world.customProps)) {
      for (let i = 0; i < world.customProps.length; i++) {
        const prop = world.customProps[i];
        if (prop?.imageUrl) {
          prop.imageUrl = await packImageAsset(prop.imageUrl, `assets/props/custom_${i}.webp`, 1024, 0.88);
        }
      }
    }

    if (Array.isArray(world.mapTiles)) {
      for (let i = 0; i < world.mapTiles.length; i++) {
        const tile = world.mapTiles[i];
        if (tile?.imageUrl) {
          tile.imageUrl = await packImageAsset(tile.imageUrl, `assets/tiles/${tile.id || i}.webp`, 1024, 0.88);
        }
      }
    }

    if (world.sceneLayers && typeof world.sceneLayers === 'object') {
      let sceneIdx = 0;
      for (const layer of Object.values(world.sceneLayers)) {
        if (!Array.isArray(layer?.tokens)) continue;
        for (let ti = 0; ti < layer.tokens.length; ti++) {
          const tok = layer.tokens[ti];
          if (tok?.imageUrl) {
            tok.imageUrl = await packImageAsset(tok.imageUrl, `assets/scenes/${sceneIdx}_${ti}.webp`);
          }
        }
        sceneIdx += 1;
      }
    }

    if (world.journal && typeof world.journal === 'object') {
      if (Array.isArray(world.journal.gmNotes)) {
        for (let i = 0; i < world.journal.gmNotes.length; i++) {
          const n = world.journal.gmNotes[i];
          if (n?.imageUrl) {
            n.imageUrl = await packImageAsset(n.imageUrl, `assets/journal/gm_${i}.webp`, 1200);
          }
        }
      }
      if (world.journal.playerJournals && typeof world.journal.playerJournals === 'object') {
        for (const [seat, pj] of Object.entries(world.journal.playerJournals)) {
          if (!Array.isArray(pj?.notes)) continue;
          for (let i = 0; i < pj.notes.length; i++) {
            const n = pj.notes[i];
            if (n?.imageUrl) {
              n.imageUrl = await packImageAsset(n.imageUrl, `assets/journal/${seat}_${i}.webp`, 1200);
            }
          }
        }
      }
    }

    if (Array.isArray(world.gmScreen?.pins)) {
      for (let i = 0; i < world.gmScreen.pins.length; i++) {
        const pin = world.gmScreen.pins[i];
        if (pin?.url) {
          pin.url = await packImageAsset(pin.url, `assets/gmscreen/pin_${i}.webp`, 1200, 0.86);
        }
      }
    }

    const manifest = {
      format: 'portal-cartridge-v2',
      title: state.room.moduleTitle || 'Modulo_VTT',
      createdAt: new Date().toISOString(),
      tokenCount: world.tokens.length
    };

    zipTree['manifest.json'] = strEnc(JSON.stringify(manifest, null, 2));
    zipTree['world.json'] = strEnc(JSON.stringify(world, null, 2));

    const zipped = window.fflate.zipSync(zipTree, { level: 6 });
    return new Blob([zipped], { type: 'application/octet-stream' });
  },

  async parseCartridgeBuffer(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && typeof window !== 'undefined' && typeof window.fflate !== 'undefined') {
      const unzipped = window.fflate.unzipSync(bytes);
      if (!unzipped['world.json']) {
        throw new Error('Cartucho .portal inválido: falta world.json.');
      }
      const worldText = new TextDecoder().decode(unzipped['world.json']);
      const world = JSON.parse(worldText);

      const resolvedByUri = new Map();
      const resolveInternalAsset = (uri) => {
        if (!uri || !uri.startsWith('portal://')) return uri;
        if (resolvedByUri.has(uri)) return resolvedByUri.get(uri);
        const internalPath = uri.replace('portal://', '');
        const assetBytes = unzipped[internalPath];
        if (!assetBytes) return '';
        const dataUrl = `data:image/webp;base64,${bytesToBase64(assetBytes)}`;
        resolvedByUri.set(uri, dataUrl);
        return dataUrl;
      };

      if (world.mediaAssets && typeof world.mediaAssets === 'object') {
        for (const asset of Object.values(world.mediaAssets)) {
          if (asset?.url) asset.url = resolveInternalAsset(asset.url);
        }
      }
      if (world.customMapUrl) {
        world.customMapUrl = resolveInternalAsset(world.customMapUrl);
      }
      if (Array.isArray(world.tokens)) {
        world.tokens.forEach((t) => {
          if (t.imageUrl) t.imageUrl = resolveInternalAsset(t.imageUrl);
        });
      }
      if (Array.isArray(world.customActors)) {
        world.customActors.forEach((a) => {
          if (a.imageUrl) a.imageUrl = resolveInternalAsset(a.imageUrl);
        });
      }
      if (Array.isArray(world.customMaps)) {
        world.customMaps.forEach((m) => {
          if (m?.imageUrl) m.imageUrl = resolveInternalAsset(m.imageUrl);
        });
      }
      if (Array.isArray(world.customProps)) {
        world.customProps.forEach((p) => {
          if (p?.imageUrl) p.imageUrl = resolveInternalAsset(p.imageUrl);
        });
      }
      if (Array.isArray(world.mapTiles)) {
        world.mapTiles.forEach((t) => {
          if (t?.imageUrl) t.imageUrl = resolveInternalAsset(t.imageUrl);
        });
      }
      if (world.sceneLayers && typeof world.sceneLayers === 'object') {
        for (const layer of Object.values(world.sceneLayers)) {
          if (!Array.isArray(layer?.tokens)) continue;
          layer.tokens.forEach((t) => {
            if (t?.imageUrl) t.imageUrl = resolveInternalAsset(t.imageUrl);
          });
        }
      }
      if (world.journal && typeof world.journal === 'object') {
        if (Array.isArray(world.journal.gmNotes)) {
          world.journal.gmNotes.forEach((n) => {
            if (n?.imageUrl) n.imageUrl = resolveInternalAsset(n.imageUrl);
          });
        }
        if (world.journal.playerJournals && typeof world.journal.playerJournals === 'object') {
          for (const pj of Object.values(world.journal.playerJournals)) {
            if (!Array.isArray(pj?.notes)) continue;
            pj.notes.forEach((n) => {
              if (n?.imageUrl) n.imageUrl = resolveInternalAsset(n.imageUrl);
            });
          }
        }
      }
      if (Array.isArray(world.gmScreen?.pins)) {
        world.gmScreen.pins.forEach((pin) => {
          if (pin?.url) pin.url = resolveInternalAsset(pin.url);
        });
      }
      return { world };
    }

    const text = new TextDecoder().decode(bytes);
    return JSON.parse(text);
  }
};
