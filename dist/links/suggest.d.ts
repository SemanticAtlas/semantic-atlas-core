/**
 * Suggested links: pairs of notes close in meaning that are not linked, scored by their
 * similarity and, when it helps, by the neighbours they share in the link graph (Adamic-Adar)
 * and their shared tags.
 *
 * The combination is not trusted by default: `evaluateLinkScores` masks part of the existing
 * links, tunes the weights on one half of them, measures on the other half whether the score
 * finds them again (AUC against random pairs, precision among the top candidates), and keeps the
 * combination only if it beats the cosine alone by at least 0.02 of AUC without losing precision.
 * Otherwise the weights are zero and suggestions are ranked by similarity only.
 */
import type { EdgeInput } from '../model/contract.js';
export interface LinkInput {
    ids: readonly string[];
    /** n x dims L2-normalised note vectors, row by row. */
    vectors: Float32Array;
    dims: number;
    /** Nearest neighbours of each note (the engine's `knnGraph`): the candidates. */
    knn: {
        k: number;
        neighbours: Uint32Array;
        similarities: Float32Array;
    };
    /** Explicit links; direction is ignored, unresolved ones are skipped. */
    links: readonly EdgeInput[];
    /** Tags of each note, in the order of `ids`. */
    tags: readonly (readonly string[])[];
}
export interface LinkWeights {
    adamicAdar: number;
    tags: number;
}
export interface PairFeatures {
    cosine: number;
    adamicAdar: number;
    tagJaccard: number;
    /** Indices of the notes linked to both. */
    common: number[];
    sharedTags: string[];
    /** The two notes are already two links apart. */
    twoHop: boolean;
}
export interface Suggestion {
    a: string;
    b: string;
    score: number;
    cosine: number;
    adamicAdar: number;
    tagJaccard: number;
    commonNeighbours: string[];
    sharedTags: string[];
    twoHop: boolean;
}
export interface SuggestOptions {
    /** Default: no combination (cosine alone) until an evaluation says otherwise. */
    weights?: LinkWeights;
    /** Pairs judged by the user ("a|b" with a < b), left out. */
    exclude?: ReadonlySet<string>;
    /** Near duplicates ("a|b" with a < b), left out. */
    duplicates?: ReadonlySet<string>;
    limit?: number;
}
export declare const NO_COMBINATION: Readonly<LinkWeights>;
/** Key of an unordered pair of ids. */
export declare const pairKey: (a: string, b: string) => string;
/** Features of the pair (i, j) of `input` (indices in `ids`). */
export declare function linkFeatures(input: LinkInput, i: number, j: number): PairFeatures;
/** Combined score: the cosine plus bounded contributions of shared neighbours and tags. */
export declare const combine: (f: Pick<PairFeatures, "cosine" | "adamicAdar" | "tagJaccard">, w: LinkWeights) => number;
export declare function suggestLinks(input: LinkInput, options?: SuggestOptions): Suggestion[];
/** Area under the ROC curve: share of (positive, negative) pairs in the right order, ties count half. */
export declare function auc(positives: readonly number[], negatives: readonly number[]): number;
export interface EvaluationOptions {
    /** Share of the links masked (default 0.2), split in a tuning half and a test half. */
    maskShare?: number;
    seed?: number;
    /** Random unlinked pairs per masked link (default 10). */
    negativesPerPositive?: number;
    /** Below this number of masked links in the test half, no verdict (default 15). */
    minPositives?: number;
    /** Precision among the top `k` candidates (default 50). */
    precisionK?: number;
    /** Required AUC gain over the cosine alone (default 0.02). */
    minGain?: number;
    /** Restricts the pairs considered (candidates and random pairs), e.g. to one language. */
    allowPair?: (i: number, j: number) => boolean;
}
export interface ScoreMeasures {
    auc: number;
    precision: number;
}
export type LinkEvaluation = {
    status: 'insufficient';
    links: number;
    positives: number;
} | {
    status: 'ok';
    links: number;
    /** Masked links in the test half. */
    positives: number;
    precisionK: number;
    cosine: ScoreMeasures;
    combined: ScoreMeasures;
    /** Weights tuned on the other half. */
    tuned: LinkWeights;
    /** The combination beat the cosine alone. */
    kept: boolean;
    /** Weights to use: the tuned ones when kept, zero otherwise. */
    weights: LinkWeights;
};
export declare function evaluateLinkScores(input: LinkInput, options?: EvaluationOptions): LinkEvaluation;
//# sourceMappingURL=suggest.d.ts.map