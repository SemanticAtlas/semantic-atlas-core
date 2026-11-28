// Spike S5, follow-up: can Qwen3 beat granite-r2 once the language grouping is corrected?
// - Qwen3 documents embedded with a topic instruction (vectors/i1..i3-*.jsonl, from tokenize.mjs
//   and run-ids.mjs); queries keep their retrieval instruction (vectors/qwen3-*.json).
// - Language debiasing applied to BOTH models (documents and queries alike):
//   lang-true    subtract the mean vector of the note's language (true labels: upper bound);
//   lang-detect  same, language guessed from French and English stop words (no labels);
//   mean, abtt-D remove the vault's mean and its top D principal components (Mu and Viswanath
//                2018, "all-but-the-top"), D = 1..5 (no labels);
//   then re-normalise. Truncation (MRL) to 512 and 256 dimensions for Qwen3.
// Writes results-followup.json and prints a table.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HERE = decodeURIComponent(new URL('.', import.meta.url).pathname);
const data = JSON.parse(readFileSync(join(HERE, '../s2-quality/dataset.json'), 'utf8'));
const docs = data.docs;
const queries = data.queries;
const V = join(HERE, 'vectors');

const loadJson = (prefix) => {
	const out = {};
	for (const f of readdirSync(V).filter((f) => f.startsWith(prefix) && f.endsWith('.json'))) Object.assign(out, JSON.parse(readFileSync(join(V, f), 'utf8')).vectors);
	return out;
};
const loadJsonl = (prefix) => {
	const out = {};
	for (const f of readdirSync(V).filter((f) => f.startsWith(`${prefix}-`) && f.endsWith('.jsonl'))) {
		for (const line of readFileSync(join(V, f), 'utf8').split('\n')) if (line.trim()) {
			const r = JSON.parse(line);
			out[r.key] = r.vector;
		}
	}
	return out;
};

// ---- vectors: documents and queries as arrays ---------------------------------------------
const granite = loadJson('granite-r2-');
const qwen = loadJson('qwen3-');
const asSet = (docVecs, queryVecs) => ({ d: docs.map((_, i) => Float64Array.from(docVecs[`d${i}`])), q: queries.map((_, i) => Float64Array.from(queryVecs[`q${i}`])) });
const sets = { granite: asSet(granite, granite), 'qwen3 (no instruction)': asSet(qwen, qwen) };
for (const [v, label] of [
	['i1', 'qwen3 + "Identify the topic or theme of the given text"'],
	['i2', 'qwen3 + "Identify the main topic of the note, whatever its language"'],
	['i3', 'qwen3 + "Given a note, retrieve notes about the same topic"'],
]) {
	const d = loadJsonl(v);
	if (Object.keys(d).length === docs.length) sets[label] = asSet(d, qwen);
	else console.warn(`${v}: ${Object.keys(d).length} documents, skipped`);
}

// ---- helpers -------------------------------------------------------------------------------
const normalise = (v) => {
	let n = 0;
	for (const x of v) n += x * x;
	n = Math.sqrt(n) || 1;
	return v.map((x) => x / n);
};
const cut = (s, dims) => ({ d: s.d.map((v) => normalise(v.slice(0, dims))), q: s.q.map((v) => normalise(v.slice(0, dims))) });
const meanOf = (vs) => {
	const m = new Float64Array(vs[0].length);
	for (const v of vs) for (let i = 0; i < m.length; i++) m[i] += v[i] / vs.length;
	return m;
};
const minus = (v, m) => v.map((x, i) => x - m[i]);

