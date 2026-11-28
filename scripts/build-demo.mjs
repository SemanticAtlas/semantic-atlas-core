// Builds docs/demo into a folder (default: demo-dist/, not versioned) with the engine's wasm.
// Usage: node scripts/build-demo.mjs [outdir]
import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const out = process.argv[2] ?? 'demo-dist';
mkdirSync(out, { recursive: true });
await build({ entryPoints: ['docs/demo/demo.ts'], bundle: true, format: 'esm', target: 'es2022', outfile: `${out}/demo.js`, logLevel: 'warning' });
copyFileSync('docs/demo/relations.html', `${out}/index.html`);
copyFileSync(createRequire(import.meta.url).resolve('@semanticatlas/engine/engine.wasm'), `${out}/engine.wasm`);
console.log(`demo built in ${out}/`);
