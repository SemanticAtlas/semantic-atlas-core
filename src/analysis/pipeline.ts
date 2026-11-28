/**
 * Analysis of a vault: semantic kNN graph (hubs corrected), Leiden clusters (consensus of
 * several seeds, small clusters merged), stable identifiers and names, roles, centralities on
 * the link graph, near duplicates, isolation and quality measures. Every step is computed by the
 * engine (WebAssembly) and is deterministic for a given seed. CPU-heavy: run it in a Worker.
 */
import type { Engine } from '@semanticatlas/engine';
import type { EdgeInput } from '../model/contract.js';
import { centileRank } from './axes.js';
import { carryNames, matchClusters, type NamedCluster } from './matching.js';
import { keywordLabels, type ClusterDocs } from './naming.js';
import { NO_COMBINATION, evaluateLinkScores, pairKey, suggestLinks, type LinkEvaluation, type LinkWeights, type Suggestion } from '../links/suggest.js';

export interface AnalysisInput {
	ids: string[];
	/** n x dims L2-normalised note vectors, row by row. */
	vectors: Float32Array;
	dims: number;
	/** Title, headings, tags and text of each note, for cluster names. */
	docs: ClusterDocs['docs'];
	/** Explicit links between the notes (other targets are ignored). */
	links: EdgeInput[];
	/** Tags of each note (for suggested links); empty when missing. */
	tags?: string[][];
}

export interface AnalysisOptions {
	/** Neighbours per note (default round(sqrt(n)) clamped to [5, 15]). */
	k?: number;
	objective?: 'modularity' | 'cpm';
	/** Leiden resolution (default 1; decision D9). */
	resolution?: number;
	consensusRuns?: number;
	seed?: number;
	/** Hub correction of the kNN graph (default local scaling; spike S3). */
	hubCorrection?: 'localScaling' | 'mutual' | 'snn' | 'none';
	/** Clusters smaller than this merge into their closest neighbour (default max(3, n / 200)). */
	minClusterSize?: number;
	nearDuplicateCentile?: number;
	nearDuplicateFloor?: number;
	/** Sampled sources for betweenness above this size (default 512). */
	betweennessSources?: number;
	/** Below this number of notes nothing is computed (default 10). */
	minNotes?: number;
	/** Terms in the keyword names (default 5). */
	nameTerms?: number;
	/** Lay the notes out on a 2D map with the force simulation of the semantic graph (default true). */
	layout?: boolean;
	/** Suggested links: pairs judged by the user (left out) and how many to return (default 200). */
	suggestions?: { exclude?: [string, string][]; limit?: number };
}

export interface PreviousAnalysis {
	/** Cluster of each note in the previous run. */
	clusterOf: ReadonlyMap<string, number>;
	/** Names of the previous clusters, manual ones included. */
	named: readonly NamedCluster[];
	/** Previous map positions: the layout starts from them, so that the map changes little. */
	positions?: ReadonlyMap<string, readonly [number, number]>;
}

export type Role = 'core' | 'connector' | 'peripheral';

export interface ClusterInfo {
	/** Identifier kept from run to run (maximal overlap). */
	id: number;
	name: string;
	/** The name was given by the user. */
	manual: boolean;
	/** Distinctive terms (c-TF-IDF). */
	terms: string[];
	size: number;
	/** Agreement between the consensus runs (0 to 1); below 0.6 the cluster is unstable. */
	stability: number;
	conductance: number;
	silhouette: number;
	/** Member ids, the most central first. */
	members: string[];
}

export interface NoteAnalysis {
	cluster: number;
	/** Agreement of the runs on this note's cluster (0 to 1). */
	stability: number;
	role: Role;
	participation: number;
	withinModuleZ: number;
	/** Cosine to its cluster's centroid. */
	centrality: number;
	/** 1 − similarity to its nearest neighbour. */
	isolation: number;
	isolationCentile: number;
	/** On the explicit link graph. */
	pagerank: number;
	betweenness: number;
	coreNumber: number;
	articulation: boolean;
	/** Position on the map (NaN when no layout was computed). */
	x: number;
	y: number;
}

export interface AnalysisResult {
	/** By meaning (vectors, `analyzeVault`) or by the links only (`analyzeLinks`). */
	mode?: 'meaning' | 'links';
	k: number;
	hubSkewness: number;
	hubCorrection: AnalysisOptions['hubCorrection'];
	clusters: ClusterInfo[];
	notes: Map<string, NoteAnalysis>;
	nearDuplicates: { a: string; b: string; similarity: number }[];
	quality: { modularity: number; silhouette: number; clusterCount: number; sizes: number[]; mergedClusters: number };
	/** Centiles 0 to 100 of the similarities between random pairs of notes. */
	similarityCentiles: Float64Array;
	/** Nearest neighbours of each note (n x k, most similar first). */
	knn: { k: number; neighbours: Uint32Array; similarities: Float32Array };
	/** Suggested links, ranked with the weights the evaluation kept (zero: cosine alone). */
	suggestions: { items: Suggestion[]; evaluation: LinkEvaluation; weights: LinkWeights };
	/** Why nothing was computed, if so. */
	skipped?: string;
}

