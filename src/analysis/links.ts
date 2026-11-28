/**
 * Analysis without vectors (no embedding model): clusters are the communities of the explicit
 * link graph (Leiden, consensus of several seeds, small communities merged), named from the
 * titles, headings and tags of their notes; notes without any link form one cluster of their
 * own, never spread among the others. Roles, centralities and the map layout come from the link
 * graph. The result has the shape of `analyzeVault`'s (`mode: 'links'`); measures that need
 * vectors (silhouette, isolation, near duplicates, suggested links) are absent: NaN or empty.
 */
import type { Engine } from '@semanticatlas/engine';
import type { EdgeInput } from '../model/contract.js';
import { carryNames, matchClusters } from './matching.js';
import { keywordLabels, type ClusterDocs } from './naming.js';
import { NO_COMBINATION } from '../links/suggest.js';
import type { AnalysisResult, ClusterInfo, NoteAnalysis, PreviousAnalysis, Role } from './pipeline.js';

export interface LinkAnalysisInput {
	ids: string[];
	/** Title, headings, tags and text of each note, for cluster names. */
	docs: ClusterDocs['docs'];
	/** Explicit links between the notes (other targets are ignored). */
	links: EdgeInput[];
}

export interface LinkAnalysisOptions {
	resolution?: number;
	consensusRuns?: number;
	seed?: number;
	/** Communities smaller than this merge into their most linked neighbour (default max(3, n / 200)). */
	minClusterSize?: number;
	nameTerms?: number;
	betweennessSources?: number;
	layout?: boolean;
}

export interface LinkAnalysisResult extends AnalysisResult {
	mode: 'links';
	/** Cluster of the notes without any link, if there are some. */
	unlinkedCluster: number | null;
}

const ROLES: Role[] = ['core', 'connector', 'peripheral'];

export function analyzeLinks(engine: Engine, input: LinkAnalysisInput, options: LinkAnalysisOptions = {}, previous?: PreviousAnalysis): LinkAnalysisResult {
	const { ids } = input;
	const n = ids.length;
	const seed = options.seed ?? 1;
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
	const directed = engine.csrFromTriplets(n, Uint32Array.from(rows), Uint32Array.from(cols), Float32Array.from(vals));
	const graph = engine.symmetrize(directed);
	const degree = Array.from({ length: n }, (_, i) => graph.offsets[i + 1]! - graph.offsets[i]!);

	// Communities of the linked notes; notes without links together.
	const labels = new Int32Array(n).fill(-1);
	let stability = new Float64Array(n).fill(1);
	let mergedClusters = 0;
	if (rows.length > 0) {
		const consensus = engine.consensus(graph, { resolution: options.resolution ?? 1, runs: options.consensusRuns ?? 10, seed });
		const minSize = options.minClusterSize ?? Math.max(3, Math.round(n / 200));
		const merged = engine.mergeSmallClusters(graph, consensus.membership, minSize);
		mergedClusters = consensus.clusterCount - merged.count;
		stability = Float64Array.from(consensus.nodeStability);
		for (let i = 0; i < n; i++) if (degree[i]! > 0) labels[i] = merged.labels[i]!;
	}
	const UNLINKED = -2;
	for (let i = 0; i < n; i++) if (degree[i] === 0) labels[i] = UNLINKED;
	const groups = new Map<number, number[]>();
	labels.forEach((c, i) => {
		const g = groups.get(c) ?? [];
		g.push(i);
		groups.set(c, g);
	});
	// Largest first; the unlinked notes last.
	const order = [...groups.keys()].sort((a, b) => (a === UNLINKED ? 1 : 0) - (b === UNLINKED ? 1 : 0) || groups.get(b)!.length - groups.get(a)!.length || a - b);
	const dense = new Int32Array(n);
	order.forEach((c, j) => {
		for (const i of groups.get(c)!) dense[i] = j;
	});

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

	// Centralities on the link graph; roles and modularity on the communities.
	const pagerank = engine.pagerank(directed).scores;
	const sources = options.betweennessSources ?? 512;
	const betweenness = engine.betweenness(graph, n > sources ? { sources, seed } : {});
	const cores = engine.coreNumbers(graph);
	const articulation = new Set(engine.articulationPoints(graph));
	const membership = Uint32Array.from(dense);
	const roles = engine.roles(graph, membership);
	const modularity = rows.length > 0 ? engine.modularity(graph, membership) : 0;
	const conductance = rows.length > 0 ? engine.conductance(graph, membership) : new Float64Array(order.length);

	// Centrality inside the cluster: share of the cluster's largest degree.
	const centrality = new Float64Array(n);
	for (const c of order) {
		const members = groups.get(c)!;
		const top = Math.max(1, ...members.map((i) => degree[i]!));
		for (const i of members) centrality[i] = degree[i]! / top;
	}

	const clusters: ClusterInfo[] = order.map((c, j) => {
		const members = groups.get(c)!;
		const kw = keywords.get(j) ?? { terms: [], name: '' };
		const name = carried[j];
		return {
			id: stableIds[j]!,
			name: name?.name ?? kw.name,
			manual: name?.manual ?? false,
			terms: kw.terms,
			size: members.length,
			stability: c === UNLINKED ? 1 : members.reduce((s, i) => s + stability[i]!, 0) / members.length,
			conductance: conductance[j] ?? 0,
			silhouette: Number.NaN,
			members: [...members].sort((a, b) => pagerank[b]! - pagerank[a]! || a - b).map((i) => ids[i]!),
		};
	});

	// Map: force layout of the link graph, from the previous positions when known.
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
		if (previous?.positions && previous.positions.size > 0) sim.reheat(0.3);
		sim.step(1000);
		sim.positionsInto(xs, ys);
		sim.dispose();
	}

	const notes = new Map<string, NoteAnalysis>();
	ids.forEach((id, i) => {
		notes.set(id, {
			cluster: stableIds[dense[i]!]!,
			stability: labels[i] === UNLINKED ? 1 : stability[i]!,
			role: ROLES[roles.simpleRoles[i]!] ?? 'peripheral',
			participation: roles.participation[i]!,
			withinModuleZ: roles.withinModuleZ[i]!,
			centrality: centrality[i]!,
			isolation: Number.NaN,
			isolationCentile: Number.NaN,
			pagerank: pagerank[i]!,
			betweenness: betweenness[i]!,
			coreNumber: cores[i]!,
			articulation: articulation.has(i),
			x: xs[i]!,
			y: ys[i]!,
		});
	});

	const unlinkedIndex = order.indexOf(UNLINKED);
	return {
		mode: 'links',
		unlinkedCluster: unlinkedIndex >= 0 ? stableIds[unlinkedIndex]! : null,
		k: 0,
		hubSkewness: 0,
		hubCorrection: 'none',
		clusters,
		notes,
		nearDuplicates: [],
		quality: { modularity, silhouette: Number.NaN, clusterCount: clusters.length, sizes: clusters.map((c) => c.size), mergedClusters },
		similarityCentiles: new Float64Array(0),
		knn: { k: 0, neighbours: new Uint32Array(0), similarities: new Float32Array(0) },
		suggestions: { items: [], evaluation: { status: 'insufficient', links: rows.length, positives: 0 }, weights: { ...NO_COMBINATION } },
	};
}
