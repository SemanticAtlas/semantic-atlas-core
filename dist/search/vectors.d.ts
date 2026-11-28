/**
 * Vector search over L2-normalised embeddings (cosine = dot product), exact, in a flat
 * `Float32Array` that grows by doubling. Exact search costs n x d multiply-adds per query:
 * about 15 ms for 40,000 passages of 384 dimensions. The engine's HNSW will take over for
 * larger vaults.
 */
export declare function normalize(v: Float32Array): Float32Array;
/**
 * Vector of a note: `alpha` x title vector + (1 - alpha) x mean of the chunk vectors weighted
 * by their number of tokens, normalised. A note without chunks gets its title vector.
 */
export declare function combineNoteVector(title: Float32Array, chunks: readonly {
    vector: Float32Array;
    tokens: number;
}[], alpha: number): Float32Array;
export interface Hit {
    id: string;
    score: number;
}
export declare class VectorIndex {
    readonly dims: number;
    private data;
    private ids;
    private readonly slot;
    constructor(dims: number);
    get size(): number;
    has(id: string): boolean;
    /** Adds or replaces the vector of `id`. */
    set(id: string, vector: Float32Array): void;
    get(id: string): Float32Array | null;
    /** Removes `id` by moving the last item into its slot. */
    delete(id: string): void;
    /** The `k` items most similar to `query`, best first (ties by id); `keep` filters ids. */
    search(query: Float32Array, k: number, keep?: (id: string) => boolean): Hit[];
}
//# sourceMappingURL=vectors.d.ts.map