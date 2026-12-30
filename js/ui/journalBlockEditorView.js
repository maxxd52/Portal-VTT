/* ==========================================================================
   JOURNAL BLOCK EDITOR VIEW: VISUAL 4-PRIMITIVE BLOCK EDITOR & BINDINGS
   ========================================================================== */

import { Service } from '../core/service.js?v=20261227a1';
import {
  JOURNAL_BLOCK_LABELS,
  createEmptyJournalBlock,
  normalizeJournalActionItem,
  normalizeJournalBlock
} from '../utils/journalBlockModel.js?v=20261227a1';
import { applyJournalFormatSnippet, collectJournalRefCandidates } from './journalRichTextView.js?v=20261227a1';

const MAX_TABLE_COLUMNS = 12;

export function buildJournalAddBlockBarHtml() {
  return `<div class="flex items-center gap-1 flex-wrap">
    <button type="button" data-journal-add-block-type="text" class="portal-btn portal-btn-accent px-2 py-0.5 rounded-full text-[10px] font-semibold">+ Texto</button>
    <button type="button" data-journal-add-block-type="callout" class="portal-btn portal-subpanel px-2 py-0.5 rounded-full text-[10px] font-semibold">+ Cita</button>
    <button type="button" data-journal-add-block-type="table" class="portal-btn portal-subpanel px-2 py-0.5 rounded-full text-[10px] font-semibold">+ Tabla</button>
    <button type="button" data-journal-add-block-type="actions" class="portal-btn portal-subpanel px-2 py-0.5 rounded-full text-[10px] font-semibold">+ Acciones</button>
  </div>`;
}

function buildTextEditorBodyHtml(esc, blk) {
  const id = esc(blk.id);
  return `<div class="flex items-center gap-1 flex-wrap">
      <button type="button" data-jfmt-action="bold" data-jfmt-blk="${id}" class="portal-btn portal-subpanel px-2 py-0.5 rounded-md text-[10px] font-bold" title="Negrita">B</button>
      <button type="button" data-jfmt-action="italic" data-jfmt-blk="${id}" class="portal-btn portal-subpanel px-2 py-0.5 rounded-md text-[10px] italic" title="Cursiva">I</button>
      <button type="button" data-jfmt-action="list" data-jfmt-blk="${id}" class="portal-btn portal-subpanel px-2 py-0.5 rounded-md text-[10px]" title="Lista con viñetas">Lista</button>
    </div>
    <textarea rows="3" data-jblk-body="${id}" data-journal-keep-focus="1" placeholder="Escribe texto, **negrita**, *cursiva* o listas..." class="portal-input px-2 py-1.5 text-[11px] resize-y min-h-[56px]">${esc(blk.body)}</textarea>`;
}

function buildCalloutEditorBodyHtml(esc, blk) {
  const id = esc(blk.id);
  return `<div class="rounded-lg p-1.5 flex flex-col gap-1" style="border-left: 2.5px solid var(--accent-primary); background: var(--accent-soft);">
      <textarea rows="3" data-jblk-body="${id}" data-journal-keep-focus="1" placeholder="Texto para leer en voz alta..." class="portal-input px-2 py-1.5 text-[11px] italic resize-y min-h-[52px]">${esc(blk.body)}</textarea>
    </div>`;
}

