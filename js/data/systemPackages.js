/* ==========================================================================
   BUILTIN SYSTEM PACKAGES: DATA-DRIVEN STARTER SYSTEMS (.rattle-system.json)
   ========================================================================== */

import { GENERIC_STARTER_BLOCKS, SYSTEM_PRESETS } from '../core/model.js?v=20261223a3';
import { createDefaultGmScreen } from './gmScreenPresets.js?v=20261223a3';

const clone = (v) => JSON.parse(JSON.stringify(v));

function buildGmScreenWithRef(refTitle, items = []) {
  const base = createDefaultGmScreen('free');
  if (!base.widgets.some((w) => w && w.type === 'reference')) {
    base.widgets.push({ id: 'w_ref', tabId: 'table', type: 'reference', enabled: true, title: refTitle, config: {} });
  }
  base.references = [
    {
      id: `ref_${Date.now().toString(36)}`,
      title: refTitle,
      items
    }
  ];
  return base;
}

const D20_TABS = [
  { id: 'attrs', label: 'Atributos', mode: 'fixed', sumTotal: false },
  { id: 'equipment', label: 'Equipo', mode: 'items' },
  { id: 'ability', label: 'Capacidades', mode: 'items' }
];

const D20_CHAR_BLOCKS = [
  { id: 'd20_hp', kind: 'resource', key: 'hp', label: 'Salud', max: 20, maxMode: 'fixed', editableMax: true, color: '#10b981', resStyle: 'bar', tabId: 'header', size: '1/2' },
  { id: 'd20_ac', kind: 'number', key: 'ac', label: 'CA', rollMode: 'none', tabId: 'header', size: '1/2' },
  { id: 'd20_init', kind: 'text', textMode: 'fixed', fixedText: '', clickAction: 'roll', isInitiative: true, key: 'init', label: 'Iniciativa', formula: '1d20+@des', tabId: 'header', size: '1/3' },
  { id: 'd20_fue', kind: 'number', key: 'fue', label: 'FUE', rollMode: 'base', tabId: 'attrs', size: '1/3' },
  { id: 'd20_des', kind: 'number', key: 'des', label: 'DES', rollMode: 'base', tabId: 'attrs', size: '1/3' },
  { id: 'd20_con', kind: 'number', key: 'con', label: 'CON', rollMode: 'base', tabId: 'attrs', size: '1/3' },
  { id: 'd20_int', kind: 'number', key: 'int', label: 'INT', rollMode: 'base', tabId: 'attrs', size: '1/3' },
  { id: 'd20_sab', kind: 'number', key: 'sab', label: 'SAB', rollMode: 'base', tabId: 'attrs', size: '1/3' },
  { id: 'd20_car', kind: 'number', key: 'car', label: 'CAR', rollMode: 'base', tabId: 'attrs', size: '1/3' }
];

const D20_ENEMY_TABS = [
  { id: 'attrs', label: 'Combate', mode: 'fixed', sumTotal: false },
  { id: 'ability', label: 'Rasgos', mode: 'items' }
];

const D20_ENEMY_BLOCKS = [
  { id: 'd20e_hp', kind: 'resource', key: 'hp', label: 'Salud', max: 14, maxMode: 'fixed', editableMax: true, color: '#ef4444', resStyle: 'bar', tabId: 'header', size: '1/2' },
  { id: 'd20e_ac', kind: 'number', key: 'ac', label: 'CA', rollMode: 'none', tabId: 'header', size: '1/2' },
  { id: 'd20e_atk', kind: 'number', key: 'ataque', label: 'Ataque', rollMode: 'base', showSign: true, tabId: 'attrs', size: '1/2' },
  { id: 'd20e_dmg', kind: 'text', textMode: 'input', clickAction: 'roll', formula: '1d8+@ataque', key: 'dano', label: 'Daño', tabId: 'attrs', size: '1/2' }
];

