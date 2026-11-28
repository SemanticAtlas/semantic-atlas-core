import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { loadEngine, type Engine } from '@semanticatlas/engine';
import { analyzeVault, type AnalysisInput } from '../src/analysis/pipeline';
import { createRng } from './rng';

let engine: Engine;
beforeAll(async () => {
	engine = await loadEngine(readFileSync(createRequire(import.meta.url).resolve('@semanticatlas/engine/engine.wasm')));
});

const DIMS = 32;
const THEMES = [
	{ name: 'astronomy', words: ['star', 'galaxy', 'planet'] },
	{ name: 'cooking', words: ['bread', 'oven', 'flour'] },
	{ name: 'jazz', words: ['swing', 'saxophone', 'bebop'] },
];

/** Three themes of 30 notes around random centres, one near duplicate, links inside themes. */
function vault(): AnalysisInput & { truth: number[] } {
	const rng = createRng(3);
	const gauss = () => Math.sqrt(-2 * Math.log(rng.float() || 1e-12)) * Math.cos(2 * Math.PI * rng.float());
	const centres = THEMES.map(() => Float32Array.from({ length: DIMS }, gauss));
	const ids: string[] = [];
	const truth: number[] = [];
	const vectors: number[] = [];
	const docs: AnalysisInput['docs'] = [];
	THEMES.forEach((t, c) => {
		for (let i = 0; i < 30; i++) {
			const v = centres[c]!.map((x) => x + 0.6 * gauss());
			const norm = Math.hypot(...v);
			vectors.push(...v.map((x) => x / norm));
			ids.push(`${t.name}/${i}.md`);
			truth.push(c);
			docs.push({ title: `${t.words[i % 3]} note ${i}`, headings: [], tags: [t.name], text: `${t.words.join(' ')} ${t.words[0]}` });
		}
	});
	// Near duplicate of the first note.
	vectors.push(...vectors.slice(0, DIMS));
	ids.push('astronomy/copy.md');
	truth.push(0);
	docs.push({ ...docs[0]!, title: 'star note 0 copy' });
	const links = ids.slice(0, 90).map((id, i) => ({ from: id, to: ids[i % 30 === 29 ? i - 29 : i + 1]!, kind: 'link' as const, count: 1 }));
	return { ids, vectors: Float32Array.from(vectors), dims: DIMS, docs, links, truth };
}

