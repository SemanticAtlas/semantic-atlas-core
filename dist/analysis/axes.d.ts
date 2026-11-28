export interface Axis {
    id: string;
    vector: Float32Array;
}
export interface NoteAxes {
    /** Cosine with each axis, in the order of the axes. */
    scores: number[];
    /** Centile (0 to 100) of each score among the vault's notes, per axis. */
    centiles: number[];
    /** Best score. */
    relevance: number;
    /** Centile of the relevance among the vault's relevances. */
    relevanceCentile: number;
    /** Axis with the best score. */
    nearest: string;
}
export interface AxesResult {
    notes: Map<string, NoteAxes>;
    countByAxis: Map<string, number>;
}
/** Axis defined by example notes: the normalised mean of their vectors. */
export declare function axisFromExamples(vectors: readonly Float32Array[]): Float32Array;
/** Share (0 to 100) of the sorted values that are lower than or equal to `x`. */
export declare function centileRank(sorted: Float64Array, x: number): number;
export declare function scoreAxes(notes: ReadonlyMap<string, Float32Array>, axes: readonly Axis[]): AxesResult;
//# sourceMappingURL=axes.d.ts.map