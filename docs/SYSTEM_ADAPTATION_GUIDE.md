# RattleVTT System Adaptation Guide (`.rattle-system.json`)

This guide is an **LLM-first, self-contained specification and 4-phase workflow** for adapting any tabletop RPG rulebook (PDF or SRD) into a working, importable RattleVTT **System Package** (`.rattle-system.json`) or **Content Pack** (`.rattle-pack.json`).

> **Copyright & Fair Use Notice:** This document describes RattleVTT's open JSON schema and generic game-adaptation workflow. GMs and authors are solely responsible for ensuring they have the right to use any source material. Do not redistribute copyrighted rulebook text, tables, monsters, or artwork without an explicit open license (e.g., CC-BY, ORC, OGL) and proper attribution.

---

## 1. The 4-Phase Adaptation Protocol (Mandatory Order)

Never ask an LLM to convert an entire 200+ page PDF into JSON in one shot. Follow these 4 phases in order:

### Phase 1 — Mechanical Contract (Read-Only, 1 Page, User-Approved)
Inspect **only** the core rules, character sheet, and combat chapter of the PDF. Before writing any JSON, produce a 1-page contract for the GM to approve:
1. **System Archetype & Capabilities:** Base roll formula, outcome rule (`high` / `low` / `tiered` / `none`), initiative mode (`numeric` / `cards` / `popcorn`), and which `capabilities` switches should be enabled vs. hidden.
2. **Exact Sheet Block Map:** Every `number`, `resource`, `text`, and `container` block with its exact `key` and `@alias` (e.g., `@str`, `@level`, `@hp`, `@ac`). All item formulas MUST reference only these exact aliases.
3. **Statuses List:** Core conditions (`statusesSchema`) with `key`, `label`, `color`, and `icon` (using only the 10 valid icon keys).
4. **Automation Boundary:**
   - **Automate directly:** Dice math, `escala(...)` / `step(...)` level scaling, `rollUnder` targets, `resultTable` post-roll tables, and `conditionRounds`/`conditionStacks`.
   - **Keep as `Aviso` (`passives: [{ mode: "alert" }]`):** Conditional triggers, metacurrency prompts, or natural-roll side effects (e.g., *"On natural even hit: gain +2 AC"*). **Never** invent branching scripts or unsupported step types (`choice`, `call`, `when` are stripped).

### Phase 2 — System Skeleton + 5 Canary Items
Generate a minimal `.rattle-system.json` containing:
- `systemConfig` (rules, `capabilities`, `sheetTypes` for PC & Enemy, `statusesSchema`, `itemTypesSchema`, `tagsSchema`)
- **5 representative canary items** covering the system's mechanics (e.g., 1 basic attack, 1 scaling ability, 1 rollable `resultTable` ability, 1 passive bonus/alert, 1 condition apply/remove).

Stop here and let the GM import the file into RattleVTT (`Sistema y Reglas` → `Importar Sistema`) to verify the sheet layout and 5 items in play before scaling.

### Phase 3 — Validation Checklist (Zero Silent Errors)
Before delivering any `.rattle-system.json`, verify every item below:
- Valid JSON with `"format": "rattle-system"` and `"schemaVersion": 1`.
- Every `@alias` used in `rollFormula`, `calcFormula`, `maxFormula`, or item `formula` / `targetFormula` exists in `sheetBlocks[].key` or `sheetBlocks[].alias` (or is `@stat` in `systemConfig.rollFormula`).
- Every item `steps[]` entry uses only `"targets"`, `"roll"`, or `"modify"` (linear sequence, no branching).
- Every `resultMode` is one of `"inherit"`, `"sum"`, `"max"`, `"min"`, `"each"`, `"success"`, `"rollUnder"`.
- Every `statusesSchema[].icon` is one of the 10 valid icon keys.
- No verbatim copyrighted flavor text or artwork is included if the package will be shared publicly.

### Phase 4 — Batched Content Population
Once Phase 2 + 3 are approved, add classes, spells, equipment, or bestiary entries in **small batches** (e.g., 1 class or 5 enemies per turn), reusing the exact `@aliases` and validated item patterns from Phase 2.

---

## 2. `.rattle-system.json` Schema Reference

