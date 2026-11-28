/**
 * Reciprocal Rank Fusion (Cormack, Clarke and Büttcher, 2009): each list gives an item
 * 1 / (k + rank); the sums rank the fused list. k = 60 is the usual value.
 */
export declare function reciprocalRankFusion(lists: readonly (readonly string[])[], k?: number): {
    id: string;
    score: number;
}[];
//# sourceMappingURL=fusion.d.ts.map