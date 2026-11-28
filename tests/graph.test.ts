import { beforeAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createAtlas, totalWeight, type Atlas, type CsrMatrix } from '../src/index';
import type { EdgeInput } from '../src/model/contract';

let atlas: Atlas;
beforeAll(async () => {
	const wasm = readFileSync(createRequire(import.meta.url).resolve('@semanticatlas/engine/engine.wasm'));
	atlas = await createAtlas(wasm);
});
const buildLinkGraph = (ids: readonly string[], edges: readonly EdgeInput[]) => atlas.buildLinkGraph(ids, edges);
const symmetrize = (m: CsrMatrix) => atlas.symmetrize(m);
const transpose = (m: CsrMatrix) => atlas.transpose(m);

const row = (m: CsrMatrix, i: number) => {
	const out: [number, number][] = [];
	for (let k = m.offsets[i]!; k < m.offsets[i + 1]!; k++) out.push([m.targets[k]!, m.weights[k]!]);
	return out;
};

describe('buildLinkGraph', () => {
	const ids = ['a.md', 'b.md', 'c.md'];
	const g = () => buildLinkGraph(ids, edges);
	const edges: EdgeInput[] = [
		{ from: 'a.md', to: 'b.md', kind: 'link', count: 2 },
		{ from: 'a.md', to: 'b.md', kind: 'link', count: 1 },
		{ from: 'a.md', to: 'c.md', kind: 'embed', count: 1 },
		{ from: 'c.md', to: 'a.md', kind: 'link', count: 1 },
		{ from: 'b.md', to: 'missing', kind: 'unresolved', count: 3 },
		{ from: 'b.md', to: 'gone.md', kind: 'link', count: 1 },
	];

	it('indexes nodes in the given order', () => {
		expect(g().nodeIds).toEqual(ids);
		expect(g().indexOf('c.md')).toBe(2);
		expect(g().indexOf('nope')).toBeUndefined();
	});

	it('keeps one directed layer per edge kind and merges duplicates by summing counts', () => {
		expect(row(g().layers.link, 0)).toEqual([[1, 3]]);
		expect(row(g().layers.embed, 0)).toEqual([[2, 1]]);
		expect(row(g().layers.link, 2)).toEqual([[0, 1]]);
		expect(g().layers.property.targets.length).toBe(0);
	});

	it('keeps targets outside the node set as unresolved, never as edges', () => {
		expect(g().unresolved).toEqual([
			{ from: 1, target: 'gone.md', count: 1 },
			{ from: 1, target: 'missing', count: 3 },
		]);
	});

	it('ignores edges whose source is unknown and reports them', () => {
		const h = buildLinkGraph(['a.md'], [{ from: 'x.md', to: 'a.md', kind: 'link', count: 1 }]);
		expect(h.layers.link.targets.length).toBe(0);
		expect(h.ignoredEdges).toBe(1);
	});

	it('rejects duplicate node ids and non-positive counts', () => {
		expect(() => buildLinkGraph(['a.md', 'a.md'], [])).toThrow();
		expect(() => buildLinkGraph(['a.md', 'b.md'], [{ from: 'a.md', to: 'b.md', kind: 'link', count: 0 }])).toThrow();
	});
});

// Random graphs for property tests.
const graphArb = fc
	.integer({ min: 1, max: 30 })
	.chain((n) =>
		fc.record({
			n: fc.constant(n),
			edges: fc.array(
				fc.record({
					from: fc.integer({ min: 0, max: n - 1 }),
					to: fc.integer({ min: 0, max: n - 1 }),
					count: fc.integer({ min: 1, max: 5 }),
				}),
				{ maxLength: 120 },
			),
		}),
	);

const toInput = (edges: { from: number; to: number; count: number }[]): EdgeInput[] =>
	edges.map((e) => ({ from: `n${e.from}`, to: `n${e.to}`, kind: 'link', count: e.count }));

