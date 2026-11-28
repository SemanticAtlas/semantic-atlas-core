import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { VectorIndex, combineNoteVector, normalize } from '../src/search/vectors';
import { reciprocalRankFusion } from '../src/search/fusion';
import { TextIndex, tokenize } from '../src/search/bm25';

const unit = (...xs: number[]) => normalize(Float32Array.from(xs));

describe('combineNoteVector', () => {
	it('mixes the title and the token-weighted mean of the chunks, then normalises', () => {
		const v = combineNoteVector(unit(1, 0), [{ vector: unit(0, 1), tokens: 3 }, { vector: unit(0, 1), tokens: 1 }], 0.5);
		expect(v[0]).toBeCloseTo(Math.SQRT1_2);
		expect(v[1]).toBeCloseTo(Math.SQRT1_2);
	});

	it('falls back to the title for a note without chunks', () => {
		expect(Array.from(combineNoteVector(unit(0.6, 0.8), [], 0.2))).toEqual(Array.from(unit(0.6, 0.8)));
	});
});

describe('VectorIndex', () => {
	it('returns the k most similar items, excluding some ids', () => {
		const index = new VectorIndex(2);
		index.set('a', unit(1, 0));
		index.set('b', unit(0.8, 0.6));
		index.set('c', unit(0, 1));
		expect(index.search(unit(1, 0.1), 2).map((h) => h.id)).toEqual(['a', 'b']);
		expect(index.search(unit(1, 0.1), 2, (id) => id !== 'a').map((h) => h.id)).toEqual(['b', 'c']);
	});

	it('replaces and removes items', () => {
		const index = new VectorIndex(2);
		index.set('a', unit(1, 0));
		index.set('a', unit(0, 1));
		index.set('b', unit(1, 0));
		index.delete('b');
		expect(index.size).toBe(1);
		expect(index.search(unit(0, 1), 5)).toEqual([{ id: 'a', score: expect.closeTo(1, 6) as number }]);
	});

	it('agrees with a naive search', () => {
		fc.assert(
			fc.property(fc.array(fc.tuple(fc.float({ min: -1, max: 1, noNaN: true }), fc.float({ min: -1, max: 1, noNaN: true }), fc.float({ min: -1, max: 1, noNaN: true })), { minLength: 1, maxLength: 40 }), (rows) => {
				const index = new VectorIndex(3);
				const vecs = rows.map((r) => Float32Array.from(r));
				vecs.forEach((v, i) => { index.set(`n${i}`, v); });
				const q = Float32Array.of(0.3, -0.2, 0.9);
				const naive = vecs.map((v, i) => ({ id: `n${i}`, score: v[0]! * q[0]! + v[1]! * q[1]! + v[2]! * q[2]! })).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
				const got = index.search(q, 5);
				expect(got.map((h) => h.score)).toEqual(naive.slice(0, 5).map((h) => expect.closeTo(h.score, 5) as number));
			}),
		);
	});
});

describe('reciprocalRankFusion', () => {
	it('rewards items ranked well in several lists', () => {
		const fused = reciprocalRankFusion([['a', 'b', 'c'], ['b', 'c', 'a'], ['b', 'd']], 60);
		expect(fused[0]!.id).toBe('b');
		expect(fused.map((f) => f.id)).toContain('d');
	});
});

describe('BM25 text index', () => {
	it('splits French and English words, folds accents and drops stop words', () => {
		expect(tokenize("L'hiver dernier, the photosynthèse des plantes")).toEqual(['hiver', 'dernier', 'photosynthese', 'plantes']);
	});

	it('finds notes by their words, the title counting more', () => {
		const index = new TextIndex();
		index.set('a', 'Photosynthèse', 'La photosynthèse transforme la lumière.');
		index.set('b', 'Jazz', 'Le bebop et la photosynthèse ne vont pas ensemble.');
		index.set('c', 'Cuisine', 'Pâte brisée au beurre.');
		const hits = index.search('photosynthese');
		expect(hits.map((h) => h.id)).toEqual(['a', 'b']);
		index.delete('a');
		expect(index.search('photosynthèse').map((h) => h.id)).toEqual(['b']);
	});
});
