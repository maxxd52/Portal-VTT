import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const stylesCss = fs.readFileSync(path.join(rootDir, 'css', 'styles.css'), 'utf8');
const landingCss = fs.readFileSync(path.join(rootDir, 'css', 'landing.css'), 'utf8');
const appHtml = fs.readFileSync(path.join(rootDir, 'app.html'), 'utf8');
const hudOverlayJs = fs.readFileSync(path.join(rootDir, 'js', 'ui', 'hudOverlayView.js'), 'utf8');
const sheetBlocksJs = fs.readFileSync(path.join(rootDir, 'js', 'ui', 'sheetBlocksView.js'), 'utf8');
const sheetResourcesJs = fs.readFileSync(path.join(rootDir, 'js', 'ui', 'sheetResourcesView.js'), 'utf8');
const diceViewJs = fs.readFileSync(path.join(rootDir, 'js', 'ui', 'diceView.js'), 'utf8');

test('styles.css defines chamfer and sharp radius tokens under :root', () => {
  assert.match(stylesCss, /--chamfer-sm:\s*5px;/);
  assert.match(stylesCss, /--chamfer-md:\s*9px;/);
  assert.match(stylesCss, /--chamfer-lg:\s*12px;/);
  assert.match(stylesCss, /--radius-sharp:\s*2px;/);
});

