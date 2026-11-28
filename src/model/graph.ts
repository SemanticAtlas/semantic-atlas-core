/**
 * Explicit-link layers of the note graph, in compressed sparse row (CSR) form.
 *
 * Each edge kind (link, embed, property) is its own directed, weighted layer.
 * Weights are occurrence counts; duplicate edges are merged by summing them.
 * Edges to targets outside the node set are kept apart as unresolved targets.
 * The CSR matrices themselves are built by the Rust engine (`@semanticatlas/engine`).
 */
import type { EdgeInput } from './contract.js';

export interface CsrMatrix {
	/** Number of rows (nodes). */
	n: number;
	/** Row i spans targets[offsets[i] .. offsets[i + 1]). Length n + 1. */
	offsets: Uint32Array;
	/** Column indices, sorted increasingly within each row, without duplicates. */
	targets: Uint32Array;
	weights: Float32Array;
}

export type LinkLayer = 'link' | 'embed' | 'property';

export interface UnresolvedTarget {
	from: number;
	target: string;
	count: number;
}

export interface LinkGraph {
	nodeIds: readonly string[];
	indexOf(id: string): number | undefined;
	layers: Record<LinkLayer, CsrMatrix>;
	/** Sorted by source index, then target. Counts are summed per (source, target). */
	unresolved: UnresolvedTarget[];
	/** Edges whose source is not a known node. */
	ignoredEdges: number;
}

const LAYERS: readonly LinkLayer[] = ['link', 'embed', 'property'];

/** Builds a CSR matrix from (row, column, weight) triplets; duplicates are summed. */
export type CsrBuilder = (n: number, rows: Uint32Array, cols: Uint32Array, vals: Float32Array) => CsrMatrix;

export function totalWeight(m: CsrMatrix): number {
	let s = 0;
	for (const w of m.weights) s += w;
	return s;
}

/**
 * Maps note ids to indices and builds one CSR layer per edge kind with `csr`
 * (the engine's builder). Edges to unknown targets become unresolved targets.
 */
export function buildLinkGraph(csr: CsrBuilder, nodeIds: readonly string[], edges: readonly EdgeInput[]): LinkGraph {
	const index = new Map<string, number>();
	nodeIds.forEach((id, i) => {
		if (index.has(id)) throw new Error(`Duplicate node id: ${id}`);
		index.set(id, i);
	});

	const acc: Record<LinkLayer, { rows: number[]; cols: number[]; vals: number[] }> = {
		link: { rows: [], cols: [], vals: [] },
		embed: { rows: [], cols: [], vals: [] },
		property: { rows: [], cols: [], vals: [] },
	};
	const unresolved = new Map<string, UnresolvedTarget>();
	let ignoredEdges = 0;

	for (const e of edges) {
		if (!Number.isInteger(e.count) || e.count < 1) throw new Error(`Edge count must be a positive integer: ${e.from} -> ${e.to}`);
		const from = index.get(e.from);
		if (from === undefined) {
			ignoredEdges++;
			continue;
		}
		const to = e.kind === 'unresolved' ? undefined : index.get(e.to);
		if (to === undefined) {
			const key = `${from}\u0000${e.to}`;
			const prev = unresolved.get(key);
			if (prev) prev.count += e.count;
			else unresolved.set(key, { from, target: e.to, count: e.count });
			continue;
		}
		const layer = acc[e.kind as LinkLayer];
		layer.rows.push(from);
		layer.cols.push(to);
		layer.vals.push(e.count);
	}

	const layers = Object.fromEntries(
		LAYERS.map((k) => [
			k,
			csr(nodeIds.length, Uint32Array.from(acc[k].rows), Uint32Array.from(acc[k].cols), Float32Array.from(acc[k].vals)),
		]),
	) as Record<LinkLayer, CsrMatrix>;

	return {
		nodeIds,
		indexOf: (id) => index.get(id),
		layers,
		unresolved: [...unresolved.values()].sort((a, b) => a.from - b.from || (a.target < b.target ? -1 : a.target > b.target ? 1 : 0)),
		ignoredEdges,
	};
}
