/* ==========================================================================
   SYSTEM PACKAGE MODEL: PURE VERSIONED .rattle-system.json CONTRACT
   Zero DOM access, zero side effects — safe for Node unit tests.
   ========================================================================== */

export const SYSTEM_PACKAGE_FORMAT = 'rattle-system';
export const SYSTEM_PACKAGE_SCHEMA_VERSION = 1;
export const SYSTEM_PACKAGE_TYPES = ['system', 'pack'];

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

export function makeSystemPackageFilename(name = 'sistema', packageType = 'system') {
  const ext = packageType === 'pack' ? 'rattle-pack.json' : 'rattle-system.json';
  return `${slugifyName(name)}.${ext}`;
}

/**
 * Builds a portable, campaign-free System Package JSON object.
 * @param {object} state
 * @param {{ id?: string, name?: string, version?: string, author?: string, packageType?: 'system'|'pack', license?: string, attribution?: string, sourceUrl?: string, targetSystemId?: string, locked?: boolean, includeCompendium?: boolean }} [opts]
 * @returns {object}
 */
export function buildSystemPackage(state = {}, opts = {}) {
  const packageType = opts.packageType === 'pack' ? 'pack' : 'system';
  const name = String(opts.name || state?.systemConfig?.packageMeta?.name || state?.room?.moduleTitle || 'Sistema Genérico').trim() || 'Sistema Genérico';
  const id = String(opts.id || state?.systemConfig?.packageMeta?.id || `sys-${slugifyName(name)}`).trim();
  const sysCfg = packageType === 'pack' ? null : cloneJson(state?.systemConfig || {});
  const gmScreen = packageType === 'pack' ? null : cloneJson(state?.gmScreen || null);
  const includeCompendium = packageType === 'pack'
    ? opts.includeCompendium !== false
    : Boolean(opts.includeCompendium);
  const locked = packageType === 'pack'
    ? false
    : (opts.locked !== undefined ? Boolean(opts.locked) : Boolean(sysCfg?.locked));
  const pkgMeta = state?.systemConfig?.packageMeta || {};
  const license = String(opts.license ?? pkgMeta.license ?? '').trim();
  const attribution = String(opts.attribution ?? pkgMeta.attribution ?? '').trim();
  const sourceUrl = String(opts.sourceUrl ?? pkgMeta.sourceUrl ?? '').trim();
  const targetSystemId = String(
    opts.targetSystemId ?? (packageType === 'pack' ? (pkgMeta.id || '') : '')
  ).trim();

  const actors = includeCompendium && Array.isArray(state?.customActors)
    ? state.customActors.filter(Boolean).map((a) => cloneJson(a))
    : [];
  const items = includeCompendium && Array.isArray(state?.customItems)
    ? state.customItems.filter(Boolean).map((i) => cloneJson(i))
    : [];

  return {
    format: SYSTEM_PACKAGE_FORMAT,
    schemaVersion: SYSTEM_PACKAGE_SCHEMA_VERSION,
    packageType,
    id,
    name,
    version: String(opts.version || '1.0.0').trim() || '1.0.0',
    author: String(opts.author ?? pkgMeta.author ?? '').trim(),
    license,
    attribution,
    sourceUrl,
    targetSystemId,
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
  const packageType = obj.packageType === 'pack' ? 'pack' : 'system';
  let sysCfg = null;
  if (packageType === 'system') {
    if (!obj.systemConfig || typeof obj.systemConfig !== 'object' || Array.isArray(obj.systemConfig)) {
      return { ok: false, error: 'El paquete no contiene configuración de sistema (systemConfig).' };
    }
    sysCfg = cloneJson(obj.systemConfig);
    if (Array.isArray(sysCfg.sheetTypes) && sysCfg.sheetTypes.length > 0) {
      const def = sysCfg.sheetTypes.find((t) => t && t.id === 'default');
      if (def) {
        if (!Array.isArray(sysCfg.sheetTabs) && Array.isArray(def.sheetTabs)) {
          sysCfg.sheetTabs = cloneJson(def.sheetTabs);
        }
        if (!Array.isArray(sysCfg.sheetBlocks) && Array.isArray(def.sheetBlocks)) {
          sysCfg.sheetBlocks = cloneJson(def.sheetBlocks);
        }
        if (!Array.isArray(sysCfg.sheetRows) && Array.isArray(def.sheetRows)) {
          sysCfg.sheetRows = cloneJson(def.sheetRows);
        }
      }
    }
  } else if (obj.systemConfig && typeof obj.systemConfig === 'object' && !Array.isArray(obj.systemConfig)) {
    sysCfg = cloneJson(obj.systemConfig);
  }

  const actors = Array.isArray(obj.compendium?.actors)
    ? obj.compendium.actors.filter((a) => a && typeof a === 'object').map((a) => cloneJson(a))
    : [];
  const items = Array.isArray(obj.compendium?.items)
    ? obj.compendium.items.filter((i) => i && typeof i === 'object').map((i) => cloneJson(i))
    : [];
  if (packageType === 'pack' && actors.length + items.length === 0) {
    return { ok: false, error: 'El paquete de complementos no contiene actores ni ítems.' };
  }

  return {
    ok: true,
    pkg: {
      format: SYSTEM_PACKAGE_FORMAT,
      schemaVersion: Math.trunc(ver),
      packageType,
      id: String(obj.id || `sys-${slugifyName(obj.name)}`).trim(),
      name: String(obj.name || 'Sistema importado').trim() || 'Sistema importado',
      version: String(obj.version || '1.0.0').trim() || '1.0.0',
      author: String(obj.author || '').trim(),
      license: String(obj.license || '').trim(),
      attribution: String(obj.attribution || '').trim(),
      sourceUrl: String(obj.sourceUrl || '').trim(),
      targetSystemId: String(obj.targetSystemId || '').trim(),
      locked: packageType === 'pack' ? false : Boolean(obj.locked),
      exportedAt: String(obj.exportedAt || ''),
      systemConfig: sysCfg,
      gmScreen: packageType === 'pack'
        ? null
        : (obj.gmScreen && typeof obj.gmScreen === 'object' ? cloneJson(obj.gmScreen) : null),
      compendium: { actors, items }
    }
  };
}

export function resolveSystemDisplayLabel(systemConfig, fallback = 'Sistema Genérico') {
  const pkgName = String(systemConfig?.packageMeta?.name || '').trim();
  return pkgName || fallback;
}
