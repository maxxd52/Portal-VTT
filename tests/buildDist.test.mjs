import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

test('scripts/build.mjs produces a minified hashed dist/ excluding internal docs and tests', () => {
  const scriptPath = path.join(ROOT_DIR, 'scripts', 'build.mjs');
  assert.equal(fs.existsSync(scriptPath), true, 'scripts/build.mjs must exist');

  execFileSync(process.execPath, [scriptPath], { cwd: ROOT_DIR, stdio: 'pipe' });

  for (const rel of ['index.html', 'app.html', '_headers', 'robots.txt', 'manifest.json']) {
    assert.equal(fs.existsSync(path.join(DIST_DIR, rel)), true, `dist/${rel} must exist`);
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(DIST_DIR, 'manifest.json'), 'utf8'));
  assert.ok(manifest.name && manifest.start_url && manifest.display && Array.isArray(manifest.icons) && manifest.icons.length > 0);
  assert.equal(fs.existsSync(path.join(DIST_DIR, manifest.icons[0].src)), true, 'dist/ manifest icon must exist');

  // Must NOT expose internal repo files, docs, rules, or tests
  for (const forbidden of [
    'AGENTS.md',
    'ARCHITECTURE.md',
    'DOMAIN.md',
    'STATUS.md',
    'docs',
    'tests',
    'firestore.rules',
    'firebase.json',
    'package.json',
    'scripts',
    'tailwind.config.cjs'
  ]) {
    assert.equal(
      fs.existsSync(path.join(DIST_DIR, forbidden)),
      false,
      `dist/${forbidden} must NOT be published`
    );
  }

  const indexHtml = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');
  const landingCssMatch = indexHtml.match(/href="(css\/landing\.[A-Za-z0-9_-]+\.css)"/);
  const landingJsMatch = indexHtml.match(/src="(js\/landing\.[A-Za-z0-9_-]+\.js)"/);
  assert.ok(landingCssMatch, 'dist/index.html must reference hashed landing CSS');
  assert.ok(landingJsMatch, 'dist/index.html must reference hashed landing JS');
  assert.equal(fs.existsSync(path.join(DIST_DIR, landingCssMatch[1])), true);
  assert.equal(fs.existsSync(path.join(DIST_DIR, landingJsMatch[1])), true);

  const appHtml = fs.readFileSync(path.join(DIST_DIR, 'app.html'), 'utf8');
  assert.doesNotMatch(appHtml, /cdn\.tailwindcss\.com/, 'dist/app.html must not load Tailwind Play CDN');

  const tailwindCssMatch = appHtml.match(/href="(css\/tailwind\.[A-Za-z0-9_-]+\.css)"/);
  const appCssMatch = appHtml.match(/href="(css\/styles\.[A-Za-z0-9_-]+\.css)"/);
  const appJsMatch = appHtml.match(/src="(js\/main\.[A-Za-z0-9_-]+\.js)"/);
  assert.ok(tailwindCssMatch, 'dist/app.html must reference hashed Tailwind CSS');
  assert.ok(appCssMatch, 'dist/app.html must reference hashed app CSS');
  assert.ok(appJsMatch, 'dist/app.html must reference hashed main JS');
  assert.ok(
    appHtml.indexOf(appCssMatch[1]) < appHtml.indexOf(tailwindCssMatch[1]),
    'dist/app.html must load Tailwind CSS after styles.css so utility classes (.hidden, etc.) override component defaults just like Play CDN'
  );
  assert.equal(fs.existsSync(path.join(DIST_DIR, tailwindCssMatch[1])), true);
  assert.equal(fs.existsSync(path.join(DIST_DIR, appCssMatch[1])), true);
  assert.equal(fs.existsSync(path.join(DIST_DIR, appJsMatch[1])), true);

  const tailwindCss = fs.readFileSync(path.join(DIST_DIR, tailwindCssMatch[1]), 'utf8');
  for (const utilPattern of [/\.flex\b/, /\.hidden\b/, /\.grid\b/, /\.fixed\b/]) {
    assert.match(tailwindCss, utilPattern, `compiled Tailwind CSS must include ${utilPattern}`);
  }

  const mainBundle = fs.readFileSync(path.join(DIST_DIR, appJsMatch[1]), 'utf8');
  assert.doesNotMatch(mainBundle, /ENTRYPOINT: INICIALIZACIÓN/);

  const allJsFiles = fs.readdirSync(path.join(DIST_DIR, 'js'), { recursive: true })
    .filter((f) => String(f).endsWith('.js'))
    .map((f) => fs.readFileSync(path.join(DIST_DIR, 'js', String(f)), 'utf8'))
    .join('\n');
  assert.match(allJsFiles, /https:\/\/www\.gstatic\.com\/firebasejs\//);
});
