import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { loadEngine, type Engine } from '@semanticatlas/engine';
import { analyzeLinks, type LinkAnalysisInput } from '../src/analysis/links';
import { createRng } from './rng';

let engine: Engine;
beforeAll(async () => {
	engine = await loadEngine(readFileSync(createRequire(import.meta.url).resolve('@semanticatlas/engine/engine.wasm')));
});

const THEMES = ['jazz', 'bread', 'stars'];

/** Three communities of 25 linked notes, a few links across, and 6 notes without links. */
function vault(): LinkAnalysisInput & { truth: number[] } {
	const rng = createRng(4);
	const ids: string[] = [];
	const truth: number[] = [];
	const docs: LinkAnalysisInput['docs'] = [];
	THEMES.forEach((t, c) => {
		for (let i = 0; i < 25; i++) {
			ids.push(`${t}/${i}.md`);
			truth.push(c);
			docs.push({ title: `${t} note ${i}`, headings: [], tags: [t] });
		}
	});
	for (let i = 0; i < 6; i++) {
		ids.push(`loose/${i}.md`);
		truth.push(3);
		docs.push({ title: `loose idea ${i}`, headings: [], tags: [] });
	}
	const links: LinkAnalysisInput['links'] = [];
	for (let a = 0; a < 75; a++)
		for (let b = a + 1; b < 75; b++) {
			const p = truth[a] === truth[b] ? 0.25 : 0.005;
			if (rng.float() < p) links.push({ from: ids[a]!, to: ids[b]!, kind: 'link', count: 1 });
		}
	return { ids, docs, links, truth };
}

describe('analyzeLinks (no vectors)', () => {
	const input = vault();
	let r: ReturnType<typeof analyzeLinks>;
	beforeAll(() => {
		r = analyzeLinks(engine, input, { seed: 1 });
	});

	it('finds the communities of the link graph and keeps notes without links together', () => {
		const labels = input.ids.map((id) => r.notes.get(id)!.cluster);
		expect(engine.ari(input.truth.slice(0, 75), labels.slice(0, 75))).toBeGreaterThan(0.85);
		const loose = new Set(labels.slice(75));
		expect(loose.size).toBe(1);
		expect(labels.slice(0, 75)).not.toContain([...loose][0]);
		expect(r.mode).toBe('links');
		expect(r.unlinkedCluster).toBe([...loose][0]);
	});

	it('names the clusters from titles and tags, and gives every note a place on the map', () => {
		const names = r.clusters.map((c) => c.name.toLowerCase());
		for (const t of THEMES) expect(names.some((n) => n.includes(t))).toBe(true);
		for (const n of r.notes.values()) {
			expect(Number.isFinite(n.x) && Number.isFinite(n.y)).toBe(true);
			expect(['core', 'connector', 'peripheral']).toContain(n.role);
		}
		expect(r.quality.modularity).toBeGreaterThan(0.4);
		expect(Number.isNaN(r.quality.silhouette)).toBe(true);
	});

	it('keeps identifiers and names from one run to the next', () => {
		const previous = {
			clusterOf: new Map([...r.notes].map(([id, n]) => [id, n.cluster])),
			named: r.clusters.map((c) => ({ members: new Set(c.members), name: c.name === r.clusters[0]!.name ? 'Mine' : c.name, manual: c.name === r.clusters[0]!.name })),
			positions: new Map([...r.notes].map(([id, n]) => [id, [n.x, n.y] as const])),
		};
		const again = analyzeLinks(engine, input, { seed: 1 }, previous);
		expect(again.clusters.find((c) => c.id === r.clusters[0]!.id)?.name).toBe('Mine');
		const same = input.ids.filter((id) => again.notes.get(id)!.cluster === r.notes.get(id)!.cluster).length;
		expect(same / input.ids.length).toBeGreaterThan(0.95);
	});

	it('copes with a folder without any link', () => {
		const lonely = analyzeLinks(engine, { ...input, links: [] }, { seed: 1 });
		expect(lonely.clusters.length).toBe(1);
		expect(lonely.notes.size).toBe(input.ids.length);
	});
});
