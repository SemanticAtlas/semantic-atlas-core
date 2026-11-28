/**
 * Edges of the free physics simulation: explicit links and semantic edges (each note to its
 * nearest neighbours above a similarity), each kind with its own stiffness. A kind with zero
 * stiffness is not simulated (it may still be drawn). Semantic edges are weighted by their
 * similarity, so closer notes pull harder.
 */
export interface PhysicsEdgeOptions {
    /** Stiffness of explicit links (0: not simulated). */
    links: number;
    /** Stiffness of semantic edges, times the similarity (0: not simulated). */
    semantic: number;
    /** Semantic edges below this similarity are left out. */
    minSimilarity: number;
}
export interface PhysicsTriplets {
    rows: Uint32Array;
    cols: Uint32Array;
    weights: Float32Array;
}
export declare function physicsEdges(n: number, links: readonly (readonly [number, number])[], knn: {
    k: number;
    neighbours: Uint32Array;
    similarities: Float32Array;
}, options: PhysicsEdgeOptions): PhysicsTriplets;
/** Similarity at a centile (0 to 100) of all the kNN similarities. */
export declare function similarityAtCentile(knn: {
    similarities: Float32Array;
}, centile: number): number;
//# sourceMappingURL=graph.d.ts.map