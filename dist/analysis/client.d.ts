/** Main-thread client of the analysis worker (one request at a time is enough). */
import type { AnalysisRequest, AnalysisResponse } from './protocol.js';
import type { AnalysisInput, AnalysisOptions, AnalysisResult, PreviousAnalysis } from './pipeline.js';
import type { ProjectionInput, ProjectionOptions, ProjectionResult } from './projection.js';
import type { StructureInput, StructureOptions, StructureReport } from './structure.js';
import type { LinkAnalysisInput, LinkAnalysisOptions } from './links.js';
export interface AnalysisWorkerLike {
    postMessage(message: AnalysisRequest, transfer?: Transferable[]): void;
    addEventListener(type: 'message', listener: (event: MessageEvent<AnalysisResponse>) => void): void;
    addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
    terminate(): void;
}
export declare class AnalysisClient {
    private readonly worker;
    private next;
    private readonly pending;
    private failed;
    constructor(worker: AnalysisWorkerLike);
    init(engineWasm: BufferSource): Promise<void>;
    analyze(input: AnalysisInput, options: AnalysisOptions, previous?: PreviousAnalysis): Promise<{
        result: AnalysisResult;
        ms: number;
    }>;
    /** A map of the notes by t-SNE, UMAP or PaCMAP (see `projectVault`). */
    project(input: ProjectionInput, options: ProjectionOptions): Promise<{
        projection: ProjectionResult;
        ms: number;
    }>;
    /** Analysis without vectors: clusters from the links (see `analyzeLinks`). */
    analyzeLinks(input: LinkAnalysisInput, options?: LinkAnalysisOptions, previous?: PreviousAnalysis): Promise<{
        result: AnalysisResult;
        ms: number;
    }>;
    /** Compares the semantic clusters with links, folders and tags (see `compareStructure`). */
    structure(input: StructureInput, options?: StructureOptions): Promise<{
        report: StructureReport;
        ms: number;
    }>;
    terminate(): void;
    private send;
    private fail;
}
//# sourceMappingURL=client.d.ts.map