describe('analyzeVault', () => {
	const input = vault();
	let result: ReturnType<typeof analyzeVault>;
	beforeAll(() => {
		result = analyzeVault(engine, input, { seed: 1, consensusRuns: 5 });
	});

	it('finds the themes as clusters', () => {
		const labels = input.ids.map((id) => result.notes.get(id)!.cluster);
		expect(engine.ari(input.truth, labels)).toBeGreaterThan(0.9);
		expect(result.clusters.length).toBe(3);
	});

	it('names the clusters with their distinctive words', () => {
		const names = result.clusters.map((c) => c.terms.join(' '));
		for (const t of THEMES) expect(names.some((n) => n.includes(t.name) || t.words.some((w) => n.includes(w)))).toBe(true);
	});

	it('reports cluster sizes, stability, conductance and silhouette, and overall quality', () => {
		for (const c of result.clusters) {
			expect(c.size).toBeGreaterThan(25);
			expect(c.stability).toBeGreaterThan(0.5);
			expect(c.conductance).toBeGreaterThanOrEqual(0);
			expect(c.silhouette).toBeGreaterThan(0);
			expect(c.members[0]).toBeDefined();
		}
		expect(result.quality.modularity).toBeGreaterThan(0.3);
		expect(result.quality.silhouette).toBeGreaterThan(0);
		expect(result.quality.clusterCount).toBe(3);
	});

	it('lists the near duplicate apart', () => {
		expect(result.nearDuplicates.map((d) => [d.a, d.b].sort())).toContainEqual(['astronomy/0.md', 'astronomy/copy.md']);
	});

	it('gives every note a role, centrality and isolation, and link centralities', () => {
		for (const id of input.ids) {
			const n = result.notes.get(id)!;
			expect(['core', 'connector', 'peripheral']).toContain(n.role);
			expect(n.centrality).toBeGreaterThan(0);
			expect(n.isolation).toBeGreaterThanOrEqual(0);
			expect(n.pagerank).toBeGreaterThan(0);
			expect(Number.isFinite(n.betweenness)).toBe(true);
		}
	});

	it('orders the members of a cluster from the most central', () => {
		const c = result.clusters[0]!;
		const centralities = c.members.map((id) => result.notes.get(id)!.centrality);
		expect([...centralities].sort((a, b) => b - a)).toEqual(centralities);
	});

	it('keeps identifiers and names from one run to the next, manual names first', () => {
		const named = result.clusters.map((c, i) => ({ members: new Set(c.members), name: i === 0 ? 'My sky' : c.name, manual: i === 0 }));
		const previous = { clusterOf: new Map(input.ids.map((id) => [id, result.notes.get(id)!.cluster])), named };
		const again = analyzeVault(engine, input, { seed: 2, consensusRuns: 5 }, previous);
		for (const id of input.ids) expect(again.notes.get(id)!.cluster).toBe(result.notes.get(id)!.cluster);
		expect(again.clusters.find((c) => c.id === result.clusters[0]!.id)!.name).toBe('My sky');
	});

	it('lays the notes out on a map where clusters stay apart', () => {
		const pos = (id: string) => [result.notes.get(id)!.x, result.notes.get(id)!.y] as const;
		for (const id of input.ids) for (const v of pos(id)) expect(Number.isFinite(v)).toBe(true);
		const centre = (ids: string[]) => {
			const ps = ids.map(pos);
			return [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length] as const;
		};
		const spread = (ids: string[]) => {
			const c = centre(ids);
			return ids.map(pos).reduce((s, p) => s + Math.hypot(p[0] - c[0], p[1] - c[1]), 0) / ids.length;
		};
		const [a, b] = result.clusters;
		const gap = Math.hypot(centre(a!.members)[0] - centre(b!.members)[0], centre(a!.members)[1] - centre(b!.members)[1]);
		expect(gap).toBeGreaterThan(spread(a!.members) + spread(b!.members));
	});

	it('starts the map from the previous positions, so that adding notes moves the others little', () => {
		const positions = new Map(input.ids.map((id) => [id, [result.notes.get(id)!.x, result.notes.get(id)!.y] as [number, number]]));
		// Five new notes (about 5 %), placed first so that every index shifts.
		const extra = 5;
		const grown: AnalysisInput = {
			ids: [...Array.from({ length: extra }, (_, i) => `new/${i}.md`), ...input.ids],
			vectors: Float32Array.from([...input.vectors.slice(DIMS * 30, DIMS * (30 + extra)), ...input.vectors]),
			dims: DIMS,
			docs: [...input.docs.slice(30, 30 + extra), ...input.docs],
			links: input.links,
		};
		const displacement = (r: ReturnType<typeof analyzeVault>) =>
			input.ids.reduce((s, id) => s + Math.hypot(r.notes.get(id)!.x - positions.get(id)![0], r.notes.get(id)!.y - positions.get(id)![1]), 0) / input.ids.length;
		const warm = analyzeVault(engine, grown, { seed: 1, consensusRuns: 3 }, { clusterOf: new Map(), named: [], positions });
		const cold = analyzeVault(engine, grown, { seed: 1, consensusRuns: 3 });
		expect(displacement(warm)).toBeLessThan(displacement(cold) / 2);
	});

	it('returns the nearest neighbours of each note (for the drift)', () => {
		expect(result.knn.k).toBe(result.k);
		expect(result.knn.neighbours.length).toBe(input.ids.length * result.k);
		expect(result.knn.similarities[0]).toBeGreaterThanOrEqual(result.knn.similarities[1]!);
	});

	it('suggests unlinked close pairs, without the near duplicate nor judged pairs, and says whether links could be evaluated', () => {
		const s = result.suggestions;
		expect(s.items.length).toBeGreaterThan(0);
		const linked = new Set(input.links.map((e) => [e.from, e.to].sort().join('|')));
		for (const x of s.items) {
			expect(linked.has([x.a, x.b].sort().join('|'))).toBe(false);
			expect([x.a, x.b].sort().join('|')).not.toBe(['astronomy/0.md', 'astronomy/copy.md'].sort().join('|'));
		}
		// 90 links: too few for a verdict, so the cosine alone.
		expect(s.evaluation.status).toBe('insufficient');
		expect(s.weights).toEqual({ adamicAdar: 0, tags: 0 });
		const judged = s.items[0]!;
		const again = analyzeVault(engine, input, { seed: 1, consensusRuns: 2, layout: false, suggestions: { exclude: [[judged.a, judged.b]] } });
		expect(again.suggestions.items.some((x) => x.a === judged.a && x.b === judged.b)).toBe(false);
	});

	it('copes with a vault too small to analyse', () => {
		const tiny = analyzeVault(engine, { ids: ['a.md', 'b.md'], vectors: new Float32Array(2 * DIMS).fill(0.1), dims: DIMS, docs: [{ title: 'a', headings: [], tags: [] }, { title: 'b', headings: [], tags: [] }], links: [] }, {});
		expect(tiny.clusters).toEqual([]);
		expect(tiny.skipped).toMatch(/notes/);
	});
});
