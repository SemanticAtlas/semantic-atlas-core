// Spike S3, step 1: granite-r2 vectors of the S2 documents (title + text), saved to vectors.bin.
// ENGINE_DIR: a built semantic-atlas-engine checkout (npm/dist, npm/embed.wasm, target/models).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HERE = new URL('.', import.meta.url).pathname;
const ENGINE = process.env.ENGINE_DIR ?? join(HERE, '../../../semantic-atlas-engine');
const { Tokenizer } = await import(join(ENGINE, 'npm/node_modules/@huggingface/tokenizers/dist/tokenizers.mjs'));
const { loadEmbedder } = await import(join(ENGINE, 'npm/dist/embed.js'));
const data = JSON.parse(readFileSync(join(HERE, '../s2-quality/dataset.json'), 'utf8'));
const dir = join(ENGINE, 'target/models/granite-r2');
const tok = new Tokenizer(JSON.parse(readFileSync(join(dir, 'tokenizer.json'), 'utf8')), {});
const embedder = await loadEmbedder(readFileSync(join(ENGINE, 'npm/embed.wasm')));
const model = embedder.createModel(new Uint8Array(readFileSync(join(dir, 'model-q8_0.gguf'))));
const out = new Float32Array(data.docs.length * 384);
data.docs.forEach((d, i) => {
	out.set(model.embedTruncating(Uint32Array.from(tok.encode(`${d.title}\n${d.text}`).ids)).vector, i * 384);
});
writeFileSync(join(HERE, 'vectors.bin'), Buffer.from(out.buffer));
console.log(`${data.docs.length} vectors written`);