describe('CSR invariants', () => {
	it('rows are sorted, unique, and the total weight equals the sum of counts', () => {
		fc.assert(
			fc.property(graphArb, ({ n, edges }) => {
				const ids = Array.from({ length: n }, (_, i) => `n${i}`);
				const m = buildLinkGraph(ids, toInput(edges)).layers.link;
				expect(m.offsets.length).toBe(n + 1);
				for (let i = 0; i < n; i++) {
					const t = row(m, i).map(([j]) => j);
					expect(t).toEqual([...new Set(t)].sort((x, y) => x - y));
				}
				expect(totalWeight(m)).toBe(edges.reduce((s, e) => s + e.count, 0));
			}),
		);
	});

	it('is invariant to the order of the edges', () => {
		fc.assert(
			fc.property(graphArb, fc.integer(), ({ n, edges }, seed) => {
				const ids = Array.from({ length: n }, (_, i) => `n${i}`);
				const shuffled = [...edges].sort((a, b) => ((a.from * 31 + a.to + seed) % 7) - ((b.from * 31 + b.to + seed) % 7));
				const a = buildLinkGraph(ids, toInput(edges)).layers.link;
				const b = buildLinkGraph(ids, toInput(shuffled)).layers.link;
				expect(Array.from(b.offsets)).toEqual(Array.from(a.offsets));
				expect(Array.from(b.targets)).toEqual(Array.from(a.targets));
				expect(Array.from(b.weights)).toEqual(Array.from(a.weights));
			}),
		);
	});

	it('relabelling the nodes gives an isomorphic graph', () => {
		fc.assert(
			fc.property(graphArb, ({ n, edges }) => {
				const ids = Array.from({ length: n }, (_, i) => `n${i}`);
				const reversed = [...ids].reverse();
				const a = buildLinkGraph(ids, toInput(edges));
				const b = buildLinkGraph(reversed, toInput(edges));
				for (let i = 0; i < n; i++) {
					const j = b.indexOf(ids[i]!)!;
					const ra = row(a.layers.link, i).map(([t, w]) => [ids[t], w]);
					const rb = row(b.layers.link, j).map(([t, w]) => [reversed[t], w]);
					const key = (x: (string | number | undefined)[]) => String(x[0]);
					expect([...rb].sort((x, y) => key(x).localeCompare(key(y)))).toEqual(
						[...ra].sort((x, y) => key(x).localeCompare(key(y))),
					);
				}
			}),
		);
	});

	it('transpose twice gives back the matrix', () => {
		fc.assert(
			fc.property(graphArb, ({ n, edges }) => {
				const ids = Array.from({ length: n }, (_, i) => `n${i}`);
				const m = buildLinkGraph(ids, toInput(edges)).layers.link;
				const tt = transpose(transpose(m));
				expect(Array.from(tt.offsets)).toEqual(Array.from(m.offsets));
				expect(Array.from(tt.targets)).toEqual(Array.from(m.targets));
				expect(Array.from(tt.weights)).toEqual(Array.from(m.weights));
			}),
		);
	});

	it('symmetrize gives a symmetric matrix with w(i,j) = w_ij + w_ji, and no self-loops', () => {
		fc.assert(
			fc.property(graphArb, ({ n, edges }) => {
				const ids = Array.from({ length: n }, (_, i) => `n${i}`);
				const m = buildLinkGraph(ids, toInput(edges)).layers.link;
				const s = symmetrize(m);
				const w = (x: CsrMatrix, i: number, j: number) => row(x, i).find(([t]) => t === j)?.[1] ?? 0;
				for (let i = 0; i < n; i++) {
					expect(w(s, i, i)).toBe(0);
					for (let j = 0; j < n; j++) {
						if (i === j) continue;
						expect(w(s, i, j)).toBe(w(s, j, i));
						expect(w(s, i, j)).toBe(w(m, i, j) + w(m, j, i));
					}
				}
			}),
		);
	});
});
