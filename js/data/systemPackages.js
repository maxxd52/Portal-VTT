/* ==========================================================================
   BUILTIN SYSTEM PACKAGES: DATA-DRIVEN STARTER SYSTEMS (.rattle-system.json)
   ========================================================================== */

import { GENERIC_STARTER_BLOCKS, SYSTEM_PRESETS } from '../core/model.js?v=20261218a1';
import { createDefaultGmScreen } from './gmScreenPresets.js?v=20261218a1';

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

export const BUILTIN_SYSTEM_PACKAGES = [
  {
    format: 'rattle-system',
    schemaVersion: 1,
    id: 'sys-generic',
    name: 'Sistema Genérico',
    version: '1.0.0',
    author: 'RattleVTT',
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
    id: 'sys-d20-fantasy',
    name: 'Fantasía D20',
    version: '1.0.0',
    author: 'RattleVTT',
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
    compendium: { actors: [], items: [] }
  },
  {
    format: 'rattle-system',
    schemaVersion: 1,
    id: 'sys-pbta-2d6',
    name: 'Narrativo 2d6',
    version: '1.0.0',
    author: 'RattleVTT',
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
    compendium: { actors: [], items: [] }
  }
];
