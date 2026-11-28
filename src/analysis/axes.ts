/**
 * Interest axes declared by the user: a name and a description (embedded by the same model)
 * or a few example notes (the mean of their vectors). Each note gets a score per axis (cosine),
 * its relevance (best score) and its nearest axis. Raw cosines mean little, so scores are also
 * given as centiles of the vault, per axis.
 */
import { normalize } from '../search/vectors.js';

export interface Axis {
	id: string;
	vector: Float32Array;
}

export interface NoteAxes {
	/** Cosine with each axis, in the order of the axes. */
	scores: number[];
	/** Centile (0 to 100) of each score among the vault's notes, per axis. */
	centiles: number[];
	/** Best score. */
	relevance: number;
	/** Centile of the relevance among the vault's relevances. */
	relevanceCentile: number;
	/** Axis with the best score. */
	nearest: string;
}

export interface AxesResult {
	notes: Map<string, NoteAxes>;
	countByAxis: Map<string, number>;
}

/** Axis defined by example notes: the normalised mean of their vectors. */
export function axisFromExamples(vectors: readonly Float32Array[]): Float32Array {
	if (vectors.length === 0) throw new Error('An axis needs at least one example note');
	const dims = vectors[0]!.length;
	const mean = new Float32Array(dims);
	for (const v of vectors) for (let i = 0; i < dims; i++) mean[i]! += v[i]!;
	return normalize(mean);
}

/** Share (0 to 100) of the sorted values that are lower than or equal to `x`. */
export function centileRank(sorted: Float64Array, x: number): number {
	if (sorted.length === 0) return 0;
	let lo = 0;
	let hi = sorted.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (sorted[mid]! <= x) lo = mid + 1;
		else hi = mid;
	}
	return Math.round((100 * lo) / sorted.length);
}

const dot = (a: Float32Array, b: Float32Array): number => {
	let s = 0;
	for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
	return s;
};

export function scoreAxes(notes: ReadonlyMap<string, Float32Array>, axes: readonly Axis[]): AxesResult {
	const out: AxesResult = { notes: new Map(), countByAxis: new Map(axes.map((a) => [a.id, 0])) };
	if (axes.length === 0 || notes.size === 0) return out;
	const ids = [...notes.keys()];
	const scores = ids.map((id) => axes.map((a) => dot(notes.get(id)!, a.vector)));
	const sortedPerAxis = axes.map((_, k) => Float64Array.from(scores.map((s) => s[k]!)).sort());
	const relevances = scores.map((s) => Math.max(...s));
	const sortedRelevance = Float64Array.from(relevances).sort();
	ids.forEach((id, i) => {
		const s = scores[i]!;
		let best = 0;
		for (let k = 1; k < s.length; k++) if (s[k]! > s[best]!) best = k;
		const nearest = axes[best]!.id;
		out.countByAxis.set(nearest, (out.countByAxis.get(nearest) ?? 0) + 1);
		out.notes.set(id, {
			scores: s,
			centiles: s.map((x, k) => centileRank(sortedPerAxis[k]!, x)),
			relevance: relevances[i]!,
			relevanceCentile: centileRank(sortedRelevance, relevances[i]!),
			nearest,
		});
	});
	return out;
}