### Top-Level Package Object
```json
{
  "format": "rattle-system",
  "schemaVersion": 1,
  "packageType": "system",
  "id": "sys-example-rpg",
  "name": "Example RPG",
  "version": "1.0.0",
  "author": "Author Name",
  "license": "CC-BY-4.0",
  "attribution": "",
  "sourceUrl": "",
  "targetSystemId": "",
  "locked": false,
  "systemConfig": { },
  "gmScreen": null,
  "compendium": {
    "actors": [],
    "items": []
  }
}
```
- Use `"packageType": "pack"` (with `"systemConfig": null` and `"targetSystemId": "sys-example-rpg"`) for add-on content packs.

### `systemConfig` Core Fields
- **Dice & Outcome:**
  - `rollFormula`: e.g. `"1d20+@stat"`, `"2d6+@stat"`, `"1d100"`, `"@statd10"`, `"1d12[esp]+1d12[miedo]+@stat"`.
  - `resultMode`: `"sum"` | `"max"` | `"min"` | `"each"` | `"success"` | `"rollUnder"`.
  - `successThreshold`: number (`1`–`100`), default `6` (threshold for `"success"` pools or fallback target).
  - `outcomeRule`: `"high"` | `"low"` | `"tiered"` | `"none"`.
  - `tieredHigh` / `tieredMid`: numbers (default `10` / `7` for PbtA `10+` / `7–9`).
  - `showCrits`: boolean.
  - `critMargin`: integer `0`–`50` (e.g. `10` for PF2e ±10 crit/fumble margin vs DC).
  - `rollUnderFractions`: boolean (`true` enables CoC Hard `½` and Extreme `⅕` bands).
  - `doubleSuccessOnMax`: boolean (max die face counts as 2 successes in pools).
  - `botchOnOne`: boolean (`1` subtracts 1 success in pools).
  - `diceRoles`: up to 2 role objects `{ "key": "esp", "label": "Esperanza", "color": "#f59e0b", "alertOn": 0 }`.
  - `compareDiceRoles`: boolean (`true` compares the 2 roles, e.g. Daggerheart Hope vs Fear).
- **Initiative:**
  - `initiativeMode`: `"numeric"` | `"cards"` | `"popcorn"`.
  - `initFormula`: optional formula (e.g. `"1d20+@agi"` or `"1carta"`).
- **`capabilities` (Progressive Disclosure Switches, all default `true`):**
  - `rollUnder`: enables `rollUnder` mode in creators.
  - `successPools`: enables `success` pool mode in creators.
  - `diceRoles`: enables `[role]` dice tagging.
  - `resultTables`: enables post-roll `resultTable` on `Tirada` steps.
  - `tagsAndAlerts`: enables mechanical `tags` and `Aviso` conditional alerts.
  - `conditionMeta`: enables `Rondas` and `Cargas` on `Modificar > Estado`.
  - `sheetScoreAndSkill`: enables `score` (`16 → +3`) and `skill` (proficiency) sheet archetypes.
  - `sheetDieAndClock`: enables `die` (`d4`–`d12`) attribute blocks and `clock` resource style.

### Closed Catalogs & Enums (Use Exact Values Only)
- **`statusesSchema[].icon` (10 valid keys):**
  `"confused"`, `"flame"`, `"poison"`, `"bolt"`, `"shield"`, `"bleed"`, `"hidden"`, `"down"`, `"frost"`, `"mark"`
- **`sheetBlocks[].size` (5 valid grid widths):**
  `"1/4"`, `"1/3"`, `"1/2"`, `"2/3"`, `"1"`
- **`itemTypesSchema[]`:** `{ "key": "weapon", "label": "Arma", "starterTemplate": "attack_damage" }`
  - Valid `starterTemplate` values: `"none"`, `"attack_damage"`, `"save_area"`, `"utility_roll"`, `"heal_consumable"`, `"passive_alert"`.
- **`passives[].scope` (for `mode: "alert"`):**
  `"all"`, `"phase:attack"`, `"phase:damage"`, `"saves"`, `"init"`, `"kind:<itemTypeKey>"`, or `"<statKey>"`.

### Formula Grammar
- **Dice:** `1d20`, `2d6`, `4dF` (Fudge), `1d2` (coin), `1carta` (54-card deck).
- **Modifiers:** `khN` (keep highest N), `klN` (keep lowest N), `!` or `!N` (exploding dice), `[role]` (colored role die).
- **References & Math:** `@alias` (resolved from actor sheet), `floor(...)`, `+`, `-`, `*`, `/`, `(...)`.
- **Level/Stat Scaling:** `escala(@level, 1:1d6, 5:2d6, 11:3d6)` (alias `step(...)`).

