import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { loadEngine, type Engine } from '@semanticatlas/engine';
import { projectVault, type ProjectionInput } from '../src/analysis/projection';
import { createRng } from './rng';

let engine: Engine;
beforeAll(async () => {
	engine = await loadEngine(readFileSync(createRequire(import.meta.url).resolve('@semanticatlas/engine/engine.wasm')));
});

const DIMS = 24;
/** `groups` groups of `per` notes around random centres. */
function vault(seed: number, groups = 4, per = 40): ProjectionInput & { group: number[] } {
	const rng = createRng(seed);
	const gauss = () => Math.sqrt(-2 * Math.log(rng.float() || 1e-12)) * Math.cos(2 * Math.PI * rng.float());
	const centres = Array.from({ length: groups }, () => Float32Array.from({ length: DIMS }, gauss));
	const ids: string[] = [];
	const group: number[] = [];
	const vectors = new Float32Array(groups * per * DIMS);
	for (let g = 0; g < groups; g++) {
		for (let i = 0; i < per; i++) {
			const row = g * per + i;
			const v = centres[g]!.map((x) => x + 0.5 * gauss());
			const norm = Math.hypot(...v);
			vectors.set(v.map((x) => x / norm), row * DIMS);
			ids.push(`g${g}/${i}.md`);
			group.push(g);
		}
	}
	return { ids, vectors, dims: DIMS, group };
}

const diameter = (x: Float32Array, y: Float32Array): number => Math.hypot(Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y));

describe('projectVault', () => {
	it('uses a mathematically valid quality neighbourhood for 8 to 16 notes, including small query samples', () => {
		for (let n = 8; n <= 16; n++) {
			const input = vault(n, 1, n);
			for (const dims of [2, 3] as const) {
				const projection = projectVault(engine, input, { method: 'umap', dims, qualitySample: 1 });
				expect(projection.skipped).toBeUndefined();
				expect(projection.quality.k).toBe(Math.min(10, Math.floor((2 * n - 2) / 3)));
				expect(projection.quality.evaluated).toBe(1);
				expect(Number.isFinite(projection.quality.trustworthiness)).toBe(true);
			}
		}
	});

	it('keeps k based on the full corpus when evaluating only a few query points', () => {
		const projection = projectVault(engine, vault(3, 1, 25), { method: 'umap', qualitySample: 2 });
		expect(projection.quality.k).toBe(10);
		expect(projection.quality.evaluated).toBe(2);
	});

	it('measures all projection methods on a small vault', () => {
		for (const method of ['tsne', 'umap', 'pacmap'] as const) {
			const projection = projectVault(engine, vault(3, 1, 13), { method, dims: 3 });
			expect(projection.quality.k).toBe(8);
			expect(projection.quality.evaluated).toBe(13);
			expect([...projection.x, ...projection.y, ...projection.z].every(Number.isFinite)).toBe(true);
		}
	});
	for (const method of ['tsne', 'umap', 'pacmap'] as const) {
		it(`${method}: lays out every note and measures the quality of the map`, () => {
			const input = vault(1);
			const p = projectVault(engine, input, { method, seed: 1 });
			expect(p.method).toBe(method);
			expect(p.x.length).toBe(input.ids.length);
			expect([...p.x, ...p.y].every(Number.isFinite)).toBe(true);
			expect(p.quality.trustworthiness).toBeGreaterThan(0.85);
			expect(p.quality.continuity).toBeGreaterThan(0.85);
			expect(p.quality.knnPreservation).toBeGreaterThan(0.3);
			expect(p.quality.k).toBe(10);
			expect(p.warm).toBe(false);
			expect(p.sampled).toBeNull();
		});
	}

	it('lays out in 3D too, with its quality', () => {
		const input = vault(6);
		const p = projectVault(engine, input, { method: 'umap', seed: 1, dims: 3 });
		expect(p.dims).toBe(3);
		expect(p.z.length).toBe(input.ids.length);
		expect([...p.z].every(Number.isFinite)).toBe(true);
		expect(new Set([...p.z].map((v) => Math.round(v))).size).toBeGreaterThan(1);
		expect(p.quality.trustworthiness).toBeGreaterThan(0.85);
		const previous = new Map(input.ids.map((id, i) => [id, [p.x[i]!, p.y[i]!, p.z[i]!]]));
		expect(projectVault(engine, input, { method: 'umap', seed: 1, dims: 3, previous }).warm).toBe(true);
	});

	it('is deterministic for a seed', () => {
		const input = vault(2);
		const a = projectVault(engine, input, { method: 'umap', seed: 3 });
		const b = projectVault(engine, input, { method: 'umap', seed: 3 });
		expect([...a.x]).toEqual([...b.x]);
	});

	it('starts from the previous map and aligns on it, so that adding 5 % of notes moves the others little', () => {
		const full = vault(3, 4, 42);
		// The first 40 notes of each group, then all of them.
		const keep = full.ids.map((id) => Number(id.split('/')[1]!.replace('.md', '')) < 40);
		const before: ProjectionInput = {
			ids: full.ids.filter((_, i) => keep[i]),
			vectors: Float32Array.from(full.ids.flatMap((_, i) => (keep[i] ? [...full.vectors.subarray(i * DIMS, (i + 1) * DIMS)] : []))),
			dims: DIMS,
		};
		const first = projectVault(engine, before, { method: 'tsne', seed: 1 });
		const previous = new Map(before.ids.map((id, i) => [id, [first.x[i]!, first.y[i]!] as [number, number]]));
		const second = projectVault(engine, full, { method: 'tsne', seed: 1, previous });
		expect(second.warm).toBe(true);
		const index = new Map(full.ids.map((id, i) => [id, i]));
		let moved = 0;
		before.ids.forEach((id, i) => {
			const j = index.get(id)!;
			moved += Math.hypot(second.x[j]! - first.x[i]!, second.y[j]! - first.y[i]!);
		});
		expect(moved / before.ids.length / diameter(first.x, first.y)).toBeLessThan(0.05);
	});

	it('projects a sample of a large vault and places the other notes among their neighbours', () => {
		const input = vault(4, 4, 40);
		const p = projectVault(engine, input, { method: 'pacmap', seed: 1, sampleAbove: 100 });
		expect(p.sampled).toBe(100);
		expect([...p.x, ...p.y].every(Number.isFinite)).toBe(true);
		expect(p.quality.trustworthiness).toBeGreaterThan(0.8);
	});

	it('copes with a tiny vault', () => {
		const input = vault(5, 1, 4);
		const p = projectVault(engine, input, { method: 'tsne' });
		expect(p.x.length).toBe(4);
		expect(p.skipped).toBeDefined();
	});
});