test('styles.css applies chamfered polygon geometry to .portal-panel and .portal-btn-accent', () => {
  assert.match(stylesCss, /\.portal-panel\s*\{[\s\S]*?clip-path:\s*polygon\(/);
  assert.match(stylesCss, /\.portal-btn-accent\s*\{[\s\S]*?clip-path:\s*polygon\(/);
});

test('styles.css isolates popover-hosting .portal-panel elements from clip-path via ::before', () => {
  assert.match(
    stylesCss,
    /header\s+\.portal-panel:has\(\.portal-pop\)[\s\S]*?#tablePresenceBar[\s\S]*?clip-path:\s*none;/
  );
  assert.match(
    stylesCss,
    /header\s+\.portal-panel:has\(\.portal-pop\)::before[\s\S]*?#tablePresenceBar::before[\s\S]*?clip-path:\s*polygon\(/
  );
});

test('styles.css remaps Tailwind rectangular rounded-* utilities to crisp sharp corners without breaking .rounded-full', () => {
  for (const cls of ['.rounded-lg', '.rounded-xl', '.rounded-2xl', '.rounded-3xl']) {
    assert.ok(stylesCss.includes(cls), `Expected ${cls} override in styles.css`);
  }
  assert.match(stylesCss, /\.rounded-lg[\s\S]*?\.rounded-3xl[\s\S]*?border-radius:\s*var\(--radius-sharp\)/);
  assert.doesNotMatch(stylesCss, /(^|\n)\s*\.rounded-full\s*\{[\s\S]*?border-radius:\s*var\(--radius-sharp\)/);
});

test('landing.css implements Phase 2 faceted chamfered geometry and preserves semantic circles', () => {
  assert.match(landingCss, /--chamfer-sm:\s*6px;/);
  assert.match(landingCss, /--chamfer-md:\s*11px;/);
  assert.match(landingCss, /--chamfer-lg:\s*14px;/);
  assert.match(landingCss, /--radius-sharp:\s*2px;/);

  for (const sel of ['.stage-frame', '.bento-card', '.plan-card', '.btn-primary', '.join-bar', '.auth-notice', '.stage-roll-card', '.brand-mark']) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(
      landingCss,
      new RegExp(`${escaped}[^{]*\\{[^}]*clip-path:\\s*polygon\\(`),
      `Expected ${sel} in landing.css to use clip-path: polygon(...)`
    );
  }

  for (const sel of ['.btn', '.pill-badge', '.stage-screen', '.feature-icon', '.stage-dock']) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(
      landingCss,
      new RegExp(`${escaped}[^{]*\\{[^}]*border-radius:\\s*var\\(--radius-sharp\\);`),
      `Expected ${sel} in landing.css to use border-radius: var(--radius-sharp);`
    );
  }

  for (const sel of ['.pill-dot', '.stage-avatar', '.stage-token']) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(
      landingCss,
      new RegExp(`${escaped}[^{]*\\{[^}]*border-radius:\\s*999px;`),
      `Expected ${sel} in landing.css to preserve border-radius: 999px;`
    );
  }
});

test('app.html removes useless #lblActiveTokensCount badge and d20 base highlight', () => {
  assert.doesNotMatch(appHtml, /id="lblActiveTokensCount"/);
  assert.doesNotMatch(appHtml, /data-die="20"[^>]*is-featured/);
  assert.doesNotMatch(stylesCss, /\.portal-die-btn\.is-featured/);
});

test('hudOverlayView.js guards lblActiveTokensCount before updating textContent', () => {
  assert.match(hudOverlayJs, /if\s*\(\s*this\.els\.lblActiveTokensCount\s*\)/);
});

test('styles.css uses var(--radius-sharp) on inner UI controls including stepper, inputs, cards, pills, and rounded-full buttons', () => {
  for (const selector of [
    '.portal-stepper',
    '.portal-stepper-btn',
    '.portal-input',
    '.portal-list-row',
    '.portal-map-card',
    '.portal-roll-pill',
    '.portal-roll-chip',
    '.portal-ctx-item',
    '.portal-unified-tooltip',
    '.portal-btn.rounded-full'
  ]) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(
      stylesCss,
      new RegExp(`${escaped}[^{]*\\{[^}]*border-radius:\\s*var\\(--radius-sharp\\)`),
      `Expected ${selector} to use border-radius: var(--radius-sharp)`
    );
  }
});

test('styles.css neutralizes .portal-btn.portal-panel diamond clip-path and enforces !important on Tier-2 overrides', () => {
  assert.match(
    stylesCss,
    /\.portal-btn\.portal-panel\s*\{[\s\S]*?clip-path:\s*none;[\s\S]*?border-radius:\s*var\(--radius-sharp\)\s*!important;/
  );
  assert.match(
    stylesCss,
    /\.rounded-xl[\s\S]*?border-radius:\s*var\(--radius-sharp\)\s*!important;/
  );
  assert.match(
    stylesCss,
    /\.portal-btn\.rounded-full[\s\S]*?border-radius:\s*var\(--radius-sharp\)\s*!important;/
  );
});

test('sheetBlocksView.js and sheetResourcesView.js render centered SVG icons inside delta buttons', () => {
  assert.doesNotMatch(sheetBlocksJs, /data-blk-res-delta=[^>]*>[-+]<\/button>/);
  assert.doesNotMatch(sheetResourcesJs, /data-res-delta=[^>]*>[-+]<\/button>/);
  assert.match(sheetBlocksJs, /data-blk-res-delta=[^>]*><svg /);
  assert.match(sheetResourcesJs, /data-res-delta=[^>]*><svg /);
});

test('styles.css unifies slate and parchment themes with Alquimia brand palette and accent-ink contrast', () => {
  assert.match(stylesCss, /\[data-theme="slate"\][\s\S]*?--bg-canvas:\s*#05070a;/);
  assert.match(stylesCss, /\[data-theme="slate"\][\s\S]*?--accent-primary:\s*#c99a3e;/);
  assert.match(stylesCss, /\[data-theme="slate"\][\s\S]*?--accent-ink:\s*#0c1015;/);
  assert.match(stylesCss, /\[data-theme="slate"\][\s\S]*?--secondary-accent:\s*#3898ab;/);
  assert.match(stylesCss, /\[data-theme="parchment"\][\s\S]*?--bg-canvas:\s*#f6f2ea;/);
  assert.match(stylesCss, /\[data-theme="parchment"\][\s\S]*?--accent-primary:\s*#9c7120;/);
  assert.match(stylesCss, /\[data-theme="parchment"\][\s\S]*?--accent-ink:\s*#fffcf5;/);
  assert.match(stylesCss, /\.portal-btn-accent\s*\{[\s\S]*?color:\s*var\(--accent-ink,\s*#ffffff\);/);
  assert.match(appHtml, /data-theme-pick="slate"[\s\S]*?background:#c99a3e/);
  assert.match(appHtml, /data-theme-pick="parchment"[\s\S]*?background:#9c7120/);
});

test('app.html loads Fraunces and styles.css applies --font-display selectively to protagonist typography', () => {
  assert.match(appHtml, /Fraunces:opsz,wght@9\.\.144,600;9\.\.144,700/);
  assert.match(stylesCss, /--font-display:\s*'Fraunces',\s*Georgia,\s*serif;/);
  for (const sel of [
    '.font-display',
    '.portal-scene-curtain-title',
    '#lblDiceTotal',
    '#btnBrandLobby > span',
    '.portal-modal-backdrop > .portal-panel h2',
    '#inpSheetName',
    '#journalReadTitle',
    '#journalPresentationTitle'
  ]) {
    assert.ok(stylesCss.includes(sel), `Expected ${sel} in styles.css display font rule`);
  }
  assert.match(stylesCss, /\.font-display[\s\S]*?font-family:\s*var\(--font-display\);/);
});

test('diceView.js and styles.css give #dice3dOverlay hexagonal watermark and reactive crit/fumble chamfer borders', () => {
  assert.doesNotMatch(diceViewJs, /rgba\(139,\s*92,\s*246/);
  assert.match(diceViewJs, /dataset\.rollOutcome\s*=/);
  assert.match(stylesCss, /\.portal-roll-card::before\s*\{/);
  assert.match(stylesCss, /\.portal-roll-card\[data-roll-outcome="crit"\]/);
  assert.match(stylesCss, /\.portal-roll-card\[data-roll-outcome="fumble"\]/);
  assert.match(stylesCss, /var\(--roll-border/);
  assert.doesNotMatch(stylesCss, /#dice3dOverlay:not\(\.is-open\)\s*\{[^}]*display:\s*none/);
  assert.match(stylesCss, /\.portal-roll-close\s*\{[^}]*z-index:\s*5;/);
});

test('styles.css adds top accent crown on modals/drawers and linear indicator with --tab-border on edge rails', () => {
  assert.match(
    stylesCss,
    /\.portal-modal-backdrop\s*>\s*\.portal-panel,\s*\.portal-drawer-left,\s*\.portal-drawer-right\s*\{[\s\S]*?color-mix\(in srgb,\s*var\(--accent-primary\)/
  );
  assert.match(stylesCss, /\.portal-edge-tab\s*\{[\s\S]*?--tab-border:\s*var\(--border-subtle\);/);
  assert.match(stylesCss, /\.portal-edge-tab-left\.portal-btn-active\s*\{[\s\S]*?inset 2\.5px 0 0 var\(--accent-primary\)/);
  assert.match(stylesCss, /\.portal-edge-tab-right\.portal-btn-active\s*\{[\s\S]*?inset -2\.5px 0 0 var\(--accent-primary\)/);
  assert.match(stylesCss, /html\[data-rails-swapped="true"\]\s*\.portal-edge-tab-left\.portal-btn-active\s*\{[\s\S]*?inset -2\.5px 0 0 var\(--accent-primary\)/);
  assert.match(stylesCss, /html\[data-rails-swapped="true"\]\s*\.portal-edge-tab-right\.portal-btn-active\s*\{[\s\S]*?inset 2\.5px 0 0 var\(--accent-primary\)/);
});

test('styles.css gives 2.5D board slab sharp corners and removes competing desk grid lines', () => {
  for (const sel of ['#worldTransformLayer::before', '#worldTransformLayer::after', '#customMapImg,\n#boardGrainLayer', '#fogCanvas']) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(
      stylesCss,
      new RegExp(`${escaped}\\s*\\{[^}]*border-radius:\\s*var\\(--radius-sharp\\)`),
      `Expected ${sel} to use border-radius: var(--radius-sharp)`
    );
  }
  assert.doesNotMatch(stylesCss, /#vttStage\s*\{[^}]*repeating-linear-gradient/);
});

test('styles.css anchors #optionsPopover safely via fixed right on mobile <= 639px', () => {
  assert.match(
    stylesCss,
    /@media\s*\(max-width:\s*639px\)\s*\{\s*#optionsPopover\s*\{[^}]*position:\s*fixed;[^}]*right:\s*12px;/
  );
});
