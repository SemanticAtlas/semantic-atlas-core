/**
 * Local graph around a note: the notes reachable within `depth` links, in either direction.
 */
import type { LinkGraph, LinkLayer } from '../model/graph.js';
export declare const ALL_LAYERS: readonly LinkLayer[];
/** Undirected adjacency lists over the chosen layers. */
export declare function adjacency(graph: LinkGraph, layers?: readonly LinkLayer[]): number[][];
/** Indices of the notes within `depth` links of `focus` (breadth-first), sorted increasingly. */
export declare function neighbourhood(graph: LinkGraph, focus: number, depth: number, layers?: readonly LinkLayer[]): number[];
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
export declare function inducedTriplets(graph: LinkGraph, nodes: readonly number[], layers?: readonly LinkLayer[]): Triplets;
//# sourceMappingURL=neighbourhood.d.ts.map