// Obsidian-style main.js simulation: bundle a variant's ort.wasm.bundle.min.mjs (ESM, emscripten glue
// inlined) into ONE CommonJS file, with the .wasm embedded as a base64(gzip) string that is inflated at
// runtime with DecompressionStream (no fetch, no extra file). Then load that file with require() and
// embed one text, to check the whole chain works outside the ESM/package context.
//
//   node make_mainjs.mjs <variant>          -> out/<variant>/main.js (+ prints sizes)
//   node make_mainjs.mjs <variant> --test   -> also require() it and run the e5-small q8 model once
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const [variant, flag] = process.argv.slice(2);
const pkg = variant === 'stock' ? path.join(HERE, 'node_modules/onnxruntime-web/dist') : path.join(HERE, 'out', variant, 'pkg');
const wasm = readFileSync(path.join(pkg, 'ort-wasm-simd-threaded.wasm'));
const b64 = gzipSync(wasm, { level: 9 }).toString('base64');
const tmp = path.join(HERE, 'build', 'tmp', `mainjs-${variant}`);
mkdirSync(tmp, { recursive: true });
const entry = path.join(tmp, 'entry.mjs');
writeFileSync(entry, `
import * as ort from ${JSON.stringify(path.join(pkg, 'ort.wasm.bundle.min.mjs'))};
const WASM_B64_GZ = ${JSON.stringify(b64)};
async function wasmBytes() {
  const gz = Uint8Array.from(atob(WASM_B64_GZ), (c) => c.charCodeAt(0));
  const ds = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(ds).arrayBuffer();
}
export async function createSession(modelBytes) {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmBinary = await wasmBytes();
  return ort.InferenceSession.create(modelBytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
}
export { ort };
`);
const esbuild = (await import(path.join(HERE, 'build/onnxruntime/js/node_modules/esbuild/lib/main.js'))).default;
const outFile = path.join(HERE, 'out', variant, 'main.js');
mkdirSync(path.dirname(outFile), { recursive: true });
const res = await esbuild.build({
  entryPoints: [entry], bundle: true, format: 'cjs', platform: 'browser', target: 'es2020', minify: true,
  outfile: outFile, logLevel: 'warning', metafile: true,
  // what an Obsidian plugin build typically marks external; ORT's browser bundle does not need them
  external: ['obsidian', 'electron', 'node:*', 'module', 'worker_threads', 'fs', 'path', 'os'],
});
const size = readFileSync(outFile).length;
const gz = gzipSync(readFileSync(outFile), { level: 9 }).length;
console.log(JSON.stringify({ variant, mainjs: outFile, bytes: size, gzip9: gz, wasm_b64gz: b64.length, under5MB: size < 5 * 2 ** 20, under3MB: size < 3 * 2 ** 20 }));

if (flag === '--test') {
  globalThis.fetch = () => { throw new Error('network access attempted'); };
  const require = createRequire(import.meta.url);
  const t0 = performance.now();
  const m = require(outFile);
  const mdir = path.join(os.homedir(), '.cache/semantic-atlas-spikes/models/Xenova__multilingual-e5-small/761b726dd34fb83930e26aab4e9ac3899aa1fa78');
  const model = variant.startsWith('M') ? path.join(HERE, 'build/cfg/e5-small.ort/model.ort') : path.join(mdir, 'onnx/model_quantized.onnx');
  const s = await m.createSession(new Uint8Array(readFileSync(model)));
  const t1 = performance.now();
  const ids = [0, 47, 9, 5, 2]; // any valid ids: smoke test only
  const T = (a) => new m.ort.Tensor('int64', BigInt64Array.from(a, BigInt), [1, a.length]);
  const out = await s.run({ input_ids: T(ids), attention_mask: T(ids.map(() => 1)), token_type_ids: T(ids.map(() => 0)) });
  const h = out[s.outputNames[0]];
  console.log(JSON.stringify({ requireAndCreateMs: Math.round(t1 - t0), outputDims: h.dims, first: Array.from(h.data.slice(0, 3)) }));
}