function buildTableEditorBodyHtml(esc, blk) {
  const id = esc(blk.id);
  const cols = blk.columns || ['Columna 1', 'Columna 2'];
  const rows = blk.rows || [cols.map(() => '')];
  const canDelCol = cols.length > 1;
  const canDelRow = rows.length > 1;
  const atMaxCols = cols.length >= MAX_TABLE_COLUMNS;

  const thsHtml = cols
    .map(
      (colName, cIdx) => `<th class="p-1 align-middle min-w-[90px]">
        <div class="flex items-center gap-0.5">
          <input type="text" data-jtbl-col="${id}" data-col="${cIdx}" data-journal-keep-focus="1" value="${esc(colName)}" placeholder="Col ${cIdx + 1}" class="portal-input px-1.5 py-0.5 text-[10.5px] font-semibold flex-1 min-w-0" />
          ${canDelCol ? `<button type="button" data-jtbl-del-col="${id}" data-col="${cIdx}" class="portal-btn portal-subpanel w-5 h-5 p-0 rounded text-rose-400 text-[9.5px] shrink-0" title="Quitar columna">✕</button>` : ''}
        </div>
      </th>`
    )
    .join('');

  const rowsHtml = rows
    .map((row, rIdx) => {
      const tds = cols
        .map(
          (_c, cIdx) => `<td class="p-1 align-middle">
            <input type="text" data-jtbl-cell="${id}" data-row="${rIdx}" data-col="${cIdx}" data-journal-keep-focus="1" value="${esc(row[cIdx] ?? '')}" placeholder="..." class="portal-input px-1.5 py-0.5 text-[10.5px] w-full min-w-[80px]" />
          </td>`
        )
        .join('');
      const rowDelBtn = canDelRow
        ? `<td class="p-1 align-middle w-6"><button type="button" data-jtbl-del-row="${id}" data-row="${rIdx}" class="portal-btn portal-subpanel w-5 h-5 p-0 rounded text-rose-400 text-[9.5px]" title="Quitar fila">✕</button></td>`
        : '';
      return `<tr>${tds}${rowDelBtn}</tr>`;
    })
    .join('');

  return `<div class="overflow-x-auto rounded-lg border" style="border-color: var(--hairline);">
      <table class="w-full text-[10.5px] border-collapse">
        <thead><tr>${thsHtml}${canDelRow ? '<th class="w-6"></th>' : ''}</tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
    <div class="flex items-center gap-1.5 flex-wrap">
      <button type="button" data-jtbl-add-row="${id}" class="portal-btn portal-subpanel px-2 py-0.5 rounded-full text-[10px] font-semibold">+ Fila</button>
      <button type="button" data-jtbl-add-col="${id}" ${atMaxCols ? 'disabled' : ''} class="portal-btn portal-subpanel px-2 py-0.5 rounded-full text-[10px] font-semibold ${atMaxCols ? 'opacity-45 cursor-not-allowed' : ''}">+ Columna</button>
    </div>`;
}

function buildActionsEditorBodyHtml(esc, blk, { isGm = false, state = Service.state } = {}) {
  const id = esc(blk.id);
  const items = Array.isArray(blk.items) ? blk.items : [];
  const chipsHtml = items.length
    ? `<div class="flex flex-wrap gap-1.5">${items
        .map((it) => {
          const badge = it.kind === 'roll' ? `🎲 ${it.label || it.formula}` : `@ ${it.label || it.refName}`;
          const sub = it.kind === 'roll' && it.label && it.formula ? ` (${it.formula})` : '';
          return `<span class="portal-panel inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px]">
            <span class="truncate max-w-[180px]">${esc(badge + sub)}</span>
            <button type="button" data-jact-del="${id}" data-item-id="${esc(it.id)}" class="text-rose-400 hover:opacity-100 opacity-80 text-[10px] leading-none cursor-pointer" title="Quitar acción">✕</button>
          </span>`;
        })
        .join('')}</div>`
    : '<div class="text-[10px] opacity-55">Sin acciones todavía. Añade una tirada o referencia abajo.</div>';

  const noteCandidates = collectJournalRefCandidates(state, 'note');
  const datalistHtml = noteCandidates.map((name) => `<option value="${esc(name)}"></option>`).join('');
  const refOptionsHtml = [
    '<option value="note">Nota</option>',
    ...(isGm
      ? [
          '<option value="actor">Actor</option>',
          '<option value="item">Objeto</option>',
          '<option value="scene">Escena</option>'
        ]
      : [])
  ].join('');

  return `${chipsHtml}
    <div class="grid grid-cols-1 gap-1.5 pt-1 border-t" style="border-color: var(--hairline);">
      <div class="flex items-center gap-1 flex-wrap">
        <input type="text" data-jact-roll-label="${id}" data-journal-keep-focus="1" placeholder="Etiqueta (ej. Percepción)" class="portal-input px-2 py-0.5 text-[10.5px] flex-1 min-w-[90px]" />
        <input type="text" data-jact-roll-formula="${id}" data-journal-keep-focus="1" placeholder="1d20+3" class="portal-input px-2 py-0.5 text-[10.5px] font-mono-tech w-24" />
        <button type="button" data-jact-add-roll="${id}" class="portal-btn portal-subpanel px-2 py-0.5 rounded-lg text-[10px] font-semibold shrink-0">+ Tirada</button>
      </div>
      <div class="flex items-center gap-1 flex-wrap">
        <select data-jact-ref-kind="${id}" class="portal-input px-1.5 py-0.5 text-[10.5px] w-24 shrink-0">${refOptionsHtml}</select>
        <input type="text" data-jact-ref-name="${id}" data-journal-keep-focus="1" list="jactRefList_${id}" placeholder="Nombre..." class="portal-input px-2 py-0.5 text-[10.5px] flex-1 min-w-[90px]" />
        <datalist id="jactRefList_${id}">${datalistHtml}</datalist>
        <button type="button" data-jact-add-ref="${id}" class="portal-btn portal-subpanel px-2 py-0.5 rounded-lg text-[10px] font-semibold shrink-0">+ Ref</button>
      </div>
    </div>`;
}

