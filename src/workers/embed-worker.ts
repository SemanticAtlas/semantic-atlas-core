/**
 * Embedding worker. Build it as its own bundle (it imports the engine and the tokenizer) and
 * start it from the host: a blob URL of the bundled code, or `new Worker(new URL(...))`.
 */
import type { WorkerRequest, WorkerResponse } from '../embed/protocol.js';
import { createEmbeddingSession, type EmbeddingSession } from '../embed/session.js';

interface WorkerScope {
	onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
	postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
}

const scope = globalThis as unknown as WorkerScope;
let session: EmbeddingSession | null = null;

const post = (message: WorkerResponse, transfer: Transferable[] = []): void => {
	scope.postMessage(message, transfer);
};

scope.onmessage = (event) => {
	const req = event.data;
	void (async () => {
		try {
			switch (req.type) {
				case 'init': {
					session?.dispose();
					session = await createEmbeddingSession(req.config);
					post({ id: req.id, type: 'ready', dims: session.dims, maxTokens: session.maxTokens });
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
					post({ id: req.id, type: 'done' });
					break;
				}
			}
		} catch (error) {
			post({ id: req.id, type: 'error', message: error instanceof Error ? error.message : String(error) });
		}
	})();
};
