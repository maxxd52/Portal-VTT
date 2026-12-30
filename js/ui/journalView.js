/* ==========================================================================
   JOURNAL VIEW: DIARIO UNIFICADO ESTILO APPLE (LISTA, LECTURA Y BORRADOR)
   ========================================================================== */

import { Selector } from '../core/selector.js?v=20261227a1';
import { Service } from '../core/service.js?v=20261227a1';
import { buildFolderTree, normalizeFolderPath } from '../utils/compendiumFolderTree.js?v=20261227a1';
import {
  createEmptyJournalBlock,
  extractJournalBlockSearchText,
  normalizeJournalBlock
} from '../utils/journalBlockModel.js?v=20261227a1';
import { makeSystemPackageFilename } from '../utils/systemPackageModel.js?v=20261227a1';
import {
  bindJournalBlockEditorEvents,
  buildJournalAddBlockBarHtml,
  buildVisualEditBlockHtml,
  syncJournalDraftBlocksFromDom
} from './journalBlockEditorView.js?v=20261227a1';
import {
  bindJournalRichTextActions,
  renderJournalBlockHtml
} from './journalRichTextView.js?v=20261227a1';

const ICON_EYE_SVG = '<svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/></svg>';
const ICON_EDIT_SVG = '<svg class="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const ICON_TRASH_SVG = '<svg class="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';
const ICON_CAMERA_SVG = '<svg class="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>';

function resolveJournalScopeData(state) {
  const isGm = state.role === 'gm';
  const j = Service.ensureJournalState();
  if (isGm) {
    const notes = (j.gmNotes || []).map((n) => ({ ...n, _kind: 'gm' }));
    const folderSet = new Set(j.gmFolders || []);
    notes.forEach((n) => { if (n.folder) folderSet.add(n.folder); });
    return { isGm: true, folders: Array.from(folderSet), notes, reveals: [], pj: null };
  }
  const selfSeat = Service.getSelfSeatKey();
  const pj = Service.ensurePlayerJournal(selfSeat) || { folders: [], notes: [], revealedAnnotations: {} };
  const reveals =
    state.isHostGm && Array.isArray(j.gmNotes) && j.gmNotes.length > 0
      ? Selector.extractJournalForSeat(state, selfSeat).receivedReveals
      : (j.receivedReveals || []);
  const ownNotes = (pj.notes || []).map((n) => ({ ...n, _kind: 'player' }));
  const revNotes = reveals.map((r) => {
    const ann = pj.revealedAnnotations?.[r.id] || { folder: '', blocks: [] };
    return {
      ...r,
      folder: ann.folder || r.gmFolder || '',
      _kind: 'revealed',
      _annotBlocks: Array.isArray(ann.blocks) ? ann.blocks : []
    };
  });
  const folderSet = new Set(pj.folders || []);
  [...ownNotes, ...revNotes].forEach((n) => { if (n.folder) folderSet.add(n.folder); });
  return { isGm: false, folders: Array.from(folderSet), notes: [...revNotes, ...ownNotes], reveals: revNotes, pj };
}

function buildImageGalleryHtml(esc, currentMediaId) {
  const images = Service.getAvailableTableImagesForCurrentRole();
  if (!images.length) {
    return '<div class="text-[10.5px] opacity-60 text-center py-2">No hay imágenes visibles en la mesa todavía.</div>';
  }
  return `<div class="grid grid-cols-3 gap-1.5 max-h-36 overflow-y-auto p-1">${images
    .map(
      (img) => `<button type="button" data-journal-select-media="${esc(img.mediaId)}" class="portal-subpanel rounded-xl p-1 flex flex-col items-center gap-1 hover:opacity-100 transition-all ${img.mediaId === currentMediaId ? 'ring-2' : 'opacity-85'}" style="${img.mediaId === currentMediaId ? 'border-color: var(--accent-primary);' : ''}" title="${esc(img.label)}"><img src="${esc(img.url)}" alt="${esc(img.label)}" class="w-12 h-12 object-contain rounded-lg" /><span class="text-[9.5px] truncate max-w-full">${esc(img.label)}</span></button>`
    )
    .join('')}</div>`;
}

function buildReadBlockHtml(esc, blk, isGm, state) {
  const vis = blk.visibility || 'private';
  const allowedCount = Array.isArray(blk.allowedSeatKeys) ? blk.allowedSeatKeys.length : 0;
  const visText =
    vis === 'all' ? 'Todos' : vis === 'players' ? (allowedCount ? `Elegidos (${allowedCount})` : 'Elegidos') : 'Privado';
  const gmActions = isGm
    ? `<div class="flex items-center gap-1 shrink-0">
        <span class="px-1.5 py-0.2 rounded-full text-[9px] font-semibold ${vis === 'private' ? 'portal-panel opacity-65' : 'portal-btn-accent'}">${visText}</span>
        <button type="button" data-journal-flash-blk="${esc(blk.id)}" class="portal-btn portal-subpanel w-6 h-6 p-0 rounded-full opacity-80 hover:opacity-100" title="Mostrar solo este bloque a la mesa (efímero)">${ICON_EYE_SVG}</button>
      </div>`
    : '';
  const showHeader = Boolean(blk.heading || isGm);
  const bodyHtml = renderJournalBlockHtml(blk, { state, interactive: true });
  return `<div class="portal-subpanel rounded-xl px-2.5 py-2 flex flex-col gap-1">
    ${
      showHeader
        ? `<div class="flex items-center justify-between gap-2">${blk.heading ? `<span class="text-[11.5px] font-semibold leading-snug truncate">${esc(blk.heading)}</span>` : '<span class="text-[10px] opacity-45">Bloque</span>'}${gmActions}</div>`
        : ''
    }
    <div class="text-[11.5px] leading-relaxed break-words">${bodyHtml}</div>
  </div>`;
}

function buildEditBlockHtml(esc, blk, idx, { isGm = false, state = Service.state } = {}) {
  return buildVisualEditBlockHtml(esc, blk, idx, { isGm, state });
}

