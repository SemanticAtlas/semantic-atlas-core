// Spike S5, step 1: Qwen3-Embedding-0.6B in embed.wasm (Node, one thread) against granite-r2:
// tokenizer parity with Python, parity of the vectors with the transformers float32 reference,
// load time, memory after load, and speed on 256-token passages of the S2 documents.
//
//   ENGINE_DIR=<engine checkout with npm/embed.wasm, npm/dist> QWEN3_DIR=<dir with the GGUF and
//   tokenizer.json> GRANITE_DIR=<dir with model-q8_0.gguf and tokenizer.json> node bench.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, loadavg } from 'node:os';
import { performance } from 'node:perf_hooks';

const HERE = decodeURIComponent(new URL('.', import.meta.url).pathname);
const ENGINE = process.env.ENGINE_DIR ?? join(HERE, '../../../semantic-atlas-engine-s5');
const QWEN3 = process.env.QWEN3_DIR ?? join(homedir(), '.cache/semantic-atlas-spikes/hf/qwen3-embedding-0.6b');
const GRANITE = process.env.GRANITE_DIR ?? join(HERE, '../../../semantic-atlas-engine/target/models/granite-r2');
const REFERENCE = join(ENGINE, 'crates/embed/tests/fixtures/qwen3/reference.json');
const { Tokenizer } = await import(join(ENGINE, 'npm/node_modules/@huggingface/tokenizers/dist/tokenizers.mjs'));
const { loadEmbedder } = await import(join(ENGINE, 'npm/dist/embed.js'));
const data = JSON.parse(readFileSync(join(HERE, '../s2-quality/dataset.json'), 'utf8'));

const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const norm = (a) => Math.sqrt(dot(a, a));
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/** Passages of exactly `len` tokens (the last one the tokenizer's final special token). */
function passages(tok, len, count) {
	const out = [];
	for (const d of data.docs) {
		const ids = tok.encode(`${d.title}\n${d.text}`).ids;
		if (ids.length < len) continue;
		out.push(Uint32Array.from([...ids.slice(0, len - 1), ids[ids.length - 1]]));
		if (out.length === count) break;
	}
	return out;
}

async function measure(name, gguf, tokenizerPath, count, extra) {
	const embedder = await loadEmbedder(readFileSync(join(ENGINE, 'npm/embed.wasm')));
	const tok = new Tokenizer(JSON.parse(readFileSync(tokenizerPath, 'utf8')), {});
	let bytes = new Uint8Array(readFileSync(gguf));
	const fileBytes = bytes.byteLength;
	const t0 = performance.now();
	const model = embedder.createModel(bytes, '', {});
	const loadMs = performance.now() - t0;
	bytes = null;
	const heapAfterLoad = embedder.memoryBytes();
	const chunks = passages(tok, 256, count);
	model.embed(chunks[0]); // warm-up
	const times = chunks.map((ids) => {
		const t = performance.now();
		model.embed(ids);
		return performance.now() - t;
	});
	const ms = median(times);
	const result = { name, fileBytes, loadMs, heapAfterLoad, heapAfterRun: embedder.memoryBytes(), chunks: chunks.length, msPer256: ms, tokensPerSecond: 256 / (ms / 1000), info: model.info, ...(extra ? extra(model, tok) : {}) };
	model.dispose();
	return result;
}

const qwenParity = (model, tok) => {
	const ref = JSON.parse(readFileSync(REFERENCE, 'utf8'));
	let tokenizerMismatches = 0;
	const cos = ref.items.map((it) => {
		const ids = tok.encode(it.text).ids;
		if (ids.length !== it.ids.length || ids.some((v, i) => v !== it.ids[i])) tokenizerMismatches++;
		const v = model.embed(Uint32Array.from(it.ids));
		return dot(v, it.embedding) / (norm(v) * norm(it.embedding));
	});
	return { parity: { items: cos.length, minCosine: Math.min(...cos), tokenizerMismatches } };
};

const results = [];
results.push(await measure('granite-r2 (our Q8_0)', join(GRANITE, 'model-q8_0.gguf'), join(GRANITE, 'tokenizer.json'), 24));
results.push(await measure('Qwen3-Embedding-0.6B (official Q8_0)', join(QWEN3, 'Qwen3-Embedding-0.6B-Q8_0.gguf'), join(QWEN3, 'tokenizer.json'), 6, qwenParity));
for (const r of results) {
	console.log(`${r.name}: file ${(r.fileBytes / 1e6).toFixed(1)} MB, load ${(r.loadMs / 1000).toFixed(2)} s, heap after load ${(r.heapAfterLoad / 1e6).toFixed(0)} MB (after run ${(r.heapAfterRun / 1e6).toFixed(0)} MB), 256 tokens in ${(r.msPer256 / 1000).toFixed(2)} s = ${r.tokensPerSecond.toFixed(0)} tok/s`);
	if (r.parity) console.log(`  parity with transformers float32: min cosine ${r.parity.minCosine.toFixed(5)} over ${r.parity.items}, tokenizer mismatches ${r.parity.tokenizerMismatches}`);
}
console.log('load average', loadavg().map((x) => x.toFixed(1)).join(' '));
writeFileSync(join(HERE, 'bench.json'), JSON.stringify({ node: process.version, loadavg: loadavg(), results }, null, 1) + '\n');
