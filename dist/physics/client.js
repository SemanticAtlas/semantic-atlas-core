export class PhysicsClient {
    worker;
    ready = null;
    resolveReady = null;
    rejectReady = null;
    listener = null;
    errorListener = null;
    constructor(worker) {
        this.worker = worker;
        worker.addEventListener('message', (event) => {
            const m = event.data;
            if (m.type === 'ready')
                this.resolveReady?.();
            else if (m.type === 'frame')
                this.listener?.(m.z ? { x: m.x, y: m.y, z: m.z, alpha: m.alpha, stable: m.stable } : { x: m.x, y: m.y, alpha: m.alpha, stable: m.stable });
            else {
                this.rejectReady?.(new Error(m.message));
                this.errorListener?.(m.message);
            }
        });
        worker.addEventListener('error', (event) => {
            const message = event.message || 'Physics worker crashed';
            this.rejectReady?.(new Error(message));
            this.errorListener?.(message);
        });
    }
    init(engineWasm) {
        this.ready ??= new Promise((resolve, reject) => {
            this.resolveReady = resolve;
            this.rejectReady = reject;
            this.worker.postMessage({ type: 'init', engineWasm });
        });
        return this.ready;
    }
    onFrame(listener) {
        this.listener = listener;
    }
    onError(listener) {
        this.errorListener = listener;
    }
    /** Starts (or restarts) a simulation; the arrays are copied. */
    start(setup) {
        this.worker.postMessage({ type: 'start', setup });
    }
    setParams(params) {
        this.worker.postMessage({ type: 'params', params });
    }
    setForces(forces) {
        this.worker.postMessage({ type: 'forces', forces });
    }
    setAnchors(x, y, z) {
        this.worker.postMessage(z ? { type: 'anchors', x, y, z } : { type: 'anchors', x, y });
    }
    pin(i, x, y, z) {
        this.worker.postMessage(z === undefined ? { type: 'pin', i, x, y } : { type: 'pin', i, x, y, z });
    }
    unpin(i) {
        this.worker.postMessage({ type: 'unpin', i });
    }
    reheat(alpha = 1) {
        this.worker.postMessage({ type: 'reheat', alpha });
    }
    freeze() {
        this.worker.postMessage({ type: 'freeze' });
    }
    stop() {
        this.worker.postMessage({ type: 'stop' });
    }
    terminate() {
        this.worker.terminate();
        this.listener = null;
    }
}
//# sourceMappingURL=client.js.map