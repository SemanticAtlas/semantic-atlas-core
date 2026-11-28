/** Main-thread client of the analysis worker (one request at a time is enough). */
import type { AnalysisRequest, AnalysisResponse } from './protocol.js';
import type { AnalysisInput, AnalysisOptions, AnalysisResult, PreviousAnalysis } from './pipeline.js';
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
    terminate(): void;
    private send;
    private fail;
}
//# sourceMappingURL=client.d.ts.map