### 4 Sheet Block Primitives (`sheetBlocks[]`) & `sheetTypes[]`
1. **`number`**: `{ "id": "b_str", "kind": "number", "key": "str", "alias": "str", "label": "Fuerza", "valueMode": "manual", "rollMode": "base", "hasCheck": false, "tabId": "header", "size": "1/4" }`
   - `valueMode`: `"manual"` | `"score"` (`calcFormula`, e.g. `"floor((@valor-10)/2)"`) | `"calc"` | `"die"` (`d4`–`d12`).
   - `rollMode`: `"base"` | `"custom"` (`formula`, `resultMode`, `successThreshold`) | `"none"`.
2. **`resource`**: `{ "id": "b_hp", "kind": "resource", "key": "hp", "label": "Salud", "max": 20, "maxMode": "fixed", "editableMax": true, "resStyle": "bar", "hasTemp": false, "startEmpty": false, "color": "#10b981", "tabId": "header", "size": "1/2" }`
   - `maxMode`: `"fixed"` | `"calc"` (`maxFormula`) | `"free"`.
   - `resStyle`: `"auto"` | `"bar"` | `"pips"` (`pipShape`, `pipStates`: `1|2|3`) | `"counter"` | `"clock"`.
3. **`text`**: `{ "id": "b_notes", "kind": "text", "key": "notes", "label": "Rasgos", "textMode": "input", "clickAction": "none", "tabId": "main", "size": "1" }`
   - `textMode`: `"input"` | `"fixed"` | `"select"` (`selectOptions`) | `"tags"` (multi-entry chip list stored as `\n`-separated lines; ideal for Backgrounds, Icon Relationships, and Monster Traits). `clickAction`: `"none"` | `"roll"` | `"announce"` (clicking a chip announces it to the table).
4. **`container`**: `{ "id": "b_eq", "kind": "container", "key": "gear", "label": "Equipo", "acceptedKinds": ["equipment"], "maxSlots": 0, "tabId": "main", "size": "1" }`
- **`sheetTypes[]` (PC vs. Enemy):** Define `"id": "default"` (PCs) and `"id": "enemy"` (compact NPC/monster sheet), each with its own `sheetTabs` and `sheetBlocks`. Mirror `"default"`'s `sheetTabs` and `sheetBlocks` at `systemConfig.sheetTabs` / `systemConfig.sheetBlocks`.

### Linear Item Schema (`compendium.items[]`)
Items use `"folder"` (optional compendium folder string), `passives[]`, and linear `steps[]` (`targets` → `roll` → `modify`):
- **Targets / Area (`type: "targets"`):** `{ "type": "targets", "shape": "targets", "maxTargets": 1 }` (or `"shape": "circle" | "cube" | "cone" | "line" | "self"`, `"radiusCells": 2`, optional `"targetFormula"` / `"radiusFormula"`).
- **Roll (`type: "roll"`):**
  - `rollKind`: `"self"` | `"opposed"` | `"request"`.
  - `formula`: e.g. `"1d20+@str"`.
  - `resultMode`: `"inherit"` | `"sum"` | `"max"` | `"min"` | `"each"` | `"success"` | `"rollUnder"`.
  - `targetFormula`: used when `resultMode === "rollUnder"` (e.g. `"@swords"` or `"65"`).
  - `resultTable`: optional newline-separated table (`"1-2: Bite\n3-4: Tail\n5-6: Breath"`).
  - `critThreshold` / `fumbleThreshold`: optional per-roll overrides (`0` = system default).
  - `allowHpAction`: boolean (if `true`, feeds `Modificar`).
- **Modify (`type: "modify"`):**
  - Resource: `{ "type": "modify", "effectMode": "damage", "targetScope": "targets", "resourceKey": "hp", "amount": 0, "amountFormula": "" }` (`effectMode`: `"damage"` | `"heal"`).
  - Condition: `{ "type": "modify", "effectMode": "condition", "targetScope": "targets", "conditionKey": "poison", "conditionAction": "apply", "conditionRounds": 3, "conditionStacks": 1 }` (`conditionAction`: `"apply"` | `"remove"`).
  - Tray/Bar: `{ "type": "modify", "effectMode": "bonus", "bonusOp": "+", "amountFormula": "1d4" }`.
- **Passives (`passives[]`):**
  - Stat bonus: `{ "target": "ac", "value": 2, "formula": "" }`.
  - Roll Alert (`Aviso`): `{ "mode": "alert", "scope": "all", "requireTags": ["melee"], "note": "+2 on natural even roll", "bonusFormula": "+2" }`.

