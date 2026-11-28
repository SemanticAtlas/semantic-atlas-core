/**
 * Does the organisation built by hand follow the meaning? Compares four partitions of the notes:
 * semantic clusters, communities of the explicit link graph (Leiden), folders and main tags,
 * two by two (adjusted mutual information and adjusted Rand index). Measures the modularity of
 * the link graph under the semantic clusters against random graphs with the same degrees. Lists
 * clusters without internal links, folders spread over several clusters, and notes whose folder
 * differs from their semantic neighbours'. Computed by the engine; run it in a worker.
 */
import type { Engine } from '@semanticatlas/engine';

export type PartitionName = 'semantic' | 'links' | 'folders' | 'tags';

export interface StructureInput {
	ids: readonly string[];
	/** Semantic cluster of each note. */
	semantic: readonly number[];
	/** Explicit links between notes (indices; direction ignored). */
	links: readonly (readonly [number, number])[];
	/** Folder of each note ('' for the root). */
	folders: readonly string[];
	/** Main tag of each note, or null. */
	tags: readonly (string | null)[];
	/** Nearest semantic neighbours of each note (n × k indices). */
	knn: { k: number; neighbours: Uint32Array };
}

export interface StructureOptions {
	seed?: number;
	/** Random graphs for the null model (default 20). */
	nullSamples?: number;
	/** Below this number of links, no link communities nor modularity (default 20). */
	minLinks?: number;
	/** Pairs of partitions sharing fewer notes are not compared (default 10). */
	minShared?: number;
}

export interface Agreement {
	a: PartitionName;
	b: PartitionName;
	ami: number;
	ari: number;
	/** Notes in both partitions. */
	n: number;
}

export interface StructureReport {
	/** Number of notes in each partition, and of groups. */
	partitions: { name: PartitionName; notes: number; groups: number }[];
	agreement: Agreement[];
	/** Modularity of the link graph under the semantic clusters, and under random graphs of the same degrees. */
	linkModularity: { observed: number; nullMean: number; nullSd: number; z: number; samples: number; links: number } | null;
	/** Semantic clusters of at least 5 notes with no link inside. */
	clustersWithoutLinks: { cluster: number; size: number }[];
	/** Folders of at least 5 notes whose main cluster holds less than 70 % of them, and a second one at least 20 %. */
	scatteredFolders: { folder: string; size: number; clusters: { cluster: number; count: number }[] }[];
	/** Notes whose folder holds under 20 % of their neighbours while another folder holds at least 60 %. */
	misplaced: { id: string; folder: string; neighbourFolder: string; share: number }[];
}

const MIN_FOLDER = 5;
const MIN_CLUSTER = 5;

