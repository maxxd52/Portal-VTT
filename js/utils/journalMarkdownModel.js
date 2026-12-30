/* ==========================================================================
   JOURNAL MARKDOWN MODEL: SAFE LIGHTWEIGHT MARKDOWN, ROLLS & MENTIONS (PURE)
   ========================================================================== */

import { renderUiLineIcon } from './uiIcons.js?v=20261227a1';

const REF_PREFIX_MAP = Object.freeze({
  nota: 'note',
  note: 'note',
  actor: 'actor',
  pnj: 'actor',
  objeto: 'item',
  item: 'item',
  escena: 'scene',
  mapa: 'scene',
  scene: 'scene'
});

const REF_ICON_MAP = Object.freeze({
  note: 'file-text',
  actor: 'crosshair',
  item: 'package',
  scene: 'map',
  auto: 'file-text'
});

export function escapeMarkdownHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseTableRowCells(line) {
  const trimmed = String(line || '').trim();
  const stripped = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let cur = '';
  let bracketDepth = 0;
  for (let i = 0; i < stripped.length; i += 1) {
    const ch = stripped[i];
    if (ch === '[') bracketDepth += 1;
    else if (ch === ']' && bracketDepth > 0) bracketDepth -= 1;
    if (ch === '|' && bracketDepth === 0) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function isTableSeparatorLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(trimmed);
}

function formatInlineTokens(rawLine, { interactive = true, allowGmEntities = false, resolveRef = null } = {}) {
  const tokens = [];
  const stash = (html) => {
    const idx = tokens.length;
    tokens.push(html);
    return `\u0000JTOK${idx}\u0000`;
  };

  let text = escapeMarkdownHtml(rawLine);

  // 1. Inline dice rolls: [[formula]] or [[formula | label]]
  text = text.replace(/\[\[([^\[\]]+?)\]\]/g, (_m, inner) => {
    const parts = inner.split('|');
    const formula = String(parts[0] || '').trim();
    const label = String(parts.slice(1).join('|') || '').trim() || formula;
    if (!formula) return '';
    const icon = renderUiLineIcon('dice', 'w-3 h-3 shrink-0');
    const displayText = label !== formula ? `${label} (${formula})` : formula;
    if (!interactive) {
      return stash(
        `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold portal-panel align-baseline" style="border-color: var(--accent-primary);">${icon}<span>${displayText}</span></span>`
      );
    }
    return stash(
      `<button type="button" data-journal-roll="${formula}" data-journal-roll-label="${label}" class="portal-btn inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold portal-panel hover:opacity-100 align-baseline cursor-pointer" style="border-color: var(--accent-primary); background: var(--accent-soft);" title="Cargar tirada ${formula}">${icon}<span>${displayText}</span></button>`
    );
  });

  // 2. Entity mentions: @[Tipo:Nombre] or @[Nombre]
  text = text.replace(/@\[([^\[\]]+?)\]/g, (_m, inner) => {
    const colonIdx = inner.indexOf(':');
    let kind = 'auto';
    let rawName = inner.trim();
    if (colonIdx > 0) {
      const prefix = inner.slice(0, colonIdx).trim().toLowerCase();
      if (REF_PREFIX_MAP[prefix]) {
        kind = REF_PREFIX_MAP[prefix];
        rawName = inner.slice(colonIdx + 1).trim();
      }
    }
    if (!rawName) return '';
    const unescapedName = rawName
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
    const resolved = typeof resolveRef === 'function' ? resolveRef({ kind, name: unescapedName }) : null;
    const effKind = resolved?.kind || kind;
    const icon = renderUiLineIcon(REF_ICON_MAP[effKind] || 'file-text', 'w-3 h-3 shrink-0');
    const isGmEntity = effKind === 'actor' || effKind === 'item' || effKind === 'scene';
    const canDrag = Boolean(
      interactive &&
      allowGmEntities &&
      isGmEntity &&
      resolved?.dragSpec
    );
    const dragAttrs = canDrag
      ? `draggable="true" data-drag-spec="${escapeMarkdownHtml(resolved.dragSpec)}"`
      : '';

    if (!interactive) {
      return stash(
        `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold portal-panel align-baseline">${icon}<span>${rawName}</span></span>`
      );
    }
    const tag = canDrag ? 'span' : 'button';
    const typeOrRole = canDrag ? 'role="button" tabindex="0"' : 'type="button"';
    return stash(
      `<${tag} ${typeOrRole} data-journal-ref-kind="${escapeMarkdownHtml(effKind)}" data-journal-ref-name="${rawName}" ${dragAttrs} class="portal-btn inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold portal-panel hover:opacity-100 align-baseline ${canDrag ? 'cursor-grab' : 'cursor-pointer'}" title="Abrir ${rawName}">${icon}<span>${rawName}</span></${tag}>`
    );
  });

  // 3. Inline code: `code`
  text = text.replace(/`([^`]+)`/g, (_m, code) =>
    stash(`<code class="px-1 py-0.5 rounded bg-black/35 font-mono-tech text-[10.5px]">${code}</code>`)
  );

  // 4. Bold & italic
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*([^*]+)\*/g, '<em>$1</em>');

  // Restore stashed tokens
  return text.replace(/\u0000JTOK(\d+)\u0000/g, (_m, idx) => tokens[Number(idx)] ?? '');
}

export function renderJournalMarkdown(rawText, opts = {}) {
  const src = String(rawText ?? '');
  if (!src.trim()) {
    return '<span class="opacity-45 italic">Sin contenido</span>';
  }
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Heading (# / ## / ###)
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const cls = level <= 2
        ? 'text-xs font-bold tracking-tight pt-0.5'
        : 'text-[11.5px] font-semibold opacity-95 pt-0.5';
      const tag = level <= 2 ? 'h4' : 'h5';
      blocks.push(`<${tag} class="${cls}">${formatInlineTokens(headingMatch[2], opts)}</${tag}>`);
      i += 1;
      continue;
    }

    // Blockquote (> Read aloud)
    if (/^>\s?/.test(trimmed)) {
      const quoteLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(formatInlineTokens(lines[i].trim().replace(/^>\s?/, ''), opts));
        i += 1;
      }
      blocks.push(
        `<blockquote data-journal-callout="read-aloud" class="rounded-lg px-2.5 py-1.5 my-0.5 text-[11px] italic leading-relaxed" style="border-left: 2.5px solid var(--accent-primary); background: var(--accent-soft);">${quoteLines.join('<br>')}</blockquote>`
      );
      continue;
    }

    // Markdown table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headers = parseTableRowCells(lines[i]);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(parseTableRowCells(lines[i]));
        i += 1;
      }
      const thHtml = headers
        .map((h) => `<th class="text-left font-semibold px-2 py-1 border-b" style="border-color: var(--hairline);">${formatInlineTokens(h, opts)}</th>`)
        .join('');
      const trHtml = rows
        .map((r) => {
          const tds = headers
            .map((_h, idx) => `<td class="px-2 py-1 border-b opacity-90" style="border-color: var(--hairline);">${formatInlineTokens(r[idx] || '', opts)}</td>`)
            .join('');
          return `<tr>${tds}</tr>`;
        })
        .join('');
      blocks.push(
        `<div class="overflow-x-auto rounded-lg border my-0.5" style="border-color: var(--hairline);"><table class="w-full text-[10.5px] border-collapse"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table></div>`
      );
      continue;
    }

    // Unordered list (- or *)
    if (/^[-*]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(`<li class="leading-relaxed">${formatInlineTokens(lines[i].trim().replace(/^[-*]\s+/, ''), opts)}</li>`);
        i += 1;
      }
      blocks.push(`<ul class="list-disc pl-4 flex flex-col gap-0.5 text-[11.5px] opacity-90">${items.join('')}</ul>`);
      continue;
    }

    // Paragraph (consecutive non-special lines)
    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (
        !curTrim ||
        /^(#{1,3})\s+/.test(curTrim) ||
        /^>\s?/.test(curTrim) ||
        /^[-*]\s+/.test(curTrim) ||
        (curTrim.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(formatInlineTokens(cur, opts));
      i += 1;
    }
    if (paraLines.length) {
      blocks.push(`<p class="text-[11.5px] leading-relaxed opacity-90 break-words">${paraLines.join('<br>')}</p>`);
    }
  }

  return `<div class="flex flex-col gap-1.5">${blocks.join('')}</div>`;
}

export function resolveJournalReference({
  kind = 'auto',
  name = '',
  state = null,
  isGm = false,
  selfSeatKey = '',
  receivedReveals = null,
  compendiumActors = [],
  compendiumItems = [],
  compendiumMaps = []
} = {}) {
  const cleanName = String(name || '').trim().toLowerCase();
  if (!cleanName || !state) return null;

  const findNote = () => {
    if (isGm) {
      const gmNote = (state.journal?.gmNotes || []).find(
        (n) => n && String(n.title || '').trim().toLowerCase() === cleanName
      );
      return gmNote ? { kind: 'note', id: gmNote.id, title: gmNote.title, noteKind: 'gm' } : null;
    }
    const revealsList = Array.isArray(receivedReveals)
      ? receivedReveals
      : (state.journal?.receivedReveals || []);
    const revealed = revealsList.find(
      (r) => r && String(r.title || '').trim().toLowerCase() === cleanName
    );
    if (revealed) return { kind: 'note', id: revealed.id, title: revealed.title, noteKind: 'revealed' };
    const ownNotes = state.journal?.playerJournals?.[selfSeatKey]?.notes || [];
    const own = ownNotes.find((n) => n && String(n.title || '').trim().toLowerCase() === cleanName);
    return own ? { kind: 'note', id: own.id, title: own.title, noteKind: 'player' } : null;
  };

  if (kind === 'note') return findNote();

  if (!isGm) {
    return kind === 'auto' ? findNote() : null;
  }

  const findActor = () => {
    const pool = [...(state.customActors || []), ...(compendiumActors || [])];
    const hit = pool.find((a) => a && String(a.name || '').trim().toLowerCase() === cleanName);
    return hit ? { kind: 'actor', key: hit.key, name: hit.name, dragSpec: `actor:${hit.key}`, entry: hit } : null;
  };

  const findItem = () => {
    const pool = [...(state.customItems || []), ...(compendiumItems || [])];
    const hit = pool.find((it) => it && String(it.name || '').trim().toLowerCase() === cleanName);
    return hit ? { kind: 'item', key: hit.key, name: hit.name, dragSpec: `item:${hit.key}`, entry: hit } : null;
  };

  const findScene = () => {
    const pool = [...(state.customMaps || []), ...(compendiumMaps || [])];
    const hit = pool.find((m) => m && String(m.name || '').trim().toLowerCase() === cleanName);
    return hit ? { kind: 'scene', key: hit.key, name: hit.name, entry: hit } : null;
  };

  if (kind === 'actor') return findActor();
  if (kind === 'item') return findItem();
  if (kind === 'scene') return findScene();
  return findNote() || findActor() || findItem() || findScene() || null;
}
