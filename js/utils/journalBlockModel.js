/* ==========================================================================
   JOURNAL BLOCK MODEL: PURE 4-PRIMITIVE BLOCK SCHEMA, NORMALIZATION & REDACTION
   ========================================================================== */

export const JOURNAL_BLOCK_TYPES = Object.freeze(['text', 'callout', 'table', 'actions']);

export const JOURNAL_BLOCK_LABELS = Object.freeze({
  text: 'Texto',
  callout: 'Cita',
  table: 'Tabla',
  actions: 'Acciones'
});

export const GM_ONLY_JOURNAL_REF_KINDS = Object.freeze(new Set(['actor', 'item', 'scene']));

const VALID_VISIBILITY = new Set(['private', 'all', 'players']);
const VALID_REF_KINDS = new Set(['auto', 'note', 'actor', 'item', 'scene']);
const MAX_TABLE_COLUMNS = 12;

function fallbackId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function normalizeJournalActionItem(raw, { idFactory = null } = {}) {
  const item = raw && typeof raw === 'object' ? raw : {};
  const makeId = typeof idFactory === 'function' ? idFactory : fallbackId;
  const id = String(item.id || makeId('ja'));
  const kind = item.kind === 'ref' ? 'ref' : 'roll';
  const label = String(item.label || '').trim();
  if (kind === 'ref') {
    const rawRefKind = String(item.refKind || 'auto').trim().toLowerCase();
    const refKind = VALID_REF_KINDS.has(rawRefKind) ? rawRefKind : 'auto';
    return {
      id,
      kind: 'ref',
      label,
      refKind,
      refName: String(item.refName || '').trim()
    };
  }
  return {
    id,
    kind: 'roll',
    label,
    formula: String(item.formula || '').trim()
  };
}

export function createEmptyJournalBlock(
  type = 'text',
  { id = '', visibility = 'private', allowedSeatKeys = [], includeVisibility = true } = {}
) {
  const safeType = JOURNAL_BLOCK_TYPES.includes(type) ? type : 'text';
  const blockId = String(id || fallbackId('jb'));
  let base;
  if (safeType === 'table') {
    base = {
      id: blockId,
      type: 'table',
      heading: '',
      columns: ['Columna 1', 'Columna 2'],
      rows: [['', '']]
    };
  } else if (safeType === 'actions') {
    base = {
      id: blockId,
      type: 'actions',
      heading: '',
      items: []
    };
  } else {
    base = {
      id: blockId,
      type: safeType,
      heading: '',
      body: ''
    };
  }
  if (includeVisibility) {
    base.visibility = VALID_VISIBILITY.has(visibility) ? visibility : 'private';
    base.allowedSeatKeys = Array.isArray(allowedSeatKeys) ? allowedSeatKeys.filter(Boolean) : [];
  }
  return base;
}

export function normalizeJournalBlock(
  raw,
  {
    idFactory = null,
    includeVisibility = true,
    fallbackVisibility = 'private',
    fallbackAllowedSeatKeys = []
  } = {}
) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const makeId = typeof idFactory === 'function' ? idFactory : fallbackId;
  const id = String(src.id || makeId('jb'));
  const type = JOURNAL_BLOCK_TYPES.includes(src.type) ? src.type : 'text';
  const heading = String(src.heading || '').trim();

  let block;
  if (type === 'table') {
    const rawCols = Array.isArray(src.columns) ? src.columns.slice(0, MAX_TABLE_COLUMNS) : [];
    const columns = rawCols.length > 0
      ? rawCols.map((c, idx) => String(c ?? '').trim() || `Columna ${idx + 1}`)
      : ['Columna 1', 'Columna 2'];
    const colCount = columns.length;
    const rows = Array.isArray(src.rows)
      ? src.rows.map((row) => {
          const arr = Array.isArray(row) ? row : [];
          return Array.from({ length: colCount }, (_v, idx) => String(arr[idx] ?? ''));
        })
      : [columns.map(() => '')];
    block = { id, type: 'table', heading, columns, rows };
  } else if (type === 'actions') {
    const items = Array.isArray(src.items)
      ? src.items
          .filter((it) => it && typeof it === 'object')
          .map((it) => normalizeJournalActionItem(it, { idFactory: makeId }))
      : [];
    block = { id, type: 'actions', heading, items };
  } else {
    block = {
      id,
      type,
      heading,
      body: String(src.body || '')
    };
  }

  if (includeVisibility) {
    const vis = VALID_VISIBILITY.has(src.visibility)
      ? src.visibility
      : (VALID_VISIBILITY.has(fallbackVisibility) ? fallbackVisibility : 'private');
    const allowed = Array.isArray(src.allowedSeatKeys)
      ? src.allowedSeatKeys.filter(Boolean)
      : (Array.isArray(fallbackAllowedSeatKeys) ? fallbackAllowedSeatKeys.filter(Boolean) : []);
    block.visibility = vis;
    block.allowedSeatKeys = allowed;
  }

  return block;
}

export function sanitizeJournalBlockForSeat(rawBlock) {
  const norm = normalizeJournalBlock(rawBlock, { includeVisibility: false });
  if (norm.type === 'actions') {
    norm.items = norm.items.filter(
      (it) => !(it.kind === 'ref' && GM_ONLY_JOURNAL_REF_KINDS.has(it.refKind))
    );
  }
  return norm;
}

export function extractJournalBlockSearchText(rawBlock) {
  const blk = normalizeJournalBlock(rawBlock, { includeVisibility: false });
  const parts = [];
  if (blk.heading) parts.push(blk.heading);
  if (blk.type === 'table') {
    parts.push(...blk.columns);
    for (const row of blk.rows) parts.push(...row);
  } else if (blk.type === 'actions') {
    for (const it of blk.items) {
      if (it.label) parts.push(it.label);
      if (it.kind === 'roll' && it.formula) parts.push(it.formula);
      if (it.kind === 'ref' && it.refName) parts.push(it.refName);
    }
  } else if (blk.body) {
    parts.push(blk.body);
  }
  return parts.join(' ').trim();
}

export function summarizeJournalBlock(rawBlock) {
  const blk = normalizeJournalBlock(rawBlock, { includeVisibility: false });
  if (blk.type === 'table') {
    const cols = blk.columns.join(' · ');
    const count = blk.rows.length;
    return `${cols} (${count} ${count === 1 ? 'fila' : 'filas'})`;
  }
  if (blk.type === 'actions') {
    const labels = blk.items
      .map((it) => it.label || (it.kind === 'roll' ? it.formula : it.refName))
      .filter(Boolean);
    return labels.join(' · ') || 'Sin acciones';
  }
  return String(blk.body || '').replace(/\s+/g, ' ').trim();
}
