// Spike S5, follow-up: embeds ids/<name>.jsonl with embed.wasm (one thread) into vectors/<name>.jsonl,
// same format as the native example embed_jsonl. Run several processes to use more cores.
//
//   node run-ids.mjs <qwen3|granite-r2> <name>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const HERE = decodeURIComponent(new URL('.', import.meta.url).pathname);
const ENGINE = process.env.ENGINE_DIR ?? join(HERE, '../../../semantic-atlas-engine-s5');
const [model, name] = process.argv.slice(2);
const file = model === 'qwen3' ? join(homedir(), '.cache/semantic-atlas-spikes/hf/qwen3-embedding-0.6b/Qwen3-Embedding-0.6B-Q8_0.gguf') : join(HERE, '../../../semantic-atlas-engine/target/models/granite-r2/model-q8_0.gguf');
const { loadEmbedder } = await import(join(ENGINE, 'npm/dist/embed.js'));
const embedder = await loadEmbedder(readFileSync(join(ENGINE, 'npm/embed.wasm')));
const m = embedder.createModel(new Uint8Array(readFileSync(file)), '', {});
const out = [];
let tokens = 0;
const t0 = Date.now();
for (const line of readFileSync(join(HERE, 'ids', `${name}.jsonl`), 'utf8').split('\n')) {
	if (!line.trim()) continue;
	const { key, ids } = JSON.parse(line);
	const r = m.embedTruncating(Uint32Array.from(ids));
	tokens += r.usedTokens;
	out.push(JSON.stringify({ key, vector: Array.from(r.vector, (x) => Math.round(x * 1e6) / 1e6), tokens: r.usedTokens }));
}
mkdirSync(join(HERE, 'vectors'), { recursive: true });
writeFileSync(join(HERE, 'vectors', `${name}.jsonl`), out.join('\n') + '\n');
const s = (Date.now() - t0) / 1000;
console.log(name, tokens, 'tokens in', s.toFixed(0), 's:', (tokens / s).toFixed(1), 'tok/s');
