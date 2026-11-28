// Spike S1 (ORT reduced track): parity + speed benchmark of onnxruntime-web builds in Node.
//
//   node --expose-gc bench.mjs                     # every engine x model, one child process each
//   node --expose-gc bench.mjs one <engine> <model> [q8|fp32]   # a single run, JSON on stdout
//
// Engines: "stock" = npm onnxruntime-web 1.31.1 (threaded SIMD wasm, run with numThreads=1),
//          "A" | "E" | "G" | "T" | "X" | ... = out/<variant>/pkg built by build.sh.
// The WASM is always handed over as bytes (env.wasm.wasmBinary); fetch() is disabled to prove that
// nothing is downloaded. Preprocessing mirrors ../compute_reference.py: prefix, add special tokens,
// truncate to 512 keeping the final special token, attention_mask = 1, token_type_ids = 0 if the model
// has that input, CLS (granite) or mean (e5) pooling, L2 normalisation.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Tokenizer } from '@huggingface/tokenizers';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const S1 = path.dirname(HERE);
const CACHE = path.join(os.homedir(), '.cache/semantic-atlas-spikes/models');
const MAX_TOKENS = 512;
const REPS = Number(process.env.REPS ?? 5);
const OPT_LEVEL = process.env.OPT_LEVEL ?? 'all'; // 'disabled' | 'basic' | 'extended' | 'all'

function engineFiles(engine) {
  if (engine === 'stock') {
    const d = path.join(HERE, 'node_modules/onnxruntime-web/dist');
    return { js: path.join(d, 'ort.wasm.bundle.min.mjs'), wasm: path.join(d, 'ort-wasm-simd-threaded.wasm') };
  }
  const d = path.join(HERE, 'out', engine, 'pkg');
  return { js: path.join(d, 'ort.wasm.bundle.min.mjs'), wasm: path.join(d, 'ort-wasm-simd-threaded.wasm') };
}

// Same as texts() in compute_reference.py
function texts() {
  const data = JSON.parse(readFileSync(path.join(S1, 'sentences.json'), 'utf8'));
  const items = data.texts.map((t) => ({ ...t }));
  const base = items.filter((t) => t.lang === 'fr' && t.id !== 'long').map((t) => t.text).join(' ');
  for (const t of items) if (t.text === 'REPEAT') t.text = Array(8).fill(base).join(' ');
  return [...items, ...data.queries.map((q) => ({ ...q, kind: 'query' }))];
}

const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const cos = (a, b) => dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));

