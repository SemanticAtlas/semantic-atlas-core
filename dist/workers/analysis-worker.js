/**
 * Analysis worker: loads the engine (engine.wasm bytes given by the host) and runs
 * `analyzeVault` off the main thread. Build it as its own bundle.
 */
import { loadEngine } from '@semanticatlas/engine';
import { analyzeVault } from '../analysis/pipeline.js';
const scope = globalThis;
let engine = null;
scope.onmessage = (event) => {
    const req = event.data;
    void (async () => {
        try {
            if (req.type === 'init') {
                engine = await loadEngine(req.engineWasm);
                scope.postMessage({ id: req.id, type: 'ready' });
                return;
            }
            if (!engine)
                throw new Error('Analysis worker not initialised');
            const started = performance.now();
            const result = analyzeVault(engine, req.input, req.options, req.previous);
            scope.postMessage({ id: req.id, type: 'result', result, ms: performance.now() - started });
        }
        catch (error) {
            scope.postMessage({ id: req.id, type: 'error', message: error instanceof Error ? error.message : String(error) });
        }
    })();
};
//# sourceMappingURL=analysis-worker.js.map