/** Small deterministic generator (mulberry32). */
function generator(seed: number): () => number {
	let s = seed >>> 0;
	return () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = s;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const key = (a: number, b: number): number => (a < b ? a * 0x100000 + b : b * 0x100000 + a);

/**
 * A random graph with the same degrees: double edge swaps ((a, b), (c, d) → (a, d), (c, b) or
 * (a, c), (b, d)), refused when they would make a loop or a duplicate. 10 swaps per edge.
 */
export function rewire(edges: readonly (readonly [number, number])[], seed: number): [number, number][] {
	const out = edges.map(([a, b]) => [a, b] as [number, number]);
	const present = new Set(out.map(([a, b]) => key(a, b)));
	const random = generator(seed);
	const m = out.length;
	if (m < 2) return out;
	for (let t = 0; t < 10 * m; t++) {
		const i = Math.floor(random() * m);
		const j = Math.floor(random() * m);
		if (i === j) continue;
		const [a, b] = out[i]!;
		const [c, d] = out[j]!;
		const [p, q, r, s] = random() < 0.5 ? [a, d, c, b] : [a, c, b, d];
		if (p === q || r === s || present.has(key(p, q)) || present.has(key(r, s))) continue;
		present.delete(key(a, b));
		present.delete(key(c, d));
		present.add(key(p, q));
		present.add(key(r, s));
		out[i] = [p, q];
		out[j] = [r, s];
	}
	return out;
}

/** Labels 0..g-1 for the values (null: left out, -1). */
function labels(values: readonly (string | number | null)[]): number[] {
	const index = new Map<string | number, number>();
	return values.map((v) => {
		if (v === null) return -1;
		let l = index.get(v);
		if (l === undefined) {
			l = index.size;
			index.set(v, l);
		}
		return l;
	});
}

export function compareStructure(engine: Engine, input: StructureInput, options: StructureOptions = {}): StructureReport {
	const n = input.ids.length;
	const seed = options.seed ?? 1;
	const minLinks = options.minLinks ?? 20;
	const minShared = options.minShared ?? 10;

	// Distinct undirected links.
	const seen = new Set<number>();
	const edges: [number, number][] = [];
	for (const [a, b] of input.links) {
		if (a === b || a >= n || b >= n || seen.has(key(a, b))) continue;
		seen.add(key(a, b));
		edges.push([Math.min(a, b), Math.max(a, b)]);
	}
	const csrOf = (es: readonly (readonly [number, number])[]) =>
		engine.symmetrize(
			engine.csrFromTriplets(
				n,
				Uint32Array.from(es, (e) => e[0]),
				Uint32Array.from(es, (e) => e[1]),
				new Float32Array(es.length).fill(1),
			),
		);
	const enoughLinks = edges.length >= minLinks;
	const graph = enoughLinks ? csrOf(edges) : null;

	// The four partitions (-1: note left out).
	const parts = new Map<PartitionName, number[]>();
	parts.set('semantic', labels(input.semantic));
	parts.set('folders', labels(input.folders));
	parts.set('tags', labels(input.tags));
	if (graph) {
		const linked = new Array<boolean>(n).fill(false);
		for (const [a, b] of edges) linked[a] = linked[b] = true;
		const communities = engine.leiden(graph, { seed });
		parts.set(
			'links',
			Array.from(communities.membership, (c, i) => (linked[i] ? c : -1)),
		);
	}
	const names: PartitionName[] = ['semantic', 'links', 'folders', 'tags'].filter((p) => parts.has(p as PartitionName)) as PartitionName[];
	const partitions = names.map((name) => {
		const l = parts.get(name)!;
		const kept = l.filter((x) => x >= 0);
		return { name, notes: kept.length, groups: new Set(kept).size };
	});

	const agreement: Agreement[] = [];
	for (let i = 0; i < names.length; i++) {
		for (let j = i + 1; j < names.length; j++) {
			const a = parts.get(names[i]!)!;
			const b = parts.get(names[j]!)!;
			const both = a.map((_, k) => k).filter((k) => a[k]! >= 0 && b[k]! >= 0);
			if (both.length < minShared) continue;
			const la = both.map((k) => a[k]!);
			const lb = both.map((k) => b[k]!);
			agreement.push({ a: names[i]!, b: names[j]!, ami: engine.ami(la, lb), ari: engine.ari(la, lb), n: both.length });
		}
	}

	// Modularity of the links under the semantic clusters, against degree-preserving random graphs.
	let linkModularity: StructureReport['linkModularity'] = null;
	if (graph) {
		const semantic = input.semantic;
		const observed = engine.modularity(graph, semantic);
		const samples = options.nullSamples ?? 20;
		const values: number[] = [];
		for (let s = 0; s < samples; s++) values.push(engine.modularity(csrOf(rewire(edges, seed + 1 + s)), semantic));
		const mean = values.reduce((x, y) => x + y, 0) / values.length;
		const sd = Math.sqrt(values.reduce((x, y) => x + (y - mean) ** 2, 0) / Math.max(1, values.length - 1));
		linkModularity = { observed, nullMean: mean, nullSd: sd, z: sd > 0 ? (observed - mean) / sd : Number.NaN, samples, links: edges.length };
	}

	// Clusters without internal links.
	const size = new Map<number, number>();
	for (const c of input.semantic) size.set(c, (size.get(c) ?? 0) + 1);
	const internal = new Map<number, number>();
	for (const [a, b] of edges) if (input.semantic[a] === input.semantic[b]) internal.set(input.semantic[a]!, (internal.get(input.semantic[a]!) ?? 0) + 1);
	const clustersWithoutLinks = enoughLinks
		? [...size]
				.filter(([c, s]) => s >= MIN_CLUSTER && !internal.has(c))
				.map(([cluster, s]) => ({ cluster, size: s }))
				.sort((x, y) => y.size - x.size || x.cluster - y.cluster)
		: [];

	// Folders spread over several clusters.
	const byFolder = new Map<string, Map<number, number>>();
	input.folders.forEach((f, i) => {
		const m = byFolder.get(f) ?? new Map<number, number>();
		m.set(input.semantic[i]!, (m.get(input.semantic[i]!) ?? 0) + 1);
		byFolder.set(f, m);
	});
	const scatteredFolders: StructureReport['scatteredFolders'] = [];
	for (const [folder, counts] of byFolder) {
		const total = [...counts.values()].reduce((x, y) => x + y, 0);
		if (total < MIN_FOLDER) continue;
		const clusters = [...counts].map(([cluster, count]) => ({ cluster, count })).sort((x, y) => y.count - x.count || x.cluster - y.cluster);
		if (clusters[0]!.count < 0.7 * total && (clusters[1]?.count ?? 0) >= 0.2 * total) scatteredFolders.push({ folder, size: total, clusters });
	}
	scatteredFolders.sort((x, y) => y.size - x.size || (x.folder < y.folder ? -1 : 1));

	// Notes whose folder differs from their neighbours'.
	const { k, neighbours } = input.knn;
	const misplaced: StructureReport['misplaced'] = [];
	for (let i = 0; i < n; i++) {
		const counts = new Map<string, number>();
		let total = 0;
		for (let r = 0; r < k; r++) {
			const j = neighbours[i * k + r];
			if (j === undefined || j === i || j >= n) continue;
			counts.set(input.folders[j]!, (counts.get(input.folders[j]!) ?? 0) + 1);
			total++;
		}
		if (total < 3) continue;
		const own = (counts.get(input.folders[i]!) ?? 0) / total;
		const [other, count] = [...counts].filter(([f]) => f !== input.folders[i]).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0] ?? ['', 0];
		if (own < 0.2 && count / total >= 0.6) misplaced.push({ id: input.ids[i]!, folder: input.folders[i]!, neighbourFolder: other, share: count / total });
	}
	misplaced.sort((x, y) => y.share - x.share || (x.id < y.id ? -1 : 1));

	return { partitions, agreement, linkModularity, clustersWithoutLinks, scatteredFolders, misplaced };
}
