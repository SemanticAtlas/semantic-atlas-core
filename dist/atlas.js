/**
 * Entry point of the core: loads the Rust engine (WebAssembly) and exposes the
 * operations of the atlas on the neutral input contract.
 */
import { loadEngine } from '@semanticatlas/engine';
import { buildLinkGraph } from './model/graph.js';
/**
 * Loads the engine from the bytes of `engine.wasm` (or a compiled module) given by the
 * host application. Nothing is fetched.
 */
export async function createAtlas(engineWasm) {
    const engine = await loadEngine(engineWasm);
    const csr = engine.csrFromTriplets.bind(engine);
    return {
        engineAbiVersion: engine.abiVersion,
        buildLinkGraph: (nodeIds, edges) => buildLinkGraph(csr, nodeIds, edges),
        transpose: (m) => engine.transpose(m),
        symmetrize: (m) => engine.symmetrize(m),
        randomSequence: (seed, length) => engine.rngSequence(seed, length),
        csrFromTriplets: csr,
        createSimulation: (m, params, seed, options) => engine.createSimulation(m, params, seed, options),
    };
}
//# sourceMappingURL=atlas.js.map