### `compendium.actors[]` Schema (PCs & Enemies)
```json
{
  "name": "Young Cave Wyrm",
  "isAlly": false,
  "role": "Enemigo",
  "level": 3,
  "folder": "Bestiario",
  "sheetTypeId": "enemy",
  "hp": 45,
  "maxHp": 45,
  "ac": 15,
  "color": "#ef4444",
  "stats": { "str": 4, "dex": 2 },
  "resources": {},
  "texts": { "rasgos": "Escamas blindadas\nAliento ácido" },
  "inventory": [
    {
      "name": "Monster Attack Table",
      "kind": "ability",
      "usageMode": "permanent",
      "steps": [
        { "type": "roll", "rollKind": "self", "label": "Attack", "formula": "1d6", "resultMode": "sum", "resultTable": "1-2: Bite\n3-4: Claw\n5-6: Acid Breath", "allowHpAction": false }
      ]
    }
  ]
}
```
- `isAlly`: `true` for PCs/Protagonists (`role: "Protagonista"`), `false` for Enemies/NPCs (`role: "Enemigo"` or `"Secundario"`, automatically hidden from players in P2P).
- `folder`: compendium folder name (auto-created on import for both `actors[]` and `items[]`).
- `texts`: map of `kind: "text"` block keys (`textMode: "tags"` values use `\n`-separated items).

### `gmScreen` Schema (Optional GM Tables & References)
```json
{
  "activeTabId": "table",
  "tabs": [{ "id": "table", "label": "Mesa", "allowCompendium": false }],
  "widgets": [
    { "id": "w_roll", "tabId": "table", "type": "roll_arbiter", "enabled": true, "title": "Pedir Tirada", "config": {} },
    { "id": "w_tbl", "tabId": "table", "type": "tables", "enabled": true, "title": "Tablas Aleatorias", "config": {} }
  ],
  "tables": [
    { "id": "tbl_loot", "title": "Botín Rápido", "formula": "1d6", "entries": ["1-3: Nada", "4-5: 2d6 monedas", "6: Objeto menor"] }
  ],
  "references": [
    { "id": "ref_core", "title": "Reglas Rápidas", "items": [{ "label": "Crítico", "detail": "20 natural o +10 sobre CD" }] }
  ]
}
```

### Common LLM Anti-Patterns (Do NOT Do)
- **Never use `@stat` inside item formulas:** `@stat` is ONLY valid in `systemConfig.rollFormula`. Items must use exact block aliases (`@str`, `@agi`, `@level`).
- **Set `allowHpAction: false` on attack rolls and `resultTable` rolls:** Only set `allowHpAction: true` on damage/healing rolls that feed a `modify` step.
- **Never invent branching or scripting fields:** Fields like `choice`, `call`, `when`, `onHit`, `if`, or `condition` scripts are unsupported and stripped. Model conditional rules as `Aviso` (`passives: [{ mode: "alert" }]`).
- **Never invent icon names or `resultMode` values:** Only use the exact closed enums listed above.

---

## 3. Minimal Valid Example (PC + Enemy + GM Table)