const PBTA_TABS = [
  { id: 'attrs', label: 'Enfoques', mode: 'fixed', sumTotal: false },
  { id: 'ability', label: 'Movimientos', mode: 'items' }
];

const PBTA_CHAR_BLOCKS = [
  { id: 'pbta_hp', kind: 'resource', key: 'hp', label: 'Aguante', max: 6, maxMode: 'fixed', editableMax: true, color: '#f59e0b', resStyle: 'pips', tabId: 'header', size: '1/2' },
  { id: 'pbta_arm', kind: 'number', key: 'ac', label: 'Armadura', rollMode: 'none', tabId: 'header', size: '1/2' },
  { id: 'pbta_imp', kind: 'number', key: 'impetu', label: 'Ímpetu', rollMode: 'base', showSign: true, tabId: 'attrs', size: '1/3' },
  { id: 'pbta_ast', kind: 'number', key: 'astucia', label: 'Astucia', rollMode: 'base', showSign: true, tabId: 'attrs', size: '1/3' },
  { id: 'pbta_tem', kind: 'number', key: 'temple', label: 'Temple', rollMode: 'base', showSign: true, tabId: 'attrs', size: '1/3' },
  { id: 'pbta_snt', kind: 'number', key: 'sentido', label: 'Sentido', rollMode: 'base', showSign: true, tabId: 'attrs', size: '1/2' },
  { id: 'pbta_vin', kind: 'number', key: 'vinculo', label: 'Vínculo', rollMode: 'base', showSign: true, tabId: 'attrs', size: '1/2' }
];

const PBTA_THREAT_TABS = [
  { id: 'attrs', label: 'Amenaza', mode: 'fixed', sumTotal: false }
];

const PBTA_THREAT_BLOCKS = [
  { id: 'pbta_t_hp', kind: 'resource', key: 'hp', label: 'Daño', max: 4, maxMode: 'fixed', editableMax: true, color: '#ef4444', resStyle: 'pips', tabId: 'header', size: '1/2' },
  { id: 'pbta_t_pel', kind: 'number', key: 'peligro', label: 'Peligro', rollMode: 'none', tabId: 'header', size: '1/2' },
  { id: 'pbta_t_imp', kind: 'text', textMode: 'input', key: 'impulso', label: 'Impulso', tabId: 'attrs', size: '1/1' }
];

const STARTER_LICENSE = 'CC0-1.0';
const STARTER_ATTRIBUTION = 'Plantillas base originales de RattleVTT (libres para clonar y adaptar).';

