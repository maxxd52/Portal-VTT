/* ==========================================================================
   JOURNAL RICH TEXT VIEW: SHARED MARKDOWN RENDERER, OPERATIVE ACTIONS & BAR
   ========================================================================== */

import { COMPENDIUM_ACTORS, COMPENDIUM_ITEMS, COMPENDIUM_MAPS } from '../data/compendium.js?v=20261227a1';
import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { renderJournalMarkdown, resolveJournalReference } from '../utils/journalMarkdownModel.js?v=20261227a1';

function resolveContextRef(state, kind, name) {
  const isGm = state?.role === 'gm';
  const selfSeatKey = typeof Service.getSelfSeatKey === 'function' ? Service.getSelfSeatKey() : '';
  const receivedReveals =
    !isGm && state?.isHostGm && Array.isArray(state.journal?.gmNotes) && state.journal.gmNotes.length > 0
      ? Selector.extractJournalForSeat(state, selfSeatKey).receivedReveals
      : null;
  return resolveJournalReference({
    kind,
    name,
    state,
    isGm,
    selfSeatKey,
    receivedReveals,
    compendiumActors: isGm ? COMPENDIUM_ACTORS : [],
    compendiumItems: isGm ? COMPENDIUM_ITEMS : [],
    compendiumMaps: isGm ? COMPENDIUM_MAPS : []
  });
}

export function renderJournalBlockBodyHtml(rawText, { state = Service.state, interactive = true } = {}) {
  const isGm = state?.role === 'gm';
  return renderJournalMarkdown(rawText, {
    interactive,
    allowGmEntities: isGm,
    resolveRef: ({ kind, name }) => resolveContextRef(state, kind, name)
  });
}

export function buildJournalFormatBarHtml(blkId, esc) {
  const id = esc(blkId);
  return `<div class="flex items-center gap-1 flex-wrap">
    <button type="button" data-jfmt-action="bold" data-jfmt-blk="${id}" class="portal-btn portal-subpanel px-2 py-0.5 rounded-md text-[10px] font-bold" title="Negrita (**texto**)">B</button>
    <button type="button" data-jfmt-action="italic" data-jfmt-blk="${id}" class="portal-btn portal-subpanel px-2 py-0.5 rounded-md text-[10px] italic" title="Cursiva (*texto*)">I</button>
    <button type="button" data-jfmt-action="quote" data-jfmt-blk="${id}" class="portal-btn portal-subpanel px-2 py-0.5 rounded-md text-[10px]" title="Caja para leer en voz alta (> )">Cita</button>
    <button type="button" data-jfmt-action="table" data-jfmt-blk="${id}" class="portal-btn portal-subpanel px-2 py-0.5 rounded-md text-[10px]" title="Insertar tabla">Tabla</button>
    <button type="button" data-jfmt-action="roll" data-jfmt-blk="${id}" class="portal-btn portal-subpanel px-2 py-0.5 rounded-md text-[10px] font-mono-tech" title="Tirada clicable ([[1d20]])">[[Dado]]</button>
    <button type="button" data-jfmt-action="ref" data-jfmt-blk="${id}" class="portal-btn portal-subpanel px-2 py-0.5 rounded-md text-[10px]" title="Mencionar nota, actor, objeto o escena (@[...])">@Ref</button>
  </div>`;
}

