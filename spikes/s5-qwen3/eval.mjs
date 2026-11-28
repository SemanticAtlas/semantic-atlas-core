// Spike S5, step 3: quality on the S2 set (same measures as spike S2) of granite-r2 and
// Qwen3-Embedding-0.6B at 1024 dimensions and truncated (MRL) to 512 and 256, from the vectors of
// embed.mjs, with paired differences against granite (bootstrap 95 % intervals).
//
//   node eval.mjs        reads vectors/*.json, writes results.json
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HERE = decodeURIComponent(new URL('.', import.meta.url).pathname);
const data = JSON.parse(readFileSync(join(HERE, '../s2-quality/dataset.json'), 'utf8'));
const docs = data.docs;

function load(model) {
	const vectors = {};
	let tokens = 0;
	let truncated = 0;
	let seconds = 0;
	for (const f of readdirSync(join(HERE, 'vectors')).filter((f) => f.startsWith(`${model}-`))) {
		const part = JSON.parse(readFileSync(join(HERE, 'vectors', f), 'utf8'));
		Object.assign(vectors, part.vectors);
		tokens += part.tokens;
		truncated += part.truncated;
		seconds = Math.max(seconds, part.seconds);
	}
	return { vectors, tokens, truncated, seconds };
}

const cut = (v, dims) => {
	const w = v.slice(0, dims);
	const n = Math.sqrt(w.reduce((s, x) => s + x * x, 0));
	return w.map((x) => x / n);
};
const dot = (a, b) => {
	let s = 0;
	for (let i = 0; i < a.length; i++) s += a[i] * b[i];
	return s;
};
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const bootstrap = (xs, rounds = 2000) => {
	let s = 12345;
	const rand = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
	const means = [];
	for (let r = 0; r < rounds; r++) {
		let t = 0;
		for (let i = 0; i < xs.length; i++) t += xs[Math.floor(rand() * xs.length)];
		means.push(t / xs.length);
	}
	means.sort((a, b) => a - b);
	return [means[Math.floor(rounds * 0.025)], means[Math.floor(rounds * 0.975)]];
};

function measures(vec) {
	const dv = docs.map((_, i) => vec[`d${i}`]);
	const qv = data.queries.map((_, i) => vec[`q${i}`]);
	const sims = dv.map((v) => dv.map((w) => dot(v, w)));
	const purity = [];
	const other = [];
	docs.forEach((d, i) => {
		const order = docs.map((_, j) => j).filter((j) => j !== i).sort((a, b) => sims[i][b] - sims[i][a]).slice(0, 10);
		purity.push(order.filter((j) => docs[j].topic === d.topic).length / 10);
		other.push(order.filter((j) => docs[j].lang !== d.lang).length / 10);
	});
	const pairRR = [];
	docs.forEach((d, i) => {
		const partner = docs.findIndex((o, j) => j !== i && o.article === d.article);
		if (partner < 0) return;
		const rank = 1 + docs.filter((_, j) => j !== i && j !== partner && sims[i][j] > sims[i][partner]).length;
		pairRR.push(1 / rank);
	});
	const byKind = {};
	data.queries.forEach((q, k) => {
		const scores = dv.map((v) => dot(qv[k], v));
		const order = docs.map((_, j) => j).sort((a, b) => scores[b] - scores[a]);
		const first = order.findIndex((j) => q.relevant.includes(docs[j].id));
		const kind = (byKind[q.kind] ??= { recall10: [], rr: [] });
		kind.recall10.push(first >= 0 && first < 10 ? 1 : 0);
		kind.rr.push(first >= 0 ? 1 / (first + 1) : 0);
	});
	return { purity, other, pairRR, byKind };
}

const granite = load('granite-r2');
const qwen = load('qwen3');
const variants = {
	'granite-r2 (384 d)': granite.vectors,
	'qwen3 (1024 d)': qwen.vectors,
	'qwen3 (512 d)': Object.fromEntries(Object.entries(qwen.vectors).map(([k, v]) => [k, cut(v, 512)])),
	'qwen3 (256 d)': Object.fromEntries(Object.entries(qwen.vectors).map(([k, v]) => [k, cut(v, 256)])),
};
const raw = Object.fromEntries(Object.entries(variants).map(([k, v]) => [k, measures(v)]));
const base = raw['granite-r2 (384 d)'];
const row = (r) => ({
	purity10: mean(r.purity),
	otherLanguageShare: mean(r.other),
	translationMRR: mean(r.pairRR),
	queries: Object.fromEntries(Object.entries(r.byKind).map(([k, v]) => [k, { recall10: mean(v.recall10), mrr: mean(v.rr) }])),
});
const diff = (a, b) => {
	const d = a.map((x, i) => b[i] - x);
	const [lo, hi] = bootstrap(d);
	return { mean: mean(d), lo, hi };
};
const results = {};
for (const [k, r] of Object.entries(raw)) {
	results[k] = { ...row(r) };
	if (r !== base) {
		results[k].vsGranite = {
			purity10: diff(base.purity, r.purity),
			translationMRR: diff(base.pairRR, r.pairRR),
			...Object.fromEntries(Object.keys(r.byKind).map((kind) => [`${kind}MRR`, diff(base.byKind[kind].rr, r.byKind[kind].rr)])),
		};
	}
}
results.run = {
	granite: { tokens: granite.tokens, truncated: granite.truncated, seconds: granite.seconds },
	qwen3: { tokens: qwen.tokens, truncated: qwen.truncated, seconds: qwen.seconds, note: '4 wasm processes in parallel' },
};
const f = (x) => x.toFixed(3);
for (const [k, r] of Object.entries(results)) {
	if (k === 'run') continue;
	console.log(`\n== ${k}`);
	console.log(`purity@10 ${f(r.purity10)}  other language ${f(r.otherLanguageShare)}  translation MRR ${f(r.translationMRR)}`);
	for (const [kind, q] of Object.entries(r.queries)) console.log(`  ${kind.padEnd(15)} recall@10 ${f(q.recall10)}  MRR ${f(q.mrr)}`);
	if (r.vsGranite) for (const [m, d] of Object.entries(r.vsGranite)) console.log(`  vs granite ${m.padEnd(18)} ${d.mean >= 0 ? '+' : ''}${f(d.mean)} [${f(d.lo)}, ${f(d.hi)}]`);
}
console.log('\n', JSON.stringify(results.run));
writeFileSync(join(HERE, 'results.json'), JSON.stringify(results, null, 1) + '\n');
