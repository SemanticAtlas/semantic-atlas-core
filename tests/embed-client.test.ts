import { describe, expect, it } from 'vitest';
import { EmbeddingClient, type WorkerLike } from '../src/embed/client';
import type { WorkerRequest, WorkerResponse } from '../src/embed/protocol';

/** In-process stand-in for the worker, answering like embed-worker.ts. */
const fakeWorker = (): WorkerLike & { terminated: boolean; crash: (m: string) => void } => {
	const listeners: { message: ((e: MessageEvent<WorkerResponse>) => void)[]; error: ((e: ErrorEvent) => void)[] } = { message: [], error: [] };
	const reply = (msg: WorkerResponse) => {
		queueMicrotask(() => {
			for (const l of listeners.message) l({ data: msg } as MessageEvent<WorkerResponse>);
		});
	};
	return {
		terminated: false,
		postMessage(req: WorkerRequest) {
			switch (req.type) {
				case 'init':
					reply({ id: req.id, type: 'ready', dims: 2, maxTokens: 512, threads: 0 });
					break;
				case 'embedNotes':
					for (const n of req.notes) {
						if (n.id === 'bad.md') reply({ id: req.id, type: 'noteError', noteId: n.id, message: 'boom' });
						else reply({ id: req.id, type: 'note', note: { id: n.id, vector: Float32Array.of(1, 0), chunks: [], truncatedChunks: 0 } });
					}
					reply({ id: req.id, type: 'done' });
					break;
				case 'embedQuery':
					if (req.text === '') reply({ id: req.id, type: 'error', message: 'empty query' });
					else reply({ id: req.id, type: 'query', vector: Float32Array.of(0, 1) });
					break;
				case 'dispose':
					reply({ id: req.id, type: 'done' });
			}
		},
		addEventListener(type: 'message' | 'error', l: never) {
			(listeners[type] as unknown[]).push(l);
		},
		terminate() {
			this.terminated = true;
		},
		crash(message: string) {
			for (const l of listeners.error) l({ message } as ErrorEvent);
		},
	};
};

const notes = (...ids: string[]) =>
	ids.map((id) => ({ id, title: id, aliases: [], folder: '', tags: [], dates: {}, properties: {}, text: 'x', sections: [], linkSpans: [] }));

describe('EmbeddingClient', () => {
	it('initialises, streams the notes back one by one, and answers queries', async () => {
		const client = new EmbeddingClient(fakeWorker());
		const config = { embedWasm: new ArrayBuffer(0), weights: new Uint8Array(0), tokenizerJson: '{}', prefix: { query: '', passage: '' }, chunk: { maxTokens: 256, overlapTokens: 0, minTokens: 0 }, titleWeight: 0.2 };
		expect(await client.init(config)).toEqual({ dims: 2, maxTokens: 512, threads: 0 });
		const got: string[] = [];
		const failed: string[] = [];
		await client.embedNotes(notes('a.md', 'bad.md', 'b.md'), (n) => got.push(n.id), (id) => failed.push(id));
		expect(got).toEqual(['a.md', 'b.md']);
		expect(failed).toEqual(['bad.md']);
		expect(Array.from(await client.embedQuery('stars'))).toEqual([0, 1]);
		await expect(client.embedQuery('')).rejects.toThrow('empty query');
	});

	it('rejects pending and later requests when the worker crashes', async () => {
		const worker = fakeWorker();
		const client = new EmbeddingClient(worker);
		const pending = client.embedQuery('never answered').catch((e: unknown) => e);
		worker.crash('out of memory');
		expect(String(await pending)).toContain('out of memory');
		await expect(client.embedQuery('again')).rejects.toThrow('out of memory');
	});

	it('terminates the worker', async () => {
		const worker = fakeWorker();
		const client = new EmbeddingClient(worker);
		client.terminate();
		expect(worker.terminated).toBe(true);
		await expect(client.embedQuery('x')).rejects.toThrow(/stopped/);
	});
});
