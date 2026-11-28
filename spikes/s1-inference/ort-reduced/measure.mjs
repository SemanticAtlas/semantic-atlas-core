// Size measurements for one build variant directory (or the stock package).
// Usage: node measure.mjs <dir-with-wasm-and-pkg> | node measure.mjs --stock
// Prints JSON: raw / gzip -9 / brotli q11 / base64(gzip) sizes of the .wasm, sizes of the JS glue,
// SHA-256, and the estimated size of an Obsidian main.js that embeds base64(gzip(wasm)) + the JS.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = process.argv[2];
let wasmPath, glue;
if (arg === '--stock') {
  const d = path.join(here, 'node_modules/onnxruntime-web/dist');
  wasmPath = path.join(d, 'ort-wasm-simd-threaded.wasm');
  glue = { 'ort.wasm.bundle.min.mjs': path.join(d, 'ort.wasm.bundle.min.mjs'),
           'ort.wasm.min.mjs': path.join(d, 'ort.wasm.min.mjs'),
           'ort-wasm-simd-threaded.mjs': path.join(d, 'ort-wasm-simd-threaded.mjs') };
} else {
  const d = path.resolve(arg);
  wasmPath = path.join(d, 'ort-wasm-simd.wasm');
  glue = { 'ort.wasm.bundle.min.mjs': path.join(d, 'pkg/ort.wasm.bundle.min.mjs'),
           'ort.wasm.min.mjs': path.join(d, 'pkg/ort.wasm.min.mjs'),
           'ort-wasm-simd.mjs': path.join(d, 'ort-wasm-simd.mjs') };
}
const sha = (b) => createHash('sha256').update(b).digest('hex');
const gz = (b) => gzipSync(b, { level: 9 });
const br = (b) => brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } });
const wasm = readFileSync(wasmPath);
const wgz = gz(wasm);
const res = {
  wasm: { file: wasmPath, sha256: sha(wasm), raw: wasm.length, gzip9: wgz.length, brotli11: br(wasm).length,
          base64_gzip: Buffer.from(wgz).toString('base64').length, base64_raw: wasm.toString('base64').length },
  glue: {},
};
for (const [k, p] of Object.entries(glue)) {
  if (!existsSync(p)) continue;
  const b = readFileSync(p);
  res.glue[k] = { raw: b.length, gzip9: gz(b).length, sha256: sha(b) };
}
const bundle = res.glue['ort.wasm.bundle.min.mjs'];
if (bundle) {
  // main.js = ORT JS bundle (emscripten glue inlined) + wasm as base64(gzip) string; plugin code not counted
  res.mainjs_estimate = { ort_js: bundle.raw, wasm_b64gz: res.wasm.base64_gzip, total: bundle.raw + res.wasm.base64_gzip };
}
console.log(JSON.stringify(res, null, 1));