function buildRevealedNoteHtml(ctx, esc, activeNote, headerHtml) {
  const imgUrl = Service.resolveMediaUrl?.(activeNote.mediaId, activeNote.imageUrl) || activeNote.imageUrl || '';
  const annotBlocks = activeNote._annotBlocks || [];
  const draft = ctx.journalAnnotDraft && ctx.journalAnnotDraft.gmNoteId === activeNote.id ? ctx.journalAnnotDraft : null;
  const isAddingNew = Boolean(draft && !draft.blockId);

  const buildAnnotDraftCard = () => `<div class="portal-subpanel rounded-xl p-2 flex flex-col gap-1.5" style="border-color: var(--accent-primary);">
    <input type="text" data-annot-draft-heading="1" data-journal-keep-focus="1" value="${esc(draft.heading)}" placeholder="Subtítulo..." class="portal-input px-2 py-1 text-[11px] font-semibold" />
    <textarea rows="2" data-annot-draft-body="1" data-journal-keep-focus="1" placeholder="Escribir apunte personal..." class="portal-input px-2 py-1 text-[11px] resize-y min-h-[48px]">${esc(draft.body)}</textarea>
    <div class="flex items-center justify-end gap-1.5">
      <button type="button" data-annot-draft-cancel="1" class="portal-btn portal-subpanel px-2.5 py-0.5 rounded-full text-[10px] font-semibold">Cancelar</button>
      <button type="button" data-annot-draft-save="1" class="portal-btn portal-btn-accent px-2.5 py-0.5 rounded-full text-[10px] font-semibold">Guardar</button>
    </div>
  </div>`;

  const annotListHtml = annotBlocks.length
    ? annotBlocks
        .map((ab) => {
          if (draft && draft.blockId === ab.id) return buildAnnotDraftCard();
          return `<div class="portal-subpanel rounded-xl px-2.5 py-2 flex flex-col gap-1">
            <div class="flex items-center justify-between gap-2">
              ${ab.heading ? `<span class="text-[11px] font-semibold leading-snug truncate">${esc(ab.heading)}</span>` : '<span class="text-[10px] opacity-45">Apunte</span>'}
              <div class="flex items-center gap-1 shrink-0">
                <button type="button" data-annot-edit="${esc(ab.id)}" data-annot-gm="${esc(activeNote.id)}" class="portal-btn portal-subpanel w-6 h-6 p-0 rounded-full opacity-80 hover:opacity-100" title="Editar apunte">${ICON_EDIT_SVG}</button>
                <button type="button" data-annot-del="${esc(ab.id)}" data-annot-gm="${esc(activeNote.id)}" class="portal-btn portal-subpanel w-6 h-6 p-0 rounded-full text-rose-400 text-[10px]" title="Eliminar apunte">✕</button>
              </div>
            </div>
            <div class="text-[11px] leading-relaxed break-words">${renderJournalBlockHtml(ab, { state: Service.state, interactive: true })}</div>
          </div>`;
        })
        .join('')
    : (!isAddingNew ? '<div class="text-[10.5px] opacity-55 text-center py-2">Agrega tus propios apuntes debajo de la nota del DJ.</div>' : '');

  return `${headerHtml}
    <div class="portal-subpanel rounded-xl p-2.5 flex flex-col gap-2 shrink-0">
      <strong class="text-sm font-bold leading-snug">${esc(activeNote.title)}</strong>
      ${imgUrl ? `<div class="rounded-xl overflow-hidden bg-black/35 flex items-center justify-center max-h-44 p-1.5 shrink-0"><img src="${esc(imgUrl)}" alt="${esc(activeNote.title)}" class="max-h-40 object-contain rounded-lg" /></div>` : ''}
      <input type="text" data-journal-rev-folder="${esc(activeNote.id)}" data-journal-keep-focus="1" value="${esc(activeNote.folder || '')}" placeholder="Clasificar en mi carpeta..." class="portal-input px-2.5 py-1 text-[11px]" />
      <div class="flex flex-col gap-1.5 pt-1">
        ${(activeNote.blocks || [])
          .map(
            (b) => `<div class="portal-panel rounded-xl p-2.5 flex flex-col gap-1">${b.heading ? `<span class="font-semibold text-[11px]">${esc(b.heading)}</span>` : ''}<div class="text-[11px] leading-relaxed break-words">${renderJournalBlockHtml(b, { state: Service.state, interactive: true })}</div></div>`
          )
          .join('')}
      </div>
    </div>
    <div class="flex flex-col gap-1.5 pt-1 shrink-0">
      <div class="flex items-center justify-between">
        <span class="text-[10.5px] font-semibold uppercase tracking-wider opacity-70">Mis apuntes</span>
        <button type="button" data-journal-add-annot="${esc(activeNote.id)}" class="portal-btn ${isAddingNew ? 'portal-btn-accent' : 'portal-subpanel'} px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold">+ Apunte</button>
      </div>
      ${annotListHtml}
      ${isAddingNew ? buildAnnotDraftCard() : ''}
    </div>`;
}

