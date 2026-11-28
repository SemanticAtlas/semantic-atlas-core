/**
 * Physics worker: runs the engine's force simulation off the main thread and sends the
 * positions (transferred buffers) about every 16 ms while it moves. It stops as soon as the
 * simulation is stable or frozen, so it costs nothing at rest; any change restarts it.
 * Build it as its own bundle.
 */
import { loadEngine } from '@semanticatlas/engine';
const scope = globalThis;
let engine = null;
let sim = null;
let frames = true;
let running = false;
const FRAME_MS = 16;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
function post() {
    if (!sim)
        return;
    const { x, y, z } = sim.positions();
    if (z)
        scope.postMessage({ type: 'frame', x, y, z, alpha: sim.alpha(), stable: sim.isStable() }, [x.buffer, y.buffer, z.buffer]);
    else
        scope.postMessage({ type: 'frame', x, y, alpha: sim.alpha(), stable: sim.isStable() }, [x.buffer, y.buffer]);
}
function loop() {
    if (!sim) {
        running = false;
        return;
    }
    if (!frames) {
        // Reduced motion: compute the stable state, then send it once.
        while (!sim.isStable())
            sim.step(50);
        running = false;
        post();
        return;
    }
    const start = now();
    do
        sim.step(1);
    while (!sim.isStable() && now() - start < FRAME_MS * 0.6);
    post();
    if (sim.isStable()) {
        running = false;
        return;
    }
    scope.setTimeout(loop, Math.max(0, FRAME_MS - (now() - start)));
}
function wake() {
    if (running || !sim)
        return;
    running = true;
    scope.setTimeout(loop, 0);
}
function start(setup) {
    if (!engine)
        throw new Error('Physics worker not initialised');
    sim?.dispose();
    const m = engine.symmetrize(engine.csrFromTriplets(setup.n, setup.edges.rows, setup.edges.cols, setup.edges.weights));
    const dims = setup.dims ?? 2;
    sim = engine.createSimulation(m, { ...engine.defaultForceParams(dims), ...setup.params }, setup.seed ?? 1, { weighted: true, dims });
    if (setup.positions)
        sim.setPositions(setup.positions.x, setup.positions.y, setup.positions.z);
    if (setup.groups)
        sim.setGroups(setup.groups);
    if (setup.anchors)
        sim.setAnchors(setup.anchors.x, setup.anchors.y, setup.anchors.z);
    if (setup.forces)
        sim.setForces(setup.forces);
    frames = setup.frames;
    post();
    wake();
}
scope.onmessage = (event) => {
    const req = event.data;
    void (async () => {
        try {
            switch (req.type) {
                case 'init':
                    engine = await loadEngine(req.engineWasm);
                    scope.postMessage({ type: 'ready' });
                    return;
                case 'start':
                    start(req.setup);
                    return;
                case 'stop':
                    sim?.dispose();
                    sim = null;
                    return;
            }
            if (!sim)
                return;
            switch (req.type) {
                case 'params':
                    sim.setParams(req.params);
                    sim.reheat(Math.max(sim.alpha(), 0.3));
                    break;
                case 'forces':
                    sim.setForces(req.forces);
                    sim.reheat(Math.max(sim.alpha(), 0.3));
                    break;
                case 'anchors':
                    sim.setAnchors(req.x, req.y, req.z);
                    sim.reheat(Math.max(sim.alpha(), 0.3));
                    break;
                case 'pin':
                    sim.pin(req.i, req.x, req.y, req.z);
                    // Dragging warms the simulation around the node.
                    sim.reheat(Math.max(sim.alpha(), 0.1));
                    break;
                case 'unpin':
                    sim.unpin(req.i);
                    break;
                case 'reheat':
                    sim.reheat(req.alpha);
                    break;
                case 'freeze':
                    sim.reheat(0);
                    post();
                    return;
            }
            wake();
        }
        catch (error) {
            scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
        }
    })();
};
//# sourceMappingURL=physics-worker.js.map