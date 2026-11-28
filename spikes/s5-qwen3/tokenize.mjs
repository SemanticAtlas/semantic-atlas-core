// Spike S5, follow-up: token ids of the S2 documents for the native runs (embed_jsonl), with an
// optional instruction before each document (Qwen3 embeds documents with an instruction for its
// MTEB clustering tasks). Writes ids/<variant>-<shard>.jsonl.
//
//   node tokenize.mjs <qwen3|granite-r2> <variant> <shards> ['<instruction>'] [--limit n] [--passages 256]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const HERE = decodeURIComponent(new URL('.', import.meta.url).pathname);
const ENGINE = process.env.ENGINE_DIR ?? join(HERE, '../../../semantic-atlas-engine-s5');
const args = process.argv.slice(2);
const flag = (name) => {
	const i = args.indexOf(name);
	if (i < 0) return undefined;
	const v = args[i + 1];
	args.splice(i, 2);
	return v;
};
const limit = Number(flag('--limit') ?? Infinity);
const passageLen = Number(flag('--passages') ?? 0);
const [model, variant, shards, instruction = ''] = args;
const dir = model === 'qwen3' ? join(homedir(), '.cache/semantic-atlas-spikes/hf/qwen3-embedding-0.6b') : join(HERE, '../../../semantic-atlas-engine/target/models/granite-r2');
const { Tokenizer } = await import(join(ENGINE, 'npm/node_modules/@huggingface/tokenizers/dist/tokenizers.mjs'));
const tok = new Tokenizer(JSON.parse(readFileSync(join(dir, 'tokenizer.json'), 'utf8')), {});
const data = JSON.parse(readFileSync(join(HERE, '../s2-quality/dataset.json'), 'utf8'));
const lines = Array.from({ length: Number(shards) }, () => []);
let n = 0;
data.docs.slice(0, limit).forEach((d, i) => {
	let ids = tok.encode(instruction + `${d.title}\n${d.text}`).ids;
	if (passageLen) {
		if (ids.length < passageLen) return;
		ids = [...ids.slice(0, passageLen - 1), ids[ids.length - 1]];
	}
	lines[n++ % lines.length].push(JSON.stringify({ key: `d${i}`, ids }));
});
mkdirSync(join(HERE, 'ids'), { recursive: true });
lines.forEach((l, s) => writeFileSync(join(HERE, 'ids', `${variant}-${s}.jsonl`), l.join('\n') + '\n'));
console.log(variant, n, 'documents in', shards, 'shards');
