/**
 * Local graph around a note: the notes reachable within `depth` links, in either direction.
 */
import type { LinkGraph, LinkLayer } from '../model/graph.js';

export const ALL_LAYERS: readonly LinkLayer[] = ['link', 'embed', 'property'];

/** Undirected adjacency lists over the chosen layers. */
export function adjacency(graph: LinkGraph, layers: readonly LinkLayer[] = ALL_LAYERS): number[][] {
	const n = graph.nodeIds.length;
	const sets = Array.from({ length: n }, () => new Set<number>());
	for (const layer of layers) {
		const m = graph.layers[layer];
		for (let i = 0; i < n; i++) {
			for (let k = m.offsets[i]!; k < m.offsets[i + 1]!; k++) {
				const j = m.targets[k]!;
				if (j === i) continue;
				sets[i]!.add(j);
				sets[j]!.add(i);
			}
		}
	}
	return sets.map((s) => [...s].sort((a, b) => a - b));
}

/** Indices of the notes within `depth` links of `focus` (breadth-first), sorted increasingly. */
export function neighbourhood(graph: LinkGraph, focus: number, depth: number, layers: readonly LinkLayer[] = ALL_LAYERS): number[] {
	const adj = adjacency(graph, layers);
	const seen = new Set<number>([focus]);
	let frontier = [focus];
	for (let d = 0; d < depth && frontier.length > 0; d++) {
		const next: number[] = [];
		for (const i of frontier) {
			for (const j of adj[i] ?? []) {
				if (!seen.has(j)) {
					seen.add(j);
					next.push(j);
				}
			}
		}
		frontier = next;
	}
	return [...seen].sort((a, b) => a - b);
}

export interface Triplets {
	n: number;
	rows: Uint32Array;
	cols: Uint32Array;
	vals: Float32Array;
	/** Edge kind of each triplet ('unresolved' for edges to ghost notes). */
	kinds: (LinkLayer | 'unresolved')[];
}

/**
 * Directed edges between the notes `nodes` (renumbered by their position in `nodes`), over the
 * chosen layers, in layer order then by source. Duplicates across layers are kept apart.
 */
export function inducedTriplets(graph: LinkGraph, nodes: readonly number[], layers: readonly LinkLayer[] = ALL_LAYERS): Triplets {
	const local = new Map<number, number>();
	nodes.forEach((g, i) => local.set(g, i));
	const rows: number[] = [];
	const cols: number[] = [];
	const vals: number[] = [];
	const kinds: (LinkLayer | 'unresolved')[] = [];
	for (const layer of layers) {
		const m = graph.layers[layer];
		for (const g of [...nodes].sort((a, b) => a - b)) {
			const i = local.get(g)!;
			for (let k = m.offsets[g]!; k < m.offsets[g + 1]!; k++) {
				const j = local.get(m.targets[k]!);
				if (j === undefined) continue;
				rows.push(i);
				cols.push(j);
				vals.push(m.weights[k]!);
				kinds.push(layer);
			}
		}
	}
	return { n: nodes.length, rows: Uint32Array.from(rows), cols: Uint32Array.from(cols), vals: Float32Array.from(vals), kinds };
}
