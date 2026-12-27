import { build } from 'esbuild'; import { resolve } from 'node:path';
const shim = resolve('sim/shim.js');
await build({ entryPoints: ['sim/run.js', 'sim/scan.js'], bundle: true, platform: 'node', format: 'esm', outdir: 'dist-sim', outExtension: { '.js': '.mjs' }, jsx: 'automatic', loader: { '.ts': 'ts' }, plugins: [{ name: 'fake-phone', setup(b) { b.onResolve({ filter: /^(expo|expo-.*|@expo\/ui.*|react\/jsx-runtime)$/ }, () => ({ path: shim })); b.onResolve({ filter: /\?again$/ }, a => ({ path: resolve(a.resolveDir, a.path.replace('?again', '')), suffix: '?again' })); } }] });
