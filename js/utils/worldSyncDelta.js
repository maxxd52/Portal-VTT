/* ==========================================================================
   WORLD SYNC DELTA: PURE WIRE DEDUPLICATION & HYDRATION FOR WORLD_SYNC
   Zero DOM access, zero side effects — safe for Node unit tests.
   ========================================================================== */

import { hashMediaSource } from './worldRedaction.js?v=20261224b1';

const MIN_DEDUP_URL_LEN = 256;

function isDedupCandidateUrl(url) {
  if (typeof url !== 'string' || !url) return false;
  return url.length >= MIN_DEDUP_URL_LEN || url.startsWith('data:');
}

/**
 * Creates a fresh per-seat sync hash cache.
 */
export function createSeatSyncCache() {
  return {
    mapUrlHash: '',
    exploredMaskHash: '',
    mediaHashes: new Map(),
    tokenImageHashes: new Map(),
    tileImageHashes: new Map(),
    hasSyncedFull: false
  };
}

/**
 * Compacts a redacted wire world by deduplicating token imageUrls against mediaAssets
 * and replacing unchanged large strings (map, explored mask, media urls, token images)
 * with content hashes when a prior seat cache is present.
 *
 * @param {object} wireWorld
 * @param {object|null} seatCache
 * @param {{ forceFull?: boolean }} [opts]
 */
