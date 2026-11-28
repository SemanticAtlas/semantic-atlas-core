/**
 * Edges of the free physics simulation: explicit links and semantic edges (each note to its
 * nearest neighbours above a similarity), each kind with its own stiffness. A kind with zero
 * stiffness is not simulated (it may still be drawn). Semantic edges are weighted by their
 * similarity, so closer notes pull harder.
 */
export interface PhysicsEdgeOptions {
	/** Stiffness of explicit links (0: not simulated). */
	links: number;
	/** Stiffness of semantic edges, times the similarity (0: not simulated). */
	semantic: number;
	/** Semantic edges below this similarity are left out. */
	minSimilarity: number;
}

export interface PhysicsTriplets {
	rows: Uint32Array;
	cols: Uint32Array;
	weights: Float32Array;
}

export function physicsEdges(
	n: number,
	links: readonly (readonly [number, number])[],
	knn: { k: number; neighbours: Uint32Array; similarities: Float32Array },
	options: PhysicsEdgeOptions,
): PhysicsTriplets {
	const rows: number[] = [];
	const cols: number[] = [];
	const weights: number[] = [];
	const seen = new Set<number>();
	const key = (a: number, b: number): number => (a < b ? a * 0x100000 + b : b * 0x100000 + a);
	if (options.links > 0) {
		for (const [a, b] of links) {
			if (a === b || a >= n || b >= n || seen.has(key(a, b))) continue;
			seen.add(key(a, b));
			rows.push(a);
			cols.push(b);
			weights.push(options.links);
		}
	}
	if (options.semantic > 0) {
		const semantic = new Set<number>();
		for (let i = 0; i < n; i++) {
			for (let r = 0; r < knn.k; r++) {
				const j = knn.neighbours[i * knn.k + r];
				const s = knn.similarities[i * knn.k + r]!;
				if (j === undefined || j === i || j >= n || s < options.minSimilarity || semantic.has(key(i, j))) continue;
				semantic.add(key(i, j));
				rows.push(Math.min(i, j));
				cols.push(Math.max(i, j));
				weights.push(options.semantic * s);
			}
		}
	}
	// A pair both linked and close: one edge, the stiffnesses added (the engine sums duplicates).
	return { rows: Uint32Array.from(rows), cols: Uint32Array.from(cols), weights: Float32Array.from(weights) };
}

/** Similarity at a centile (0 to 100) of all the kNN similarities. */
export function similarityAtCentile(knn: { similarities: Float32Array }, centile: number): number {
	const sorted = Float64Array.from(knn.similarities).sort();
	if (sorted.length === 0) return 0;
	const pos = (Math.min(100, Math.max(0, centile)) / 100) * (sorted.length - 1);
	return sorted[Math.round(pos)]!;
}
