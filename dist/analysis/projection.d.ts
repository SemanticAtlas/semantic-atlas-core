/**
 * Maps of the vault by meaning: t-SNE, UMAP or PaCMAP from the kNN graph, started from principal
 * components, or from the previous map (warm start) and then aligned on it (Procrustes), so that
 * a few new notes move the others little. Above `sampleAbove` notes, a seeded sample is
 * projected and the other notes are placed among their neighbours. The quality of the map is
 * measured (trustworthiness, continuity, k-NN preservation). Computed by the engine; run it in
 * the analysis worker.
 *
 * Reading a t-SNE or UMAP map: close notes are close in meaning, but the distance between far
 * groups and the size of groups mean little.
 */
import type { Engine } from '@semanticatlas/engine';
export type ProjectionMethod = 'tsne' | 'umap' | 'pacmap';
export declare const PROJECTION_METHODS: readonly ProjectionMethod[];
export interface ProjectionInput {
    ids: string[];
    /** n x dims L2-normalised vectors, row by row. */
    vectors: Float32Array;
    dims: number;
}
export interface ProjectionOptions {
    method: ProjectionMethod;
    seed?: number;
    /** Neighbours of the kNN graph (default: the engine's choice for n). */
    k?: number;
    /** 2 (default) or 3 dimensions. */
    dims?: 2 | 3;
    /** Previous positions (same number of dimensions); used when they cover at least half of the notes. */
    previous?: ReadonlyMap<string, readonly number[]>;
    /** Above this number of notes, project a sample and place the rest (default 5,000). */
    sampleAbove?: number;
    /** Notes evaluated for the quality measures (default 2,000). */
    qualitySample?: number;
}
export interface ProjectionResult {
    method: ProjectionMethod;
    x: Float32Array;
    y: Float32Array;
    /** Third coordinate in 3D (empty in 2D). */
    z: Float32Array;
    dims: 2 | 3;
    quality: {
        trustworthiness: number;
        continuity: number;
        knnPreservation: number;
        evaluated: number;
        k: number;
    };
    /** Started from the previous map. */
    warm: boolean;
    /** Size of the projected sample, or null when every note was projected. */
    sampled: number | null;
    /** Why no projection was computed (too few notes); positions are then zero. */
    skipped?: string;
}
export declare function projectVault(engine: Engine, input: ProjectionInput, options: ProjectionOptions): ProjectionResult;
//# sourceMappingURL=projection.d.ts.map