export function compactWorldForSeatWire(wireWorld, seatCache = null, { forceFull = false } = {}) {
  if (!wireWorld || typeof wireWorld !== 'object') {
    return { world: wireWorld, savedBytes: 0, nextCache: createSeatSyncCache() };
  }

  const nextCache = createSeatSyncCache();
  nextCache.hasSyncedFull = true;
  const canDelta = !forceFull && Boolean(seatCache?.hasSyncedFull);
  let savedBytes = 0;

  const compacted = { ...wireWorld };

  // Clone mediaAssets shallowly so we never mutate caller state
  const rawMedia = wireWorld.mediaAssets && typeof wireWorld.mediaAssets === 'object' ? wireWorld.mediaAssets : {};
  const mediaHashById = new Map();
  const nextMedia = {};

  for (const [id, asset] of Object.entries(rawMedia)) {
    if (!asset || typeof asset !== 'object') continue;
    const url = typeof asset.url === 'string' ? asset.url : '';
    const urlHash = url ? hashMediaSource(url) : '';
    if (urlHash) {
      mediaHashById.set(id, urlHash);
      nextCache.mediaHashes.set(id, urlHash);
    }

    if (canDelta && urlHash && seatCache.mediaHashes?.get(id) === urlHash) {
      const { url: _omitted, ...rest } = asset;
      nextMedia[id] = { ...rest, _keepUrlHash: urlHash };
      savedBytes += url.length;
    } else {
      nextMedia[id] = { ...asset };
    }
  }
  compacted.mediaAssets = nextMedia;

  // Step A: Deduplicate token.imageUrl against mediaAssets[tok.mediaId] (applies even on full sync)
  // Step B (for remaining token.imageUrl): Delta-deduplicate against seatCache.tokenImageHashes
  if (Array.isArray(wireWorld.tokens)) {
    compacted.tokens = wireWorld.tokens.map((tok) => {
      if (!tok || typeof tok !== 'object') return tok;
      const cloned = { ...tok };
      const imgUrl = typeof cloned.imageUrl === 'string' ? cloned.imageUrl : '';
      if (!imgUrl) return cloned;

      const mediaId = typeof cloned.mediaId === 'string' ? cloned.mediaId : '';
      if (mediaId && isDedupCandidateUrl(imgUrl) && mediaHashById.has(mediaId)) {
        const tokHash = hashMediaSource(imgUrl);
        if (tokHash && tokHash === mediaHashById.get(mediaId)) {
          delete cloned.imageUrl;
          cloned._imageFromMediaId = mediaId;
          savedBytes += imgUrl.length;
          return cloned;
        }
      }

      if (isDedupCandidateUrl(imgUrl)) {
        const tokHash = hashMediaSource(imgUrl);
        if (tokHash) {
          nextCache.tokenImageHashes.set(cloned.id, tokHash);
          if (canDelta && seatCache.tokenImageHashes?.get(cloned.id) === tokHash) {
            delete cloned.imageUrl;
            cloned._keepImageHash = tokHash;
            savedBytes += imgUrl.length;
          }
        }
      }

      return cloned;
    });
  }

  // Deduplicate mapTiles.imageUrl against mediaAssets[tile.mediaId] and seatCache.tileImageHashes
  if (Array.isArray(wireWorld.mapTiles)) {
    compacted.mapTiles = wireWorld.mapTiles.map((tile) => {
      if (!tile || typeof tile !== 'object') return tile;
      const cloned = { ...tile };
      const imgUrl = typeof cloned.imageUrl === 'string' ? cloned.imageUrl : '';
      if (!imgUrl) return cloned;

      const mediaId = typeof cloned.mediaId === 'string' ? cloned.mediaId : '';
      if (mediaId && isDedupCandidateUrl(imgUrl) && mediaHashById.has(mediaId)) {
        const tileHash = hashMediaSource(imgUrl);
        if (tileHash && tileHash === mediaHashById.get(mediaId)) {
          delete cloned.imageUrl;
          cloned._imageFromMediaId = mediaId;
          savedBytes += imgUrl.length;
          return cloned;
        }
      }

      if (isDedupCandidateUrl(imgUrl)) {
        const tileHash = hashMediaSource(imgUrl);
        if (tileHash) {
          nextCache.tileImageHashes.set(cloned.id, tileHash);
          if (canDelta && seatCache.tileImageHashes?.get(cloned.id) === tileHash) {
            delete cloned.imageUrl;
            cloned._keepImageHash = tileHash;
            savedBytes += imgUrl.length;
          }
        }
      }

      return cloned;
    });
  }

  // customMapUrl
  const mapUrl = typeof wireWorld.customMapUrl === 'string' ? wireWorld.customMapUrl : '';
  if (mapUrl) {
    const mapHash = hashMediaSource(mapUrl);
    nextCache.mapUrlHash = mapHash;
    if (canDelta && mapHash && seatCache.mapUrlHash === mapHash) {
      delete compacted.customMapUrl;
      compacted._keepMapUrlHash = mapHash;
      savedBytes += mapUrl.length;
    }
  }

  // exploredMask
  const mask = typeof wireWorld.exploredMask === 'string' ? wireWorld.exploredMask : '';
  if (mask) {
    const maskHash = hashMediaSource(mask);
    nextCache.exploredMaskHash = maskHash;
    if (canDelta && maskHash && seatCache.exploredMaskHash === maskHash) {
      delete compacted.exploredMask;
      compacted._keepExploredMaskHash = maskHash;
      savedBytes += mask.length;
    }
  }

  return { world: compacted, savedBytes, nextCache };
}

/**
 * Hydrates a compacted wire world using local currentState.
 * Never carries over mediaAssets keys omitted by the host (preserves GM revocation).
 * Flags cacheMiss=true if any referenced hash cannot be resolved locally.
 *
 * @param {object} incomingWorld
 * @param {object|null} currentState
 */
