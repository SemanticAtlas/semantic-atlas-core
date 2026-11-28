import { describe, expect, it } from 'vitest';
import { physicsEdges } from '../src/physics/graph';

// 4 notes; kNN with k = 2.
const knn = {
	k: 2,
	neighbours: Uint32Array.from([1, 2, 0, 3, 0, 1, 1, 2]),
	similarities: Float32Array.from([0.9, 0.5, 0.9, 0.4, 0.5, 0.3, 0.4, 0.2]),
};

describe('physicsEdges', () => {
	it('combines explicit links and semantic edges above a similarity, each with its stiffness', () => {
		const e = physicsEdges(4, [[0, 3]], knn, { links: 1, semantic: 2, minSimilarity: 0.45 });
		const triples = [...e.rows].map((r, i) => [r, e.cols[i], Number(e.weights[i]!.toFixed(3))]);
		expect(triples).toEqual([
			[0, 3, 1],
			[0, 1, 1.8],
			[0, 2, 1],
		]);
	});

	it('leaves a kind out when its stiffness is zero, and gives each semantic pair once', () => {
		const onlyLinks = physicsEdges(4, [[0, 3], [3, 0]], knn, { links: 1, semantic: 0, minSimilarity: 0 });
		expect(onlyLinks.rows.length).toBe(1);
		const onlySemantic = physicsEdges(4, [], knn, { links: 0, semantic: 1, minSimilarity: 0 });
		const pairs = [...onlySemantic.rows].map((r, i) => `${Math.min(r, onlySemantic.cols[i]!)}-${Math.max(r, onlySemantic.cols[i]!)}`);
		expect(new Set(pairs).size).toBe(pairs.length);
		expect(pairs.sort()).toEqual(['0-1', '0-2', '1-2', '1-3', '2-3']);
	});

	it('gives the similarity of a centile of the kNN similarities', async () => {
		const { similarityAtCentile } = await import('../src/physics/graph');
		expect(similarityAtCentile(knn, 0)).toBeCloseTo(0.2);
		expect(similarityAtCentile(knn, 100)).toBeCloseTo(0.9);
		expect(similarityAtCentile(knn, 50)).toBeGreaterThan(0.3);
	});
});
