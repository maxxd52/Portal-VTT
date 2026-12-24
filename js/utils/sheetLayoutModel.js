/* ==========================================================================
   SHEET LAYOUT MODEL: PURE BAND & COLUMN LAYOUT ENGINE (MODEL 1)
   ========================================================================== */

export const BAND_LAYOUT_SPANS = {
  '100': [12],
  '50-50': [6, 6],
  '33-67': [4, 8],
  '67-33': [8, 4],
  '33-33-33': [4, 4, 4],
  '25-25-25-25': [3, 3, 3, 3]
};

export const ROW_LAYOUT_SPANS = BAND_LAYOUT_SPANS;

/**
 * Normalizes a band layout key to a supported column proportion preset.
 * @param {string} raw
 * @returns {string}
 */
export function normalizeBandLayout(raw) {
  return Object.prototype.hasOwnProperty.call(BAND_LAYOUT_SPANS, raw) ? raw : '50-50';
}

function stripBandMeta(blk) {
  const next = { ...blk };
  delete next.bandId;
  delete next.bandLayout;
  delete next.bandCol;
  return next;
}

function clampCol(col, colCount) {
  const n = Math.trunc(Number(col) || 0);
  return Math.max(0, Math.min(colCount - 1, n));
}

/**
 * Groups an ordered list of blocks in a single zone into alternating
 * 12-column flow bands and independent multi-column bands.
 * @param {Array<object>} zoneBlocks
 * @returns {Array<object>}
 */
export function buildSheetLayoutBands(zoneBlocks) {
  const list = Array.isArray(zoneBlocks) ? zoneBlocks : [];
  const bands = [];
  const seenBands = new Map();
  let currentFlow = null;

  const flushFlow = () => {
    if (currentFlow && currentFlow.blocks.length > 0) {
      bands.push(currentFlow);
    }
    currentFlow = null;
  };

  for (const blk of list) {
    if (!blk || typeof blk !== 'object') continue;
    const bandId = typeof blk.bandId === 'string' ? blk.bandId.trim() : '';
    if (!bandId) {
      if (!currentFlow) currentFlow = { type: 'flow', blocks: [] };
      currentFlow.blocks.push(blk);
      continue;
    }

    let band = seenBands.get(bandId);
    if (!band) {
      flushFlow();
      const layout = normalizeBandLayout(blk.bandLayout);
      const colSpans = BAND_LAYOUT_SPANS[layout];
      band = {
        type: 'columns',
        bandId,
        layout,
        colSpans,
        columns: colSpans.map(() => [])
      };
      seenBands.set(bandId, band);
      bands.push(band);
    }
    const colIdx = clampCol(blk.bandCol, band.colSpans.length);
    band.columns[colIdx].push(blk);
  }

  flushFlow();
  return bands;
}

/**
 * Strips band metadata from any bandId that has <= 1 block remaining in a tab.
 * @param {Array<object>} blocks
 * @returns {Array<object>}
 */
export function cleanupOrphanBands(blocks) {
  const list = Array.isArray(blocks) ? blocks : [];
  const bandInfo = new Map();
  for (const blk of list) {
    if (!blk || typeof blk !== 'object') continue;
    const bandId = typeof blk.bandId === 'string' ? blk.bandId.trim() : '';
    if (!bandId) continue;
    const key = `${blk.tabId || 'attrs'}::${bandId}`;
    let info = bandInfo.get(key);
    if (!info) {
      const layout = normalizeBandLayout(blk.bandLayout);
      info = { layout, cols: new Set() };
      bandInfo.set(key, info);
    }
    const colCount = BAND_LAYOUT_SPANS[info.layout].length;
    info.cols.add(clampCol(blk.bandCol, colCount));
  }

  const colMaps = new Map();
  for (const [key, info] of bandInfo.entries()) {
    const sorted = Array.from(info.cols).sort((a, b) => a - b);
    if (sorted.length <= 1) {
      colMaps.set(key, { strip: true });
    } else if (info.layout === '33-33-33' && sorted.length === 2) {
      colMaps.set(key, {
        strip: false,
        nextLayout: '50-50',
        remap: new Map([[sorted[0], 0], [sorted[1], 1]])
      });
    }
  }

  return list.map((blk) => {
    if (!blk || typeof blk !== 'object') return blk;
    const bandId = typeof blk.bandId === 'string' ? blk.bandId.trim() : '';
    if (!bandId) return blk;
    const key = `${blk.tabId || 'attrs'}::${bandId}`;
    const action = colMaps.get(key);
    if (!action) return blk;
    if (action.strip) return stripBandMeta(blk);
    const oldCol = clampCol(blk.bandCol, 3);
    return {
      ...blk,
      bandLayout: action.nextLayout,
      bandCol: action.remap.has(oldCol) ? action.remap.get(oldCol) : 0
    };
  });
}

