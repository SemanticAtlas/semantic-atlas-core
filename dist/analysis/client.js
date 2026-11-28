export class AnalysisClient {
    worker;
    next = 1;
    pending = new Map();
    failed = null;
    constructor(worker) {
        this.worker = worker;
        worker.addEventListener('message', (event) => {
            const p = this.pending.get(event.data.id);
            if (!p)
                return;
            this.pending.delete(event.data.id);
            if (event.data.type === 'error')
                p.reject(new Error(event.data.message));
            else
                p.resolve(event.data);
        });
        worker.addEventListener('error', (event) => {
            this.fail(new Error(event.message || 'Analysis worker crashed'));
        });
    }
    async init(engineWasm) {
        await this.send({ type: 'init', engineWasm });
    }
    async analyze(input, options, previous) {
        const body = { type: 'analyze', input, options };
        if (previous)
            body.previous = previous;
        const r = await this.send(body);
        if (r.type !== 'result')
            throw new Error('Unexpected answer of the analysis worker');
        return { result: r.result, ms: r.ms };
    }
    /** A map of the notes by t-SNE, UMAP or PaCMAP (see `projectVault`). */
    async project(input, options) {
        const r = await this.send({ type: 'project', input, options });
        if (r.type !== 'projection')
            throw new Error('Unexpected answer of the analysis worker');
        return { projection: r.projection, ms: r.ms };
    }
    /** Analysis without vectors: clusters from the links (see `analyzeLinks`). */
    async analyzeLinks(input, options = {}, previous) {
        const body = { type: 'analyzeLinks', input, options };
        if (previous)
            body.previous = previous;
        const r = await this.send(body);
        if (r.type !== 'result')
            throw new Error('Unexpected answer of the analysis worker');
        return { result: r.result, ms: r.ms };
    }
    /** Compares the semantic clusters with links, folders and tags (see `compareStructure`). */
    async structure(input, options = {}) {
        const r = await this.send({ type: 'structure', input, options });
        if (r.type !== 'structure')
            throw new Error('Unexpected answer of the analysis worker');
        return { report: r.report, ms: r.ms };
    }
    terminate() {
        this.worker.terminate();
        this.fail(new Error('Analysis worker stopped'));
    }
    send(body) {
        if (this.failed)
            return Promise.reject(this.failed);
        const id = this.next++;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.worker.postMessage({ ...body, id });
        });
    }
    fail(error) {
        this.failed = error;
        for (const p of this.pending.values())
            p.reject(error);
        this.pending.clear();
    }
}
//# sourceMappingURL=client.js.map