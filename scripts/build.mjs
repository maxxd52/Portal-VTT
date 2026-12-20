import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const stripVersionQueryPlugin = {
  name: 'strip-version-query',
  setup(build) {
    build.onResolve({ filter: /\?v=[^"'`]+$/ }, (args) => {
      if (!args.path.startsWith('.')) return null;
      const cleanRel = args.path.replace(/\?.*$/, '');
      const resolved = path.resolve(args.resolveDir, cleanRel);
      return { path: resolved };
    });
  }
};

function findOutputByEntry(metafile, entryRelPath) {
  const target = entryRelPath.replace(/\\/g, '/');
  for (const [outPath, info] of Object.entries(metafile.outputs || {})) {
    if (info.entryPoint && info.entryPoint.replace(/\\/g, '/') === target) {
      return outPath.replace(/\\/g, '/').replace(/^dist\//, '');
    }
  }
  throw new Error(`Missing build output for entryPoint: ${entryRelPath}`);
}

function replaceRequired(source, pattern, replacement, label) {
  if (!pattern.test(source)) {
    throw new Error(`Expected pattern not found while rewriting ${label}`);
  }
  return source.replace(pattern, replacement);
}

async function buildTailwindCss() {
  const tailwindCliPath = path.join(ROOT_DIR, 'node_modules', 'tailwindcss', 'lib', 'cli.js');
  const tmpTailwindPath = path.join(DIST_DIR, 'css', 'tailwind.tmp.css');
  fs.mkdirSync(path.dirname(tmpTailwindPath), { recursive: true });

  execFileSync(
    process.execPath,
    [
      tailwindCliPath,
      '-c',
      path.join(ROOT_DIR, 'tailwind.config.cjs'),
      '-i',
      path.join(ROOT_DIR, 'css', 'tailwind.input.css'),
      '-o',
      tmpTailwindPath,
      '--minify'
    ],
    { cwd: ROOT_DIR, stdio: 'pipe' }
  );

  const cssBuf = fs.readFileSync(tmpTailwindPath);
  const hash = crypto.createHash('sha256').update(cssBuf).digest('hex').slice(0, 8).toUpperCase();
  const outRel = `css/tailwind.${hash}.css`;
  fs.writeFileSync(path.join(DIST_DIR, outRel), cssBuf);
  fs.rmSync(tmpTailwindPath, { force: true });
  return outRel;
}

async function build() {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  const tailwindCssOut = await buildTailwindCss();

  const jsResult = await esbuild.build({
    absWorkingDir: ROOT_DIR,
    entryPoints: ['js/main.js', 'js/landing.js'],
    outdir: 'dist/js',
    entryNames: '[name].[hash]',
    chunkNames: 'chunks/[name].[hash]',
    bundle: true,
    splitting: true,
    minify: true,
    format: 'esm',
    target: ['es2022'],
    external: ['https://*'],
    metafile: true,
    plugins: [stripVersionQueryPlugin]
  });

  const cssResult = await esbuild.build({
    absWorkingDir: ROOT_DIR,
    entryPoints: ['css/styles.css', 'css/landing.css'],
    outdir: 'dist/css',
    entryNames: '[name].[hash]',
    bundle: true,
    minify: true,
    metafile: true
  });

  const mainJsOut = findOutputByEntry(jsResult.metafile, 'js/main.js');
  const landingJsOut = findOutputByEntry(jsResult.metafile, 'js/landing.js');
  const stylesCssOut = findOutputByEntry(cssResult.metafile, 'css/styles.css');
  const landingCssOut = findOutputByEntry(cssResult.metafile, 'css/landing.css');

  const rawIndex = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  let distIndex = replaceRequired(rawIndex, /css\/landing\.css\?v=[^"'`]+/, landingCssOut, 'index.html landing.css');
  distIndex = replaceRequired(distIndex, /js\/landing\.js\?v=[^"'`]+/, landingJsOut, 'index.html landing.js');
  fs.writeFileSync(path.join(DIST_DIR, 'index.html'), distIndex, 'utf8');

  const rawApp = fs.readFileSync(path.join(ROOT_DIR, 'app.html'), 'utf8');
  let distApp = replaceRequired(
    rawApp,
    /[ \t]*<script\s+src="https:\/\/cdn\.tailwindcss\.com"><\/script>\r?\n?/,
    '',
    'app.html tailwind CDN'
  );
  distApp = replaceRequired(
    distApp,
    /<link\s+rel="stylesheet"\s+href="css\/styles\.css\?v=[^"'`]+?"\s*\/?>/,
    `<link rel="stylesheet" href="${stylesCssOut}" />\n  <link rel="stylesheet" href="${tailwindCssOut}" />`,
    'app.html styles.css'
  );
  distApp = replaceRequired(distApp, /js\/main\.js\?v=[^"'`]+/, mainJsOut, 'app.html main.js');
  fs.writeFileSync(path.join(DIST_DIR, 'app.html'), distApp, 'utf8');

  fs.copyFileSync(path.join(ROOT_DIR, '_headers'), path.join(DIST_DIR, '_headers'));
  fs.copyFileSync(path.join(ROOT_DIR, 'robots.txt'), path.join(DIST_DIR, 'robots.txt'));
  fs.copyFileSync(path.join(ROOT_DIR, 'manifest.json'), path.join(DIST_DIR, 'manifest.json'));

  const assetsSrc = path.join(ROOT_DIR, 'assets');
  if (fs.existsSync(assetsSrc)) {
    fs.cpSync(assetsSrc, path.join(DIST_DIR, 'assets'), { recursive: true });
  }

  console.log(
    `Built dist/: ${landingCssOut}, ${landingJsOut}, ${tailwindCssOut}, ${stylesCssOut}, ${mainJsOut}`
  );
}

await build();
