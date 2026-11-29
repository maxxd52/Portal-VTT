import fs from 'node:fs';
import path from 'node:path';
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

async function build() {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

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
  const distIndex = rawIndex
    .replace(/css\/landing\.css\?v=[^"'`]+/, landingCssOut)
    .replace(/js\/landing\.js\?v=[^"'`]+/, landingJsOut);
  fs.writeFileSync(path.join(DIST_DIR, 'index.html'), distIndex, 'utf8');

  const rawApp = fs.readFileSync(path.join(ROOT_DIR, 'app.html'), 'utf8');
  const distApp = rawApp
    .replace(/css\/styles\.css\?v=[^"'`]+/, stylesCssOut)
    .replace(/js\/main\.js\?v=[^"'`]+/, mainJsOut);
  fs.writeFileSync(path.join(DIST_DIR, 'app.html'), distApp, 'utf8');

  fs.copyFileSync(path.join(ROOT_DIR, '_headers'), path.join(DIST_DIR, '_headers'));

  const assetsSrc = path.join(ROOT_DIR, 'assets');
  if (fs.existsSync(assetsSrc)) {
    fs.cpSync(assetsSrc, path.join(DIST_DIR, 'assets'), { recursive: true });
  }

  console.log(
    `Built dist/: ${landingCssOut}, ${landingJsOut}, ${stylesCssOut}, ${mainJsOut}`
  );
}

await build();
