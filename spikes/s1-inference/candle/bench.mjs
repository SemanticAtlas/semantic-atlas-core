// Spike S1 / Candle: Node 24 benchmark of the WASM embedder.
//
//   node --expose-gc bench.mjs                 # full matrix (one child process per config), writes out/results.json
//   node --expose-gc bench.mjs --one '<json>'  # one config (used by the matrix runner)
//   node --expose-gc bench.mjs --repeat 3 "^(release|release-o3) .*(f32|linear)$"   # interleaved repeats -> out/results-repeat.json
//   node bench.mjs --tokenizer-only            # only check JS tokenizer ids vs Python tokenizers ids
//
// Inputs: ../models.json, ../sentences.json, ../reference/<model>-<fp32|q8>.json,
// out/ids-<model>.json (Python ids, from dump_ids.py), the model cache, models/*.gguf,
// and the WASM builds in out/<profile>/ (build.sh). Everything is read from disk: the WASM
// bytes are passed to initSync() directly, no network.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { homedir, loadavg, cpus } from "node:os";
import { performance } from "node:perf_hooks";
import { Tokenizer } from "@huggingface/tokenizers";

const HERE = dirname(fileURLToPath(import.meta.url));
const SPIKE = join(HERE, "..");
const CACHE = process.env.MODELS_CACHE ?? join(homedir(), ".cache/semantic-atlas-spikes/models");
const MAX_TOKENS = 512;
const models = JSON.parse(readFileSync(join(SPIKE, "models.json"), "utf8"));

function originDir(key) {
  const o = models[key].sources.origin;
  return join(CACHE, o.repo.replaceAll("/", "__"), o.revision);
}

// Same as compute_reference.py texts(): the "long" item is the French texts (except "long") joined, x8.
function texts() {
  const data = JSON.parse(readFileSync(join(SPIKE, "sentences.json"), "utf8"));
  const items = data.texts.map((t) => ({ ...t }));
  const base = items.filter((t) => t.lang === "fr" && t.id !== "long").map((t) => t.text).join(" ");
  for (const t of items) if (t.text === "REPEAT") t.text = Array(8).fill(base).join(" ");
  return [...items, ...data.queries.map((q) => ({ ...q, kind: "query" }))];
}

// Same as compute_reference.py embed(): prefix, encode, truncate keeping the final special token.
function tokenize(key) {
  const tok = new Tokenizer(JSON.parse(readFileSync(join(originDir(key), "tokenizer.json"), "utf8")), {});
  const model = models[key];
  return texts().map((it) => {
    const prefix = model.prefix[it.kind === "query" ? "query" : "passage"];
    const ids = tok.encode(prefix + it.text).ids;
    const truncated = ids.length > MAX_TOKENS;
    const kept = truncated ? [...ids.slice(0, MAX_TOKENS - 1), ids[ids.length - 1]] : ids;
    return { id: it.id, tokens: ids.length, truncated, ids: Uint32Array.from(kept) };
  });
}

function checkTokenizer(key, items) {
  const py = JSON.parse(readFileSync(join(HERE, "out", `ids-${key}.json`), "utf8"));
  const byId = new Map(py.map((p) => [p.id, p]));
  const mismatches = [];
  for (const it of items) {
    const p = byId.get(it.id);
    if (!p || p.tokens !== it.tokens || p.ids.length !== it.ids.length || p.ids.some((v, i) => v !== it.ids[i])) mismatches.push(it.id);
  }
  return { items: items.length, mismatches };
}

const quantile = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
};

function cosineStats(results, refFile) {
  const ref = new Map(JSON.parse(readFileSync(refFile, "utf8")).results.map((r) => [r.id, r]));
  let min = Infinity, sum = 0, worst = null;
  const truncMismatch = [];
  for (const r of results) {
    const e = ref.get(r.id);
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < r.embedding.length; i++) {
      dot += r.embedding[i] * e.embedding[i]; na += r.embedding[i] ** 2; nb += e.embedding[i] ** 2;
    }
    const c = dot / Math.sqrt(na * nb);
    sum += c;
    if (c < min) { min = c; worst = r.id; }
    if (e.tokens !== r.tokens || e.truncated !== r.truncated) truncMismatch.push(r.id);
  }
  return { min, mean: sum / results.length, worst, tokenCountOrTruncationMismatch: truncMismatch };
}