const D20_STARTER_ITEMS = [
  {
    key: 'tpl-d20-weapon',
    name: '[Plantilla] Arma cuerpo a cuerpo',
    kind: 'equipment',
    usageMode: 'permanent',
    icon: 'sword',
    color: '#60a5fa',
    message: 'Duplica esta escaleta para crear armas cuerpo a cuerpo con ataque y daño.',
    steps: [
      { type: 'roll', rollKind: 'self', label: 'Ataque', formula: '1d20+@fue', resultMode: 'inherit', allowHpAction: false, isHeal: false },
      { type: 'roll', rollKind: 'self', label: 'Daño', formula: '1d8+@fue', resultMode: 'sum', allowHpAction: true, isHeal: false },
      { type: 'modify', label: 'Aplicar daño', effectMode: 'damage', targetScope: 'targets', resourceKey: 'hp' }
    ]
  },
  {
    key: 'tpl-d20-spell-area',
    name: '[Plantilla] Conjuro de área',
    kind: 'ability',
    usageMode: 'charges',
    maxUses: 2,
    icon: 'flame',
    color: '#f97316',
    message: 'Conjuro de área con tirada de salvación previa y daño en zona.',
    steps: [
      { type: 'targets', label: 'Área', shape: 'circle', maxTargets: 4, radiusCells: 2 },
      { type: 'roll', rollKind: 'request', label: 'Salvación DES', formula: '1d20+@des', statKey: 'des', dc: 13 },
      { type: 'roll', rollKind: 'self', label: 'Daño de área', formula: '2d6', resultMode: 'sum', allowHpAction: true, isHeal: false },
      { type: 'modify', label: 'Aplicar daño', effectMode: 'damage', targetScope: 'targets', resourceKey: 'hp' }
    ]
  },
  {
    key: 'tpl-d20-feat-passive',
    name: '[Plantilla] Dote / Rasgo pasivo',
    kind: 'ability',
    usageMode: 'permanent',
    icon: 'shield',
    color: '#a78bfa',
    passives: [{ target: 'ac', value: 1 }],
    message: 'Duplica esta escaleta para otorgar bonificadores pasivos permanentes al equipar.'
  },
  {
    key: 'tpl-d20-potion',
    name: '[Plantilla] Consumible de curación',
    kind: 'equipment',
    usageMode: 'consumable',
    maxUses: 2,
    icon: 'heart',
    color: '#10b981',
    message: 'Consumible con cargas que restaura Salud al usarse.',
    steps: [
      { type: 'roll', rollKind: 'self', label: 'Curación', formula: '2d4+2', resultMode: 'sum', allowHpAction: true, isHeal: true },
      { type: 'modify', label: 'Restaurar Salud', effectMode: 'heal', targetScope: 'targets', resourceKey: 'hp' }
    ]
  },
  {
    key: 'tpl-d20-scaling',
    name: '[Plantilla] Truco escalable',
    kind: 'ability',
    usageMode: 'permanent',
    icon: 'sparkle',
    color: '#38bdf8',
    message: 'Usa escala() para aumentar dados automáticamente según el nivel.',
    steps: [
      { type: 'roll', rollKind: 'self', label: 'Ataque mágico', formula: '1d20+@int', resultMode: 'inherit', allowHpAction: false, isHeal: false },
      { type: 'roll', rollKind: 'self', label: 'Daño escalable', formula: 'escala(@nivel, 0:1d10, 5:2d10, 11:3d10)', resultMode: 'sum', allowHpAction: true, isHeal: false },
      { type: 'modify', label: 'Aplicar daño', effectMode: 'damage', targetScope: 'targets', resourceKey: 'hp' }
    ]
  }
];

const PBTA_STARTER_ITEMS = [
  {
    key: 'tpl-pbta-move',
    name: '[Plantilla] Movimiento básico',
    kind: 'ability',
    usageMode: 'permanent',
    icon: 'sparkle',
    color: '#f59e0b',
    message: '10+: Éxito total · 7-9: Éxito con coste o elección · 6-: Fallo / Movimiento GM.',
    steps: [
      { type: 'roll', rollKind: 'self', label: 'Tirada 2d6', formula: '2d6+@impetu', resultMode: 'inherit', allowHpAction: false, isHeal: false }
    ]
  },
  {
    key: 'tpl-pbta-gear',
    name: '[Plantilla] Equipo con usos',
    kind: 'equipment',
    usageMode: 'consumable',
    maxUses: 3,
    icon: 'bag',
    color: '#60a5fa',
    message: 'Duplica esta escaleta para equipo con etiquetas narrativas y usos limitados.'
  },
  {
    key: 'tpl-pbta-edge',
    name: '[Plantilla] Ventaja pasiva',
    kind: 'ability',
    usageMode: 'permanent',
    icon: 'shield',
    color: '#10b981',
    passives: [{ target: 'ac', value: 1 }],
    message: 'Rasgo o protección pasiva que suma +1 a Armadura mientras esté activo.'
  }
];

