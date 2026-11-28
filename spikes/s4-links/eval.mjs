// Spike S4: are masked Wikipedia links found again by the suggested-link score (spec 8.3)?
// Needs ../s3-clusters/vectors.bin (run s3's embed.mjs) and links.json (run fetch_links.py),
// and a built core (`npm run build`). Tags are left empty: the topics are the ground truth of
// the clusters, using them would be cheating.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEngine } from '@semanticatlas/engine';
import { evaluateLinkScores, suggestLinks } from '../../dist/index.js';

const HERE = decodeURIComponent(new URL('.', import.meta.url).pathname);
const data = JSON.parse(readFileSync(join(HERE, '../s2-quality/dataset.json'), 'utf8'));
const allVectors = new Float32Array(readFileSync(join(HERE, '../s3-clusters/vectors.bin')).buffer.slice(0));
const { links: pairs } = JSON.parse(readFileSync(join(HERE, 'links.json'), 'utf8'));
const engine = await loadEngine(readFileSync(join(HERE, '../../node_modules/@semanticatlas/engine/engine.wasm')));

// The set has one id twice (two French titles for one article): keep the first.
const keep = data.docs.map((d, i) => data.docs.findIndex((e) => e.id === d.id) === i);
const docs = data.docs.filter((_, i) => keep[i]);
const dims = 384;
const vectors = new Float32Array(docs.length * dims);
let row = 0;
keep.forEach((k, i) => {
	if (k) vectors.set(allVectors.subarray(i * dims, (i + 1) * dims), dims * row++);
});
const ids = docs.map((d) => d.id);
const n = ids.length;
const lang = docs.map((d) => d.lang);
const links = pairs.map(([from, to]) => ({ from, to, kind: 'link', target: 'note', count: 1 }));
const results = [];
const g15 = engine.knnGraph(vectors, n, dims, 15);
const input = { ids, vectors, dims, knn: { k: g15.k, neighbours: g15.neighbours, similarities: g15.similarities }, links, tags: ids.map(() => []) };
// Links never cross languages in Wikipedia: "same" evaluates as in a vault in one language.
for (const variant of ['all', 'same']) {
	const allowPair = variant === 'same' ? (i, j) => lang[i] === lang[j] : undefined;
	for (const seed of [1, 2, 3, 4, 5]) {
		const e = evaluateLinkScores(input, { seed, allowPair });
		results.push({ variant, seed, ...e });
		if (e.status === 'ok') {
			console.log(
				`${variant} seed=${seed} links=${e.links} test=${e.positives} AUC cos=${e.cosine.auc.toFixed(3)} comb=${e.combined.auc.toFixed(3)} P@${e.precisionK} cos=${e.cosine.precision.toFixed(2)} comb=${e.combined.precision.toFixed(2)} tuned=${JSON.stringify(e.tuned)} kept=${e.kept}`,
			);
		} else console.log(`${variant} seed=${seed}`, e);
	}
}
const summary = {};
for (const variant of ['all', 'same']) {
	const ok = results.filter((r) => r.variant === variant && r.status === 'ok');
	const mean = (f) => ok.reduce((s, r) => s + f(r), 0) / ok.length;
	summary[variant] = {
		cosineAuc: mean((r) => r.cosine.auc),
		combinedAuc: mean((r) => r.combined.auc),
		cosinePrecision: mean((r) => r.cosine.precision),
		combinedPrecision: mean((r) => r.combined.precision),
		kept: ok.filter((r) => r.kept).length,
		runs: ok.length,
	};
}
console.log('\nMeans:', JSON.stringify(summary, null, 1));
const top = suggestLinks(input, { limit: 15 });
console.log('\nTop suggestions (cosine alone):');
for (const s of top) console.log(`  ${s.a} ↔ ${s.b}  ${s.cosine.toFixed(3)}${s.twoHop ? '  (two links apart)' : ''}`);
writeFileSync(join(HERE, 'results.json'), JSON.stringify({ summary, results, top }, null, 1) + '\n');
