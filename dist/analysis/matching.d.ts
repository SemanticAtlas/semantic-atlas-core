/**
 * Stability of clusters across runs: identifiers carried over by maximal overlap, and names
 * carried over when a cluster keeps most of its members (Jaccard >= 0.6). A name given by
 * the user always wins.
 */
export declare function jaccard<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): number;
/**
 * Identifier of each new cluster: the previous cluster with which it shares the most members
 * (greedy, largest overlaps first, each previous identifier used once), or a new identifier.
 */
export declare function matchClusters(previous: ReadonlyMap<number, ReadonlySet<string>>, next: readonly (readonly string[])[]): number[];
export interface NamedCluster {
    members: ReadonlySet<string>;
    name: string;
    manual: boolean;
}
export declare const NAME_JACCARD = 0.6;
/** Name kept by each new cluster (or null): manual names first, then the best overlap. */
export declare function carryNames(named: readonly NamedCluster[], next: readonly (readonly string[])[], threshold?: number): ({
    name: string;
    manual: boolean;
} | null)[];
//# sourceMappingURL=matching.d.ts.map