// Spike S5, step 2: vectors of the S2 documents and queries with the shipped path (embed.wasm,
// Q8 kernel, JS tokenizer), for granite-r2 and Qwen3-Embedding-0.6B. Documents are embedded as
// `title + "\n" + text` without prefix; Qwen3 queries get their instruction (model card).
//
//   node embed.mjs <granite-r2|qwen3> <shard> <shards>      writes vectors/<model>-<shard>.json
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const HERE = decodeURIComponent(new URL('.', import.meta.url).pathname);
const ENGINE = process.env.ENGINE_DIR ?? join(HERE, '../../../semantic-atlas-engine-s5');
const [name, shard, shards] = [process.argv[2], Number(process.argv[3] ?? 0), Number(process.argv[4] ?? 1)];
const MODELS = {
	'granite-r2': { dir: process.env.GRANITE_DIR ?? join(HERE, '../../../semantic-atlas-engine/target/models/granite-r2'), file: 'model-q8_0.gguf', query: '' },
	qwen3: {
		dir: process.env.QWEN3_DIR ?? join(homedir(), '.cache/semantic-atlas-spikes/hf/qwen3-embedding-0.6b'),
		file: 'Qwen3-Embedding-0.6B-Q8_0.gguf',
		query: 'Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:',
	},
};
const m = MODELS[name];
const { Tokenizer } = await import(join(ENGINE, 'npm/node_modules/@huggingface/tokenizers/dist/tokenizers.mjs'));
const { loadEmbedder } = await import(join(ENGINE, 'npm/dist/embed.js'));
const data = JSON.parse(readFileSync(join(HERE, '../s2-quality/dataset.json'), 'utf8'));
const tok = new Tokenizer(JSON.parse(readFileSync(join(m.dir, 'tokenizer.json'), 'utf8')), {});
const embedder = await loadEmbedder(readFileSync(join(ENGINE, 'npm/embed.wasm')));
const model = embedder.createModel(new Uint8Array(readFileSync(join(m.dir, m.file))), '', {});
const items = [
	...data.docs.map((d, i) => ({ key: `d${i}`, text: `${d.title}\n${d.text}` })),
	...data.queries.map((q, i) => ({ key: `q${i}`, text: m.query + q.text })),
].filter((_, i) => i % shards === shard);
const out = {};
let tokens = 0;
let truncated = 0;
const t0 = Date.now();
for (const it of items) {
	const r = model.embedTruncating(Uint32Array.from(tok.encode(it.text).ids));
	tokens += r.usedTokens;
	if (r.truncated) truncated++;
	out[it.key] = Array.from(r.vector, (x) => Math.round(x * 1e6) / 1e6);
}
mkdirSync(join(HERE, 'vectors'), { recursive: true });
writeFileSync(join(HERE, 'vectors', `${name}-${shard}.json`), JSON.stringify({ tokens, truncated, seconds: (Date.now() - t0) / 1000, vectors: out }));
console.log(name, shard, items.length, 'items', tokens, 'tokens', truncated, 'truncated', ((Date.now() - t0) / 1000).toFixed(0), 's');
