const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');
const tests = process.argv.includes('--tests');

/** Extension host bundle (Node, vscode external). */
const extensionConfig = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  outfile: 'dist/extension.js',
  external: ['vscode'],
  sourcemap: !production,
  minify: production,
  logLevel: 'info'
};

/** Webview bundle (browser, includes Chart.js). */
const webviewConfig = {
  entryPoints: ['src/ui/dashboard/webview.ts'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  outfile: 'dist/webview.js',
  sourcemap: !production,
  minify: production,
  logLevel: 'info'
};

function listTestEntries() {
  const dir = path.join(__dirname, 'test');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.test.ts'))
    .map((f) => path.join('test', f));
}

const testConfig = {
  entryPoints: listTestEntries(),
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  outdir: 'out-test',
  external: ['vscode', 'node:test', 'node:assert'],
  sourcemap: true,
  logLevel: 'info'
};

async function main() {
  if (tests) {
    await esbuild.build(testConfig);
    return;
  }

  if (watch) {
    const ctxExt = await esbuild.context(extensionConfig);
    const ctxWeb = await esbuild.context(webviewConfig);
    await Promise.all([ctxExt.watch(), ctxWeb.watch()]);
    console.log('[esbuild] watching…');
    return;
  }

  await Promise.all([esbuild.build(extensionConfig), esbuild.build(webviewConfig)]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