export function buildVisualEditBlockHtml(esc, rawBlk, idx, { isGm = false, state = Service.state } = {}) {
  const blk = normalizeJournalBlock(rawBlk, { includeVisibility: true });
  const id = esc(blk.id);
  const typeLabel = JOURNAL_BLOCK_LABELS[blk.type] || 'Texto';

  let innerHtml = '';
  if (blk.type === 'callout') innerHtml = buildCalloutEditorBodyHtml(esc, blk);
  else if (blk.type === 'table') innerHtml = buildTableEditorBodyHtml(esc, blk);
  else if (blk.type === 'actions') innerHtml = buildActionsEditorBodyHtml(esc, blk, { isGm, state });
  else innerHtml = buildTextEditorBodyHtml(esc, blk);

  return `<div class="portal-subpanel rounded-xl p-2 flex flex-col gap-1.5" data-jblk-card="${id}" data-jblk-type="${esc(blk.type)}">
    <div class="flex items-center gap-1">
      <span class="px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold portal-panel opacity-85 shrink-0">${esc(typeLabel)}</span>
      <input type="text" data-jblk-heading="${id}" data-journal-keep-focus="1" value="${esc(blk.heading)}" placeholder="Sección ${idx + 1} (opcional)..." class="portal-input px-2 py-1 text-[11px] font-semibold flex-1 min-w-0" />
      <button type="button" data-jblk-move="${id}" data-dir="-1" class="portal-btn portal-subpanel w-6 h-6 p-0 rounded-lg text-[10px]" title="Subir">↑</button>
      <button type="button" data-jblk-move="${id}" data-dir="1" class="portal-btn portal-subpanel w-6 h-6 p-0 rounded-lg text-[10px]" title="Bajar">↓</button>
      <button type="button" data-jblk-del="${id}" class="portal-btn portal-subpanel w-6 h-6 p-0 rounded-lg text-rose-400 text-[10px]" title="Eliminar bloque">✕</button>
    </div>
    ${innerHtml}
  </div>`;
}

export function syncJournalDraftBlocksFromDom(draft, content) {
  if (!draft || !content) return;
  content.querySelectorAll('[data-jblk-heading]').forEach((inp) => {
    const blk = draft.blocks.find((b) => b.id === inp.dataset.jblkHeading);
    if (blk) blk.heading = inp.value;
  });
  content.querySelectorAll('[data-jblk-body]').forEach((inp) => {
    const blk = draft.blocks.find((b) => b.id === inp.dataset.jblkBody);
    if (blk) blk.body = inp.value;
  });
  content.querySelectorAll('[data-jtbl-col]').forEach((inp) => {
    const blk = draft.blocks.find((b) => b.id === inp.dataset.jtblCol);
    const colIdx = Number(inp.dataset.col);
    if (blk && blk.type === 'table' && Array.isArray(blk.columns) && Number.isInteger(colIdx) && colIdx >= 0 && colIdx < blk.columns.length) {
      blk.columns[colIdx] = inp.value;
    }
  });
  content.querySelectorAll('[data-jtbl-cell]').forEach((inp) => {
    const blk = draft.blocks.find((b) => b.id === inp.dataset.jtblCell);
    const rIdx = Number(inp.dataset.row);
    const cIdx = Number(inp.dataset.col);
    if (
      blk &&
      blk.type === 'table' &&
      Array.isArray(blk.rows) &&
      Number.isInteger(rIdx) &&
      rIdx >= 0 &&
      rIdx < blk.rows.length &&
      Number.isInteger(cIdx) &&
      cIdx >= 0 &&
      cIdx < blk.columns.length
    ) {
      blk.rows[rIdx][cIdx] = inp.value;
    }
  });
}

