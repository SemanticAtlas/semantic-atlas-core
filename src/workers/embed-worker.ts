/**
 * Embedding worker. Build it as its own bundle (it imports the engine and the tokenizer) and
 * start it from the host: a blob URL of the bundled code, or `new Worker(new URL(...))`.
 */
import { runEmbedThread, type EmbedThreadStart } from '@semanticatlas/engine/embed';
import type { WorkerRequest, WorkerResponse } from '../embed/protocol.js';
import { createEmbeddingSession, type EmbeddingSession } from '../embed/session.js';

interface WorkerScope {
	onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
	postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
	location?: { href: string };
	Worker?: new (url: string, options?: { type?: 'classic' | 'module' }) => Worker;
}

const scope = globalThis as unknown as WorkerScope;
let session: EmbeddingSession | null = null;
/** Workers of the kernel threads (embed-mt.wasm), each a copy of this worker. */
let threadWorkers: Worker[] = [];

const stopThreads = (): void => {
	for (const w of threadWorkers) w.terminate();
	threadWorkers = [];
};

const post = (message: WorkerResponse, transfer: Transferable[] = []): void => {
	scope.postMessage(message, transfer);
};

scope.onmessage = (event) => {
	const req = event.data;
	if (req.type === 'thread') {
		// This worker is a kernel thread: it runs until it is terminated.
		runEmbedThread(req.start);
		return;
	}
	void (async () => {
		try {
			switch (req.type) {
				case 'init': {
					session?.dispose();
					stopThreads();
					const workerType = req.config.threads?.workerType ?? 'classic';
					const spawn = (start: EmbedThreadStart): void => {
						if (!scope.Worker || !scope.location) throw new Error('Workers cannot start workers here');
						const w = new scope.Worker(scope.location.href, { type: workerType });
						threadWorkers.push(w);
						w.postMessage({ type: 'thread', start } satisfies WorkerRequest);
					};
					session = await createEmbeddingSession(req.config, { spawn });
					post({ id: req.id, type: 'ready', dims: session.dims, maxTokens: session.maxTokens, threads: session.threads });
					break;
				}
				case 'embedNotes': {
					if (!session) throw new Error('Embedding worker not initialised');
					for (const note of req.notes) {
						try {
							const result = session.embedNote(note);
							post({ id: req.id, type: 'note', note: result }, [result.vector.buffer, ...result.chunks.map((c) => c.vector.buffer)]);
						} catch (error) {
							post({ id: req.id, type: 'noteError', noteId: note.id, message: error instanceof Error ? error.message : String(error) });
						}
					}
					post({ id: req.id, type: 'done' });
					break;
				}
				case 'embedQuery': {
					if (!session) throw new Error('Embedding worker not initialised');
					const vector = session.embedQuery(req.text);
					post({ id: req.id, type: 'query', vector }, [vector.buffer]);
					break;
				}
				case 'dispose': {
					session?.dispose();
					session = null;
					stopThreads();
					post({ id: req.id, type: 'done' });
					break;
				}
			}
		} catch (error) {
			post({ id: req.id, type: 'error', message: error instanceof Error ? error.message : String(error) });
		}
	})();
};
