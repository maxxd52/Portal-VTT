/* ==========================================================================
   JOURNAL RICH TEXT VIEW: SHARED MARKDOWN RENDERER, OPERATIVE ACTIONS & BAR
   ========================================================================== */

import { COMPENDIUM_ACTORS, COMPENDIUM_ITEMS, COMPENDIUM_MAPS } from '../data/compendium.js?v=20261227a1';
import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { normalizeJournalBlock, sanitizeJournalBlockForSeat } from '../utils/journalBlockModel.js?v=20261227a1';
import { escapeMarkdownHtml, renderJournalMarkdown, resolveJournalReference } from '../utils/journalMarkdownModel.js?v=20261227a1';
import { renderUiLineIcon } from '../utils/uiIcons.js?v=20261227a1';

const REF_ICON_MAP = Object.freeze({
  note: 'file-text',
  actor: 'crosshair',
  item: 'package',
  scene: 'map',
  auto: 'file-text'
});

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

function renderActionRollChipHtml(item, interactive) {
  const formula = String(item?.formula || '').trim();
  if (!formula) return '';
  const label = String(item?.label || '').trim() || formula;
  const escFormula = escapeMarkdownHtml(formula);
  const escLabel = escapeMarkdownHtml(label);
  const displayText = label !== formula ? `${escLabel} (${escFormula})` : escFormula;
  const icon = renderUiLineIcon('dice', 'w-3 h-3 shrink-0');
  if (!interactive) {
    return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold portal-panel align-baseline" style="border-color: var(--accent-primary);">${icon}<span>${displayText}</span></span>`;
  }
  return `<button type="button" data-journal-roll="${escFormula}" data-journal-roll-label="${escLabel}" class="portal-btn inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold portal-panel hover:opacity-100 align-baseline cursor-pointer" style="border-color: var(--accent-primary); background: var(--accent-soft);" title="Cargar tirada ${escFormula}">${icon}<span>${displayText}</span></button>`;
}

function renderActionRefChipHtml(item, state, { interactive = true, allowGmEntities = false } = {}) {
  const refName = String(item?.refName || '').trim();
  if (!refName) return '';
  const refKind = String(item?.refKind || 'auto').trim().toLowerCase() || 'auto';
  const resolved = resolveContextRef(state, refKind, refName);
  const effKind = resolved?.kind || refKind;
  const icon = renderUiLineIcon(REF_ICON_MAP[effKind] || 'file-text', 'w-3 h-3 shrink-0');
  const displayLabel = escapeMarkdownHtml(String(item?.label || '').trim() || refName);
  const escRefName = escapeMarkdownHtml(refName);
  const escEffKind = escapeMarkdownHtml(effKind);
  const isGmEntity = effKind === 'actor' || effKind === 'item' || effKind === 'scene';
  const canDrag = Boolean(interactive && allowGmEntities && isGmEntity && resolved?.dragSpec);

  if (!interactive) {
    return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold portal-panel align-baseline">${icon}<span>${displayLabel}</span></span>`;
  }
  const dragAttrs = canDrag ? `draggable="true" data-drag-spec="${escapeMarkdownHtml(resolved.dragSpec)}"` : '';
  const tag = canDrag ? 'span' : 'button';
  const typeOrRole = canDrag ? 'role="button" tabindex="0"' : 'type="button"';
  return `<${tag} ${typeOrRole} data-journal-ref-kind="${escEffKind}" data-journal-ref-name="${escRefName}" ${dragAttrs} class="portal-btn inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold portal-panel hover:opacity-100 align-baseline ${canDrag ? 'cursor-grab' : 'cursor-pointer'}" title="Abrir ${escRefName}">${icon}<span>${displayLabel}</span></${tag}>`;
}

