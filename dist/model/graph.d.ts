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
/** Builds a CSR matrix from (row, column, weight) triplets; duplicates are summed. */
export type CsrBuilder = (n: number, rows: Uint32Array, cols: Uint32Array, vals: Float32Array) => CsrMatrix;
export declare function totalWeight(m: CsrMatrix): number;
/**
 * Maps note ids to indices and builds one CSR layer per edge kind with `csr`
 * (the engine's builder). Edges to unknown targets become unresolved targets.
 */
export declare function buildLinkGraph(csr: CsrBuilder, nodeIds: readonly string[], edges: readonly EdgeInput[]): LinkGraph;
//# sourceMappingURL=graph.d.ts.map