export function bindJournalBlockEditorEvents(ctx, content, draft, state) {
  if (!content || !draft) return;

  content.querySelectorAll('[data-journal-add-block-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx._syncDraftInputsFromDom();
      const blkType = btn.dataset.journalAddBlockType || 'text';
      const newBlk = createEmptyJournalBlock(blkType, {
        id: `draft_blk_${ctx._draftBlockSeq++}`,
        visibility: state.role === 'gm' ? 'private' : 'all',
        allowedSeatKeys: []
      });
      draft.blocks.push(newBlk);
      ctx.renderJournal(Service.state);
    });
  });

  content.querySelectorAll('[data-jblk-heading]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const blk = draft.blocks.find((b) => b.id === inp.dataset.jblkHeading);
      if (blk) blk.heading = inp.value;
    });
  });

  content.querySelectorAll('[data-jfmt-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const blkId = btn.dataset.jfmtBlk;
      const ta = content.querySelector(`[data-jblk-body="${blkId}"]`);
      applyJournalFormatSnippet(ta, btn.dataset.jfmtAction);
    });
  });

  content.querySelectorAll('[data-jblk-body]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const blk = draft.blocks.find((b) => b.id === inp.dataset.jblkBody);
      if (blk) blk.body = inp.value;
    });
  });

  content.querySelectorAll('[data-jtbl-col]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const blk = draft.blocks.find((b) => b.id === inp.dataset.jtblCol);
      const cIdx = Number(inp.dataset.col);
      if (blk && blk.type === 'table' && Array.isArray(blk.columns) && cIdx >= 0 && cIdx < blk.columns.length) {
        blk.columns[cIdx] = inp.value;
      }
    });
  });

  content.querySelectorAll('[data-jtbl-cell]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const blk = draft.blocks.find((b) => b.id === inp.dataset.jtblCell);
      const rIdx = Number(inp.dataset.row);
      const cIdx = Number(inp.dataset.col);
      if (blk && blk.type === 'table' && blk.rows?.[rIdx] && cIdx >= 0 && cIdx < blk.columns.length) {
        blk.rows[rIdx][cIdx] = inp.value;
      }
    });
  });

  content.querySelectorAll('[data-jtbl-add-row]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx._syncDraftInputsFromDom();
      const blk = draft.blocks.find((b) => b.id === btn.dataset.jtblAddRow);
      if (!blk || blk.type !== 'table') return;
      blk.rows.push(blk.columns.map(() => ''));
      ctx.renderJournal(Service.state);
    });
  });

  content.querySelectorAll('[data-jtbl-del-row]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx._syncDraftInputsFromDom();
      const blk = draft.blocks.find((b) => b.id === btn.dataset.jtblDelRow);
      const rIdx = Number(btn.dataset.row);
      if (!blk || blk.type !== 'table' || blk.rows.length <= 1) return;
      blk.rows.splice(rIdx, 1);
      ctx.renderJournal(Service.state);
    });
  });

  content.querySelectorAll('[data-jtbl-add-col]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx._syncDraftInputsFromDom();
      const blk = draft.blocks.find((b) => b.id === btn.dataset.jtblAddCol);
      if (!blk || blk.type !== 'table' || blk.columns.length >= MAX_TABLE_COLUMNS) return;
      blk.columns.push(`Columna ${blk.columns.length + 1}`);
      blk.rows.forEach((r) => r.push(''));
      ctx.renderJournal(Service.state);
    });
  });

  content.querySelectorAll('[data-jtbl-del-col]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx._syncDraftInputsFromDom();
      const blk = draft.blocks.find((b) => b.id === btn.dataset.jtblDelCol);
      const cIdx = Number(btn.dataset.col);
      if (!blk || blk.type !== 'table' || blk.columns.length <= 1) return;
      blk.columns.splice(cIdx, 1);
      blk.rows.forEach((r) => r.splice(cIdx, 1));
      ctx.renderJournal(Service.state);
    });
  });

  content.querySelectorAll('[data-jact-ref-kind]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const blkId = sel.dataset.jactRefKind;
      const datalist = content.querySelector(`#jactRefList_${blkId}`);
      if (!datalist) return;
      const esc = (s) => ctx.escapeHtml(s);
      const candidates = collectJournalRefCandidates(Service.state, sel.value);
      datalist.innerHTML = candidates.map((name) => `<option value="${esc(name)}"></option>`).join('');
    });
  });

  content.querySelectorAll('[data-jact-add-roll]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx._syncDraftInputsFromDom();
      const blkId = btn.dataset.jactAddRoll;
      const blk = draft.blocks.find((b) => b.id === blkId);
      if (!blk || blk.type !== 'actions') return;
      const labelInp = content.querySelector(`[data-jact-roll-label="${blkId}"]`);
      const formulaInp = content.querySelector(`[data-jact-roll-formula="${blkId}"]`);
      const formula = String(formulaInp?.value || '').trim();
      if (!formula) {
        ctx.showActionToast?.('Escribe una fórmula (ej. 1d20+3).');
        return;
      }
      const label = String(labelInp?.value || '').trim();
      blk.items.push(
        normalizeJournalActionItem({
          id: `ja_${ctx._draftBlockSeq++}`,
          kind: 'roll',
          label,
          formula
        })
      );
      ctx.renderJournal(Service.state);
    });
  });

  content.querySelectorAll('[data-jact-add-ref]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx._syncDraftInputsFromDom();
      const blkId = btn.dataset.jactAddRef;
      const blk = draft.blocks.find((b) => b.id === blkId);
      if (!blk || blk.type !== 'actions') return;
      const kindSel = content.querySelector(`[data-jact-ref-kind="${blkId}"]`);
      const nameInp = content.querySelector(`[data-jact-ref-name="${blkId}"]`);
      const refName = String(nameInp?.value || '').trim();
      if (!refName) {
        ctx.showActionToast?.('Escribe o elige el nombre de la referencia.');
        return;
      }
      const refKind = String(kindSel?.value || 'note').trim();
      blk.items.push(
        normalizeJournalActionItem({
          id: `ja_${ctx._draftBlockSeq++}`,
          kind: 'ref',
          label: refName,
          refKind,
          refName
        })
      );
      ctx.renderJournal(Service.state);
    });
  });

  content.querySelectorAll('[data-jact-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx._syncDraftInputsFromDom();
      const blk = draft.blocks.find((b) => b.id === btn.dataset.jactDel);
      if (!blk || blk.type !== 'actions') return;
      const itemId = btn.dataset.itemId;
      blk.items = blk.items.filter((it) => it.id !== itemId);
      ctx.renderJournal(Service.state);
    });
  });

  content.querySelectorAll('[data-jblk-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (draft.blocks.length <= 1) return;
      ctx._syncDraftInputsFromDom();
      draft.blocks = draft.blocks.filter((b) => b.id !== btn.dataset.jblkDel);
      ctx.renderJournal(Service.state);
    });
  });

  content.querySelectorAll('[data-jblk-move]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx._syncDraftInputsFromDom();
      const idx = draft.blocks.findIndex((b) => b.id === btn.dataset.jblkMove);
      const nextIdx = idx + (Number(btn.dataset.dir) || 1);
      if (idx < 0 || nextIdx < 0 || nextIdx >= draft.blocks.length) return;
      const [moved] = draft.blocks.splice(idx, 1);
      draft.blocks.splice(nextIdx, 0, moved);
      ctx.renderJournal(Service.state);
    });
  });
}
