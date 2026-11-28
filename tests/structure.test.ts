import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { loadEngine, type Engine } from '@semanticatlas/engine';
import { compareStructure, rewire, type StructureInput } from '../src/analysis/structure';
import { createRng } from './rng';

let engine: Engine;
beforeAll(async () => {
	engine = await loadEngine(readFileSync(createRequire(import.meta.url).resolve('@semanticatlas/engine/engine.wasm')));
});

/**
 * Three themes of 30 notes. Theme 0 lives in folder "A", theme 1 in "B", theme 2 is spread over
 * "A" and "B" (a scattered folder... and two folders mixing themes); note t0/0 sits in folder "B"
 * among theme-0 notes of "A" (misplaced). Links join notes of themes 0 and 1; theme 2 has none.
 */
function vault(): StructureInput & { truth: number[] } {
	const rng = createRng(5);
	const ids: string[] = [];
	const truth: number[] = [];
	const folders: string[] = [];
	const tags: (string | null)[] = [];
	for (let t = 0; t < 3; t++) {
		for (let i = 0; i < 30; i++) {
			ids.push(`t${t}/${i}`);
			truth.push(t);
			folders.push(t === 0 ? (i === 0 ? 'B' : 'A') : t === 1 ? 'B' : i % 2 ? 'A' : 'B');
			tags.push(i % 3 === 0 ? null : `tag${t}`);
		}
	}
	const links: [number, number][] = [];
	for (let a = 0; a < 60; a++) for (let b = a + 1; b < 60; b++) if (truth[a] === truth[b] && rng.float() < 0.15) links.push([a, b]);
	// kNN: each note's 5 neighbours are notes of its theme.
	const k = 5;
	const neighbours = new Uint32Array(ids.length * k);
	ids.forEach((_, i) => {
		const t = truth[i]!;
		for (let r = 0; r < k; r++) neighbours[i * k + r] = t * 30 + ((i % 30) + r + 1) % 30;
	});
	return { ids, semantic: truth.slice(), links, folders, tags, knn: { k, neighbours }, truth };
}

describe('compareStructure', () => {
	const input = vault();
	let s: ReturnType<typeof compareStructure>;
	beforeAll(() => {
		s = compareStructure(engine, input, { seed: 1, nullSamples: 10 });
	});

	it('measures the agreement of each pair of partitions (AMI and ARI)', () => {
		const pair = (a: string, b: string) => s.agreement.find((x) => x.a === a && x.b === b)!;
		expect(pair('semantic', 'tags').ami).toBeGreaterThan(0.9);
		expect(pair('semantic', 'folders').ami).toBeLessThan(0.6);
		expect(pair('semantic', 'links').n).toBeLessThanOrEqual(60);
		expect(pair('semantic', 'tags').n).toBe(60);
		for (const x of s.agreement) {
			expect(x.ari).toBeLessThanOrEqual(1);
			expect(x.n).toBeGreaterThan(0);
		}
	});

	it('compares the modularity of the links under the semantic clusters with degree-preserving random graphs', () => {
		expect(s.linkModularity).not.toBeNull();
		const m = s.linkModularity!;
		expect(m.observed).toBeGreaterThan(m.nullMean);
		expect(m.z).toBeGreaterThan(3);
		expect(m.samples).toBe(10);
	});

	it('lists clusters without internal links, scattered folders and misplaced notes', () => {
		expect(s.clustersWithoutLinks.map((c) => c.cluster)).toEqual([2]);
		const scattered = s.scatteredFolders.map((f) => f.folder);
		expect(scattered).toContain('B');
		const misplaced = s.misplaced.find((m) => m.id === 't0/0');
		expect(misplaced).toMatchObject({ folder: 'B', neighbourFolder: 'A' });
		expect(s.misplaced.some((m) => m.id.startsWith('t1/'))).toBe(false);
	});

	it('says when there are too few links to compare', () => {
		const few = compareStructure(engine, { ...input, links: input.links.slice(0, 3) }, { seed: 1 });
		expect(few.linkModularity).toBeNull();
		expect(few.agreement.find((x) => x.b === 'links')).toBeUndefined();
	});
});

describe('rewire', () => {
	it('keeps every degree and the number of edges, without loops or duplicates', () => {
		const edges: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [4, 5], [5, 6], [6, 4]];
		const out = rewire(edges, 3);
		const degree = (es: [number, number][]) => {
			const d = new Array<number>(7).fill(0);
			for (const [a, b] of es) {
				d[a]!++;
				d[b]!++;
			}
			return d;
		};
		expect(degree(out)).toEqual(degree(edges));
		expect(out.length).toBe(edges.length);
		expect(new Set(out.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`)).size).toBe(out.length);
		expect(out.every(([a, b]) => a !== b)).toBe(true);
	});
});