export const BUILTIN_SYSTEM_PACKAGES = [
  {
    format: 'rattle-system',
    schemaVersion: 1,
    packageType: 'system',
    id: 'sys-generic',
    name: 'Sistema Genérico',
    version: '1.0.0',
    author: 'RattleVTT',
    license: STARTER_LICENSE,
    attribution: STARTER_ATTRIBUTION,
    locked: false,
    systemConfig: {
      rollFormula: SYSTEM_PRESETS.free.rollFormula,
      initiativeFormula: SYSTEM_PRESETS.free.initiativeFormula,
      resultMode: 'none',
      sheetTabs: clone(SYSTEM_PRESETS.free.sheetTabs),
      sheetBlocks: clone(GENERIC_STARTER_BLOCKS),
      sheetTypes: [
        {
          id: 'default',
          label: 'Personaje',
          sheetTabs: clone(SYSTEM_PRESETS.free.sheetTabs),
          sheetBlocks: clone(GENERIC_STARTER_BLOCKS)
        }
      ]
    },
    gmScreen: createDefaultGmScreen('free'),
    compendium: { actors: [], items: [] }
  },
  {
    format: 'rattle-system',
    schemaVersion: 1,
    packageType: 'system',
    id: 'sys-d20-fantasy',
    name: 'Fantasía D20',
    version: '1.0.0',
    author: 'RattleVTT',
    license: STARTER_LICENSE,
    attribution: STARTER_ATTRIBUTION,
    locked: true,
    systemConfig: {
      rollFormula: '1d20+@stat',
      initiativeFormula: '1d20+@des',
      resultMode: 'none',
      sheetTabs: clone(D20_TABS),
      sheetBlocks: clone(D20_CHAR_BLOCKS),
      sheetTypes: [
        { id: 'default', label: 'Personaje', sheetTabs: clone(D20_TABS), sheetBlocks: clone(D20_CHAR_BLOCKS) },
        { id: 'enemy', label: 'Enemigo', sheetTabs: clone(D20_ENEMY_TABS), sheetBlocks: clone(D20_ENEMY_BLOCKS) }
      ]
    },
    gmScreen: buildGmScreenWithRef('Referencia D20', [
      { label: 'Dificultad (CD)', detail: 'Fácil 10 · Media 15 · Difícil 20 · Muy difícil 25' },
      { label: 'Ventaja / Desventaja', detail: 'Tira 2d20 y conserva el mayor (Ventaja) o menor (Desventaja).' }
    ]),
    compendium: { actors: [], items: clone(D20_STARTER_ITEMS) }
  },
  {
    format: 'rattle-system',
    schemaVersion: 1,
    packageType: 'system',
    id: 'sys-pbta-2d6',
    name: 'Narrativo 2d6',
    version: '1.0.0',
    author: 'RattleVTT',
    license: STARTER_LICENSE,
    attribution: STARTER_ATTRIBUTION,
    locked: true,
    systemConfig: {
      rollFormula: '2d6+@stat',
      initiativeFormula: '2d6+@impetu',
      resultMode: 'tiered',
      tieredHigh: 10,
      tieredMid: 7,
      showCrits: false,
      sheetTabs: clone(PBTA_TABS),
      sheetBlocks: clone(PBTA_CHAR_BLOCKS),
      sheetTypes: [
        { id: 'default', label: 'Personaje', sheetTabs: clone(PBTA_TABS), sheetBlocks: clone(PBTA_CHAR_BLOCKS) },
        { id: 'threat', label: 'Amenaza', sheetTabs: clone(PBTA_THREAT_TABS), sheetBlocks: clone(PBTA_THREAT_BLOCKS) }
      ]
    },
    gmScreen: buildGmScreenWithRef('Referencia 2d6', [
      { label: 'Resolución 2d6', detail: '10+: Éxito total · 7-9: Éxito con coste · 6-: Fallo / Movimiento GM' },
      { label: 'Movimientos de GM', detail: 'Anunciar peligro futuro · Separarlos · Agotar recursos · Ofrecer oportunidad con coste' }
    ]),
    compendium: { actors: [], items: clone(PBTA_STARTER_ITEMS) }
  }
];