const ROLES: Role[] = ['core', 'connector', 'peripheral'];

const empty = (reason: string): AnalysisResult => ({
	k: 0,
	hubSkewness: 0,
	hubCorrection: 'none',
	clusters: [],
	notes: new Map(),
	nearDuplicates: [],
	quality: { modularity: 0, silhouette: 0, clusterCount: 0, sizes: [], mergedClusters: 0 },
	similarityCentiles: new Float64Array(0),
	knn: { k: 0, neighbours: new Uint32Array(0), similarities: new Float32Array(0) },
	suggestions: { items: [], evaluation: { status: 'insufficient', links: 0, positives: 0 }, weights: { ...NO_COMBINATION } },
	skipped: reason,
});

export function analyzeVault(engine: Engine, input: AnalysisInput, options: AnalysisOptions = {}, previous?: PreviousAnalysis): AnalysisResult {
	const { ids, vectors, dims } = input;
	const n = ids.length;
	const minNotes = options.minNotes ?? 10;
	if (n < minNotes) return empty(`${n} notes: at least ${minNotes} are needed`);
	const seed = options.seed ?? 1;
	const resolution = options.resolution ?? 1;
	const objective = options.objective ?? 'modularity';
	const correction = options.hubCorrection ?? 'localScaling';

	// Semantic graph.
	const k = Math.min(options.k ?? engine.defaultK(n), n - 1);
	const plain = engine.knnGraph(vectors, n, dims, k);
	const hub = engine.hubness(plain, k);
	const graph = correction === 'none' ? plain.symmetric : engine.correctHubs(engine.knnGraph(vectors, n, dims, Math.min(n - 1, 3 * k)), k, correction).symmetric;

	// Similarity distribution, near duplicates, isolation.
	const distribution = engine.similarityCentiles(vectors, n, dims, { seed });
	const duplicates = engine.nearDuplicates(plain, distribution, { centile: options.nearDuplicateCentile ?? 99.9, floor: options.nearDuplicateFloor ?? 0.95 });
	const isolation = engine.isolation(plain);
	const sortedIsolation = Float64Array.from(isolation).sort();

	// Clusters: consensus of several Leiden runs, then small clusters merged.
	const consensus = engine.consensus(graph, { objective, resolution, runs: options.consensusRuns ?? 10, seed });
	const minSize = options.minClusterSize ?? Math.max(3, Math.round(n / 200));
	const merged = engine.mergeSmallClusters(graph, consensus.membership, minSize);
	const labels = merged.labels;
	const groups = new Map<number, number[]>();
	labels.forEach((c, i) => {
		const g = groups.get(c) ?? [];
		g.push(i);
		groups.set(c, g);
	});
	const order = [...groups.keys()].sort((a, b) => groups.get(b)!.length - groups.get(a)!.length || a - b);

	// Stable identifiers and names.
	const previousMembers = new Map<number, Set<string>>();
	for (const [id, c] of previous?.clusterOf ?? []) {
		const set = previousMembers.get(c) ?? new Set<string>();
		set.add(id);
		previousMembers.set(c, set);
	}
	const memberIds = order.map((c) => groups.get(c)!.map((i) => ids[i]!));
	const stableIds = matchClusters(previousMembers, memberIds);
	const carried = carryNames(previous?.named ?? [], memberIds);
	const keywords = keywordLabels(
		order.map((c, j) => ({ id: j, docs: groups.get(c)!.map((i) => input.docs[i]!) })),
		{ terms: options.nameTerms ?? 5 },
	);

	// Quality and roles on the semantic graph.
	const conductance = engine.conductance(graph, labels);
	const silhouette = engine.silhouette(vectors, n, dims, labels, n > 2000 ? { sample: 2000, seed } : {});
	const modularity = engine.modularity(graph, labels, resolution);
	const roles = engine.roles(graph, labels);

	// Centrality: cosine to the cluster's centroid.
	const centrality = new Float64Array(n);
	for (const c of order) {
		const members = groups.get(c)!;
		const centroid = new Float64Array(dims);
		for (const i of members) for (let d = 0; d < dims; d++) centroid[d]! += vectors[i * dims + d]!;
		const norm = Math.hypot(...centroid) || 1;
		for (const i of members) {
			let s = 0;
			for (let d = 0; d < dims; d++) s += (vectors[i * dims + d]! * centroid[d]!) / norm;
			centrality[i] = s;
		}
	}

	// Centralities on the explicit link graph.
	const index = new Map(ids.map((id, i) => [id, i]));
	const rows: number[] = [];
	const cols: number[] = [];
	const vals: number[] = [];
	for (const e of input.links) {
		if (e.kind === 'unresolved') continue;
		const a = index.get(e.from);
		const b = index.get(e.to);
		if (a === undefined || b === undefined || a === b) continue;
		rows.push(a);
		cols.push(b);
		vals.push(e.count);
	}
	const links = engine.csrFromTriplets(n, Uint32Array.from(rows), Uint32Array.from(cols), Float32Array.from(vals));
	const undirectedLinks = engine.symmetrize(links);
	const pagerank = engine.pagerank(links).scores;
	const sources = options.betweennessSources ?? 512;
	const betweenness = engine.betweenness(undirectedLinks, n > sources ? { sources, seed } : {});
	const cores = engine.coreNumbers(undirectedLinks);
	const articulation = new Set(engine.articulationPoints(undirectedLinks));

	const clusters: ClusterInfo[] = order.map((c, j) => {
		const members = groups.get(c)!;
		const kw = keywords.get(j) ?? { terms: [], name: '' };
		const name = carried[j];
		const stability = members.reduce((s, i) => s + consensus.nodeStability[i]!, 0) / members.length;
		return {
			id: stableIds[j]!,
			name: name?.name ?? kw.name,
			manual: name?.manual ?? false,
			terms: kw.terms,
			size: members.length,
			stability,
			conductance: conductance[c] ?? 0,
			silhouette: silhouette.clusters[c] ?? 0,
			members: [...members].sort((a, b) => centrality[b]! - centrality[a]! || a - b).map((i) => ids[i]!),
		};
	});
	const stableOf = new Map(order.map((c, j) => [c, stableIds[j]!]));

	// Map: force layout of the semantic graph, started from the previous positions when known.
	const xs = new Float32Array(n).fill(Number.NaN);
	const ys = new Float32Array(n).fill(Number.NaN);
	if (options.layout ?? true) {
		const sim = engine.createSimulation(graph, {}, seed);
		ids.forEach((id, i) => {
			const p = previous?.positions?.get(id);
			if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
				sim.pin(i, p[0], p[1]);
				sim.unpin(i);
			}
		});
		// A warm start needs less heat to settle.
		if (previous?.positions && previous.positions.size > 0) sim.reheat(0.3);
		sim.step(1000);
		sim.positionsInto(xs, ys);
		sim.dispose();
	}

	// Suggested links: evaluated on the vault's own links, near duplicates and judged pairs left out.
	const linkInput = {
		ids,
		vectors,
		dims,
		knn: { k: plain.k, neighbours: plain.neighbours, similarities: plain.similarities },
		links: input.links,
		tags: input.tags ?? ids.map(() => []),
	};
	const evaluation = evaluateLinkScores(linkInput, { seed });
	const weights = evaluation.status === 'ok' ? evaluation.weights : { ...NO_COMBINATION };
	const items = suggestLinks(linkInput, {
		weights,
		limit: options.suggestions?.limit ?? 200,
		exclude: new Set((options.suggestions?.exclude ?? []).map(([a, b]) => pairKey(a, b))),
		duplicates: new Set(duplicates.pairs.map((p) => pairKey(ids[p.a]!, ids[p.b]!))),
	});

	const notes = new Map<string, NoteAnalysis>();
	ids.forEach((id, i) => {
		notes.set(id, {
			cluster: stableOf.get(labels[i]!)!,
			stability: consensus.nodeStability[i]!,
			role: ROLES[roles.simpleRoles[i]!] ?? 'peripheral',
			participation: roles.participation[i]!,
			withinModuleZ: roles.withinModuleZ[i]!,
			centrality: centrality[i]!,
			isolation: isolation[i]!,
			isolationCentile: centileRank(sortedIsolation, isolation[i]!),
			pagerank: pagerank[i]!,
			betweenness: betweenness[i]!,
			coreNumber: cores[i]!,
			articulation: articulation.has(i),
			x: xs[i]!,
			y: ys[i]!,
		});
	});

	return {
		mode: 'meaning',
		k,
		hubSkewness: hub.skewness,
		hubCorrection: correction,
		clusters,
		notes,
		nearDuplicates: duplicates.pairs.map((p) => ({ a: ids[p.a]!, b: ids[p.b]!, similarity: p.similarity })),
		quality: { modularity, silhouette: silhouette.mean, clusterCount: clusters.length, sizes: clusters.map((c) => c.size), mergedClusters: consensus.clusterCount - merged.count },
		similarityCentiles: distribution.centiles,
		knn: { k: plain.k, neighbours: plain.neighbours, similarities: plain.similarities },
		suggestions: { items, evaluation, weights },
	};
}