async function runOne(engine, modelKey, variant = 'q8') {
  globalThis.fetch = () => { throw new Error('network access attempted'); };
  const models = JSON.parse(readFileSync(path.join(S1, 'models.json'), 'utf8'));
  const m = models[modelKey];
  const src = m.sources.onnx;
  const mdir = path.join(CACHE, src.repo.replaceAll('/', '__'), src.revision);
  const modelFile = variant === 'q8' ? 'onnx/model_quantized.onnx' : 'onnx/model.onnx';
  // engine M is a --minimal_build: it only loads ORT-format models (converted by make_ops_config.py)
  const modelPath = engine.startsWith('M') ? path.join(HERE, 'build/cfg', `${modelKey}.ort`, 'model.ort') : path.join(mdir, modelFile);
  const refQ8 = JSON.parse(readFileSync(path.join(S1, 'reference', `${modelKey}-q8.json`), 'utf8')).results;
  const refFp32 = JSON.parse(readFileSync(path.join(S1, 'reference', `${modelKey}-fp32.json`), 'utf8')).results;
  const refSame = variant === 'q8' ? refQ8 : refFp32;
  const pyIds = JSON.parse(readFileSync(path.join(HERE, 'out', 'token_ids.json'), 'utf8')).models[modelKey];

  const files = engineFiles(engine);
  const tImport0 = performance.now();
  const ort = await import(pathToFileURL(files.js).href);
  const tImport = performance.now() - tImport0;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  const wasmBytes = readFileSync(files.wasm);
  ort.env.wasm.wasmBinary = wasmBytes.buffer.slice(wasmBytes.byteOffset, wasmBytes.byteOffset + wasmBytes.byteLength);

  const tok = new Tokenizer(JSON.parse(readFileSync(path.join(mdir, 'tokenizer.json'), 'utf8')),
    JSON.parse(readFileSync(path.join(mdir, 'tokenizer_config.json'), 'utf8')));
  const modelBytes = new Uint8Array(readFileSync(modelPath));
  const opts = { executionProviders: ['wasm'], graphOptimizationLevel: OPT_LEVEL };

  const rssBefore = process.memoryUsage().rss;
  let t0 = performance.now();
  let session = await ort.InferenceSession.create(modelBytes, opts);
  const tCreateFirst = performance.now() - t0; // includes WASM compile + instantiate
  await session.release();
  t0 = performance.now();
  session = await ort.InferenceSession.create(modelBytes, opts);
  const tCreateSecond = performance.now() - t0;
  const hasTT = session.inputNames.includes('token_type_ids');
  const outName = session.outputNames[0];

  const items = texts();
  const enc = items.map((it, i) => {
    const prefix = m.prefix[it.kind === 'query' ? 'query' : 'passage'];
    const t = performance.now();
    const ids = tok.encode(prefix + it.text).ids;
    const tTok = performance.now() - t;
    const idsMatch = ids.length === pyIds[i].ids.length && ids.every((x, j) => x === pyIds[i].ids[j]);
    const truncated = ids.length > MAX_TOKENS;
    const used = truncated ? [...ids.slice(0, MAX_TOKENS - 1), ids[ids.length - 1]] : ids;
    return { id: it.id, tokens: ids.length, used, truncated, idsMatch, tTok };
  });

  async function embed(used) {
    const n = used.length;
    const ids = BigInt64Array.from(used, (x) => BigInt(x));
    const feeds = {
      input_ids: new ort.Tensor('int64', ids, [1, n]),
      attention_mask: new ort.Tensor('int64', new BigInt64Array(n).fill(1n), [1, n]),
    };
    if (hasTT) feeds.token_type_ids = new ort.Tensor('int64', new BigInt64Array(n), [1, n]);
    const out = await session.run(feeds);
    const h = out[outName];
    const [, T, D] = h.dims;
    const data = h.data;
    const v = new Float64Array(D);
    if (m.pooling === 'cls') for (let d = 0; d < D; d++) v[d] = data[d];
    else { for (let t = 0; t < T; t++) for (let d = 0; d < D; d++) v[d] += data[t * D + d]; for (let d = 0; d < D; d++) v[d] /= T; }
    const nrm = Math.sqrt(dot(v, v));
    for (let d = 0; d < D; d++) v[d] /= nrm;
    for (const k of Object.keys(out)) out[k].dispose?.();
    return v;
  }

  // warm-up pass (also gives the embeddings used for parity)
  const emb = [];
  for (const e of enc) emb.push(await embed(e.used));
  const times = enc.map(() => []);
  for (let r = 0; r < REPS; r++) {
    for (let i = 0; i < enc.length; i++) {
      const t = performance.now();
      await embed(enc[i].used);
      times[i].push(performance.now() - t);
    }
  }
  const perText = enc.map((e, i) => {
    const ref = refSame[i], f32 = refFp32[i], q8 = refQ8[i];
    if (ref.id !== e.id) throw new Error(`order mismatch ${ref.id} ${e.id}`);
    return {
      id: e.id, tokens: e.tokens, usedTokens: e.used.length, idsMatch: e.idsMatch,
      truncated: e.truncated, truncMatch: e.truncated === ref.truncated && e.tokens === ref.tokens,
      cosSame: cos(emb[i], ref.embedding), cosQ8: cos(emb[i], q8.embedding), cosFp32: cos(emb[i], f32.embedding),
      msMedian: median(times[i]), msMin: Math.min(...times[i]), tokMs: e.tTok,
    };
  });
  const all = times.flat();
  const sumTok = perText.reduce((s, p) => s + p.usedTokens, 0);
  const sumMs = perText.reduce((s, p) => s + p.msMedian, 0);
  const agg = (k) => ({ min: Math.min(...perText.map((p) => p[k])), mean: perText.reduce((s, p) => s + p[k], 0) / perText.length });
  const res = {
    engine, model: modelKey, variant, optLevel: OPT_LEVEL, node: process.version, ortVersion: ort.env.versions?.web, reps: REPS,
    wasmBytes: wasmBytes.length, importMs: tImport, createFirstMs: tCreateFirst, createSecondMs: tCreateSecond,
    inputs: session.inputNames, output: outName,
    idsMatchAll: perText.every((p) => p.idsMatch), truncMatchAll: perText.every((p) => p.truncMatch),
    cosSame: agg('cosSame'), cosQ8: agg('cosQ8'), cosFp32: agg('cosFp32'),
    latencyMs: { median: median(all), p95: pct(all, 95), longItem: perText.find((p) => p.id === 'long')?.msMedian },
    tokensPerSecond: (sumTok / sumMs) * 1000,
    tokenizeMsTotal: perText.reduce((s, p) => s + p.tokMs, 0),
    peakRssMB: process.resourceUsage().maxRSS / 1024, rssBeforeSessionMB: rssBefore / 2 ** 20,
    perText, embeddings: emb.map((v) => Array.from(v, (x) => Math.round(x * 1e7) / 1e7)),
  };
  await session.release();
  return res;
}

