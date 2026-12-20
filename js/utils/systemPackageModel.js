/* ==========================================================================
   SYSTEM PACKAGE MODEL: PURE VERSIONED .rattle-system.json CONTRACT
   Zero DOM access, zero side effects — safe for Node unit tests.
   ========================================================================== */

export const SYSTEM_PACKAGE_FORMAT = 'rattle-system';
export const SYSTEM_PACKAGE_SCHEMA_VERSION = 1;

function cloneJson(val) {
  return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
}

function slugifyName(name) {
  return String(name || 'sistema')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'sistema';
}

export function makeSystemPackageFilename(name = 'sistema') {
  return `${slugifyName(name)}.rattle-system.json`;
}

/**
 * Builds a portable, campaign-free System Package JSON object.
 * @param {object} state
 * @param {{ id?: string, name?: string, version?: string, author?: string, locked?: boolean, includeCompendium?: boolean }} [opts]
 * @returns {object}
 */
export function buildSystemPackage(state = {}, opts = {}) {
  const name = String(opts.name || state?.systemConfig?.packageMeta?.name || state?.room?.moduleTitle || 'Sistema Genérico').trim() || 'Sistema Genérico';
  const id = String(opts.id || state?.systemConfig?.packageMeta?.id || `sys-${slugifyName(name)}`).trim();
  const sysCfg = cloneJson(state?.systemConfig || {});
  const gmScreen = cloneJson(state?.gmScreen || null);
  const includeCompendium = Boolean(opts.includeCompendium);
  const locked = opts.locked !== undefined ? Boolean(opts.locked) : Boolean(sysCfg.locked);

  const actors = includeCompendium && Array.isArray(state?.customActors)
    ? state.customActors.filter(Boolean).map((a) => cloneJson(a))
    : [];
  const items = includeCompendium && Array.isArray(state?.customItems)
    ? state.customItems.filter(Boolean).map((i) => cloneJson(i))
    : [];

  return {
    format: SYSTEM_PACKAGE_FORMAT,
    schemaVersion: SYSTEM_PACKAGE_SCHEMA_VERSION,
    id,
    name,
    version: String(opts.version || '1.0.0').trim() || '1.0.0',
    author: String(opts.author || state?.systemConfig?.packageMeta?.author || '').trim(),
    locked,
    exportedAt: new Date().toISOString(),
    systemConfig: sysCfg,
    gmScreen,
    compendium: {
      actors,
      items
    }
  };
}

/**
 * Validates and normalizes a raw JSON string or object into a System Package.
 * @param {string|object} raw
 * @returns {{ ok: true, pkg: object } | { ok: false, error: string }}
 */
export function parseSystemPackage(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch (_) {
      return { ok: false, error: 'El archivo no es un JSON válido.' };
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, error: 'Formato de paquete de sistema inválido.' };
  }
  if (obj.format !== SYSTEM_PACKAGE_FORMAT) {
    return { ok: false, error: `Formato no reconocido (se esperaba "${SYSTEM_PACKAGE_FORMAT}").` };
  }
  const ver = Number(obj.schemaVersion);
  if (!Number.isFinite(ver) || ver < 1) {
    return { ok: false, error: 'Versión de esquema de sistema inválida.' };
  }
  if (!obj.systemConfig || typeof obj.systemConfig !== 'object' || Array.isArray(obj.systemConfig)) {
    return { ok: false, error: 'El paquete no contiene configuración de sistema (systemConfig).' };
  }

  const sysCfg = cloneJson(obj.systemConfig);
  if (Array.isArray(sysCfg.sheetTypes) && sysCfg.sheetTypes.length > 0) {
    const def = sysCfg.sheetTypes.find((t) => t && t.id === 'default');
    if (def) {
      if (!Array.isArray(sysCfg.sheetTabs) && Array.isArray(def.sheetTabs)) {
        sysCfg.sheetTabs = cloneJson(def.sheetTabs);
      }
      if (!Array.isArray(sysCfg.sheetBlocks) && Array.isArray(def.sheetBlocks)) {
        sysCfg.sheetBlocks = cloneJson(def.sheetBlocks);
      }
    }
  }

  const actors = Array.isArray(obj.compendium?.actors)
    ? obj.compendium.actors.filter((a) => a && typeof a === 'object').map((a) => cloneJson(a))
    : [];
  const items = Array.isArray(obj.compendium?.items)
    ? obj.compendium.items.filter((i) => i && typeof i === 'object').map((i) => cloneJson(i))
    : [];

  return {
    ok: true,
    pkg: {
      format: SYSTEM_PACKAGE_FORMAT,
      schemaVersion: Math.trunc(ver),
      id: String(obj.id || `sys-${slugifyName(obj.name)}`).trim(),
      name: String(obj.name || 'Sistema importado').trim() || 'Sistema importado',
      version: String(obj.version || '1.0.0').trim() || '1.0.0',
      author: String(obj.author || '').trim(),
      locked: Boolean(obj.locked),
      exportedAt: String(obj.exportedAt || ''),
      systemConfig: sysCfg,
      gmScreen: obj.gmScreen && typeof obj.gmScreen === 'object' ? cloneJson(obj.gmScreen) : null,
      compendium: { actors, items }
    }
  };
}
