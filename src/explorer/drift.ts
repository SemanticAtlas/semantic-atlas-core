/**
 * Drift: an automatic walk through the vault, each step to the most similar note not visited
 * yet. When every neighbour of the current note was visited, the neighbours of its neighbours
 * are tried (ranked by the product of the two similarities); the walk stops when nothing new is
 * reachable.
 */
export interface Neighbours {
	k: number;
	neighbours: Uint32Array;
	similarities: Float32Array;
}

export interface DriftStep {
	next: number;
	/** Similarity of the step (for a second-ring step, the product of the two similarities). */
	similarity: number;
}

export function driftStep(current: number, knn: Neighbours, visited: ReadonlySet<number>): DriftStep | null {
	const { k, neighbours, similarities } = knn;
	const row = (i: number): { j: number; s: number }[] => {
		const out: { j: number; s: number }[] = [];
		for (let r = 0; r < k; r++) {
			const j = neighbours[i * k + r];
			if (j === undefined || j === i) continue;
			out.push({ j, s: similarities[i * k + r]! });
		}
		return out;
	};
	const first = row(current);
	for (const { j, s } of first) if (!visited.has(j)) return { next: j, similarity: s };
	let best: DriftStep | null = null;
	for (const { j, s } of first) {
		for (const { j: m, s: t } of row(j)) {
			if (m === current || visited.has(m)) continue;
			const sim = s * t;
			if (!best || sim > best.similarity || (sim === best.similarity && m < best.next)) best = { next: m, similarity: sim };
		}
	}
	return best;
}
