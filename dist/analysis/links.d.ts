/**
 * Analysis without vectors (no embedding model): clusters are the communities of the explicit
 * link graph (Leiden, consensus of several seeds, small communities merged), named from the
 * titles, headings and tags of their notes; notes without any link form one cluster of their
 * own, never spread among the others. Roles, centralities and the map layout come from the link
 * graph. The result has the shape of `analyzeVault`'s (`mode: 'links'`); measures that need
 * vectors (silhouette, isolation, near duplicates, suggested links) are absent: NaN or empty.
 */
import type { Engine } from '@semanticatlas/engine';
import type { EdgeInput } from '../model/contract.js';
import { type ClusterDocs } from './naming.js';
import type { AnalysisResult, PreviousAnalysis } from './pipeline.js';
export interface LinkAnalysisInput {
    ids: string[];
    /** Title, headings, tags and text of each note, for cluster names. */
    docs: ClusterDocs['docs'];
    /** Explicit links between the notes (other targets are ignored). */
    links: EdgeInput[];
}
export interface LinkAnalysisOptions {
    resolution?: number;
    consensusRuns?: number;
    seed?: number;
    /** Communities smaller than this merge into their most linked neighbour (default max(3, n / 200)). */
    minClusterSize?: number;
    nameTerms?: number;
    betweennessSources?: number;
    layout?: boolean;
}
export interface LinkAnalysisResult extends AnalysisResult {
    mode: 'links';
    /** Cluster of the notes without any link, if there are some. */
    unlinkedCluster: number | null;
}
export declare function analyzeLinks(engine: Engine, input: LinkAnalysisInput, options?: LinkAnalysisOptions, previous?: PreviousAnalysis): LinkAnalysisResult;
//# sourceMappingURL=links.d.ts.map