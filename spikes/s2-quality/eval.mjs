// Spike S2: retrieval and neighbourhood quality of the embedding models, computed with the
// engine that ships (embed.wasm, Q8 kernel), on dataset.json (Wikipedia, FR + EN, 8 topics).
//
// Usage: node eval.mjs [e5-small|granite-r2 ...]
// ENGINE_DIR points to a built semantic-atlas-engine checkout (npm/dist, npm/embed.wasm, target/models).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadavg } from 'node:os';
import { performance } from 'node:perf_hooks';

const HERE = new URL('.', import.meta.url).pathname;
const ENGINE = process.env.ENGINE_DIR ?? join(HERE, '../../../semantic-atlas-engine');
const PREFIX = { 'e5-small': { query: 'query: ', passage: 'passage: ' }, 'granite-r2': { query: '', passage: '' } };
const models = process.argv.slice(2).length ? process.argv.slice(2) : ['e5-small', 'granite-r2'];
// CENTER=1 subtracts the mean document vector (anisotropy correction, spec 6.12) and renormalises.
const CENTER = process.env.CENTER === '1';

const { Tokenizer } = await import(join(ENGINE, 'npm/node_modules/@huggingface/tokenizers/dist/tokenizers.mjs'));
const { loadEmbedder } = await import(join(ENGINE, 'npm/dist/embed.js'));
const data = JSON.parse(readFileSync(join(HERE, 'dataset.json'), 'utf8'));
const docs = data.docs;
const embedder = await loadEmbedder(readFileSync(join(ENGINE, 'npm/embed.wasm')));

const dot = (a, b) => {
	let s = 0;
	for (let i = 0; i < a.length; i++) s += a[i] * b[i];
	return s;
};
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
// 95 % bootstrap interval of the mean (fixed seed), to tell real differences from noise.
const bootstrap = (xs, rounds = 2000) => {
	let s = 12345;
	const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
	const means = [];
	for (let r = 0; r < rounds; r++) {
		let t = 0;
		for (let i = 0; i < xs.length; i++) t += xs[Math.floor(rand() * xs.length)];
		means.push(t / xs.length);
	}
	means.sort((a, b) => a - b);
	return [means[Math.floor(rounds * 0.025)], means[Math.floor(rounds * 0.975)]];
};
const fmt = (xs) => {
	const [lo, hi] = bootstrap(xs);
	return `${mean(xs).toFixed(3)} [${lo.toFixed(3)}, ${hi.toFixed(3)}]`;
};

