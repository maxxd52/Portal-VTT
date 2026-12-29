# Repository Agent Guide — Portal-VTT

## Key Commands
- **Run unit tests:** `node --test tests/*.test.mjs`
- **Run locally in browser:** Run `npm run dev` (`scripts/dev.mjs`, serves `/` and `/app` / `/app.html` on `http://localhost:8080` with `Cache-Control: no-store` and no `301` clean-URL redirects). Native ES Modules require HTTP(S), not `file://`.
- **Production Build (Cloudflare Pages):** `npm run build` (`scripts/build.mjs` via `esbuild` -> `dist/`). Local dev and unit tests run directly from native ES Modules without a build step.
- **Local Browser-Test Fixture:** `tests/fixtures/local/anatema.portal` (gitignored, contains private copyrighted art) is the local cartridge fixture to import in browser verification sessions when testing real tokens, maps, and items.

## Repo-Specific Conventions
- **Facade Mixin Pattern:** `Service` (`js/core/service.js`) and `View` (`js/core/view.js`) compose domain methods from `js/services/*` and `js/ui/*` via `Object.assign` / object spread. Keep public entry points on `Service.*` and `View.*`.
- **Pure Selectors & Utils:** Keep `js/core/selector.js` and `js/utils/*` free of DOM access and state mutations so they run cleanly in Node `node --test` without browser mocks.
- **Cache-Busting Tag (`?v=...`):** Whenever changing `css/styles.css` or updating module import tags, bump `?v=...` uniformly across `index.html`, `js/`, and `tests/`. Verify with `node --test tests/*.test.mjs`.
- **Defensive Inline SVGs:** Always set explicit `width`/`height` HTML attributes (and Tailwind size utilities when applicable) on inline UI `<svg>` icons in `index.html` so they never expand full-width if CSS is cached or delayed.
- **UI Edge Rails & Collapsed Defaults:** Side drawers (`sheetOpen`, `drawerOpen`, `gmScreenOpen`, `journalOpen`) start collapsed (`false`) by default. Left rail (`#leftEdgeRail`) holds mutually exclusive Character Sheets and GM Screen (for GM); right rail (`#rightEdgeRail`) holds mutually exclusive Journal and Vault/Baúl (for GM).
- **UX & Design Rules (`docs/DESIGN_PRINCIPLES.md`):** Follow the `+`/`Editar` toggle + explicit `Guardar` draft contract, strict Browse/Read/Edit mode separation, zero redundant controls, and centered anti-spoiler preview modals before GM reveals.
- **Shared UI Builders (Reuse Before Rebuilding):** Per `docs/DESIGN_PRINCIPLES.md` Law 8, never build a parallel UI for an existing domain widget (e.g., sequence step cards, formula helpers, pickers). Extract and parameterize the shared renderer/binder so all surfaces share identical visuals and behavior.
- **Linear Sequences & Single Hint Surface:** Keep item sequences strictly linear (`Objetivos/Área`, `Tirada`, `Modificar`) with live step-compatible composition (`sequenceComposeModel.js`) rather than branching/conditional automation (`choice`/`call`/`when`). Place all instructional/help micro-hints exclusively in `resolveContextualHint` (`js/utils/tooltipModel.js`), never duplicated inside floating sequence or roll cards.
- **UI Language vs Code Language:** Code, identifiers, tests, and harness docs are in English; user-facing UI strings in `index.html` and `js/ui/*` are in Spanish (matching the existing app).
- **Clean ESM Extraction (UTF-8 No BOM):** When extracting mixins or helpers, prune orphaned imports in the source file within the same slice and write files as clean UTF-8 without BOM via `edit_file`/`write_file` or Node `fs.writeFileSync(..., 'utf8')` (never PowerShell 5.1 `Set-Content -Encoding UTF8`).

## Careful / High-Risk Areas
- **P2P Redaction & Privacy (`worldRedaction.js`, `selector.js`, `realtimeBridge.js`):** Never leak GM-only data (`gmScreen`, `secretDc`, `privateNotes`, private journal blocks, or non-owned token stats/inventory) in `WORLD_SYNC` or `extractWorldForSeat`.
- **Persistence & Cartridges (`browserVault.js`, `cartridgePacker.js`):** Preserve backward compatibility for stored portals and `.portal` cartridges, and retain any `mediaId` referenced by any Journal in `mediaAssets`.
- **Pre-existing Dirty Worktree:** Check `git status` before staging/committing; never commit unless explicitly asked.
