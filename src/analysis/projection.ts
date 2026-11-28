/**
 * Maps of the vault by meaning: t-SNE, UMAP or PaCMAP from the kNN graph, started from principal
 * components, or from the previous map (warm start) and then aligned on it (Procrustes), so that
 * a few new notes move the others little. Above `sampleAbove` notes, a seeded sample is
 * projected and the other notes are placed among their neighbours. The quality of the map is
 * measured (trustworthiness, continuity, k-NN preservation). Computed by the engine; run it in
 * the analysis worker.
 *
 * Reading a t-SNE or UMAP map: close notes are close in meaning, but the distance between far
 * groups and the size of groups mean little.
 */
import type { Engine } from '@semanticatlas/engine';

export type ProjectionMethod = 'tsne' | 'umap' | 'pacmap';
export const PROJECTION_METHODS: readonly ProjectionMethod[] = ['tsne', 'umap', 'pacmap'];

export interface ProjectionInput {
	ids: string[];
	/** n x dims L2-normalised vectors, row by row. */
	vectors: Float32Array;
	dims: number;
}

export interface ProjectionOptions {
	method: ProjectionMethod;
	seed?: number;
	/** Neighbours of the kNN graph (default: the engine's choice for n). */
	k?: number;
	/** Previous positions; used when they cover at least half of the notes. */
	previous?: ReadonlyMap<string, readonly [number, number]>;
	/** Above this number of notes, project a sample and place the rest (default 5,000). */
	sampleAbove?: number;
	/** Notes evaluated for the quality measures (default 2,000). */
	qualitySample?: number;
}

export interface ProjectionResult {
	method: ProjectionMethod;
	x: Float32Array;
	y: Float32Array;
	quality: { trustworthiness: number; continuity: number; knnPreservation: number; evaluated: number; k: number };
	/** Started from the previous map. */
	warm: boolean;
	/** Size of the projected sample, or null when every note was projected. */
	sampled: number | null;
	/** Why no projection was computed (too few notes); positions are then zero. */
	skipped?: string;
}

const QUALITY_K = 10;
const MIN_NOTES = 8;

function rows(vectors: Float32Array, dims: number, indices: readonly number[]): Float32Array {
	const out = new Float32Array(indices.length * dims);
	indices.forEach((i, r) => {
		out.set(vectors.subarray(i * dims, (i + 1) * dims), r * dims);
	});
	return out;
}

/** Projects `n` vectors (no sampling), from `init` when given. */
function project(engine: Engine, vectors: Float32Array, n: number, dims: number, method: ProjectionMethod, seed: number, k: number, init: Float32Array | null): Float32Array {
	const start = init ?? engine.pca(vectors, n, dims, 2, seed);
	const warm = init !== null;
	if (method === 'pacmap') return engine.pacmap(vectors, n, dims, { outDims: 2, seed, init: start, warmStart: warm });
	const knn = engine.knnGraph(vectors, n, dims, Math.min(k, n - 1));
	return method === 'tsne' ? engine.tsne(knn, { outDims: 2, seed, init: start, warmStart: warm }) : engine.umap(knn, { outDims: 2, seed, init: start, warmStart: warm });
}

export function projectVault(engine: Engine, input: ProjectionInput, options: ProjectionOptions): ProjectionResult {
	const { ids, vectors, dims } = input;
	const n = ids.length;
	const { method } = options;
	const seed = options.seed ?? 1;
	if (n < MIN_NOTES) {
		return {
			method,
			x: new Float32Array(n),
			y: new Float32Array(n),
			quality: { trustworthiness: Number.NaN, continuity: Number.NaN, knnPreservation: Number.NaN, evaluated: 0, k: QUALITY_K },
			warm: false,
			sampled: null,
			skipped: `${n} notes: at least ${MIN_NOTES} are needed`,
		};
	}
	const k = Math.min(options.k ?? Math.max(15, engine.defaultK(n)), n - 1);

	// Previous map: known notes keep their place, new ones start among their neighbours.
	const prev = new Float32Array(n * 2);
	const known = new Uint8Array(n);
	let knownCount = 0;
	ids.forEach((id, i) => {
		const p = options.previous?.get(id);
		if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
			prev[2 * i] = p[0];
			prev[2 * i + 1] = p[1];
			known[i] = 1;
			knownCount++;
		}
	});
	const warm = knownCount >= n / 2 && knownCount >= MIN_NOTES;
	const fullKnn = engine.knnGraph(vectors, n, dims, k);
	const init = warm ? engine.placeAmong(fullKnn, 2, prev, known, seed) : null;

	// Sample above the limit: a seeded random subset is projected, the rest placed.
	const limit = options.sampleAbove ?? 5000;
	let embedding: Float32Array;
	let sampled: number | null = null;
	if (n > limit) {
		const order = Array.from({ length: n }, (_, i) => i);
		let s = seed >>> 0 || 1;
		for (let i = n - 1; i > 0; i--) {
			s ^= s << 13;
			s ^= s >>> 17;
			s ^= s << 5;
			const j = (s >>> 0) % (i + 1);
			[order[i], order[j]] = [order[j]!, order[i]!];
		}
		const sample = order.slice(0, limit).sort((a, b) => a - b);
		const sub = project(engine, rows(vectors, dims, sample), sample.length, dims, method, seed, k, init ? rows(init, 2, sample) : null);
		const positions = new Float32Array(n * 2);
		const placed = new Uint8Array(n);
		sample.forEach((i, r) => {
			positions[2 * i] = sub[2 * r]!;
			positions[2 * i + 1] = sub[2 * r + 1]!;
			placed[i] = 1;
		});
		embedding = engine.placeAmong(fullKnn, 2, positions, placed, seed);
		sampled = limit;
	} else {
		embedding = project(engine, vectors, n, dims, method, seed, k, init);
	}

	// Align on the previous map, on the notes it had.
	if (warm) embedding = engine.procrustes(prev, embedding, n, 2, Float32Array.from(known));

	const quality = engine.projectionQuality(vectors, n, dims, embedding, 2, { k: Math.min(QUALITY_K, n - 1), sample: options.qualitySample ?? 2000, seed });
	const x = new Float32Array(n);
	const y = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		x[i] = embedding[2 * i]!;
		y[i] = embedding[2 * i + 1]!;
	}
	return { method, x, y, quality: { ...quality, k: Math.min(QUALITY_K, n - 1) }, warm, sampled };
}