async function runOne(cfg) {
  const rss0 = process.memoryUsage().rss;
  const items = tokenize(cfg.model);
  const tokCheck = checkTokenizer(cfg.model, items);

  const glue = await import(pathToFileURL(join(HERE, cfg.build, "sa_candle_embed.js")).href);
  const wasmBytes = readFileSync(join(HERE, cfg.build, "sa_candle_embed_bg.wasm"));
  let t = performance.now();
  glue.initSync({ module: wasmBytes });
  const wasmInitMs = performance.now() - t;
  const memInit = glue.memoryBytes();

  const dir = originDir(cfg.model);
  const weightsPath = cfg.format === "gguf" ? join(HERE, "models", `${cfg.model}-q8_0.gguf`) : join(dir, "model.safetensors");
  const configJson = readFileSync(join(dir, "config.json"), "utf8");
  let weights = new Uint8Array(readFileSync(weightsPath));
  const weightsBytes = weights.byteLength;
  const opts = { pooling: models[cfg.model].pooling, format: cfg.format, engine: cfg.engine ?? "own",
    quantize: !!cfg.quantize, f32_linear: !!cfg.f32_linear, max_tokens: MAX_TOKENS };
  t = performance.now();
  const emb = new glue.Embedder(weights, configJson, JSON.stringify(opts));
  const loadMs = performance.now() - t;
  const memAfterLoad = glue.memoryBytes();
  weights = null;
  globalThis.gc?.();

  // Warm-up (first call allocates scratch buffers).
  emb.embed(items[0].ids);

  const runs = cfg.runs ?? 3;
  const times = new Map(items.map((it) => [it.id, []]));
  const cpuTimes = new Map(items.map((it) => [it.id, []]));
  const results = [];
  let passMs = [], passCpuMs = [];
  const load0 = loadavg()[0];
  for (let r = 0; r < runs; r++) {
    const p0 = performance.now(), c0 = process.cpuUsage();
    for (const it of items) {
      const s = performance.now(), cs = process.cpuUsage();
      const v = emb.embed(it.ids);
      times.get(it.id).push(performance.now() - s);
      const cu = process.cpuUsage(cs);
      cpuTimes.get(it.id).push((cu.user + cu.system) / 1000);
      if (r === 0) results.push({ id: it.id, tokens: it.tokens, truncated: it.truncated, embedding: Array.from(v) });
    }
    passMs.push(performance.now() - p0);
    const cu = process.cpuUsage(c0);
    passCpuMs.push((cu.user + cu.system) / 1000);
  }
  const med = (xs) => quantile(xs, 0.5);
  const perItem = items.map((it) => ({ id: it.id, n: it.ids.length, ms: med(times.get(it.id)), cpuMs: med(cpuTimes.get(it.id)) }));
  const normal = perItem.filter((p) => p.id !== "long");
  const long = perItem.find((p) => p.id === "long");
  const totalTokens = items.reduce((a, it) => a + it.ids.length, 0);
  const fp32 = cosineStats(results, join(SPIKE, "reference", `${cfg.model}-fp32.json`));
  const q8 = cosineStats(results, join(SPIKE, "reference", `${cfg.model}-q8.json`));
  const out = {
    config: cfg, node: process.version, weightsBytes,
    tokenizer: tokCheck,
    truncation: { detected: items.filter((i) => i.truncated).map((i) => `${i.id} (${i.tokens} -> ${i.ids.length})`) },
    parity: { fp32, q8 },
    speed: {
      runs, wasmInitMs, loadMs,
      medianMs: med(normal.map((p) => p.ms)), p95Ms: quantile(normal.map((p) => p.ms), 0.95),
      long: { tokens: long.n, ms: long.ms, cpuMs: long.cpuMs },
      cpu: { medianMs: med(normal.map((p) => p.cpuMs)), p95Ms: quantile(normal.map((p) => p.cpuMs), 0.95),
        passMsMedian: med(passCpuMs), tokensPerSec: totalTokens / (med(passCpuMs) / 1000) },
      shortTokensMedian: med(normal.map((p) => p.n)),
      totalTokens, passMsMedian: med(passMs), tokensPerSec: totalTokens / (med(passMs) / 1000),
      loadAvg1m: { start: load0, end: loadavg()[0], cores: cpus().length },
    },
    perItem,
    memory: {
      wasmInitialBytes: memInit, wasmAfterLoadBytes: memAfterLoad, wasmFinalBytes: glue.memoryBytes(),
      rssStartBytes: rss0, maxRssBytes: process.resourceUsage().maxRSS * 1024,
    },
  };
  emb.free();
  return out;
}

