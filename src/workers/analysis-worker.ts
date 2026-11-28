/**
 * Analysis worker: loads the engine (engine.wasm bytes given by the host) and runs
 * `analyzeVault` and `projectVault` off the main thread. Build it as its own bundle.
 */
import { loadEngine, type Engine } from '@semanticatlas/engine';
import type { AnalysisRequest, AnalysisResponse } from '../analysis/protocol.js';
import { analyzeVault } from '../analysis/pipeline.js';
import { projectVault } from '../analysis/projection.js';
import { compareStructure } from '../analysis/structure.js';
import { analyzeLinks } from '../analysis/links.js';

interface WorkerScope {
	onmessage: ((event: MessageEvent<AnalysisRequest>) => void) | null;
	postMessage(message: AnalysisResponse, transfer?: Transferable[]): void;
}

const scope = globalThis as unknown as WorkerScope;
let engine: Engine | null = null;

scope.onmessage = (event) => {
	const req = event.data;
	void (async () => {
		try {
			if (req.type === 'init') {
				engine = await loadEngine(req.engineWasm);
				scope.postMessage({ id: req.id, type: 'ready' });
				return;
			}
			if (!engine) throw new Error('Analysis worker not initialised');
			const started = performance.now();
			if (req.type === 'analyzeLinks') {
				const result = analyzeLinks(engine, req.input, req.options, req.previous);
				scope.postMessage({ id: req.id, type: 'result', result, ms: performance.now() - started });
				return;
			}
			if (req.type === 'structure') {
				const report = compareStructure(engine, req.input, req.options);
				scope.postMessage({ id: req.id, type: 'structure', report, ms: performance.now() - started });
				return;
			}
			if (req.type === 'project') {
				const projection = projectVault(engine, req.input, req.options);
				scope.postMessage({ id: req.id, type: 'projection', projection, ms: performance.now() - started });
				return;
			}
			const result = analyzeVault(engine, req.input, req.options, req.previous);
			scope.postMessage({ id: req.id, type: 'result', result, ms: performance.now() - started });
		} catch (error) {
			scope.postMessage({ id: req.id, type: 'error', message: error instanceof Error ? error.message : String(error) });
		}
	})();
};