async function main() {
  const [mode, engine, model, variant] = process.argv.slice(2);
  if (mode === 'one') {
    try {
      process.stdout.write(JSON.stringify(await runOne(engine, model, variant ?? 'q8')));
    } catch (e) {
      process.stdout.write(JSON.stringify({ engine, model, variant: variant ?? 'q8', error: String(e?.stack ?? e) }));
      process.exitCode = 1;
    }
    return;
  }
  const engines = (process.env.ENGINES ?? 'stock,A,E,G,T,X,M-pm').split(',')
    .filter((e) => existsSync(engineFiles(e).js));
  const runs = [];
  for (const e of engines) {
    for (const mk of ['e5-small', 'granite-r2']) {
      if (e === 'E' && mk !== 'e5-small') continue;
      if (e === 'G' && mk !== 'granite-r2') continue;
      const r = spawnSync(process.execPath, ['--expose-gc', fileURLToPath(import.meta.url), 'one', e, mk, 'q8'],
        { encoding: 'utf8', maxBuffer: 1 << 28 });
      let res;
      try { res = JSON.parse(r.stdout); } catch { res = { engine: e, model: mk, error: r.stderr || r.stdout }; }
      runs.push(res);
      if (res.error) { console.log(`${e} ${mk}: ERROR ${res.error.split('\n')[0]}`); continue; }
      console.log(`${e.padEnd(5)} ${mk.padEnd(10)} ids=${res.idsMatchAll} trunc=${res.truncMatchAll} ` +
        `cos(q8) min=${res.cosQ8.min.toFixed(6)} mean=${res.cosQ8.mean.toFixed(6)} cos(fp32) min=${res.cosFp32.min.toFixed(4)} mean=${res.cosFp32.mean.toFixed(4)} ` +
        `lat med=${res.latencyMs.median.toFixed(1)} p95=${res.latencyMs.p95.toFixed(1)} long=${res.latencyMs.longItem.toFixed(1)} ms ` +
        `${res.tokensPerSecond.toFixed(0)} tok/s create=${res.createFirstMs.toFixed(0)}/${res.createSecondMs.toFixed(0)} ms rss=${res.peakRssMB.toFixed(0)} MB`);
    }
  }
  // reduced vs stock, same model: cosine between embeddings
  for (const r of runs) {
    const s = runs.find((x) => x.engine === 'stock' && x.model === r.model && !x.error);
    if (!s || r.error || r.engine === 'stock') continue;
    r.cosVsStock = { min: Math.min(...r.embeddings.map((v, i) => cos(v, s.embeddings[i]))) };
    console.log(`${r.engine} ${r.model}: min cos vs stock = ${r.cosVsStock.min.toFixed(7)}`);
  }
  mkdirSync(path.join(HERE, 'out'), { recursive: true });
  writeFileSync(path.join(HERE, 'out', 'bench-results.json'),
    JSON.stringify(runs.map(({ embeddings, ...rest }) => rest), null, 1));
}

await main();