const FR = new Set('le la les des du de et est une un dans pour que qui sur au aux par avec ce cette sont il elle ses son leur en ou plus se ne pas a été'.split(' '));
const EN = new Set('the of and is a an in to that which on for with by as are was it its this from or be has have at were not'.split(' '));
/** 'fr', 'en' or null (no stop word, or a tie). */
const detect = (text) => {
	let f = 0;
	let e = 0;
	for (const w of text.toLowerCase().match(/[\p{L}']+/gu) ?? []) {
		if (FR.has(w)) f++;
		if (EN.has(w)) e++;
	}
	return f > e ? 'fr' : e > f ? 'en' : null;
};
const detectedDocs = docs.map((d) => detect(`${d.title} ${d.text}`));
const detectedQueries = queries.map((q) => detect(q.text));
const detectorAccuracy = {
	docs: detectedDocs.filter((l, i) => l === docs[i].lang).length / docs.length,
	queries: detectedQueries.filter((l, i) => l === queries[i].lang).length / queries.length,
	queriesUndecided: detectedQueries.filter((l) => l === null).length / queries.length,
};

/** Per-language centring: each vector minus the mean document vector of its language (or of all). */
function byLanguage(s, docLang, queryLang) {
	const all = meanOf(s.d);
	const means = Object.fromEntries(['fr', 'en'].map((l) => [l, meanOf(s.d.filter((_, i) => docLang[i] === l))]));
	const m = (l) => (l ? means[l] : all);
	return { d: s.d.map((v, i) => normalise(minus(v, m(docLang[i])))), q: s.q.map((v, i) => normalise(minus(v, m(queryLang[i])))) };
}

/** Top `k` principal directions of the centred documents (power iteration with deflation, fixed start). */
function principal(vs, k) {
	const n = vs[0].length;
	const dirs = [];
	for (let c = 0; c < k; c++) {
		let u = new Float64Array(n).map((_, i) => Math.sin(i * 12.9898 + c * 78.233));
		for (let it = 0; it < 200; it++) {
			const next = new Float64Array(n);
			for (const v of vs) {
				let p = 0;
				for (let i = 0; i < n; i++) p += v[i] * u[i];
				for (let i = 0; i < n; i++) next[i] += p * v[i];
			}
			for (const d of dirs) {
				let p = 0;
				for (let i = 0; i < n; i++) p += next[i] * d[i];
				for (let i = 0; i < n; i++) next[i] -= p * d[i];
			}
			u = normalise(next);
		}
		dirs.push(u);
	}
	return dirs;
}

/** All-but-the-top: remove the documents' mean and their top `k` principal directions. */
function abtt(s, k) {
	const m = meanOf(s.d);
	const centred = s.d.map((v) => minus(v, m));
	const dirs = k > 0 ? principal(centred, k) : [];
	const apply = (v) => {
		const x = minus(v, m);
		for (const d of dirs) {
			let p = 0;
			for (let i = 0; i < x.length; i++) p += x[i] * d[i];
			for (let i = 0; i < x.length; i++) x[i] -= p * d[i];
		}
		return normalise(x);
	};
	return { d: s.d.map(apply), q: s.q.map(apply) };
}

// ---- measures (as spike S2) ----------------------------------------------------------------
const dot = (a, b) => {
	let s = 0;
	for (let i = 0; i < a.length; i++) s += a[i] * b[i];
	return s;
};
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
function measures(s) {
	const sims = s.d.map((v) => s.d.map((w) => dot(v, w)));
	const purity = [];
	const other = [];
	docs.forEach((d, i) => {
		const order = docs.map((_, j) => j).filter((j) => j !== i).sort((a, b) => sims[i][b] - sims[i][a]).slice(0, 10);
		purity.push(order.filter((j) => docs[j].topic === d.topic).length / 10);
		other.push(order.filter((j) => docs[j].lang !== d.lang).length / 10);
	});
	const translation = [];
	docs.forEach((d, i) => {
		const partner = docs.findIndex((o, j) => j !== i && o.article === d.article);
		if (partner < 0) return;
		translation.push(1 / (1 + docs.filter((_, j) => j !== i && j !== partner && sims[i][j] > sims[i][partner]).length));
	});
	const rr = { 'same-language': [], 'cross-language': [], pair: [] };
	queries.forEach((q, k) => {
		const scores = s.d.map((v) => dot(s.q[k], v));
		const order = docs.map((_, j) => j).sort((a, b) => scores[b] - scores[a]);
		const first = order.findIndex((j) => q.relevant.includes(docs[j].id));
		rr[q.kind].push(first >= 0 ? 1 / (first + 1) : 0);
	});
	return {
		purity10: mean(purity),
		otherLanguage: mean(other),
		translationMRR: mean(translation),
		sameMRR: mean(rr['same-language']),
		crossMRR: mean(rr['cross-language']),
		raw: { purity, translation, same: rr['same-language'], cross: rr['cross-language'] },
	};
}

const POST = [
	['none', (s) => s],
	['lang-true', (s) => byLanguage(s, docs.map((d) => d.lang), queries.map((q) => q.lang))],
	['lang-detect', (s) => byLanguage(s, detectedDocs, detectedQueries)],
	['mean', (s) => abtt(s, 0)],
	...[1, 2, 3, 4, 5].map((k) => [`abtt-${k}`, (s) => abtt(s, k)]),
];

const rows = [];
for (const [label, s0] of Object.entries(sets)) {
	const dimsList = label === 'granite' ? [384] : [1024, 512, 256];
	for (const dims of dimsList) {
		const s = dims === s0.d[0].length ? s0 : cut(s0, dims);
		for (const [post, f] of POST) rows.push({ model: label, dims, post, ...measures(f(s)) });
	}
}

// Paired 95 % intervals against granite's best variant (bootstrap, fixed seed).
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
const usable = (r) => r.post !== 'lang-true';
const score = (r) => r.purity10 + r.translationMRR;
const graniteBest = rows.filter((r) => r.model === 'granite' && usable(r)).sort((a, b) => score(b) - score(a))[0];
const qwenBest = rows.filter((r) => r.model !== 'granite' && usable(r)).sort((a, b) => score(b) - score(a))[0];
const paired = (a, b, key) => {
	const d = a.raw[key].map((x, i) => b.raw[key][i] - x);
	const [lo, hi] = bootstrap(d);
	return { mean: mean(d), lo, hi };
};
const comparison = Object.fromEntries(['purity', 'translation', 'same', 'cross'].map((k) => [k, paired(graniteBest, qwenBest, k)]));

const f = (x) => x.toFixed(3);
console.log('detector accuracy', JSON.stringify(detectorAccuracy));
console.log('| model | dims | post-processing | purity@10 | other language | translation MRR | title MRR same | title MRR other |');
console.log('|---|--:|---|--:|--:|--:|--:|--:|');
for (const r of rows) console.log(`| ${r.model} | ${r.dims} | ${r.post} | ${f(r.purity10)} | ${f(r.otherLanguage)} | ${f(r.translationMRR)} | ${f(r.sameMRR)} | ${f(r.crossMRR)} |`);
console.log(`\nbest usable granite: ${graniteBest.post}; best usable qwen3: ${qwenBest.model} ${qwenBest.dims} ${qwenBest.post}`);
for (const [k, d] of Object.entries(comparison)) console.log(`  qwen3 best − granite best, ${k}: ${d.mean >= 0 ? '+' : ''}${f(d.mean)} [${f(d.lo)}, ${f(d.hi)}]`);
writeFileSync(
	join(HERE, 'results-followup.json'),
	JSON.stringify({ detectorAccuracy, rows: rows.map(({ raw, ...r }) => r), graniteBest: graniteBest.post, qwenBest: { model: qwenBest.model, dims: qwenBest.dims, post: qwenBest.post }, comparison }, null, 1) + '\n',
);
