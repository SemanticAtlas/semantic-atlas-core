/**
 * Explicit-link layers of the note graph, in compressed sparse row (CSR) form.
 *
 * Each edge kind (link, embed, property) is its own directed, weighted layer.
 * Weights are occurrence counts; duplicate edges are merged by summing them.
 * Edges to targets outside the node set are kept apart as unresolved targets.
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
export function csrFromTriplets(n: number, rows: ArrayLike<number>, cols: ArrayLike<number>, vals: ArrayLike<number>): CsrMatrix {
	const m = rows.length;
	const order = Array.from({ length: m }, (_, k) => k).sort((a, b) => rows[a]! - rows[b]! || cols[a]! - cols[b]!);
	const offsets = new Uint32Array(n + 1);
	const targets: number[] = [];
	const weights: number[] = [];
	let lastRow = -1;
	let lastCol = -1;
	for (const k of order) {
		const r = rows[k]!;
		const c = cols[k]!;
		if (r === lastRow && c === lastCol) {
			weights[weights.length - 1]! += vals[k]!;
			continue;
		}
		targets.push(c);
		weights.push(vals[k]!);
		offsets[r + 1]!++;
		lastRow = r;
		lastCol = c;
	}
	for (let i = 0; i < n; i++) offsets[i + 1]! += offsets[i]!;
	return { n, offsets, targets: Uint32Array.from(targets), weights: Float32Array.from(weights) };
}

const triplets = (m: CsrMatrix, swap: boolean) => {
	const rows: number[] = [];
	const cols: number[] = [];
	const vals: number[] = [];
	for (let i = 0; i < m.n; i++) {
		for (let k = m.offsets[i]!; k < m.offsets[i + 1]!; k++) {
			rows.push(swap ? m.targets[k]! : i);
			cols.push(swap ? i : m.targets[k]!);
			vals.push(m.weights[k]!);
		}
	}
	return { rows, cols, vals };
};

export function transpose(m: CsrMatrix): CsrMatrix {
	const { rows, cols, vals } = triplets(m, true);
	return csrFromTriplets(m.n, rows, cols, vals);
}

/** Undirected version: w(i, j) = w_ij + w_ji, self-loops removed. */
export function symmetrize(m: CsrMatrix): CsrMatrix {
	const a = triplets(m, false);
	const rows: number[] = [];
	const cols: number[] = [];
	const vals: number[] = [];
	for (let k = 0; k < a.rows.length; k++) {
		const i = a.rows[k]!;
		const j = a.cols[k]!;
		if (i === j) continue;
		rows.push(i, j);
		cols.push(j, i);
		vals.push(a.vals[k]!, a.vals[k]!);
	}
	return csrFromTriplets(m.n, rows, cols, vals);
}

export function totalWeight(m: CsrMatrix): number {
	let s = 0;
	for (const w of m.weights) s += w;
	return s;
}

export function buildLinkGraph(nodeIds: readonly string[], edges: readonly EdgeInput[]): LinkGraph {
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
		LAYERS.map((k) => [k, csrFromTriplets(nodeIds.length, acc[k].rows, acc[k].cols, acc[k].vals)]),
	) as Record<LinkLayer, CsrMatrix>;

	return {
		nodeIds,
		indexOf: (id) => index.get(id),
		layers,
		unresolved: [...unresolved.values()].sort((a, b) => a.from - b.from || (a.target < b.target ? -1 : a.target > b.target ? 1 : 0)),
		ignoredEdges,
	};
}
