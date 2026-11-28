/**
 * Entry point of the core: loads the Rust engine (WebAssembly) and exposes the
 * operations of the atlas on the neutral input contract.
 */
import { loadEngine } from '@semanticatlas/engine';
import type { EdgeInput } from './model/contract.js';
import { buildLinkGraph, type CsrMatrix, type LinkGraph } from './model/graph.js';

export interface Atlas {
	readonly engineAbiVersion: number;
	/** Explicit-link layers of the notes, see `LinkGraph`. */
	buildLinkGraph(nodeIds: readonly string[], edges: readonly EdgeInput[]): LinkGraph;
	transpose(m: CsrMatrix): CsrMatrix;
	/** Undirected version: w(i, j) = w_ij + w_ji, self-loops removed. */
	symmetrize(m: CsrMatrix): CsrMatrix;
	/** First `length` outputs of the engine's seeded generator (xoshiro128**). */
	randomSequence(seed: number, length: number): Uint32Array;
}

/**
 * Loads the engine from the bytes of `engine.wasm` (or a compiled module) given by the
 * host application. Nothing is fetched.
 */
export async function createAtlas(engineWasm: BufferSource | WebAssembly.Module): Promise<Atlas> {
	const engine = await loadEngine(engineWasm);
	const csr = engine.csrFromTriplets.bind(engine);
	return {
		engineAbiVersion: engine.abiVersion,
		buildLinkGraph: (nodeIds, edges) => buildLinkGraph(csr, nodeIds, edges),
		transpose: (m) => engine.transpose(m),
		symmetrize: (m) => engine.symmetrize(m),
		randomSequence: (seed, length) => engine.rngSequence(seed, length),
	};
}
