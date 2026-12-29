/* ==========================================================================
   COMPENDIUM FOLDER TREE: PURE HIERARCHICAL PATH & TREE HELPERS
   ========================================================================== */

/**
 * Normalize a slash-separated folder path by trimming segments and dropping empties.
 * @param {string} raw
 * @returns {string}
 */
export function normalizeFolderPath(raw) {
  return String(raw || '')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .join('/');
}

/**
 * Return true if candidatePath equals parentPath or is nested beneath it.
 * @param {string} candidatePath
 * @param {string} parentPath
 * @returns {boolean}
 */
export function isDescendantFolder(candidatePath, parentPath) {
  const cand = normalizeFolderPath(candidatePath);
  const parent = normalizeFolderPath(parentPath);
  if (!cand || !parent) return false;
  return cand === parent || cand.startsWith(`${parent}/`);
}

/**
 * Remap a folder path when renaming or deleting a folder prefix.
 * @param {string} path
 * @param {string} prevPrefix
 * @param {string} nextPrefix
 * @returns {string}
 */
export function remapFolderPrefix(path, prevPrefix, nextPrefix) {
  const cur = normalizeFolderPath(path);
  const prev = normalizeFolderPath(prevPrefix);
  const next = normalizeFolderPath(nextPrefix);
  if (!cur || !prev) return cur;
  if (cur === prev) return next;
  if (cur.startsWith(`${prev}/`)) {
    const rest = cur.slice(prev.length + 1);
    return next ? `${next}/${rest}` : rest;
  }
  return cur;
}

/**
 * Build a recursive folder tree from flat slash-separated folder paths and entries.
 * @param {string[]} folderPaths
 * @param {any[]} entries
 * @param {(entry: any) => string} getFolder
 * @returns {Array<{ name: string, path: string, children: any[], items: any[], totalCount: number }>}
 */
export function buildFolderTree(folderPaths, entries, getFolder) {
  const rootNodes = [];
  const byPath = new Map();

  const ensureNode = (rawPath) => {
    const clean = normalizeFolderPath(rawPath);
    if (!clean) return null;
    if (byPath.has(clean)) return byPath.get(clean);
    const parts = clean.split('/');
    let parentList = rootNodes;
    let accPath = '';
    let node = null;
    for (const seg of parts) {
      accPath = accPath ? `${accPath}/${seg}` : seg;
      let existing = byPath.get(accPath);
      if (!existing) {
        existing = { name: seg, path: accPath, children: [], items: [], totalCount: 0 };
        byPath.set(accPath, existing);
        parentList.push(existing);
      }
      node = existing;
      parentList = existing.children;
    }
    return node;
  };

  for (const fp of Array.isArray(folderPaths) ? folderPaths : []) {
    ensureNode(fp);
  }
  for (const entry of Array.isArray(entries) ? entries : []) {
    const f = normalizeFolderPath(getFolder(entry));
    if (!f) continue;
    const node = ensureNode(f);
    if (node) node.items.push(entry);
  }

  const computeTotals = (node) => {
    let sum = node.items.length;
    for (const child of node.children) {
      sum += computeTotals(child);
    }
    node.totalCount = sum;
    return sum;
  };
  for (const r of rootNodes) computeTotals(r);

  return rootNodes;
}
