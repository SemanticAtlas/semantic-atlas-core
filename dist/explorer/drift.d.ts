/**
 * Drift: an automatic walk through the vault, each step to the most similar note not visited
 * yet. When every neighbour of the current note was visited, the neighbours of its neighbours
 * are tried (ranked by the product of the two similarities); the walk stops when nothing new is
 * reachable.
 */
export interface Neighbours {
    k: number;
    neighbours: Uint32Array;
    similarities: Float32Array;
}
export interface DriftStep {
    next: number;
    /** Similarity of the step (for a second-ring step, the product of the two similarities). */
    similarity: number;
}
export declare function driftStep(current: number, knn: Neighbours, visited: ReadonlySet<number>): DriftStep | null;
//# sourceMappingURL=drift.d.ts.map