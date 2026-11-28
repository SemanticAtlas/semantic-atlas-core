import { describe, expect, it } from 'vitest';
import { driftStep } from '../src/explorer/drift';

// 0 -> neighbours 1 (0.9), 2 (0.8); 1 -> 0, 3; 2 -> 0, 1; 3 -> 1, 0.
const knn = {
	k: 2,
	neighbours: Uint32Array.from([1, 2, 0, 3, 0, 1, 1, 0]),
	similarities: Float32Array.from([0.9, 0.8, 0.9, 0.7, 0.8, 0.6, 0.7, 0.5]),
};

describe('driftStep', () => {
	it('goes to the most similar neighbour not visited yet', () => {
		expect(driftStep(0, knn, new Set([0]))).toEqual({ next: 1, similarity: expect.closeTo(0.9, 5) as number });
		expect(driftStep(1, knn, new Set([0, 1]))).toEqual({ next: 3, similarity: expect.closeTo(0.7, 5) as number });
	});

	it('looks one ring further when every neighbour was visited', () => {
		// From 3: neighbours 1 and 0 visited; their neighbours give 2 (via 0 or 1).
		const step = driftStep(3, knn, new Set([0, 1, 3]));
		expect(step?.next).toBe(2);
	});

	it('stops when nothing new is reachable', () => {
		expect(driftStep(3, knn, new Set([0, 1, 2, 3]))).toBeNull();
	});
});