function buildDetailHtml(ctx, esc, scopeData, activeNote) {
  const isGm = scopeData.isGm;
  const isRevealed = activeNote._kind === 'revealed';
  const isDraft = activeNote._kind === 'draft';
  const imgUrl = Service.resolveMediaUrl?.(activeNote.mediaId, activeNote.imageUrl) || activeNote.imageUrl || '';

  if (isRevealed) {
    const revHeaderHtml = `<div class="flex items-center justify-between gap-1.5 pb-1.5 border-b shrink-0" style="border-color: var(--hairline);">
      <button type="button" data-journal-back="1" class="portal-btn portal-subpanel px-2.5 py-1 rounded-full text-[11px] font-semibold">← Notas</button>
      <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold portal-subpanel opacity-85">Compartida · Solo lectura</span>
    </div>`;
    return buildRevealedNoteHtml(ctx, esc, activeNote, revHeaderHtml);
  }

  if (!isDraft) {
    const blocksReadHtml = (activeNote.blocks || []).length
      ? (activeNote.blocks || []).map((blk) => buildReadBlockHtml(esc, blk, isGm, Service.state)).join('')
      : '<div class="text-[11px] opacity-55 text-center py-4">Nota vacía. Pulsa <b>Editar</b> para escribir.</div>';

    const readHeaderHtml = `<div class="flex items-center justify-between gap-1.5 pb-1.5 border-b shrink-0" style="border-color: var(--hairline);">
      <button type="button" data-journal-back="1" class="portal-btn portal-subpanel px-2.5 py-1 rounded-full text-[11px] font-semibold">← Notas</button>
      <div class="flex items-center gap-1">
        ${isGm ? `<button type="button" data-journal-open-share="1" class="portal-btn portal-btn-accent px-2.5 py-1 rounded-full text-[10.5px] font-semibold gap-1" title="Compartir o revocar esta nota en el Diario de jugadores">${ICON_EYE_SVG}<span>Compartir</span></button>` : ''}
        <button type="button" data-journal-start-edit="1" class="portal-btn portal-subpanel px-2.5 py-1 rounded-full text-[10.5px] font-semibold gap-1" title="Editar nota">${ICON_EDIT_SVG}<span>Editar</span></button>
        <button type="button" data-journal-delete-note="${esc(activeNote.id)}" class="portal-btn portal-subpanel w-6 h-6 p-0 rounded-full text-rose-400/80 hover:text-rose-400" title="Eliminar nota" aria-label="Eliminar nota">${ICON_TRASH_SVG}</button>
      </div>
    </div>`;

    return `${readHeaderHtml}
      <div class="flex flex-col gap-1 pt-0.5 shrink-0">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-sm font-bold leading-snug break-words">${esc(activeNote.title || 'Sin título')}</h3>
          ${activeNote.folder ? `<span class="px-2 py-0.5 rounded-full text-[9.5px] font-semibold portal-subpanel opacity-80 shrink-0">${esc(activeNote.folder)}</span>` : ''}
        </div>
      </div>
      ${imgUrl ? `<div class="relative rounded-xl overflow-hidden bg-black/35 flex items-center justify-center max-h-44 p-1.5 shrink-0"><img src="${esc(imgUrl)}" alt="${esc(activeNote.title)}" class="max-h-40 object-contain rounded-lg" />${isGm ? `<button type="button" data-journal-flash-img="1" class="portal-btn portal-subpanel w-6 h-6 p-0 rounded-full absolute top-1.5 right-1.5 opacity-90 hover:opacity-100" title="Mostrar solo esta imagen a la mesa (efímero)">${ICON_EYE_SVG}</button>` : ''}</div>` : ''}
      <div class="flex flex-col gap-1.5 shrink-0">${blocksReadHtml}</div>`;
  }

  const folderOptionsHtml = scopeData.folders.map((f) => `<option value="${esc(f)}"></option>`).join('');
  const showImageBox = Boolean(imgUrl || ctx.journalImagePickerOpen);
  const imageSectionHtml = showImageBox
    ? `<div class="portal-subpanel rounded-xl p-2 flex flex-col gap-1.5 shrink-0">
        <div class="flex items-center justify-between gap-1.5 flex-wrap">
          <div class="flex items-center gap-1.5 min-w-0">
            ${imgUrl ? `<img src="${esc(imgUrl)}" alt="" class="w-9 h-9 object-contain rounded-lg bg-black/30 shrink-0" />` : ''}
            <button type="button" data-journal-pick-media="1" class="portal-btn portal-subpanel px-2 py-1 rounded-lg text-[10.5px] font-semibold">${ctx.journalImagePickerOpen ? 'Cerrar galería' : 'Tokens / Mesa'}</button>
            <button type="button" data-journal-capture-view="1" class="portal-btn portal-subpanel px-2 py-1 rounded-lg text-[10.5px] font-semibold gap-1" title="Guardar foto superior de lo que ves ahora en la mesa">${ICON_CAMERA_SVG}<span>Capturar vista</span></button>
          </div>
          ${imgUrl ? `<button type="button" data-journal-clear-media="1" class="portal-btn portal-subpanel px-2 py-1 rounded-lg text-[10px] opacity-75 hover:opacity-100">Quitar</button>` : ''}
        </div>
        ${
          isGm && ctx.journalImagePickerOpen
            ? `<div class="flex items-center gap-1.5 pt-0.5"><input type="url" data-journal-gm-img-url="1" data-journal-keep-focus="1" placeholder="Pegar URL de imagen (solo DJ)..." class="portal-input px-2 py-1 text-[10.5px] flex-1 min-w-0" /><label class="portal-btn portal-subpanel px-2 py-1 rounded-lg text-[10.5px] cursor-pointer shrink-0">Subir<input type="file" data-journal-gm-img-file="1" accept="image/*" class="hidden" /></label></div>`
            : ''
        }
        ${ctx.journalImagePickerOpen ? buildImageGalleryHtml(esc, activeNote.mediaId) : ''}
      </div>`
    : `<div class="flex items-center gap-1.5 flex-wrap shrink-0"><button type="button" data-journal-pick-media="1" class="portal-btn portal-subpanel px-2.5 py-1 rounded-full text-[10.5px] opacity-85 hover:opacity-100">+ Imagen de mesa</button><button type="button" data-journal-capture-view="1" class="portal-btn portal-subpanel px-2.5 py-1 rounded-full text-[10.5px] opacity-85 hover:opacity-100 gap-1" title="Guardar foto superior de lo que ves ahora en la mesa">${ICON_CAMERA_SVG}<span>Capturar vista</span></button></div>`;

  const blocksEditHtml = (activeNote.blocks || [])
    .map((blk, idx) => buildEditBlockHtml(esc, blk, idx, { isGm, state: Service.state }))
    .join('');
  const editHeaderHtml = `<div class="flex items-center justify-between gap-1.5 pb-1.5 border-b shrink-0" style="border-color: var(--hairline);">
    <button type="button" data-journal-cancel-draft="1" class="portal-btn portal-subpanel px-2.5 py-1 rounded-full text-[11px] font-semibold">Cancelar</button>
    <button type="button" data-journal-save-draft="1" class="portal-btn portal-btn-accent px-3 py-1 rounded-full text-[10.5px] font-semibold" title="Guardar nota en el Diario">Guardar</button>
  </div>`;

  return `${editHeaderHtml}
    <div class="flex flex-col gap-1.5 shrink-0">
      <input type="text" data-journal-note-title="${esc(activeNote.id)}" data-journal-keep-focus="1" value="${esc(activeNote.title)}" placeholder="Título de la nota..." class="portal-input px-2.5 py-1.5 text-xs font-bold" />
      <input type="text" list="journalFolderDatalist" data-journal-note-folder="${esc(activeNote.id)}" data-journal-keep-focus="1" value="${esc(activeNote.folder || '')}" placeholder="Carpeta (opcional: PNJs, Pistas...)" class="portal-input px-2.5 py-1 text-[11px]" />
      <datalist id="journalFolderDatalist">${folderOptionsHtml}</datalist>
    </div>
    ${imageSectionHtml}
    <div class="flex flex-col gap-1.5 shrink-0">
      <div class="flex items-center justify-between gap-1.5 flex-wrap">
        <span class="text-[10.5px] font-semibold uppercase tracking-wider opacity-65">Bloques</span>
        ${buildJournalAddBlockBarHtml()}
      </div>
      ${blocksEditHtml}
    </div>`;
}