export function hydrateWorldFromWire(incomingWorld, currentState) {
  if (!incomingWorld || typeof incomingWorld !== 'object') {
    return { world: incomingWorld, cacheMiss: false };
  }

  let cacheMiss = false;
  const out = { ...incomingWorld };

  // Hydrate customMapUrl
  if (out._keepMapUrlHash) {
    const curUrl = typeof currentState?.customMapUrl === 'string' ? currentState.customMapUrl : '';
    if (curUrl && hashMediaSource(curUrl) === out._keepMapUrlHash) {
      out.customMapUrl = curUrl;
      delete out._keepMapUrlHash;
    } else {
      cacheMiss = true;
    }
  }

  // Hydrate exploredMask
  if (out._keepExploredMaskHash) {
    const curMask = typeof currentState?.exploredMask === 'string' ? currentState.exploredMask : '';
    if (curMask && hashMediaSource(curMask) === out._keepExploredMaskHash) {
      out.exploredMask = curMask;
      delete out._keepExploredMaskHash;
    } else {
      cacheMiss = true;
    }
  }

  // Hydrate mediaAssets (strictly iterating incoming keys only -> zero-leak revocation)
  const prevAssets =
    currentState?.mediaAssets && typeof currentState.mediaAssets === 'object' ? currentState.mediaAssets : {};
  const hydratedMedia = {};
  if (out.mediaAssets && typeof out.mediaAssets === 'object') {
    for (const [id, asset] of Object.entries(out.mediaAssets)) {
      if (!asset || typeof asset !== 'object') continue;
      if (asset._keepUrlHash) {
        const prevUrl = typeof prevAssets[id]?.url === 'string' ? prevAssets[id].url : '';
        if (prevUrl && hashMediaSource(prevUrl) === asset._keepUrlHash) {
          const { _keepUrlHash: _k, ...rest } = asset;
          hydratedMedia[id] = { ...rest, url: prevUrl };
        } else {
          cacheMiss = true;
          hydratedMedia[id] = { ...asset };
        }
      } else {
        hydratedMedia[id] = { ...asset };
      }
    }
  }
  out.mediaAssets = hydratedMedia;

  // Hydrate tokens
  if (Array.isArray(out.tokens)) {
    const prevById = new Map(
      (Array.isArray(currentState?.tokens) ? currentState.tokens : [])
        .filter((t) => t && t.id)
        .map((t) => [t.id, t])
    );
    out.tokens = out.tokens.map((tok) => {
      if (!tok || typeof tok !== 'object') return tok;
      const cloned = { ...tok };
      if (cloned._imageFromMediaId) {
        const mediaUrl = hydratedMedia[cloned._imageFromMediaId]?.url;
        if (typeof mediaUrl === 'string' && mediaUrl) {
          cloned.imageUrl = mediaUrl;
          delete cloned._imageFromMediaId;
        } else {
          cacheMiss = true;
        }
      } else if (cloned._keepImageHash) {
        const prevUrl = typeof prevById.get(cloned.id)?.imageUrl === 'string' ? prevById.get(cloned.id).imageUrl : '';
        if (prevUrl && hashMediaSource(prevUrl) === cloned._keepImageHash) {
          cloned.imageUrl = prevUrl;
          delete cloned._keepImageHash;
        } else {
          cacheMiss = true;
        }
      }
      return cloned;
    });
  }

  // Hydrate mapTiles
  if (Array.isArray(out.mapTiles)) {
    const prevTileById = new Map(
      (Array.isArray(currentState?.mapTiles) ? currentState.mapTiles : [])
        .filter((t) => t && t.id)
        .map((t) => [t.id, t])
    );
    out.mapTiles = out.mapTiles.map((tile) => {
      if (!tile || typeof tile !== 'object') return tile;
      const cloned = { ...tile };
      if (cloned._imageFromMediaId) {
        const mediaUrl = hydratedMedia[cloned._imageFromMediaId]?.url;
        if (typeof mediaUrl === 'string' && mediaUrl) {
          cloned.imageUrl = mediaUrl;
          delete cloned._imageFromMediaId;
        } else {
          cacheMiss = true;
        }
      } else if (cloned._keepImageHash) {
        const prevUrl = typeof prevTileById.get(cloned.id)?.imageUrl === 'string' ? prevTileById.get(cloned.id).imageUrl : '';
        if (prevUrl && hashMediaSource(prevUrl) === cloned._keepImageHash) {
          cloned.imageUrl = prevUrl;
          delete cloned._keepImageHash;
        } else {
          cacheMiss = true;
        }
      }
      return cloned;
    });
  }

  return { world: out, cacheMiss };
}