/**
 * Applies a visual drag-and-drop reorder or column-split operation.
 * @param {Array<object>} allBlocks
 * @param {{ sourceId: string, targetId: string, position: 'left'|'right'|'before'|'after', bandIdGenerator?: () => string }} opts
 * @returns {Array<object>}
 */
export function applyVisualBlockDrop(allBlocks, { sourceId, targetId, position, bandIdGenerator } = {}) {
  const list = Array.isArray(allBlocks) ? allBlocks.map((b) => ({ ...b })) : [];
  if (!sourceId || !targetId || sourceId === targetId) return list;

  const srcIdx = list.findIndex((b) => b.id === sourceId);
  const tgtIdx = list.findIndex((b) => b.id === targetId);
  if (srcIdx < 0 || tgtIdx < 0) return list;

  const [source] = list.splice(srcIdx, 1);
  const nextTgtIdx = list.findIndex((b) => b.id === targetId);
  if (nextTgtIdx < 0) return list;
  const target = list[nextTgtIdx];

  source.tabId = target.tabId || 'attrs';

  if (position === 'before' || position === 'after') {
    const tgtBandId = typeof target.bandId === 'string' ? target.bandId.trim() : '';
    if (tgtBandId) {
      const layout = normalizeBandLayout(target.bandLayout);
      source.bandId = tgtBandId;
      source.bandLayout = layout;
      source.bandCol = clampCol(target.bandCol, BAND_LAYOUT_SPANS[layout].length);
    } else {
      Object.assign(source, stripBandMeta(source));
      delete source.bandId;
      delete source.bandLayout;
      delete source.bandCol;
    }
    const insertIdx = position === 'before' ? nextTgtIdx : nextTgtIdx + 1;
    list.splice(insertIdx, 0, source);
    return cleanupOrphanBands(list);
  }

  if (position === 'left' || position === 'right') {
    const tgtBandId = typeof target.bandId === 'string' ? target.bandId.trim() : '';
    if (!tgtBandId) {
      const newBandId = typeof bandIdGenerator === 'function'
        ? bandIdGenerator()
        : `band_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      target.bandId = newBandId;
      target.bandLayout = '50-50';
      source.bandId = newBandId;
      source.bandLayout = '50-50';
      if (position === 'left') {
        source.bandCol = 0;
        target.bandCol = 1;
        list.splice(nextTgtIdx, 0, source);
      } else {
        target.bandCol = 0;
        source.bandCol = 1;
        list.splice(nextTgtIdx + 1, 0, source);
      }
      return cleanupOrphanBands(list);
    }

    const curLayout = normalizeBandLayout(target.bandLayout);
    const curCols = BAND_LAYOUT_SPANS[curLayout].length;
    const targetCol = clampCol(target.bandCol, curCols);
    const remainingCols = new Set(
      list.filter((b) => b.bandId === tgtBandId).map((b) => clampCol(b.bandCol, curCols))
    );

    if (curCols === 2 && remainingCols.size <= 1) {
      for (const b of list) {
        if (b.bandId === tgtBandId) {
          b.bandLayout = curLayout;
          b.bandCol = position === 'left' ? 1 : 0;
        }
      }
      source.bandId = tgtBandId;
      source.bandLayout = curLayout;
      source.bandCol = position === 'left' ? 0 : 1;
    } else if (curCols === 2) {
      const nextLayout = '33-33-33';
      const newCol = position === 'left' ? targetCol : targetCol + 1;
      for (const b of list) {
        if (b.bandId === tgtBandId) {
          b.bandLayout = nextLayout;
          const bCol = clampCol(b.bandCol, 2);
          if (position === 'left' && bCol >= targetCol) {
            b.bandCol = Math.min(2, bCol + 1);
          } else if (position === 'right' && bCol > targetCol) {
            b.bandCol = Math.min(2, bCol + 1);
          } else {
            b.bandCol = bCol;
          }
        }
      }
      source.bandId = tgtBandId;
      source.bandLayout = nextLayout;
      source.bandCol = clampCol(newCol, 3);
    } else {
      source.bandId = tgtBandId;
      source.bandLayout = curLayout;
      source.bandCol = position === 'left' ? Math.max(0, targetCol - 1) : Math.min(2, targetCol + 1);
    }
    const insertIdx = position === 'left' ? nextTgtIdx : nextTgtIdx + 1;
    list.splice(insertIdx, 0, source);
    return cleanupOrphanBands(list);
  }

  return list;
}

/**
 * Updates the column proportion layout for all blocks in a band and clamps columns.
 * @param {Array<object>} allBlocks
 * @param {string} bandId
 * @param {string} nextLayout
 * @returns {Array<object>}
 */
export function setBandLayout(allBlocks, bandId, nextLayout) {
  const list = Array.isArray(allBlocks) ? allBlocks.map((b) => ({ ...b })) : [];
  if (!bandId) return list;
  const layout = normalizeBandLayout(nextLayout);
  const colCount = BAND_LAYOUT_SPANS[layout].length;
  return list.map((b) => {
    if (b.bandId !== bandId) return b;
    return {
      ...b,
      bandLayout: layout,
      bandCol: clampCol(b.bandCol, colCount)
    };
  });
}

/**
 * Dissolves a multi-column band into normal flow blocks, ordered column-by-column.
 * @param {Array<object>} allBlocks
 * @param {string} bandId
 * @returns {Array<object>}
 */
export function ungroupBand(allBlocks, bandId) {
  const list = Array.isArray(allBlocks) ? allBlocks.map((b) => ({ ...b })) : [];
  if (!bandId) return list;
  const firstIdx = list.findIndex((b) => b.bandId === bandId);
  if (firstIdx < 0) return list;

  const bandBlocks = list
    .filter((b) => b.bandId === bandId)
    .sort((a, b) => (Number(a.bandCol) || 0) - (Number(b.bandCol) || 0))
    .map(stripBandMeta);

  const out = [];
  let inserted = false;
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].bandId === bandId) {
      if (!inserted) {
        out.push(...bandBlocks);
        inserted = true;
      }
      continue;
    }
    out.push(list[i]);
  }
  return out;
}

/**
 * Detaches a single block from its column band, placing it right after the band in flow.
 * @param {Array<object>} allBlocks
 * @param {string} blockId
 * @returns {Array<object>}
 */
export function detachBlockFromBand(allBlocks, blockId) {
  const list = Array.isArray(allBlocks) ? allBlocks.map((b) => ({ ...b })) : [];
  const idx = list.findIndex((b) => b.id === blockId);
  if (idx < 0) return list;
  const bandId = typeof list[idx].bandId === 'string' ? list[idx].bandId.trim() : '';
  if (!bandId) return list;

  const [detachedRaw] = list.splice(idx, 1);
  const detached = stripBandMeta(detachedRaw);

  let lastBandIdx = -1;
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].bandId === bandId) lastBandIdx = i;
  }
  if (lastBandIdx >= 0) {
    list.splice(lastBandIdx + 1, 0, detached);
  } else {
    list.splice(idx, 0, detached);
  }
  return cleanupOrphanBands(list);
}

function inferRowLayoutFromSpans(spans) {
  const key = spans.join('-');
  if (key === '12') return '100';
  if (key === '6-6') return '50-50';
  if (key === '4-8') return '33-67';
  if (key === '8-4') return '67-33';
  if (key === '4-4-4') return '33-33-33';
  if (key === '3-3-3-3') return '25-25-25-25';
  if (spans.length === 4) return '25-25-25-25';
  if (spans.length === 3) return '33-33-33';
  if (spans.length === 2) {
    if (spans[0] < spans[1]) return '33-67';
    if (spans[0] > spans[1]) return '67-33';
    return '50-50';
  }
  return '100';
}

function normalizeRowMeta(row) {
  const title = String(row?.title || '').trim();
  const out = {};
  if (title) out.title = title;
  if (row?.collapsible) out.collapsible = true;
  return out;
}

function makeRowObj(id, tabId, layout, meta = {}) {
  const normLayout = normalizeBandLayout(layout);
  const colSpans = BAND_LAYOUT_SPANS[normLayout];
  return {
    id,
    tabId,
    layout: normLayout,
    title: String(meta?.title || '').trim(),
    collapsible: Boolean(meta?.collapsible),
    colSpans,
    columns: colSpans.map(() => [])
  };
}

/**
 * Builds explicit rows with visible columns for a zone.
 * If explicitZoneRows is empty, packs legacy blocks deterministically into matching rows.
 * @param {Array<object>} zoneBlocks
 * @param {Array<object>} explicitZoneRows
 * @param {(blk: object) => number} resolveBlockSpanFn
 * @returns {Array<object>}
 */
export function buildZoneRows(zoneBlocks, explicitZoneRows = [], resolveBlockSpanFn = () => 4) {
  const list = Array.isArray(zoneBlocks) ? zoneBlocks.filter((b) => b && typeof b === 'object') : [];
  const explicit = Array.isArray(explicitZoneRows)
    ? explicitZoneRows.filter((r) => r && typeof r === 'object' && r.id)
    : [];

  if (explicit.length > 0) {
    const rows = explicit.map((r) => makeRowObj(String(r.id), String(r.tabId || 'attrs'), r.layout, normalizeRowMeta(r)));
    const byId = new Map(rows.map((r) => [r.id, r]));
    const orphans = [];

    for (const blk of list) {
      const bid = typeof blk.bandId === 'string' ? blk.bandId.trim() : '';
      const row = bid ? byId.get(bid) : null;
      if (row) {
        const colIdx = clampCol(blk.bandCol, row.colSpans.length);
        row.columns[colIdx].push(blk);
      } else {
        orphans.push(blk);
      }
    }
    if (orphans.length > 0) {
      const targetRow = rows[rows.length - 1];
      orphans.forEach((b) => targetRow.columns[0].push(b));
    }
    return rows;
  }

  const rows = [];
  const bandSeen = new Map();
  let flowChunk = [];
  let autoIdx = 1;

  const flushFlowChunk = () => {
    if (flowChunk.length === 0) return;
    let curBlocks = [];
    let curSpans = [];
    let sum = 0;

    const commit = () => {
      if (curBlocks.length === 0) return;
      const layout = inferRowLayoutFromSpans(curSpans);
      const row = makeRowObj(`row_auto_${autoIdx++}`, String(curBlocks[0].tabId || 'attrs'), layout);
      curBlocks.forEach((b, i) => {
        const col = Math.min(i, row.colSpans.length - 1);
        row.columns[col].push(b);
      });
      rows.push(row);
      curBlocks = [];
      curSpans = [];
      sum = 0;
    };

    for (const b of flowChunk) {
      const sp = Math.max(1, Math.min(12, Number(resolveBlockSpanFn(b)) || 4));
      if (curBlocks.length > 0 && (sum + sp > 12 || curBlocks.length >= 4)) {
        commit();
      }
      curBlocks.push(b);
      curSpans.push(sp);
      sum += sp;
    }
    commit();
    flowChunk = [];
  };

  for (const blk of list) {
    const bid = typeof blk.bandId === 'string' ? blk.bandId.trim() : '';
    if (!bid) {
      flowChunk.push(blk);
      continue;
    }
    let row = bandSeen.get(bid);
    if (!row) {
      flushFlowChunk();
      row = makeRowObj(bid, String(blk.tabId || 'attrs'), blk.bandLayout);
      bandSeen.set(bid, row);
      rows.push(row);
    }
    const colIdx = clampCol(blk.bandCol, row.colSpans.length);
    row.columns[colIdx].push(blk);
  }
  flushFlowChunk();
  return rows;
}

/**
 * Ensures explicit rows exist for `tabId` and binds each block in `tabId` to its row/col.
 */
export function materializeZoneRows(allBlocks, allRows, tabId, resolveBlockSpanFn = () => 4, rowIdGen = null) {
  const blocks = Array.isArray(allBlocks) ? allBlocks.map((b) => ({ ...b })) : [];
  const rows = Array.isArray(allRows) ? allRows.map((r) => ({ ...r })) : [];
  const zoneId = String(tabId || 'attrs');
  const existingZoneRows = rows.filter((r) => (r.tabId || 'attrs') === zoneId);

  if (existingZoneRows.length > 0) {
    const validIds = new Set(existingZoneRows.map((r) => r.id));
    const fallback = existingZoneRows[existingZoneRows.length - 1];
    const rowById = new Map(existingZoneRows.map((r) => [r.id, r]));
    blocks.forEach((b) => {
      if ((b.tabId || 'attrs') !== zoneId) return;
      const row = b.bandId && validIds.has(b.bandId) ? rowById.get(b.bandId) : fallback;
      const layout = normalizeBandLayout(row.layout);
      b.bandId = row.id;
      b.bandLayout = layout;
      b.bandCol = clampCol(b.bandCol, BAND_LAYOUT_SPANS[layout].length);
    });
    return { sheetBlocks: blocks, sheetRows: rows };
  }

  const zoneBlocks = blocks.filter((b) => (b.tabId || 'attrs') === zoneId);
  const built = buildZoneRows(zoneBlocks, [], resolveBlockSpanFn);
  if (built.length === 0) {
    const newId = typeof rowIdGen === 'function'
      ? rowIdGen()
      : `row_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    rows.push({ id: newId, tabId: zoneId, layout: '50-50' });
    return { sheetBlocks: blocks, sheetRows: rows };
  }

  const usedIds = new Set(rows.map((r) => r.id));
  const idRemap = new Map();
  built.forEach((r, idx) => {
    let rid = r.id.startsWith('row_auto_')
      ? (typeof rowIdGen === 'function' ? rowIdGen(idx) : `row_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`)
      : r.id;
    while (usedIds.has(rid)) rid = `${rid}_x`;
    usedIds.add(rid);
    idRemap.set(r.id, rid);
    rows.push({ id: rid, tabId: zoneId, layout: r.layout });
    r.columns.forEach((colBlocks, colIdx) => {
      colBlocks.forEach((blk) => {
        const target = blocks.find((x) => x.id === blk.id);
        if (target) {
          target.bandId = rid;
          target.bandLayout = r.layout;
          target.bandCol = colIdx;
        }
      });
    });
  });
  return { sheetBlocks: blocks, sheetRows: rows };
}

export function addZoneRow(allBlocks, allRows, tabId, layout = '50-50', resolveBlockSpanFn = () => 4, rowIdGen = null) {
  const zoneId = String(tabId || 'attrs');
  const mat = materializeZoneRows(allBlocks, allRows, zoneId, resolveBlockSpanFn);
  const newId = typeof rowIdGen === 'function'
    ? rowIdGen()
    : `row_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const row = { id: newId, tabId: zoneId, layout: normalizeBandLayout(layout) };
  mat.sheetRows.push(row);
  return { ...mat, addedRow: row };
}

export function setZoneRowLayout(allBlocks, allRows, tabId, rowId, nextLayout, resolveBlockSpanFn = () => 4) {
  const zoneId = String(tabId || 'attrs');
  const mat = materializeZoneRows(allBlocks, allRows, zoneId, resolveBlockSpanFn);
  const layout = normalizeBandLayout(nextLayout);
  const colCount = BAND_LAYOUT_SPANS[layout].length;
  mat.sheetRows = mat.sheetRows.map((r) => (r.id === rowId ? { ...r, layout } : r));
  mat.sheetBlocks = mat.sheetBlocks.map((b) => {
    if (b.bandId !== rowId) return b;
    return { ...b, bandLayout: layout, bandCol: clampCol(b.bandCol, colCount) };
  });
  return mat;
}

export function moveZoneRowOrder(allBlocks, allRows, tabId, rowId, dir = 1, resolveBlockSpanFn = () => 4) {
  const zoneId = String(tabId || 'attrs');
  const mat = materializeZoneRows(allBlocks, allRows, zoneId, resolveBlockSpanFn);
  const zoneIndices = [];
  mat.sheetRows.forEach((r, idx) => {
    if ((r.tabId || 'attrs') === zoneId) zoneIndices.push(idx);
  });
  const pos = zoneIndices.findIndex((idx) => mat.sheetRows[idx].id === rowId);
  if (pos < 0) return mat;
  const swapPos = pos + (dir < 0 ? -1 : 1);
  if (swapPos < 0 || swapPos >= zoneIndices.length) return mat;
  const a = zoneIndices[pos];
  const b = zoneIndices[swapPos];
  const tmp = mat.sheetRows[a];
  mat.sheetRows[a] = mat.sheetRows[b];
  mat.sheetRows[b] = tmp;
  return mat;
}

export function updateZoneRowMeta(allBlocks, allRows, tabId, rowId, patch = {}, resolveBlockSpanFn = () => 4) {
  const zoneId = String(tabId || 'attrs');
  const mat = materializeZoneRows(allBlocks, allRows, zoneId, resolveBlockSpanFn);
  let effectiveRowId = rowId;
  if (!mat.sheetRows.some((r) => r.id === effectiveRowId && (r.tabId || 'attrs') === zoneId)) {
    const autoMatch = /^row_auto_(\d+)$/.exec(String(rowId || ''));
    if (autoMatch) {
      const zoneRows = mat.sheetRows.filter((r) => (r.tabId || 'attrs') === zoneId);
      const idx = Number(autoMatch[1]) - 1;
      if (idx >= 0 && idx < zoneRows.length) {
        effectiveRowId = zoneRows[idx].id;
      }
    }
  }
  mat.sheetRows = mat.sheetRows.map((r) => {
    if (r.id !== effectiveRowId || (r.tabId || 'attrs') !== zoneId) return r;
    const next = { ...r };
    if (patch.title !== undefined) {
      const cleanTitle = String(patch.title || '').trim();
      if (cleanTitle) next.title = cleanTitle;
      else delete next.title;
    }
    if (patch.collapsible !== undefined) {
      if (patch.collapsible) next.collapsible = true;
      else delete next.collapsible;
    }
    return next;
  });
  return mat;
}

export function removeZoneRow(allBlocks, allRows, tabId, rowId, resolveBlockSpanFn = () => 4) {
  const zoneId = String(tabId || 'attrs');
  const mat = materializeZoneRows(allBlocks, allRows, zoneId, resolveBlockSpanFn);
  const zoneRows = mat.sheetRows.filter((r) => (r.tabId || 'attrs') === zoneId);
  const remainingZoneRows = zoneRows.filter((r) => r.id !== rowId);
  const rowBlocks = mat.sheetBlocks.filter((b) => b.bandId === rowId);

  if (remainingZoneRows.length === 0) {
    if (rowBlocks.length > 0) return mat;
    mat.sheetRows = mat.sheetRows.filter((r) => r.id !== rowId);
    return mat;
  }

  const fallback = remainingZoneRows[remainingZoneRows.length - 1];
  const fbLayout = normalizeBandLayout(fallback.layout);
  mat.sheetRows = mat.sheetRows.filter((r) => r.id !== rowId);
  mat.sheetBlocks = mat.sheetBlocks.map((b) => {
    if (b.bandId !== rowId) return b;
    return { ...b, bandId: fallback.id, bandLayout: fbLayout, bandCol: 0 };
  });
  return mat;
}

export function moveBlockToSlot(allBlocks, allRows, {
  sourceId,
  targetTabId,
  targetRowId,
  targetCol = 0,
  beforeBlockId = null,
  resolveBlockSpanFn = () => 4
} = {}) {
  const zoneId = String(targetTabId || 'attrs');
  let mat = materializeZoneRows(allBlocks, allRows, zoneId, resolveBlockSpanFn);
  const srcOrig = mat.sheetBlocks.find((b) => b.id === sourceId);
  if (!srcOrig) return mat;
  const srcZone = String(srcOrig.tabId || 'attrs');
  if (srcZone !== zoneId) {
    mat = materializeZoneRows(mat.sheetBlocks, mat.sheetRows, srcZone, resolveBlockSpanFn);
  }
  const targetRow = mat.sheetRows.find((r) => r.id === targetRowId && (r.tabId || 'attrs') === zoneId);
  if (!targetRow) return mat;

  const layout = normalizeBandLayout(targetRow.layout);
  const colCount = BAND_LAYOUT_SPANS[layout].length;
  const cleanCol = clampCol(targetCol, colCount);

  const blocks = mat.sheetBlocks;
  const srcIdx = blocks.findIndex((b) => b.id === sourceId);
  if (srcIdx < 0) return mat;
  const [source] = blocks.splice(srcIdx, 1);

  source.tabId = zoneId;
  source.bandId = targetRow.id;
  source.bandLayout = layout;
  source.bandCol = cleanCol;

  if (beforeBlockId && beforeBlockId !== sourceId) {
    const bIdx = blocks.findIndex((b) => b.id === beforeBlockId && b.bandId === targetRow.id);
    if (bIdx >= 0) {
      blocks.splice(bIdx, 0, source);
      return mat;
    }
  }

  let lastSlotIdx = -1;
  for (let i = 0; i < blocks.length; i += 1) {
    if (blocks[i].bandId === targetRow.id && clampCol(blocks[i].bandCol, colCount) === cleanCol) {
      lastSlotIdx = i;
    }
  }
  if (lastSlotIdx >= 0) {
    blocks.splice(lastSlotIdx + 1, 0, source);
  } else {
    blocks.push(source);
  }
  return mat;
}