export const JournalViewMethods = {
  journalFilterFolder: '',
  journalExpandedFolders: new Set(),
  journalSearchQuery: '',
  journalImagePickerOpen: false,
  journalDraftNote: null,
  journalAnnotDraft: null,
  _activeJournalDrag: null,
  _draftBlockSeq: 1,
  _suppressJournalRender: false,

  bindJournalEvents() {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('dragend', () => {
        this._activeJournalDrag = null;
      });
    }
    let journalBackdropPointerDown = false;
    this.els.journalEditorModal?.addEventListener('pointerdown', (e) => {
      journalBackdropPointerDown = e.target === this.els.journalEditorModal;
    });
    this.els.journalEditorModal?.addEventListener('click', (e) => {
      const shouldClose = journalBackdropPointerDown && e.target === this.els.journalEditorModal;
      journalBackdropPointerDown = false;
      if (shouldClose) this.cancelDraftJournalNote();
    });

    this.els.btnNewJournalFolder?.addEventListener('click', () => {
      const form = this.els.journalFolderForm;
      if (!form) return;
      const open = form.classList.contains('hidden');
      form.classList.toggle('hidden', !open);
      form.classList.toggle('flex', open);
      this.els.btnNewJournalFolder?.classList.toggle('portal-btn-accent', open);
      if (open) this.els.inpNewJournalFolder?.focus();
    });

    this.els.journalFolderForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const rawName = this.els.inpNewJournalFolder?.value.trim() || '';
      if (!rawName) return;
      const fullPath = normalizeFolderPath(rawName);
      if (!fullPath) return;
      Service.createJournalFolder(fullPath);
      if (!(this.journalExpandedFolders instanceof Set)) this.journalExpandedFolders = new Set();
      let acc = '';
      for (const seg of fullPath.split('/')) {
        acc = acc ? `${acc}/${seg}` : seg;
        this.journalExpandedFolders.add(acc);
      }
      if (this.els.inpNewJournalFolder) this.els.inpNewJournalFolder.value = '';
      this.els.journalFolderForm.classList.add('hidden');
      this.els.journalFolderForm.classList.remove('flex');
      this.els.btnNewJournalFolder?.classList.remove('portal-btn-accent');
      this.renderJournal(Service.state);
      this.showActionToast(`Carpeta "${fullPath}" creada en el Diario.`);
    });

    this.els.btnNewJournalNote?.addEventListener('click', () => {
      const isCreatingNew = Boolean(this.journalDraftNote && !this.journalDraftNote._editingNoteId);
      if (isCreatingNew) {
        this.cancelDraftJournalNote();
        return;
      }
      if (this.els.journalFolderForm) {
        this.els.journalFolderForm.classList.add('hidden');
        this.els.journalFolderForm.classList.remove('flex');
      }
      this.els.btnNewJournalFolder?.classList.remove('portal-btn-accent');
      const folder = this.journalFilterFolder && this.journalFilterFolder !== '__revealed__' ? this.journalFilterFolder : '';
      Service.activeJournalNoteId = '';
      Service.activeJournalNoteKind = '';
      this.journalDraftNote = {
        id: '__draft__',
        _kind: 'draft',
        _editingNoteId: '',
        title: '',
        folder,
        mediaId: '',
        imageUrl: '',
        _pendingSnapshotDataUrl: '',
        _pendingSnapshotLabel: '',
        blocks: [
          createEmptyJournalBlock('text', {
            id: `draft_blk_${this._draftBlockSeq++}`,
            visibility: Service.state.role === 'gm' ? 'private' : 'all',
            allowedSeatKeys: []
          })
        ]
      };
      this.journalImagePickerOpen = false;
      this.renderJournal(Service.state);
    });
  },

  startEditJournalNote(note) {
    if (!note || note._kind === 'revealed') return;
    this.journalDraftNote = {
      id: note.id,
      _kind: 'draft',
      _editingNoteId: note.id,
      title: String(note.title || ''),
      folder: String(note.folder || ''),
      mediaId: String(note.mediaId || ''),
      imageUrl: String(note.imageUrl || ''),
      _pendingSnapshotDataUrl: '',
      _pendingSnapshotLabel: '',
      blocks: (Array.isArray(note.blocks) && note.blocks.length
        ? note.blocks
        : [createEmptyJournalBlock('text', { id: `draft_blk_${this._draftBlockSeq++}` })]
      ).map((b) =>
        normalizeJournalBlock(b, {
          idFactory: () => `draft_blk_${this._draftBlockSeq++}`,
          includeVisibility: true
        })
      )
    };
    this.journalImagePickerOpen = false;
    this.renderJournal(Service.state);
  },

  cancelDraftJournalNote() {
    const editingId = this.journalDraftNote?._editingNoteId || '';
    this.journalDraftNote = null;
    this.journalImagePickerOpen = false;
    if (editingId) {
      Service.activeJournalNoteId = editingId;
      Service.activeJournalNoteKind = Service.state.role === 'gm' ? 'gm' : 'player';
    } else {
      Service.activeJournalNoteId = '';
      Service.activeJournalNoteKind = '';
    }
    this.renderJournal(Service.state);
  },

  _syncDraftInputsFromDom() {
    const draft = this.journalDraftNote;
    const content = this.els?.journalEditorModalBody || this.els?.journalContent;
    if (!draft || !content) return;
    const titleInp = content.querySelector('[data-journal-note-title]');
    if (titleInp) draft.title = titleInp.value;
    const folderInp = content.querySelector('[data-journal-note-folder]');
    if (folderInp) draft.folder = folderInp.value;
    syncJournalDraftBlocksFromDom(draft, content);
  },

  saveDraftJournalNote() {
    const draft = this.journalDraftNote;
    if (!draft) return null;
    this._syncDraftInputsFromDom();
    const cleanTitle = String(draft.title || '').trim() || 'Nueva nota';
    const cleanFolder = String(draft.folder || '').trim();
    const editingId = draft._editingNoteId || '';

    let savedNote = null;
    if (editingId) {
      const patch = {
        title: cleanTitle,
        folder: cleanFolder,
        blocks: draft.blocks
      };
      if (!draft._pendingSnapshotDataUrl) {
        patch.mediaId = draft.mediaId || '';
        patch.imageUrl = draft.imageUrl || '';
      }
      savedNote = Service.updateJournalNote(editingId, patch);
    } else {
      savedNote = Service.createJournalNote({
        title: cleanTitle,
        folder: cleanFolder,
        mediaId: draft.mediaId || '',
        imageUrl: draft._pendingSnapshotDataUrl ? '' : draft.imageUrl || '',
        blocks: draft.blocks
      });
    }
    if (!savedNote) return null;

    if (draft._pendingSnapshotDataUrl) {
      Service.attachTableSnapshotToJournalNote(
        savedNote.id,
        draft._pendingSnapshotDataUrl,
        draft._pendingSnapshotLabel || savedNote.title
      );
    }

    this.journalDraftNote = null;
    Service.activeJournalNoteId = savedNote.id;
    Service.activeJournalNoteKind = Service.state.role === 'gm' ? 'gm' : 'player';
    this.journalImagePickerOpen = false;
    this.renderJournal(Service.state);
    return savedNote;
  },

  toggleRevealedAnnotDraft(gmNoteId, blockId = '') {
    const gid = String(gmNoteId || '');
    const bid = String(blockId || '');
    if (this.journalAnnotDraft && this.journalAnnotDraft.gmNoteId === gid && this.journalAnnotDraft.blockId === bid) {
      this.journalAnnotDraft = null;
      this.renderJournal(Service.state);
      return;
    }
    if (bid) {
      const scope = resolveJournalScopeData(Service.state);
      const rev = scope.notes.find((n) => n._kind === 'revealed' && n.id === gid);
      const existing = rev?._annotBlocks?.find((b) => b.id === bid);
      if (!existing) return;
      this.journalAnnotDraft = { gmNoteId: gid, blockId: bid, heading: String(existing.heading || ''), body: String(existing.body || '') };
    } else {
      this.journalAnnotDraft = { gmNoteId: gid, blockId: '', heading: '', body: '' };
    }
    this.renderJournal(Service.state);
  },

  cancelRevealedAnnotDraft() {
    this.journalAnnotDraft = null;
    this.renderJournal(Service.state);
  },

  saveRevealedAnnotDraft() {
    const draft = this.journalAnnotDraft;
    if (!draft) return null;
    const content = this.els?.journalContent;
    if (content) {
      const h = content.querySelector('[data-annot-draft-heading]');
      if (h) draft.heading = h.value;
      const b = content.querySelector('[data-annot-draft-body]');
      if (b) draft.body = b.value;
    }
    const res = draft.blockId
      ? Service.updateRevealedNoteAnnotationBlock(draft.gmNoteId, draft.blockId, { heading: draft.heading, body: draft.body })
      : Service.addRevealedNoteAnnotationBlock(draft.gmNoteId, { heading: draft.heading, body: draft.body });
    this.journalAnnotDraft = null;
    this.renderJournal(Service.state);
    return res;
  },

  buildJournalDraftHtml(state) {
    if (!this.journalDraftNote) return '';
    const esc = (s) => this.escapeHtml(s);
    const scope = resolveJournalScopeData(state);
    return buildDetailHtml(this, esc, scope, this.journalDraftNote);
  },

  buildJournalInnerHtml(state) {
    const esc = (s) => this.escapeHtml(s);
    const scope = resolveJournalScopeData(state);
    if (this.journalDraftNote && !this.els?.journalEditorModalBody) {
      return buildDetailHtml(this, esc, scope, this.journalDraftNote);
    }
    const activeId = Service.activeJournalNoteId;
    const activeKind = Service.activeJournalNoteKind;
    const activeNote = activeId
      ? scope.notes.find((n) => n.id === activeId && (!activeKind || n._kind === activeKind))
      : null;

    if (activeNote) {
      return buildDetailHtml(this, esc, scope, activeNote);
    }

    const q = (this.journalSearchQuery || '').toLowerCase().trim();
    const isRevealedFilter = this.journalFilterFolder === '__revealed__';
    const expanded = this.journalExpandedFolders instanceof Set ? this.journalExpandedFolders : new Set();

    const filtered = scope.notes.filter((n) => {
      if (isRevealedFilter && n._kind !== 'revealed') return false;
      if (!q) return true;
      return (
        (n.title || '').toLowerCase().includes(q) ||
        (n.folder || '').toLowerCase().includes(q) ||
        (n.blocks || []).some((b) => extractJournalBlockSearchText(b).toLowerCase().includes(q))
      );
    });

    const revealedFilterHtml = !scope.isGm && scope.reveals.length
      ? `<div class="flex flex-wrap items-center gap-1 shrink-0">
          <button type="button" data-journal-folder="" class="portal-btn px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold ${!isRevealedFilter ? 'portal-btn-accent' : 'portal-subpanel opacity-80'}">Todas</button>
          <button type="button" data-journal-folder="__revealed__" class="portal-btn px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold ${isRevealedFilter ? 'portal-btn-accent' : 'portal-subpanel opacity-80'}">Del DJ (${scope.reveals.length})</button>
        </div>`
      : '';

    const renderNoteCard = (n) => {
      const imgUrl = Service.resolveMediaUrl?.(n.mediaId, n.imageUrl) || n.imageUrl || '';
      const blkCount = Array.isArray(n.blocks) ? n.blocks.length : 0;
      const isShared = Boolean(n.revealedTo?.all || n.revealedTo?.seatKeys?.length);
      const badge =
        n._kind === 'revealed'
          ? '<span class="px-1.5 py-0.2 rounded-full text-[9px] font-semibold portal-btn-accent shrink-0">DJ</span>'
          : scope.isGm && isShared
            ? '<span class="px-1.5 py-0.2 rounded-full text-[9px] font-semibold portal-subpanel shrink-0">Compartida</span>'
            : '';
      const pinDragAttr =
        scope.isGm && n._kind === 'gm'
          ? `data-drag-spec="journal:${esc(n.id)}" title="Clic para abrir · Arrastrar a carpeta o al mapa para fijar pin"`
          : 'title="Clic para abrir · Arrastrar a una carpeta"';
      return `<div role="button" tabindex="0" draggable="true" data-journal-drag-id="${esc(n.id)}" data-journal-drag-kind="${esc(n._kind)}" data-journal-open-note="${esc(n.id)}" data-journal-open-kind="${esc(n._kind)}" ${pinDragAttr} class="portal-subpanel portal-comp-card rounded-xl p-1.5 pl-2 pr-2.5 flex items-center justify-between gap-2 text-left ${scope.isGm && n._kind === 'gm' ? 'cursor-grab' : 'cursor-pointer'} w-full">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          ${imgUrl ? `<img src="${esc(imgUrl)}" alt="" class="w-9 h-9 rounded-lg object-contain bg-black/30 shrink-0" />` : '<div class="w-9 h-9 rounded-lg bg-black/25 flex items-center justify-center text-xs opacity-60 shrink-0">📖</div>'}
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5"><span class="font-semibold text-xs truncate">${esc(n.title)}</span>${badge}</div>
            <div class="text-[10px] opacity-60 truncate">${blkCount} ${blkCount === 1 ? 'bloque' : 'bloques'}</div>
          </div>
        </div>
        <span class="text-xs opacity-45 shrink-0">›</span>
      </div>`;
    };

    const tree = isRevealedFilter
      ? []
      : buildFolderTree(scope.folders, filtered, (n) => n.folder || '');

    const renderFolderNode = (node) => {
      if (q && node.totalCount === 0 && !node.path.toLowerCase().includes(q)) return '';
      const isOpen = Boolean(q) || expanded.has(node.path);
      const childFoldersHtml = node.children.map(renderFolderNode).join('');
      const directItemsHtml = node.items.map(renderNoteCard).join('');
      const bodyHtml = childFoldersHtml + directItemsHtml;
      return `
        <div class="flex flex-col portal-folder-group rounded-xl transition-colors" data-journal-folder-group="${esc(node.path)}">
          <div data-journal-toggle-folder="${esc(node.path)}" class="group portal-list-row px-2 py-1.5 flex items-center justify-between gap-2 cursor-pointer select-none">
            <div class="flex items-center gap-2 min-w-0">
              <svg class="w-3 h-3 opacity-60 transition-transform ${isOpen ? 'rotate-90' : ''}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4l4 4-4 4" /></svg>
              <svg class="w-3.5 h-3.5 opacity-75 flex-shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.7l1.2 1.5h5.1A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5V4.5z" /></svg>
              <span class="font-semibold text-xs truncate">${esc(node.name)}</span>
              <span class="text-[10px] opacity-50 tabular-nums">${node.totalCount}</span>
            </div>
            <button type="button" data-journal-folder-menu="${esc(node.path)}" class="portal-btn w-5 h-5 p-0 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity" title="Opciones de carpeta">
              <span class="text-xs leading-none">⋯</span>
            </button>
          </div>
          ${
            isOpen
              ? `<div class="pl-3 ml-2 border-l flex flex-col gap-1 py-1" style="border-color: var(--hairline);">
                  ${bodyHtml || '<div class="text-[10px] opacity-45 px-2 py-1.5">Carpeta vacía</div>'}
                </div>`
              : ''
          }
        </div>
      `;
    };

    const folderTreeHtml = tree.map(renderFolderNode).join('');
    const rootNotes = isRevealedFilter
      ? filtered
      : filtered.filter((n) => !normalizeFolderPath(n.folder));
    const rootHtml = rootNotes.map(renderNoteCard).join('');
    const listBodyHtml =
      folderTreeHtml + rootHtml ||
      '<div class="text-[11px] opacity-55 text-center py-6">Sin notas en esta vista. Crea una con el botón <b>+</b>.</div>';

    const portableBarHtml = scope.isGm
      ? `<div class="flex items-center justify-between gap-1.5 pt-2 mt-1 border-t shrink-0" style="border-color: var(--hairline);">
          <button type="button" data-journal-export-pack="1" class="portal-btn portal-subpanel px-2.5 py-1 rounded-full text-[10px] font-semibold flex-1">Exportar Diario</button>
          <label class="portal-btn portal-subpanel px-2.5 py-1 rounded-full text-[10px] font-semibold cursor-pointer flex-1 text-center">Importar Diario<input type="file" data-journal-import-pack="1" accept=".json" class="hidden" /></label>
        </div>`
      : '';

    return `${revealedFilterHtml}<div class="flex items-center gap-1.5 shrink-0"><input type="search" data-journal-search="1" data-journal-keep-focus="1" value="${esc(this.journalSearchQuery)}" placeholder="Buscar en el Diario..." class="portal-input rounded-xl px-3 py-1.5 text-xs flex-1 min-w-0" /></div><div data-journal-tree-list="1" class="flex flex-col gap-1.5 shrink-0">${listBodyHtml}</div>${portableBarHtml}`;
  },

  renderJournal(state) {
    const isCreatingNew = Boolean(this.journalDraftNote && !this.journalDraftNote._editingNoteId);
    this.els.btnNewJournalNote?.classList.toggle('portal-btn-accent', isCreatingNew);
    this.renderJournalEditorModal(state);
    const content = this.els.journalContent;
    if (!content || !state.journalOpen || this._suppressJournalRender) return;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    if (activeEl && content.contains(activeEl) && activeEl.dataset?.journalKeepFocus === '1') {
      return;
    }
    content.innerHTML = this.buildJournalInnerHtml(state);
    this._bindRenderedJournalContent(content, state);
  },

  renderJournalEditorModal(state) {
    const modal = this.els.journalEditorModal;
    const modalBody = this.els.journalEditorModalBody;
    if (!modal || !modalBody) return;
    const wasOpen = modal.classList.contains('is-open');
    const isOpen = Boolean(this.journalDraftNote);
    if (isOpen && !wasOpen) {
      this.closeFloatingOverlays?.();
    }
    modal.classList.toggle('is-open', isOpen);
    if (!isOpen) {
      modalBody.innerHTML = '';
      return;
    }
    if (this._suppressJournalRender) return;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    if (activeEl && modalBody.contains(activeEl) && activeEl.dataset?.journalKeepFocus === '1') {
      return;
    }
    modalBody.innerHTML = this.buildJournalDraftHtml(state);
    this._bindRenderedJournalContent(modalBody, state);
  },

  _bindRenderedJournalContent(content, state) {
    content.querySelectorAll('[data-journal-folder]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.journalFilterFolder = btn.dataset.journalFolder || '';
        this.renderJournal(Service.state);
      });
    });
    const exportJournalPack = (prefix = '') => {
      const cleanPrefix = normalizeFolderPath(prefix);
      const pkgName = cleanPrefix ? `diario-${cleanPrefix.replace(/\//g, '-')}` : 'diario-manual';
      const pkg = Service.exportSystemPackage({
        name: pkgName,
        packageType: 'pack',
        includeCompendium: false,
        includeJournal: true,
        journalFolderPrefix: cleanPrefix
      });
      if (!pkg?.journal?.notes?.length) {
        this.showActionToast('No hay notas para exportar en esta vista.');
        return;
      }
      const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = makeSystemPackageFilename(pkgName, 'pack');
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      this.showActionToast(`Diario exportado (${pkg.journal.notes.length} notas).`);
    };

    const openFolderMenu = (folderPath, cx, cy) => {
      if (!folderPath) return;
      const menuItems = [
        {
          icon: 'plus',
          label: 'Nueva subcarpeta',
          onClick: () => {
            const subName = typeof window !== 'undefined' && typeof window.prompt === 'function'
              ? window.prompt('Nombre de la subcarpeta:', '')
              : '';
            const cleanSub = normalizeFolderPath(subName);
            if (!cleanSub) return;
            const nextPath = `${folderPath}/${cleanSub}`;
            if (!(this.journalExpandedFolders instanceof Set)) this.journalExpandedFolders = new Set();
            this.journalExpandedFolders.add(folderPath);
            Service.createJournalFolder(nextPath);
            this.showActionToast(`Subcarpeta "${cleanSub}" creada.`);
          }
        },
        {
          icon: 'edit',
          label: 'Renombrar carpeta',
          onClick: () => {
            const slashIdx = folderPath.lastIndexOf('/');
            const parentPrefix = slashIdx >= 0 ? folderPath.slice(0, slashIdx) : '';
            const leafName = slashIdx >= 0 ? folderPath.slice(slashIdx + 1) : folderPath;
            const nextName = typeof window !== 'undefined' && typeof window.prompt === 'function'
              ? window.prompt('Nuevo nombre para la carpeta:', leafName)
              : '';
            const cleanInput = normalizeFolderPath(nextName);
            if (!cleanInput) return;
            const cleanNext = parentPrefix && !String(nextName || '').includes('/')
              ? `${parentPrefix}/${cleanInput}`
              : cleanInput;
            if (cleanNext !== folderPath) {
              if (this.journalExpandedFolders instanceof Set && this.journalExpandedFolders.has(folderPath)) {
                this.journalExpandedFolders.delete(folderPath);
                this.journalExpandedFolders.add(cleanNext);
              }
              Service.renameJournalFolder(folderPath, cleanNext);
              this.showActionToast(`Carpeta renombrada a "${cleanNext}".`);
            }
          }
        },
        ...(state.role === 'gm'
          ? [
              {
                icon: 'package',
                label: 'Exportar carpeta',
                onClick: () => exportJournalPack(folderPath)
              }
            ]
          : []),
        {
          icon: 'trash',
          label: 'Eliminar carpeta',
          danger: true,
          onClick: () => Service.deleteJournalFolder(folderPath)
        }
      ];
      this.openListContextMenu?.(cx, cy, folderPath, 'Carpeta', menuItems);
    };

    content.querySelectorAll('[data-journal-toggle-folder]').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-journal-folder-menu]')) return;
        const path = row.dataset.journalToggleFolder;
        if (!path) return;
        if (!(this.journalExpandedFolders instanceof Set)) this.journalExpandedFolders = new Set();
        if (this.journalExpandedFolders.has(path)) this.journalExpandedFolders.delete(path);
        else this.journalExpandedFolders.add(path);
        this.renderJournal(Service.state);
      });
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openFolderMenu(row.dataset.journalToggleFolder, e.clientX, e.clientY);
      });
    });

    content.querySelectorAll('[data-journal-folder-menu]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const rect = btn.getBoundingClientRect();
        openFolderMenu(btn.dataset.journalFolderMenu, rect.right, rect.bottom + 4);
      });
    });

    const treeList = content.querySelector('[data-journal-tree-list]');
    if (treeList) {
      let springTimer = null;
      let springFolder = '';

      const clearDropVisuals = () => {
        if (springTimer) {
          clearTimeout(springTimer);
          springTimer = null;
        }
        springFolder = '';
        treeList.classList.remove('is-root-drop-target');
        treeList.querySelectorAll('.is-folder-drop-target').forEach((el) => el.classList.remove('is-folder-drop-target'));
      };

      const readDragPayload = (e) => {
        if (this._activeJournalDrag) return this._activeJournalDrag;
        try {
          const raw = e.dataTransfer?.getData('application/x-portal-journal-note');
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.id) return parsed;
          }
        } catch (_) {}
        return null;
      };

      treeList.addEventListener('dragstart', (e) => {
        const card = e.target?.closest?.('[data-journal-drag-id]');
        if (!card) return;
        this._activeJournalDrag = {
          id: card.dataset.journalDragId || '',
          kind: card.dataset.journalDragKind || ''
        };
        if (e.dataTransfer) {
          e.dataTransfer.setData('application/x-portal-journal-note', JSON.stringify(this._activeJournalDrag));
        }
      });

      treeList.addEventListener('dragover', (e) => {
        const hasJournalType = Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('application/x-portal-journal-note'));
        if (!this._activeJournalDrag && !hasJournalType) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';

        const folderEl = e.target?.closest?.('[data-journal-folder-group]');
        treeList.querySelectorAll('.is-folder-drop-target').forEach((el) => {
          if (el !== folderEl) el.classList.remove('is-folder-drop-target');
        });
        if (folderEl) {
          treeList.classList.remove('is-root-drop-target');
          folderEl.classList.add('is-folder-drop-target');
          const folderPath = folderEl.dataset.journalFolderGroup || '';
          if (folderPath && !this.journalExpandedFolders?.has(folderPath)) {
            if (springFolder !== folderPath) {
              if (springTimer) clearTimeout(springTimer);
              springFolder = folderPath;
              springTimer = setTimeout(() => {
                if (!(this.journalExpandedFolders instanceof Set)) this.journalExpandedFolders = new Set();
                this.journalExpandedFolders.add(folderPath);
                this.renderJournal(Service.state);
              }, 500);
            }
          } else if (springTimer) {
            clearTimeout(springTimer);
            springTimer = null;
            springFolder = '';
          }
        } else {
          if (springTimer) {
            clearTimeout(springTimer);
            springTimer = null;
            springFolder = '';
          }
          treeList.classList.add('is-root-drop-target');
        }
      });

      treeList.addEventListener('dragleave', (e) => {
        if (!treeList.contains(e.relatedTarget)) {
          clearDropVisuals();
        }
      });

      treeList.addEventListener('drop', (e) => {
        const drag = readDragPayload(e);
        if (!drag || !drag.id) return;
        const folderEl = e.target?.closest?.('[data-journal-folder-group]');
        const targetFolder = folderEl ? (folderEl.dataset.journalFolderGroup || '') : '';
        clearDropVisuals();
        this._activeJournalDrag = null;
        e.preventDefault();
        e.stopPropagation();
        const moved = Service.moveJournalNoteToFolder(drag.id, targetFolder, drag.kind);
        if (moved) {
          if (targetFolder) {
            if (!(this.journalExpandedFolders instanceof Set)) this.journalExpandedFolders = new Set();
            this.journalExpandedFolders.add(targetFolder);
          }
          this.renderJournal(Service.state);
          this.showActionToast(targetFolder ? `Movido a "${targetFolder}".` : 'Movido a la raíz del Diario.');
        }
      });

      treeList.addEventListener('dragend', () => {
        this._activeJournalDrag = null;
        clearDropVisuals();
      });
    }
    content.querySelector('[data-journal-export-pack]')?.addEventListener('click', () => {
      exportJournalPack('');
    });
    content.querySelector('[data-journal-import-pack]')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const res = Service.importSystemPackage(text, { mergeCompendium: true });
        if (!res.ok) {
          this.showActionToast(res.error || 'No se pudo importar el Diario.');
          return;
        }
        this.renderJournal(Service.state);
        this.showActionToast(`Diario importado (${res.importedJournalNotes || 0} notas).`);
      } finally {
        e.target.value = '';
      }
    });
    content.querySelector('[data-journal-search]')?.addEventListener('input', (e) => {
      this.journalSearchQuery = e.target.value;
      this.renderJournal(Service.state);
    });

    content.querySelectorAll('[data-journal-open-note]').forEach((btn) => {
      const openNote = () => {
        this.journalDraftNote = null;
        Service.activeJournalNoteId = btn.dataset.journalOpenNote;
        Service.activeJournalNoteKind = btn.dataset.journalOpenKind || '';
        this.journalImagePickerOpen = false;
        this.renderJournal(Service.state);
      };
      btn.addEventListener('click', openNote);
      if (btn.tagName !== 'BUTTON') {
        btn.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openNote();
          }
        });
      }
    });

    content.querySelector('[data-journal-back]')?.addEventListener('click', () => {
      this.journalDraftNote = null;
      Service.activeJournalNoteId = '';
      Service.activeJournalNoteKind = '';
      this.journalImagePickerOpen = false;
      this.renderJournal(Service.state);
    });
    content.querySelector('[data-journal-cancel-draft]')?.addEventListener('click', () => {
      this.cancelDraftJournalNote();
    });
    content.querySelector('[data-journal-save-draft]')?.addEventListener('click', () => {
      this.saveDraftJournalNote();
    });
    content.querySelector('[data-journal-start-edit]')?.addEventListener('click', () => {
      const scope = resolveJournalScopeData(Service.state);
      const active = scope.notes.find((n) => n.id === Service.activeJournalNoteId && (!Service.activeJournalNoteKind || n._kind === Service.activeJournalNoteKind));
      if (active) this.startEditJournalNote(active);
    });
    content.querySelector('[data-journal-open-share]')?.addEventListener('click', () => {
      if (Service.activeJournalNoteId) this.openJournalShareModal?.(Service.activeJournalNoteId);
    });
    content.querySelector('[data-journal-delete-note]')?.addEventListener('click', (e) => {
      const id = e.currentTarget.dataset.journalDeleteNote;
      this.journalDraftNote = null;
      Service.activeJournalNoteId = '';
      Service.activeJournalNoteKind = '';
      Service.deleteJournalNote(id);
      this.showActionToast('Nota eliminada del Diario.');
    });

    if (this.journalDraftNote) {
      const draft = this.journalDraftNote;
      content.querySelector('[data-journal-note-title]')?.addEventListener('input', (e) => { draft.title = e.target.value; });
      content.querySelector('[data-journal-note-folder]')?.addEventListener('input', (e) => { draft.folder = e.target.value; });
      content.querySelector('[data-journal-pick-media]')?.addEventListener('click', () => {
        this._syncDraftInputsFromDom();
        this.journalImagePickerOpen = !this.journalImagePickerOpen;
        this.renderJournal(Service.state);
      });
      content.querySelector('[data-journal-capture-view]')?.addEventListener('click', () => {
        this._syncDraftInputsFromDom();
        const dataUrl = this.captureTableSnapshotDataUrl?.();
        if (!dataUrl) {
          this.showActionToast('No se pudo capturar la vista actual de la mesa.');
          return;
        }
        if (!dataUrl.startsWith('data:image/webp;base64,') || dataUrl.length > 350000) {
          this.showActionToast('La captura excedió el tamaño permitido.');
          return;
        }
        const timeTag = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        draft.mediaId = '';
        draft.imageUrl = dataUrl;
        draft._pendingSnapshotDataUrl = dataUrl;
        draft._pendingSnapshotLabel = `Vista (${timeTag})`;
        this.journalImagePickerOpen = false;
        this.renderJournal(Service.state);
        this.showActionToast('Vista de mesa capturada en la nota.');
      });
      content.querySelector('[data-journal-clear-media]')?.addEventListener('click', () => {
        this._syncDraftInputsFromDom();
        draft.mediaId = '';
        draft.imageUrl = '';
        draft._pendingSnapshotDataUrl = '';
        draft._pendingSnapshotLabel = '';
        this.renderJournal(Service.state);
      });
      content.querySelectorAll('[data-journal-select-media]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this._syncDraftInputsFromDom();
          this.journalImagePickerOpen = false;
          draft.mediaId = btn.dataset.journalSelectMedia;
          draft.imageUrl = '';
          draft._pendingSnapshotDataUrl = '';
          this.renderJournal(Service.state);
        });
      });
      content.querySelector('[data-journal-gm-img-url]')?.addEventListener('change', (e) => {
        const url = e.target.value.trim();
        if (!url) return;
        this._syncDraftInputsFromDom();
        draft.mediaId = '';
        draft.imageUrl = url;
        draft._pendingSnapshotDataUrl = '';
        this.renderJournal(Service.state);
      });
      content.querySelector('[data-journal-gm-img-file]')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        this._syncDraftInputsFromDom();
        const dataUrl = await Service.compressImageFile(file, 1200, 0.84);
        draft.mediaId = '';
        draft.imageUrl = dataUrl;
        draft._pendingSnapshotDataUrl = '';
        this.renderJournal(Service.state);
      });
      bindJournalBlockEditorEvents(this, content, draft, state);
      return;
    }

    const noteId = Service.activeJournalNoteId;
    if (!noteId) return;

    content.querySelector('[data-journal-flash-img]')?.addEventListener('click', () => {
      Service.flashJournalImage(noteId);
    });
    content.querySelectorAll('[data-journal-flash-blk]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = Service.flashJournalBlock(noteId, btn.dataset.journalFlashBlk);
        if (res?.reason === 'no_player_visible_content') {
          this.showActionToast?.('Este bloque solo contiene referencias del DJ.');
        }
      });
    });

    bindJournalRichTextActions(this, content);

    const commitInline = (fn) => {
      this._suppressJournalRender = true;
      try {
        fn();
      } finally {
        this._suppressJournalRender = false;
      }
    };

    content.querySelector('[data-journal-rev-folder]')?.addEventListener('change', (e) =>
      commitInline(() => Service.setRevealedNotePlayerFolder(noteId, e.target.value))
    );
    content.querySelector('[data-journal-add-annot]')?.addEventListener('click', () => this.toggleRevealedAnnotDraft(noteId, ''));
    content.querySelector('[data-annot-draft-cancel]')?.addEventListener('click', () => this.cancelRevealedAnnotDraft());
    content.querySelector('[data-annot-draft-save]')?.addEventListener('click', () => this.saveRevealedAnnotDraft());
    content.querySelectorAll('[data-annot-edit]').forEach((btn) => {
      btn.addEventListener('click', () => this.toggleRevealedAnnotDraft(btn.dataset.annotGm, btn.dataset.annotEdit));
    });
    content.querySelectorAll('[data-annot-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.journalAnnotDraft?.blockId === btn.dataset.annotDel) this.journalAnnotDraft = null;
        Service.deleteRevealedNoteAnnotationBlock(btn.dataset.annotGm, btn.dataset.annotDel);
      });
    });
  }
};
