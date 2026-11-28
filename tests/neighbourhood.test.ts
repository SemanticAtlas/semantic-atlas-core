import { beforeAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Atlas, EdgeInput } from '../src/index';
import { inducedTriplets, neighbourhood } from '../src/relations/neighbourhood';
import { loadAtlas } from './helpers';

let atlas: Atlas;
beforeAll(async () => {
	atlas = await loadAtlas();
});

const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
const edges: EdgeInput[] = [
	{ from: 'a', to: 'b', kind: 'link', count: 1 },
	{ from: 'c', to: 'b', kind: 'link', count: 1 }, // incoming links count too
	{ from: 'c', to: 'd', kind: 'embed', count: 1 },
	{ from: 'e', to: 'a', kind: 'property', count: 1 },
];

describe('neighbourhood', () => {
	it('follows links in both directions, up to the given depth', () => {
		const g = atlas.buildLinkGraph(ids, edges);
		expect(neighbourhood(g, 0, 0)).toEqual([0]);
		expect(neighbourhood(g, 0, 1)).toEqual([0, 1, 4]);
		expect(neighbourhood(g, 0, 2)).toEqual([0, 1, 2, 4]);
		expect(neighbourhood(g, 0, 3)).toEqual([0, 1, 2, 3, 4]);
	});

	it('only uses the chosen layers', () => {
		const g = atlas.buildLinkGraph(ids, edges);
		expect(neighbourhood(g, 0, 3, ['link'])).toEqual([0, 1, 2]);
	});

	it('leaves an isolated note alone', () => {
		const g = atlas.buildLinkGraph(ids, edges);
		expect(neighbourhood(g, 5, 3)).toEqual([5]);
	});

	it('grows with the depth and always contains the focus', () => {
		fc.assert(
			fc.property(
				fc.array(fc.tuple(fc.nat(9), fc.nat(9)), { maxLength: 30 }),
				fc.nat(9),
				(pairs, focus) => {
					const names = Array.from({ length: 10 }, (_, i) => `n${i}`);
					const g = atlas.buildLinkGraph(
						names,
						pairs.map(([a, b]) => ({ from: `n${a}`, to: `n${b}`, kind: 'link', count: 1 })),
					);
					let previous = new Set<number>();
					for (let depth = 0; depth <= 4; depth++) {
						const now = neighbourhood(g, focus, depth);
						expect(now).toContain(focus);
						for (const p of previous) expect(now).toContain(p);
						previous = new Set(now);
					}
				},
			),
		);
	});
});

describe('inducedTriplets', () => {
	it('keeps the links between the chosen nodes, renumbered, over the chosen layers', () => {
		const g = atlas.buildLinkGraph(ids, edges);
		const t = inducedTriplets(g, [0, 1, 2], ['link', 'embed']);
		expect(t.n).toBe(3);
		expect(Array.from(t.rows)).toEqual([0, 2]);
		expect(Array.from(t.cols)).toEqual([1, 1]);
		expect(Array.from(t.vals)).toEqual([1, 1]);
	});
});
