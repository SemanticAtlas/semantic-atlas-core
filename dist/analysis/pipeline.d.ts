/**
 * Analysis of a vault: semantic kNN graph (hubs corrected), Leiden clusters (consensus of
 * several seeds, small clusters merged), stable identifiers and names, roles, centralities on
 * the link graph, near duplicates, isolation and quality measures. Every step is computed by the
 * engine (WebAssembly) and is deterministic for a given seed. CPU-heavy: run it in a Worker.
 */
import type { Engine } from '@semanticatlas/engine';
import type { EdgeInput } from '../model/contract.js';
import { type NamedCluster } from './matching.js';
import { type ClusterDocs } from './naming.js';
import { type LinkEvaluation, type LinkWeights, type Suggestion } from '../links/suggest.js';
export interface AnalysisInput {
    ids: string[];
    /** n x dims L2-normalised note vectors, row by row. */
    vectors: Float32Array;
    dims: number;
    /** Title, headings, tags and text of each note, for cluster names. */
    docs: ClusterDocs['docs'];
    /** Explicit links between the notes (other targets are ignored). */
    links: EdgeInput[];
    /** Tags of each note (for suggested links); empty when missing. */
    tags?: string[][];
}
export interface AnalysisOptions {
    /** Neighbours per note (default round(sqrt(n)) clamped to [5, 15]). */
    k?: number;
    objective?: 'modularity' | 'cpm';
    /** Leiden resolution (default 1; decision D9). */
    resolution?: number;
    consensusRuns?: number;
    seed?: number;
    /** Hub correction of the kNN graph (default local scaling; spike S3). */
    hubCorrection?: 'localScaling' | 'mutual' | 'snn' | 'none';
    /** Clusters smaller than this merge into their closest neighbour (default max(3, n / 200)). */
    minClusterSize?: number;
    nearDuplicateCentile?: number;
    nearDuplicateFloor?: number;
    /** Sampled sources for betweenness above this size (default 512). */
    betweennessSources?: number;
    /** Below this number of notes nothing is computed (default 10). */
    minNotes?: number;
    /** Terms in the keyword names (default 5). */
    nameTerms?: number;
    /** Lay the notes out on a 2D map with the force simulation of the semantic graph (default true). */
    layout?: boolean;
    /** Suggested links: pairs judged by the user (left out) and how many to return (default 200). */
    suggestions?: {
        exclude?: [string, string][];
        limit?: number;
    };
}
export interface PreviousAnalysis {
    /** Cluster of each note in the previous run. */
    clusterOf: ReadonlyMap<string, number>;
    /** Names of the previous clusters, manual ones included. */
    named: readonly NamedCluster[];
    /** Previous map positions: the layout starts from them, so that the map changes little. */
    positions?: ReadonlyMap<string, readonly [number, number]>;
}
export type Role = 'core' | 'connector' | 'peripheral';
export interface ClusterInfo {
    /** Identifier kept from run to run (maximal overlap). */
    id: number;
    name: string;
    /** The name was given by the user. */
    manual: boolean;
    /** Distinctive terms (c-TF-IDF). */
    terms: string[];
    size: number;
    /** Agreement between the consensus runs (0 to 1); below 0.6 the cluster is unstable. */
    stability: number;
    conductance: number;
    silhouette: number;
    /** Member ids, the most central first. */
    members: string[];
}
export interface NoteAnalysis {
    cluster: number;
    /** Agreement of the runs on this note's cluster (0 to 1). */
    stability: number;
    role: Role;
    participation: number;
    withinModuleZ: number;
    /** Cosine to its cluster's centroid. */
    centrality: number;
    /** 1 − similarity to its nearest neighbour. */
    isolation: number;
    isolationCentile: number;
    /** On the explicit link graph. */
    pagerank: number;
    betweenness: number;
    coreNumber: number;
    articulation: boolean;
    /** Position on the map (NaN when no layout was computed). */
    x: number;
    y: number;
}
export interface AnalysisResult {
    /** By meaning (vectors, `analyzeVault`) or by the links only (`analyzeLinks`). */
    mode?: 'meaning' | 'links';
    k: number;
    hubSkewness: number;
    hubCorrection: AnalysisOptions['hubCorrection'];
    clusters: ClusterInfo[];
    notes: Map<string, NoteAnalysis>;
    nearDuplicates: {
        a: string;
        b: string;
        similarity: number;
    }[];
    quality: {
        modularity: number;
        silhouette: number;
        clusterCount: number;
        sizes: number[];
        mergedClusters: number;
    };
    /** Centiles 0 to 100 of the similarities between random pairs of notes. */
    similarityCentiles: Float64Array;
    /** Nearest neighbours of each note (n x k, most similar first). */
    knn: {
        k: number;
        neighbours: Uint32Array;
        similarities: Float32Array;
    };
    /** Suggested links, ranked with the weights the evaluation kept (zero: cosine alone). */
    suggestions: {
        items: Suggestion[];
        evaluation: LinkEvaluation;
        weights: LinkWeights;
    };
    /** Why nothing was computed, if so. */
    skipped?: string;
}
export declare function analyzeVault(engine: Engine, input: AnalysisInput, options?: AnalysisOptions, previous?: PreviousAnalysis): AnalysisResult;
//# sourceMappingURL=pipeline.d.ts.map