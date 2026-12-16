/**
 * Targets of the given layout: positions chosen by the host (for example notes placed by
 * meaning), scaled to the units of the link graph. Notes without a position stand in a
 * column to the right, so that they are never taken for placed ones.
 */
export interface GivenTargets {
    xs: Float32Array;
    ys: Float32Array;
    /** Whether each note had a position. */
    placed: boolean[];
}
export declare function givenTargets(ids: readonly string[], positions: ReadonlyMap<string, readonly [number, number]>): GivenTargets;
//# sourceMappingURL=given-layout.d.ts.map