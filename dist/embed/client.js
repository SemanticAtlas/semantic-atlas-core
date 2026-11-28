export class EmbeddingClient {
    worker;
    next = 1;
    pending = new Map();
    failed = null;
    constructor(worker) {
        this.worker = worker;
        worker.addEventListener('message', (event) => {
            this.receive(event.data);
        });
        worker.addEventListener('error', (event) => {
            this.fail(new Error(event.message || 'Embedding worker crashed'));
        });
    }
    init(config, transfer = []) {
        return this.send({ type: 'init', config }, {}, transfer);
    }
    /** Embeds the notes in order; `onNote` receives each result as soon as it is ready. */
    embedNotes(notes, onNote, onNoteError) {
        const handlers = { onNote };
        if (onNoteError)
            handlers.onNoteError = onNoteError;
        return this.send({ type: 'embedNotes', notes }, handlers);
    }
    embedQuery(text) {
        return this.send({ type: 'embedQuery', text });
    }
    /** Stops the worker at once; pending requests are rejected. */
    terminate() {
        this.worker.terminate();
        this.fail(new Error('Embedding worker stopped'));
    }
    send(body, handlers = {}, transfer = []) {
        if (this.failed)
            return Promise.reject(this.failed);
        const id = this.next++;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { ...handlers, resolve, reject });
            this.worker.postMessage({ ...body, id }, transfer);
        });
    }
    receive(msg) {
        const p = this.pending.get(msg.id);
        if (!p)
            return;
        switch (msg.type) {
            case 'note':
                p.onNote?.(msg.note);
                return;
            case 'noteError':
                p.onNoteError?.(msg.noteId, msg.message);
                return;
            case 'ready':
                this.pending.delete(msg.id);
                p.resolve({ dims: msg.dims, maxTokens: msg.maxTokens, threads: msg.threads });
                return;
            case 'query':
                this.pending.delete(msg.id);
                p.resolve(msg.vector);
                return;
            case 'done':
                this.pending.delete(msg.id);
                p.resolve(undefined);
                return;
            case 'error':
                this.pending.delete(msg.id);
                p.reject(new Error(msg.message));
                return;
        }
    }
    fail(error) {
        this.failed = error;
        for (const p of this.pending.values())
            p.reject(error);
        this.pending.clear();
    }
}
//# sourceMappingURL=client.js.map