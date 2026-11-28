import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { auc, evaluateLinkScores, linkFeatures, suggestLinks, type LinkInput } from '../src/links/suggest';
import type { EdgeInput } from '../src/model/contract';

/** Brute-force kNN, as the engine's `knnGraph` returns it. */
function knn(vectors: Float32Array, n: number, dims: number, k: number): LinkInput['knn'] {
	const neighbours = new Uint32Array(n * k);
	const similarities = new Float32Array(n * k);
	for (let i = 0; i < n; i++) {
		const sims: [number, number][] = [];
		for (let j = 0; j < n; j++) {
			if (j === i) continue;
			let s = 0;
			for (let d = 0; d < dims; d++) s += vectors[i * dims + d]! * vectors[j * dims + d]!;
			sims.push([j, s]);
		}
		sims.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
		for (let r = 0; r < k; r++) {
			neighbours[i * k + r] = sims[r]![0];
			similarities[i * k + r] = sims[r]![1];
		}
	}
	return { k, neighbours, similarities };
}

const link = (from: string, to: string): EdgeInput => ({ from, to, kind: 'link', target: 'note', count: 1 });

/** Deterministic generator for synthetic vaults. */
function rand(seed: number): () => number {
	let s = seed >>> 0;
	return () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = s;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function normalise(v: Float32Array, n: number, dims: number): Float32Array {
	for (let i = 0; i < n; i++) {
		let s = 0;
		for (let d = 0; d < dims; d++) s += v[i * dims + d]! ** 2;
		const norm = Math.sqrt(s) || 1;
		for (let d = 0; d < dims; d++) v[i * dims + d]! /= norm;
	}
	return v;
}

/**
 * 4 groups of notes; each note has one of 12 tags. Links join notes of the same group, mostly
 * notes sharing a tag (`tagged` share), and close notes are linked in triangles when `triangles`.
 */
function vault(seed: number, n: number, tagged: number, triangles: boolean): LinkInput {
	const r = rand(seed);
	const dims = 16;
	const groups = Array.from({ length: n }, (_, i) => i % 4);
	const centres = Array.from({ length: 4 }, () => Array.from({ length: dims }, () => r() * 2 - 1));
	const vectors = new Float32Array(n * dims);
	for (let i = 0; i < n; i++) for (let d = 0; d < dims; d++) vectors[i * dims + d] = centres[groups[i]!]![d]! + (r() * 2 - 1) * 1.2;
	normalise(vectors, n, dims);
	const ids = Array.from({ length: n }, (_, i) => `n${i}`);
	const tags = ids.map((_, i) => [`t${groups[i]! * 3 + Math.floor(r() * 3)}`]);
	const links: EdgeInput[] = [];
	for (let i = 0; i < n; i++) {
		for (let j = i + 1; j < n; j++) {
			if (groups[i] !== groups[j]) continue;
			const same = tags[i]![0] === tags[j]![0];
			const p = same ? tagged : 0.01;
			if (r() < p) links.push(link(ids[i]!, ids[j]!));
		}
	}
	if (triangles) {
		// Close the triangles a few times: notes linked to the same note get linked.
		const adj = new Map<string, string[]>();
		for (const e of links) {
			adj.set(e.from, [...(adj.get(e.from) ?? []), e.to]);
			adj.set(e.to, [...(adj.get(e.to) ?? []), e.from]);
		}
		for (const [, ns] of adj) if (ns.length >= 2 && r() < 0.5) links.push(link(ns[0]!, ns[1]!));
	}
	return { ids, vectors, dims, knn: knn(vectors, n, dims, 10), links, tags };
}

describe('auc', () => {
	it('is the share of (positive, negative) pairs ranked in the right order, ties counting half', () => {
		expect(auc([3, 4], [1, 2])).toBe(1);
		expect(auc([1, 2], [3, 4])).toBe(0);
		expect(auc([1], [1])).toBe(0.5);
		expect(auc([2, 1], [1, 0])).toBeCloseTo((1 + 1 + 0.5 + 1) / 4);
	});
	it('stays within [0, 1] and is symmetric', () => {
		fc.assert(
			fc.property(fc.array(fc.double({ noNaN: true, min: -5, max: 5 }), { minLength: 1, maxLength: 30 }), fc.array(fc.double({ noNaN: true, min: -5, max: 5 }), { minLength: 1, maxLength: 30 }), (p, q) => {
				const a = auc(p, q);
				return a >= 0 && a <= 1 && Math.abs(a + auc(q, p) - 1) < 1e-9;
			}),
		);
	});
});

describe('linkFeatures', () => {
	// a - b - c, a - d - c: a and c share two neighbours; e shares a tag with a.
	const ids = ['a', 'b', 'c', 'd', 'e'];
	const v = normalise(Float32Array.from([1, 0, 0.9, 0.1, 0.8, 0.2, 0.7, 0.3, 0, 1]), 5, 2);
	const input: LinkInput = {
		ids,
		vectors: v,
		dims: 2,
		knn: knn(v, 5, 2, 2),
		links: [link('a', 'b'), link('b', 'c'), link('d', 'a'), link('c', 'd')],
		tags: [['x', 'y'], [], ['y'], [], ['x']],
	};
	it('computes cosine, Adamic-Adar, shared tags and the two-hop flag', () => {
		const f = linkFeatures(input, 0, 2);
		expect(f.cosine).toBeCloseTo(v[0]! * v[4]! + v[1]! * v[5]!);
		// Common neighbours b and d, each of degree 2.
		expect(f.adamicAdar).toBeCloseTo(2 / Math.log(2));
		expect(f.common).toEqual([1, 3]);
		expect(f.twoHop).toBe(true);
		expect(f.sharedTags).toEqual(['y']);
		expect(f.tagJaccard).toBeCloseTo(1 / 2);
		const g = linkFeatures(input, 0, 4);
		expect(g.adamicAdar).toBe(0);
		expect(g.twoHop).toBe(false);
		expect(g.sharedTags).toEqual(['x']);
	});
});

describe('suggestLinks', () => {
	const input = vault(1, 80, 0.3, false);
	const linked = new Set(input.links.map((e) => [e.from, e.to].sort().join('|')));

	it('suggests close pairs that are not linked, best first, with their reasons', () => {
		const s = suggestLinks(input, { limit: 30 });
		expect(s.length).toBe(30);
		for (const x of s) expect(linked.has([x.a, x.b].sort().join('|'))).toBe(false);
		for (let i = 1; i < s.length; i++) expect(s[i - 1]!.score).toBeGreaterThanOrEqual(s[i]!.score);
		expect(new Set(s.map((x) => [x.a, x.b].sort().join('|'))).size).toBe(s.length);
		expect(s[0]).toHaveProperty('sharedTags');
		expect(s[0]).toHaveProperty('commonNeighbours');
	});

	it('leaves out near duplicates and pairs already judged', () => {
		const first = suggestLinks(input, { limit: 3 });
		const key = (x: { a: string; b: string }): string => [x.a, x.b].sort().join('|');
		const s = suggestLinks(input, { limit: 30, exclude: new Set([key(first[0]!)]), duplicates: new Set([key(first[1]!)]) });
		const keys = new Set(s.map(key));
		expect(keys.has(key(first[0]!))).toBe(false);
		expect(keys.has(key(first[1]!))).toBe(false);
		expect(keys.has(key(first[2]!))).toBe(true);
	});

	it('ranks by cosine alone with zero weights', () => {
		const s = suggestLinks(input, { limit: 20, weights: { adamicAdar: 0, tags: 0 } });
		for (const x of s) expect(x.score).toBeCloseTo(x.cosine);
	});
});

describe('evaluateLinkScores', () => {
	it('keeps the combination when tags and shared neighbours predict the masked links', () => {
		const e = evaluateLinkScores(vault(2, 240, 0.35, true), { seed: 1 });
		expect(e.status).toBe('ok');
		if (e.status !== 'ok') return;
		expect(e.combined.auc).toBeGreaterThan(e.cosine.auc + 0.02);
		expect(e.kept).toBe(true);
		expect(e.weights.adamicAdar + e.weights.tags).toBeGreaterThan(0);
		expect(e.positives).toBeGreaterThan(20);
	});

	it('falls back to the cosine alone when the combination does not win', () => {
		// Links and tags drawn at random over the whole vault: nothing predicts them.
		const v = vault(3, 240, 0, false);
		const r = rand(9);
		const links: EdgeInput[] = [];
		for (let i = 0; i < 240; i++) for (let j = i + 1; j < 240; j++) if (r() < 0.02) links.push(link(v.ids[i]!, v.ids[j]!));
		const tags = v.ids.map(() => [`t${Math.floor(r() * 12)}`]);
		const e = evaluateLinkScores({ ...v, links, tags }, { seed: 1 });
		expect(e.status).toBe('ok');
		if (e.status !== 'ok') return;
		expect(e.kept).toBe(false);
		expect(e.weights).toEqual({ adamicAdar: 0, tags: 0 });
	});

	it('says the data is insufficient with too few links', () => {
		const v = vault(4, 60, 0.3, false);
		expect(evaluateLinkScores({ ...v, links: v.links.slice(0, 20) }, { seed: 1 }).status).toBe('insufficient');
	});

	it('is deterministic for a seed', () => {
		const v = vault(5, 160, 0.35, true);
		expect(evaluateLinkScores(v, { seed: 3 })).toEqual(evaluateLinkScores(v, { seed: 3 }));
	});
});
