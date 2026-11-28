/** Messages between the main thread and the analysis worker. */
import type { AnalysisInput, AnalysisOptions, AnalysisResult, PreviousAnalysis } from './pipeline.js';
import type { ProjectionInput, ProjectionOptions, ProjectionResult } from './projection.js';
export type AnalysisRequest = {
    id: number;
    type: 'init';
    engineWasm: BufferSource;
} | {
    id: number;
    type: 'analyze';
    input: AnalysisInput;
    options: AnalysisOptions;
    previous?: PreviousAnalysis;
} | {
    id: number;
    type: 'project';
    input: ProjectionInput;
    options: ProjectionOptions;
};
export type AnalysisResponse = {
    id: number;
    type: 'ready';
} | {
    id: number;
    type: 'result';
    result: AnalysisResult;
    ms: number;
} | {
    id: number;
    type: 'projection';
    projection: ProjectionResult;
    ms: number;
} | {
    id: number;
    type: 'error';
    message: string;
};
//# sourceMappingURL=protocol.d.ts.map