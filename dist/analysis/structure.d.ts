/**
 * Does the organisation built by hand follow the meaning? Compares four partitions of the notes:
 * semantic clusters, communities of the explicit link graph (Leiden), folders and main tags,
 * two by two (adjusted mutual information and adjusted Rand index). Measures the modularity of
 * the link graph under the semantic clusters against random graphs with the same degrees. Lists
 * clusters without internal links, folders spread over several clusters, and notes whose folder
 * differs from their semantic neighbours'. Computed by the engine; run it in a worker.
 */
import type { Engine } from '@semanticatlas/engine';
export type PartitionName = 'semantic' | 'links' | 'folders' | 'tags';
export interface StructureInput {
    ids: readonly string[];
    /** Semantic cluster of each note. */
    semantic: readonly number[];
    /** Explicit links between notes (indices; direction ignored). */
    links: readonly (readonly [number, number])[];
    /** Folder of each note ('' for the root). */
    folders: readonly string[];
    /** Main tag of each note, or null. */
    tags: readonly (string | null)[];
    /** Nearest semantic neighbours of each note (n × k indices). */
    knn: {
        k: number;
        neighbours: Uint32Array;
    };
}
export interface StructureOptions {
    seed?: number;
    /** Random graphs for the null model (default 20). */
    nullSamples?: number;
    /** Below this number of links, no link communities nor modularity (default 20). */
    minLinks?: number;
    /** Pairs of partitions sharing fewer notes are not compared (default 10). */
    minShared?: number;
}
export interface Agreement {
    a: PartitionName;
    b: PartitionName;
    ami: number;
    ari: number;
    /** Notes in both partitions. */
    n: number;
}
export interface StructureReport {
    /** Number of notes in each partition, and of groups. */
    partitions: {
        name: PartitionName;
        notes: number;
        groups: number;
    }[];
    agreement: Agreement[];
    /** Modularity of the link graph under the semantic clusters, and under random graphs of the same degrees. */
    linkModularity: {
        observed: number;
        nullMean: number;
        nullSd: number;
        z: number;
        samples: number;
        links: number;
    } | null;
    /** Semantic clusters of at least 5 notes with no link inside. */
    clustersWithoutLinks: {
        cluster: number;
        size: number;
    }[];
    /** Folders of at least 5 notes whose main cluster holds less than 70 % of them, and a second one at least 20 %. */
    scatteredFolders: {
        folder: string;
        size: number;
        clusters: {
            cluster: number;
            count: number;
        }[];
    }[];
    /** Notes whose folder holds under 20 % of their neighbours while another folder holds at least 60 %. */
    misplaced: {
        id: string;
        folder: string;
        neighbourFolder: string;
        share: number;
    }[];
}
/**
 * A random graph with the same degrees: double edge swaps ((a, b), (c, d) → (a, d), (c, b) or
 * (a, c), (b, d)), refused when they would make a loop or a duplicate. 10 swaps per edge.
 */
export declare function rewire(edges: readonly (readonly [number, number])[], seed: number): [number, number][];
export declare function compareStructure(engine: Engine, input: StructureInput, options?: StructureOptions): StructureReport;
//# sourceMappingURL=structure.d.ts.map