```json
{
  "format": "rattle-system",
  "schemaVersion": 1,
  "packageType": "system",
  "id": "sys-minimal-example",
  "name": "Minimal Example RPG",
  "version": "1.0.0",
  "author": "GM",
  "license": "CC0-1.0",
  "locked": false,
  "systemConfig": {
    "archetypeId": "d20",
    "rollFormula": "1d20+@stat",
    "resultMode": "sum",
    "outcomeRule": "high",
    "showCrits": true,
    "capabilities": {
      "rollUnder": false,
      "successPools": false,
      "diceRoles": false,
      "resultTables": true,
      "tagsAndAlerts": true,
      "conditionMeta": true,
      "sheetScoreAndSkill": true,
      "sheetDieAndClock": false
    },
    "statusesSchema": [
      { "key": "poison", "label": "Envenenado", "color": "#10b981", "icon": "poison" },
      { "key": "down", "label": "Derribado", "color": "#64748b", "icon": "down" }
    ],
    "itemTypesSchema": [
      { "key": "weapon", "label": "Arma", "starterTemplate": "attack_damage" },
      { "key": "ability", "label": "Habilidad", "starterTemplate": "utility_roll" }
    ],
    "sheetTabs": [
      { "id": "header", "label": "Cabecera" },
      { "id": "main", "label": "Principal" }
    ],
    "sheetBlocks": [
      { "id": "b_hp", "kind": "resource", "key": "hp", "label": "Salud", "max": 20, "maxMode": "fixed", "editableMax": true, "resStyle": "bar", "color": "#10b981", "tabId": "header", "size": "1/2" },
      { "id": "b_ac", "kind": "number", "key": "ac", "label": "Defensa", "valueMode": "manual", "rollMode": "none", "tabId": "header", "size": "1/2" },
      { "id": "b_str", "kind": "number", "key": "str", "alias": "str", "label": "Fuerza", "valueMode": "manual", "rollMode": "base", "tabId": "main", "size": "1/2" }
    ],
    "sheetTypes": [
      {
        "id": "default",
        "label": "Personaje",
        "sheetTabs": [
          { "id": "header", "label": "Cabecera" },
          { "id": "main", "label": "Principal" }
        ],
        "sheetBlocks": [
          { "id": "b_hp", "kind": "resource", "key": "hp", "label": "Salud", "max": 20, "maxMode": "fixed", "editableMax": true, "resStyle": "bar", "color": "#10b981", "tabId": "header", "size": "1/2" },
          { "id": "b_ac", "kind": "number", "key": "ac", "label": "Defensa", "valueMode": "manual", "rollMode": "none", "tabId": "header", "size": "1/2" },
          { "id": "b_str", "kind": "number", "key": "str", "alias": "str", "label": "Fuerza", "valueMode": "manual", "rollMode": "base", "tabId": "main", "size": "1/2" }
        ]
      },
      {
        "id": "enemy",
        "label": "Enemigo",
        "sheetTabs": [{ "id": "main", "label": "Combate" }],
        "sheetBlocks": [
          { "id": "e_hp", "kind": "resource", "key": "hp", "label": "Salud", "max": 30, "maxMode": "fixed", "editableMax": true, "resStyle": "bar", "color": "#ef4444", "tabId": "main", "size": "1/2" },
          { "id": "e_ac", "kind": "number", "key": "ac", "label": "Defensa", "valueMode": "manual", "rollMode": "none", "tabId": "main", "size": "1/2" }
        ]
      }
    ]
  },
  "gmScreen": {
    "activeTabId": "table",
    "tabs": [{ "id": "table", "label": "Mesa", "allowCompendium": false }],
    "widgets": [{ "id": "w_tbl", "tabId": "table", "type": "tables", "enabled": true, "title": "Tablas Aleatorias", "config": {} }],
    "tables": [{ "id": "tbl_oracle", "title": "Oráculo", "formula": "1d6", "entries": ["1-2: No", "3-4: Sí, pero...", "5-6: Sí"] }],
    "references": []
  },
  "compendium": {
    "actors": [
      {
        "name": "Cave Wyrm",
        "isAlly": false,
        "role": "Enemigo",
        "level": 2,
        "folder": "Bestiario",
        "sheetTypeId": "enemy",
        "hp": 30,
        "maxHp": 30,
        "ac": 14,
        "stats": {},
        "resources": {},
        "texts": {},
        "inventory": [
          {
            "name": "Monster Attack Table",
            "kind": "ability",
            "usageMode": "permanent",
            "steps": [
              { "type": "roll", "rollKind": "self", "label": "Attack", "formula": "1d6", "resultMode": "sum", "resultTable": "1-2: Bite\n3-4: Claw\n5-6: Tail Sweep", "allowHpAction": false }
            ]
          }
        ]
      }
    ],
    "items": [
      {
        "name": "Longsword",
        "kind": "weapon",
        "usageMode": "permanent",
        "tags": ["melee"],
        "steps": [
          { "type": "targets", "shape": "targets", "maxTargets": 1 },
          { "type": "roll", "rollKind": "self", "label": "Ataque", "formula": "1d20+@str", "resultMode": "inherit", "allowHpAction": false },
          { "type": "roll", "rollKind": "self", "label": "Daño", "formula": "1d8+@str", "resultMode": "sum", "allowHpAction": true },
          { "type": "modify", "effectMode": "damage", "targetScope": "targets", "resourceKey": "hp", "amount": 0 }
        ]
      }
    ]
  }
}
```

---

## 4. Ready-to-Use Prompt for Any LLM

> "Attach `SYSTEM_ADAPTATION_GUIDE.md` and your RPG PDF. Use the **4-Phase Adaptation Protocol**:
> 1. Start in **Phase 1 (Read-Only)** and output only the 1-page Mechanical Contract (Archetype, `capabilities`, Sheet Block `@aliases`, Statuses, and Automation vs. `Aviso` boundary). Wait for my approval.
> 2. After I approve, output **Phase 2** (`.rattle-system.json` skeleton + 5 canary items) validated against **Phase 3**."