export function renderJournalBlockHtml(
  rawBlock,
  { state = Service.state, interactive = true, forPlayerPreview = false } = {}
) {
  const blk = forPlayerPreview
    ? sanitizeJournalBlockForSeat(rawBlock)
    : normalizeJournalBlock(rawBlock, { includeVisibility: false });

  if (blk.type === 'callout') {
    if (!String(blk.body || '').trim()) {
      return '<span class="opacity-45 italic">Sin cita</span>';
    }
    const inner = renderJournalBlockBodyHtml(blk.body, { state, interactive });
    return `<blockquote data-journal-callout="read-aloud" class="rounded-lg px-2.5 py-1.5 my-0.5 text-[11px] italic leading-relaxed" style="border-left: 2.5px solid var(--accent-primary); background: var(--accent-soft);">${inner}</blockquote>`;
  }

  if (blk.type === 'table') {
    const thHtml = blk.columns
      .map(
        (h) =>
          `<th class="text-left font-semibold px-2 py-1 border-b" style="border-color: var(--hairline);">${escapeMarkdownHtml(h).replace(/\n/g, '<br>')}</th>`
      )
      .join('');
    const trHtml = blk.rows
      .map((row) => {
        const tds = blk.columns
          .map(
            (_col, idx) =>
              `<td class="px-2 py-1 border-b opacity-90" style="border-color: var(--hairline);">${escapeMarkdownHtml(row[idx] ?? '').replace(/\n/g, '<br>')}</td>`
          )
          .join('');
        return `<tr>${tds}</tr>`;
      })
      .join('');
    return `<div class="overflow-x-auto rounded-lg border my-0.5" style="border-color: var(--hairline);"><table class="w-full text-[10.5px] border-collapse"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table></div>`;
  }

  if (blk.type === 'actions') {
    const allowGmEntities = Boolean(state?.role === 'gm' && !forPlayerPreview);
    const chips = blk.items
      .map((it) =>
        it.kind === 'roll'
          ? renderActionRollChipHtml(it, interactive)
          : renderActionRefChipHtml(it, state, { interactive, allowGmEntities })
      )
      .filter(Boolean);
    if (!chips.length) {
      return '<span class="opacity-45 italic">Sin acciones</span>';
    }
    return `<div class="flex flex-wrap gap-1.5" data-journal-actions-block="1">${chips.join('')}</div>`;
  }

  return renderJournalBlockBodyHtml(blk.body, { state, interactive });
}

export function collectJournalRefCandidates(state, kind = 'note') {
  const isGm = state?.role === 'gm';
  const k = String(kind || 'note').trim().toLowerCase();
  const names = new Set();
  const addName = (val) => {
    const clean = String(val || '').trim();
    if (clean) names.add(clean);
  };

  if (k === 'note') {
    const j = state?.journal || {};
    if (isGm) {
      (j.gmNotes || []).forEach((n) => addName(n?.title));
    } else {
      const selfSeat = typeof Service.getSelfSeatKey === 'function' ? Service.getSelfSeatKey() : '';
      const pj = selfSeat ? j.playerJournals?.[selfSeat] : null;
      (pj?.notes || []).forEach((n) => addName(n?.title));
      const reveals =
        state?.isHostGm && Array.isArray(j.gmNotes) && j.gmNotes.length > 0
          ? Selector.extractJournalForSeat(state, selfSeat).receivedReveals
          : (j.receivedReveals || []);
      reveals.forEach((r) => addName(r?.title));
    }
  } else if (isGm && k === 'actor') {
    (state?.tokens || []).forEach((t) => addName(t?.name));
    COMPENDIUM_ACTORS.forEach((a) => addName(a?.name));
    (state?.customCompendium?.actors || []).forEach((a) => addName(a?.name));
  } else if (isGm && k === 'item') {
    COMPENDIUM_ITEMS.forEach((it) => addName(it?.name));
    (state?.customCompendium?.items || []).forEach((it) => addName(it?.name));
  } else if (isGm && k === 'scene') {
    COMPENDIUM_MAPS.forEach((m) => addName(m?.name));
    (state?.customCompendium?.maps || []).forEach((m) => addName(m?.name));
  }

  return Array.from(names).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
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
  } else if (action === 'list') {
    const inner = sel || 'Elemento';
    const prefix = start > 0 && val[start - 1] !== '\n' ? '\n' : '';
    insert = `${prefix}- ${inner.replace(/\n/g, '\n- ')}`;
    cursorDelta = insert.length;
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

export async function executeJournalRichTextAction(ctx, { type, formula = '', label = '', refKind = 'auto', refName = '', tok = null } = {}) {
  const state = Service.state;
  if (type === 'roll') {
    const cleanFormula = String(formula || '').trim();
    if (!cleanFormula) return false;
    const targetTok = tok || (state.tokens || []).find((t) => t && t.id === state.selectedTokenId) || null;
    const res = Service.armFormulaToHand?.(cleanFormula, targetTok, { label: label || cleanFormula });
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

export function bindJournalRichTextActions(ctx, container, { tok = null } = {}) {
  if (!container) return;
  container.querySelectorAll('[data-journal-roll]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      executeJournalRichTextAction(ctx, {
        type: 'roll',
        formula: btn.dataset.journalRoll || '',
        label: btn.dataset.journalRollLabel || '',
        tok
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