function matrix() {
  const list = [];
  for (const build of ["out/release", "out/release-o3"]) {
    for (const model of ["e5-small", "granite-r2"]) {
      list.push({ build, model, format: "safetensors", label: "f32" });
      list.push({ build, model, format: "gguf", f32_linear: true, label: "q8-emb+f32-linear" });
      list.push({ build, model, format: "gguf", label: "q8_0", runs: 1 });
    }
  }
  for (const model of ["e5-small", "granite-r2"]) list.push({ build: "out/release-s", model, format: "safetensors", label: "f32" });
  if (existsSync(join(HERE, "out/release-upstream/sa_candle_embed_bg.wasm"))) {
    for (const model of ["e5-small", "granite-r2"]) list.push({ build: "out/release-upstream", model, format: "safetensors", engine: "upstream", label: "upstream-f32", runs: 1 });
  }
  return list;
}

const fmt = (x, d = 1) => (x === undefined ? "-" : x.toFixed(d));
const mb = (b) => (b / 1048576).toFixed(0);

const args = process.argv.slice(2);
if (args[0] === "--one") {
  const res = await runOne(JSON.parse(args[1]));
  process.stdout.write(JSON.stringify(res) + "\n");
} else if (args[0] === "--tokenizer-only") {
  for (const key of Object.keys(models)) console.log(key, JSON.stringify(checkTokenizer(key, tokenize(key))));
} else {
  // Optional: --repeat N <regex>  runs the filtered matrix N times, interleaved (noisy machines).
  const repeat = args[0] === "--repeat" ? Number(args[1]) : 1;
  const filter = args[0] === "--repeat" ? args[2] : args[0];
  const only = filter ? new RegExp(filter) : null;
  const all = [];
  for (const cfg of Array.from({ length: repeat }, () => matrix()).flat()) {
    const name = `${cfg.build.replace("out/", "")} ${cfg.model} ${cfg.label}`;
    if (only && !only.test(name)) continue;
    process.stderr.write(`running ${name} ...\n`);
    const p = spawnSync(process.execPath, ["--expose-gc", fileURLToPath(import.meta.url), "--one", JSON.stringify(cfg)], { encoding: "utf8", maxBuffer: 1 << 26 });
    if (p.status !== 0) {
      process.stderr.write(p.stderr);
      all.push({ config: cfg, error: (p.stderr || "").trim().split("\n").slice(-5).join("\n") });
      continue;
    }
    const r = JSON.parse(p.stdout.trim().split("\n").pop());
    all.push(r);
    const s = r.speed, m = r.memory;
    process.stderr.write(`  tok-mismatch ${r.tokenizer.mismatches.length} | cos fp32 min ${fmt(r.parity.fp32.min, 6)} mean ${fmt(r.parity.fp32.mean, 6)} | q8 min ${fmt(r.parity.q8.min, 6)} | ` +
      `median ${fmt(s.medianMs)} ms (cpu ${fmt(s.cpu.medianMs)}) p95 ${fmt(s.p95Ms)} ms long(${s.long.tokens}) ${fmt(s.long.ms)} ms (cpu ${fmt(s.long.cpuMs)}) | ${fmt(s.tokensPerSec, 0)} tok/s (cpu ${fmt(s.cpu.tokensPerSec, 0)}) | load ${fmt(s.loadMs, 0)} ms | loadavg ${fmt(s.loadAvg1m.start)} | ` +
      `wasm mem ${mb(m.wasmFinalBytes)} MB | maxRSS ${mb(m.maxRssBytes)} MB\n`);
  }
  const file = join(HERE, "out", repeat > 1 ? "results-repeat.json" : only ? "results-partial.json" : "results.json");
  writeFileSync(file, JSON.stringify(all, null, 1));
  process.stderr.write(`wrote ${file}\n`);
}