export function applyJournalFormatSnippet(textarea, action) {
  if (!textarea) return;
  const start = Number(textarea.selectionStart) || 0;
  const end = Number(textarea.selectionEnd) || 0;
  const val = String(textarea.value || '');
  const sel = val.slice(start, end);

  let insert = '';
  let cursorDelta = 0;
  if (action === 'bold') {
    const inner = sel || 'texto';
    insert = `**${inner}**`;
    cursorDelta = sel ? insert.length : 2;
  } else if (action === 'italic') {
    const inner = sel || 'texto';
    insert = `*${inner}*`;
    cursorDelta = sel ? insert.length : 1;
  } else if (action === 'quote') {
    const inner = sel || 'Texto para leer en voz alta';
    const prefix = start > 0 && val[start - 1] !== '\n' ? '\n' : '';
    insert = `${prefix}> ${inner.replace(/\n/g, '\n> ')}`;
    cursorDelta = insert.length;
  } else if (action === 'table') {
    const prefix = start > 0 && val[start - 1] !== '\n' ? '\n' : '';
    insert = `${prefix}| Nivel | Rasgo |\n| --- | --- |\n| 1 | Descripción |`;
    cursorDelta = insert.length;
  } else if (action === 'roll') {
    const inner = sel || '1d20';
    insert = `[[${inner}]]`;
    cursorDelta = sel ? insert.length : 2;
  } else if (action === 'ref') {
    const inner = sel || 'Nota:Nombre';
    insert = `@[${inner}]`;
    cursorDelta = sel ? insert.length : 2;
  } else {
    return;
  }

  textarea.value = val.slice(0, start) + insert + val.slice(end);
  const nextPos = start + cursorDelta;
  if (typeof textarea.setSelectionRange === 'function') {
    textarea.focus?.();
    textarea.setSelectionRange(nextPos, nextPos);
  }
  if (typeof Event === 'function' && typeof textarea.dispatchEvent === 'function') {
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

export async function executeJournalRichTextAction(ctx, { type, formula = '', label = '', refKind = 'auto', refName = '' } = {}) {
  const state = Service.state;
  if (type === 'roll') {
    const cleanFormula = String(formula || '').trim();
    if (!cleanFormula) return false;
    const selectedTok = (state.tokens || []).find((t) => t && t.id === state.selectedTokenId) || null;
    const res = Service.armFormulaToHand?.(cleanFormula, selectedTok, { label: label || cleanFormula });
    if (res?.armed) {
      ctx?.showActionToast?.(`Tirada lista: ${label || cleanFormula}`);
    }
    return true;
  }

  if (type !== 'ref') return false;
  const isGm = state.role === 'gm';
  const isGmEntityKind = refKind === 'actor' || refKind === 'item' || refKind === 'scene';
  if (!isGm && isGmEntityKind) {
    ctx?.showActionToast?.('Solo disponible para el DJ.');
    return false;
  }

  const hit = resolveContextRef(state, refKind, refName);
  if (!hit) {
    ctx?.showActionToast?.('Nota no encontrada o aún no compartida.');
    return false;
  }

  if (hit.kind === 'note') {
    if (ctx) ctx.journalDraftNote = null;
    Service.activeJournalNoteId = hit.id;
    Service.activeJournalNoteKind = hit.noteKind || (isGm ? 'gm' : 'revealed');
    Service.toggleJournal(true);
    ctx?.renderJournal?.(Service.state);
    return true;
  }

  if (!isGm) {
    ctx?.showActionToast?.('Solo disponible para el DJ.');
    return false;
  }

  if (hit.kind === 'actor') {
    const existing = (state.tokens || []).find(
      (t) => t && (t.actorKey === hit.key || String(t.name || '').trim().toLowerCase() === hit.name.toLowerCase())
    );
    if (existing) {
      Service.selectToken?.(existing.id);
      ctx?.centerCameraOnToken?.(existing);
      ctx?.showActionToast?.(`${existing.name} seleccionado en el tablero.`);
      return true;
    }
    const cx = typeof window !== 'undefined' ? window.innerWidth / 2 : 640;
    const cy = typeof window !== 'undefined' ? window.innerHeight / 2 : 360;
    const worldPt = Selector.screenToWorld(state, cx, cy);
    const spawned = await Service.spawnActorFromTemplate(hit.entry, worldPt.x, worldPt.y);
    ctx?.showActionToast?.(`${spawned?.name || hit.name} desplegado en el tablero.`);
    return true;
  }

  if (hit.kind === 'item') {
    const targetId = state.selectedTokenId;
    if (!targetId) {
      ctx?.showActionToast?.('Selecciona un token o arrastra el objeto a una ficha.');
      return false;
    }
    const res = Service.equipItemToToken(targetId, hit.entry);
    if (res) ctx?.showActionToast?.(`${hit.name} añadido a ${res.token.name}.`);
    return Boolean(res);
  }

  if (hit.kind === 'scene') {
    await Service.activateMapTemplate(hit.entry);
    ctx?.showActionToast?.(`Escenario "${hit.name}" activado.`);
    return true;
  }

  return false;
}

export function bindJournalRichTextActions(ctx, container) {
  if (!container) return;
  container.querySelectorAll('[data-journal-roll]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      executeJournalRichTextAction(ctx, {
        type: 'roll',
        formula: btn.dataset.journalRoll || '',
        label: btn.dataset.journalRollLabel || ''
      });
    });
  });
  container.querySelectorAll('[data-journal-ref-name]').forEach((btn) => {
    const triggerRef = (e) => {
      e.stopPropagation();
      executeJournalRichTextAction(ctx, {
        type: 'ref',
        refKind: btn.dataset.journalRefKind || 'auto',
        refName: btn.dataset.journalRefName || ''
      });
    };
    btn.addEventListener('click', triggerRef);
    if (btn.tagName !== 'BUTTON') {
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          triggerRef(e);
        }
      });
    }
  });
}