const results = {};
for (const name of models) {
	const dir = join(ENGINE, 'target/models', name);
	const tok = new Tokenizer(JSON.parse(readFileSync(join(dir, 'tokenizer.json'), 'utf8')), {});
	const model = embedder.createModel(new Uint8Array(readFileSync(join(dir, 'model-q8_0.gguf'))));
	const encode = (text, kind) => Uint32Array.from(tok.encode(PREFIX[name][kind] + text).ids);
	let truncated = 0;
	let tokens = 0;
	const t0 = performance.now();
	const docVecs = docs.map((d) => {
		const r = model.embedTruncating(encode(`${d.title}\n${d.text}`, 'passage'));
		if (r.truncated) truncated++;
		tokens += r.usedTokens;
		return r.vector;
	});
	const docSeconds = (performance.now() - t0) / 1000;
	const queryVecs = data.queries.map((q) => model.embed(encode(q.text, 'query')));
	model.dispose();
	if (CENTER) {
		const dims = docVecs[0].length;
		const mu = new Float32Array(dims);
		for (const v of docVecs) for (let i = 0; i < dims; i++) mu[i] += v[i] / docVecs.length;
		for (const v of [...docVecs, ...queryVecs]) {
			let n = 0;
			for (let i = 0; i < dims; i++) {
				v[i] -= mu[i];
				n += v[i] * v[i];
			}
			n = Math.sqrt(n);
			for (let i = 0; i < dims; i++) v[i] /= n;
		}
	}

	// 1. Topic purity of the 10 nearest documents, and how often neighbours are in the other language.
	const purity = [];
	const otherLanguage = [];
	const sims = docVecs.map((v) => docVecs.map((w) => dot(v, w)));
	docs.forEach((d, i) => {
		const order = docs.map((_, j) => j).filter((j) => j !== i).sort((a, b) => sims[i][b] - sims[i][a]).slice(0, 10);
		purity.push(order.filter((j) => docs[j].topic === d.topic).length / 10);
		otherLanguage.push(order.filter((j) => docs[j].lang !== d.lang).length / 10);
	});

	// 2. Translation pairs: rank of the other-language version among all other documents.
	const pairRR = [];
	const pairTop1 = [];
	docs.forEach((d, i) => {
		const partner = docs.findIndex((o, j) => j !== i && o.article === d.article);
		if (partner < 0) return;
		const rank = 1 + docs.filter((_, j) => j !== i && j !== partner && sims[i][j] > sims[i][partner]).length;
		pairRR.push(1 / rank);
		pairTop1.push(rank === 1 ? 1 : 0);
	});

	// 3. Title queries: recall@10 (a relevant document in the top 10) and MRR, by kind.
	const byKind = {};
	data.queries.forEach((q, k) => {
		const scores = docVecs.map((v) => dot(queryVecs[k], v));
		const order = docs.map((_, j) => j).sort((a, b) => scores[b] - scores[a]);
		const first = order.findIndex((j) => q.relevant.includes(docs[j].id));
		const kind = (byKind[q.kind] ??= { recall10: [], rr: [] });
		kind.recall10.push(first >= 0 && first < 10 ? 1 : 0);
		kind.rr.push(first >= 0 ? 1 / (first + 1) : 0);
	});

	results[name] = {
		purity10: mean(purity),
		otherLanguageShare: mean(otherLanguage),
		pairMRR: mean(pairRR),
		pairTop1: mean(pairTop1),
		queries: Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, { n: v.recall10.length, recall10: mean(v.recall10), mrr: mean(v.rr) }])),
		docs: docs.length,
		truncatedDocs: truncated,
		tokensPerSecond: tokens / docSeconds,
		loadavg: loadavg(),
		raw: { purity, pairRR, byKind },
	};
	const r = results[name];
	console.log(`\n== ${name}${CENTER ? ' (centred)' : ''} (${docs.length} docs, ${truncated} truncated, ${r.tokensPerSecond.toFixed(0)} tok/s, load ${loadavg().map((x) => x.toFixed(1)).join(' ')})`);
	console.log(`topic purity@10          ${fmt(purity)}`);
	console.log(`neighbours in other lang ${fmt(otherLanguage)}  (0.5 = language-blind)`);
	console.log(`translation pairs MRR    ${fmt(pairRR)}   top-1 ${mean(pairTop1).toFixed(3)}`);
	for (const [k, v] of Object.entries(byKind)) console.log(`queries ${k.padEnd(15)} n=${v.recall10.length}  recall@10 ${fmt(v.recall10)}  MRR ${fmt(v.rr)}`);
}

// Paired comparison of the two models on the same items (sign of the per-item difference).
if (results['e5-small'] && results['granite-r2']) {
	const paired = (a, b) => {
		const d = a.map((x, i) => b[i] - x);
		return `granite - e5: ${fmt(d)}`;
	};
	const A = results['e5-small'].raw;
	const B = results['granite-r2'].raw;
	console.log('\n== paired differences (positive: granite better)');
	console.log(`topic purity@10   ${paired(A.purity, B.purity)}`);
	console.log(`pairs MRR         ${paired(A.pairRR, B.pairRR)}`);
	for (const k of Object.keys(A.byKind)) console.log(`${k.padEnd(17)} MRR ${paired(A.byKind[k].rr, B.byKind[k].rr)}`);
}

const summary = Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { ...v, raw: undefined }]));
writeFileSync(join(HERE, CENTER ? 'results-centred.json' : 'results.json'), JSON.stringify(summary, null, 1));
