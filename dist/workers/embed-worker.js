import { createEmbeddingSession } from '../embed/session.js';
const scope = globalThis;
let session = null;
const post = (message, transfer = []) => {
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
                    if (!session)
                        throw new Error('Embedding worker not initialised');
                    for (const note of req.notes) {
                        try {
                            const result = session.embedNote(note);
                            post({ id: req.id, type: 'note', note: result }, [result.vector.buffer, ...result.chunks.map((c) => c.vector.buffer)]);
                        }
                        catch (error) {
                            post({ id: req.id, type: 'noteError', noteId: note.id, message: error instanceof Error ? error.message : String(error) });
                        }
                    }
                    post({ id: req.id, type: 'done' });
                    break;
                }
                case 'embedQuery': {
                    if (!session)
                        throw new Error('Embedding worker not initialised');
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
        }
        catch (error) {
            post({ id: req.id, type: 'error', message: error instanceof Error ? error.message : String(error) });
        }
    })();
};
//# sourceMappingURL=embed-worker.js.map