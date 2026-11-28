import { describe, expect, it } from 'vitest';
import { AnalysisClient, type AnalysisWorkerLike } from '../src/analysis/client';
import type { AnalysisRequest, AnalysisResponse } from '../src/analysis/protocol';

const worker = (): AnalysisWorkerLike & { crash: (m: string) => void } => {
	const listeners: { message: ((e: MessageEvent<AnalysisResponse>) => void)[]; error: ((e: ErrorEvent) => void)[] } = { message: [], error: [] };
	const reply = (msg: AnalysisResponse) => {
		queueMicrotask(() => {
			for (const l of listeners.message) l({ data: msg } as MessageEvent<AnalysisResponse>);
		});
	};
	return {
		postMessage(req: AnalysisRequest) {
			if (req.type === 'init') reply({ id: req.id, type: 'ready' });
			else if (req.input.ids.length === 0) reply({ id: req.id, type: 'error', message: 'empty' });
			else if (req.type === 'structure') reply({ id: req.id, type: 'structure', ms: 3, report: { agreement: [] } as never });
			else if (req.type === 'project') reply({ id: req.id, type: 'projection', ms: 7, projection: { method: req.options.method } as never });
			else reply({ id: req.id, type: 'result', ms: 5, result: { k: 5 } as never });
		},
		addEventListener(type: 'message' | 'error', l: never) {
			(listeners[type] as unknown[]).push(l);
		},
		terminate() {},
		crash(message: string) {
			for (const l of listeners.error) l({ message } as ErrorEvent);
		},
	};
};

const input = (n: number) => ({ ids: Array.from({ length: n }, (_, i) => `${i}`), vectors: new Float32Array(0), dims: 0, docs: [], links: [] });

describe('AnalysisClient', () => {
	it('initialises and returns results and errors', async () => {
		const client = new AnalysisClient(worker());
		await client.init(new ArrayBuffer(0));
		expect((await client.analyze(input(3), {})).ms).toBe(5);
		await expect(client.analyze(input(0), {})).rejects.toThrow('empty');
	});

	it('asks for a structure comparison', async () => {
		const client = new AnalysisClient(worker());
		await client.init(new ArrayBuffer(0));
		const r = await client.structure({ ids: ['a'], semantic: [0], links: [], folders: [''], tags: [null], knn: { k: 0, neighbours: new Uint32Array(0) } });
		expect(r.ms).toBe(3);
	});

	it('asks for a projection', async () => {
		const client = new AnalysisClient(worker());
		await client.init(new ArrayBuffer(0));
		const r = await client.project({ ids: ['a'], vectors: new Float32Array(0), dims: 0 }, { method: 'umap' });
		expect(r.ms).toBe(7);
		expect(r.projection.method).toBe('umap');
	});

	it('rejects everything after a crash', async () => {
		const w = worker();
		const client = new AnalysisClient(w);
		w.crash('trap');
		await expect(client.analyze(input(3), {})).rejects.toThrow('trap');
	});
});
