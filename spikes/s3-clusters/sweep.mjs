// Spike S3: modularity vs CPM (decision D9) on the S2 documents, with granite-r2 vectors.
// Measures AMI against the 8 topics over a range of resolutions, on the full set and on a set
// where three topics keep only 8 documents (small themes, which modularity is said to merge).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HERE = new URL('.', import.meta.url).pathname;
const ENGINE = process.env.ENGINE_DIR ?? join(HERE, '../../../semantic-atlas-engine');
const { loadEngine } = await import(join(ENGINE, 'npm/dist/index.js'));
const engine = await loadEngine(readFileSync(join(ENGINE, 'npm/engine.wasm')));
const data = JSON.parse(readFileSync(join(HERE, '../s2-quality/dataset.json'), 'utf8'));
const all = new Float32Array(readFileSync(join(HERE, 'vectors.bin')).buffer.slice(0));
const D = 384;
const topics = [...new Set(data.docs.map((d) => d.topic))];

// Subsets: full; and "small themes": 3 topics reduced to their first 8 documents.
const small = new Set(topics.slice(5));
const keepSmall = [];
const seen = new Map();
data.docs.forEach((d, i) => {
	const c = seen.get(d.topic) ?? 0;
	if (!small.has(d.topic) || c < 8) keepSmall.push(i);
	seen.set(d.topic, c + 1);
});
const sets = { full: data.docs.map((_, i) => i), small: keepSmall };

const out = [];
for (const [name, idx] of Object.entries(sets)) {
	const n = idx.length;
	const vec = new Float32Array(n * D);
	idx.forEach((i, r) => vec.set(all.subarray(i * D, (i + 1) * D), r * D));
	const truth = Uint32Array.from(idx.map((i) => topics.indexOf(data.docs[i].topic)));
	const k = engine.defaultK(n);
	const candidates = engine.knnGraph(vec, n, D, Math.min(n - 1, 3 * k));
	const plain = engine.knnGraph(vec, n, D, k);
	const hub = engine.hubness(plain, k);
	const corrected = engine.correctHubs(candidates, k, 'localScaling').symmetric;
	console.log(`\n== ${name}: n=${n}, k=${k}, hubness skew ${hub.skewness.toFixed(2)}`);
	for (const [graphName, g] of [['kNN', plain.symmetric], ['kNN + local scaling', corrected]]) {
		const W = g.weights.reduce((a, b) => a + b, 0) / 2;
		const density = W / ((n * (n - 1)) / 2);
		const runs = [
			...[0.25, 0.5, 1, 1.5, 2, 3].map((r) => ({ objective: 'modularity', resolution: r, label: `modularity γ=${r}` })),
			...[0.5, 1, 2, 4, 8, 16].map((c) => ({ objective: 'cpm', resolution: c * density, label: `CPM γ=${c}×density` })),
		];
		for (const r of runs) {
			const p = engine.consensus(g, { objective: r.objective, resolution: r.resolution, runs: 5, seed: 1 });
			const ami = engine.ami(truth, p.membership);
			// Small themes recovered: for each small topic, the best share of its documents in one cluster
			// that is mostly made of that topic.
			let recovered = 0;
			if (name === 'small') {
				for (const t of small) {
					const ti = topics.indexOf(t);
					const members = [...truth.keys()].filter((i) => truth[i] === ti);
					const counts = new Map();
					for (const i of members) counts.set(p.membership[i], (counts.get(p.membership[i]) ?? 0) + 1);
					const [best, cnt] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
					const size = [...p.membership].filter((c) => c === best).length;
					if (cnt / members.length >= 0.6 && cnt / size >= 0.6) recovered++;
				}
			}
			const line = { set: name, graph: graphName, setting: r.label, clusters: p.clusterCount, ami: +ami.toFixed(3), smallRecovered: name === 'small' ? `${recovered}/3` : '' };
			out.push(line);
			console.log(`${graphName.padEnd(20)} ${r.label.padEnd(22)} clusters ${String(p.clusterCount).padStart(3)}  AMI ${ami.toFixed(3)} ${line.smallRecovered}`);
		}
	}
}
writeFileSync(join(HERE, 'results.json'), JSON.stringify(out, null, 1));
