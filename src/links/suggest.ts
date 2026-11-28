/**
 * Suggested links: pairs of notes close in meaning that are not linked, scored by their
 * similarity and, when it helps, by the neighbours they share in the link graph (Adamic-Adar)
 * and their shared tags.
 *
 * The combination is not trusted by default: `evaluateLinkScores` masks part of the existing
 * links, tunes the weights on one half of them, measures on the other half whether the score
 * finds them again (AUC against random pairs, precision among the top candidates), and keeps the
 * combination only if it beats the cosine alone by at least 0.02 of AUC without losing precision.
 * Otherwise the weights are zero and suggestions are ranked by similarity only.
 */
import type { EdgeInput } from '../model/contract.js';

export interface LinkInput {
	ids: readonly string[];
	/** n x dims L2-normalised note vectors, row by row. */
	vectors: Float32Array;
	dims: number;
	/** Nearest neighbours of each note (the engine's `knnGraph`): the candidates. */
	knn: { k: number; neighbours: Uint32Array; similarities: Float32Array };
	/** Explicit links; direction is ignored, unresolved ones are skipped. */
	links: readonly EdgeInput[];
	/** Tags of each note, in the order of `ids`. */
	tags: readonly (readonly string[])[];
}

export interface LinkWeights {
	adamicAdar: number;
	tags: number;
}

export interface PairFeatures {
	cosine: number;
	adamicAdar: number;
	tagJaccard: number;
	/** Indices of the notes linked to both. */
	common: number[];
	sharedTags: string[];
	/** The two notes are already two links apart. */
	twoHop: boolean;
}

export interface Suggestion {
	a: string;
	b: string;
	score: number;
	cosine: number;
	adamicAdar: number;
	tagJaccard: number;
	commonNeighbours: string[];
	sharedTags: string[];
	twoHop: boolean;
}

export interface SuggestOptions {
	/** Default: no combination (cosine alone) until an evaluation says otherwise. */
	weights?: LinkWeights;
	/** Pairs judged by the user ("a|b" with a < b), left out. */
	exclude?: ReadonlySet<string>;
	/** Near duplicates ("a|b" with a < b), left out. */
	duplicates?: ReadonlySet<string>;
	limit?: number;
}

export const NO_COMBINATION: Readonly<LinkWeights> = Object.freeze({ adamicAdar: 0, tags: 0 });

/** Key of an unordered pair of ids. */
export const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

const numKey = (i: number, j: number): number => (i < j ? i * 0x100000 + j : j * 0x100000 + i);

interface Context {
	n: number;
	adj: Set<number>[];
	tagSets: Set<string>[];
	vectors: Float32Array;
	dims: number;
}

function adjacency(n: number, ids: readonly string[], links: readonly EdgeInput[]): Set<number>[] {
	const index = new Map(ids.map((id, i) => [id, i]));
	const adj = Array.from({ length: n }, () => new Set<number>());
	for (const e of links) {
		if (e.kind === 'unresolved') continue;
		const a = index.get(e.from);
		const b = index.get(e.to);
		if (a === undefined || b === undefined || a === b) continue;
		adj[a]!.add(b);
		adj[b]!.add(a);
	}
	return adj;
}

const context = (input: LinkInput, adj?: Set<number>[]): Context => ({
	n: input.ids.length,
	adj: adj ?? adjacency(input.ids.length, input.ids, input.links),
	tagSets: input.tags.map((t) => new Set(t)),
	vectors: input.vectors,
	dims: input.dims,
});

function features(ctx: Context, i: number, j: number): PairFeatures {
	let cosine = 0;
	for (let d = 0; d < ctx.dims; d++) cosine += ctx.vectors[i * ctx.dims + d]! * ctx.vectors[j * ctx.dims + d]!;
	const [small, big] = ctx.adj[i]!.size <= ctx.adj[j]!.size ? [ctx.adj[i]!, ctx.adj[j]!] : [ctx.adj[j]!, ctx.adj[i]!];
	const common: number[] = [];
	let adamicAdar = 0;
	for (const z of small) {
		if (!big.has(z)) continue;
		common.push(z);
		// Degree >= 2 since z is linked to both.
		adamicAdar += 1 / Math.log(ctx.adj[z]!.size);
	}
	common.sort((a, b) => a - b);
	const ta = ctx.tagSets[i]!;
	const tb = ctx.tagSets[j]!;
	const sharedTags = [...ta].filter((t) => tb.has(t)).sort();
	const union = ta.size + tb.size - sharedTags.length;
	return { cosine, adamicAdar, tagJaccard: union > 0 ? sharedTags.length / union : 0, common, sharedTags, twoHop: common.length > 0 };
}

/** Features of the pair (i, j) of `input` (indices in `ids`). */
export function linkFeatures(input: LinkInput, i: number, j: number): PairFeatures {
	return features(context(input), i, j);
}

/** Combined score: the cosine plus bounded contributions of shared neighbours and tags. */
export const combine = (f: Pick<PairFeatures, 'cosine' | 'adamicAdar' | 'tagJaccard'>, w: LinkWeights): number =>
	f.cosine + w.adamicAdar * (f.adamicAdar / (1 + f.adamicAdar)) + w.tags * f.tagJaccard;

/** kNN pairs (each once) that are not linked in `adj` and not excluded. */
function candidates(input: LinkInput, adj: Set<number>[], skip: (i: number, j: number) => boolean): [number, number][] {
	const { k, neighbours } = input.knn;
	const n = input.ids.length;
	const seen = new Set<number>();
	const out: [number, number][] = [];
	for (let i = 0; i < n; i++) {
		for (let r = 0; r < k; r++) {
			const j = neighbours[i * k + r]!;
			if (j === i || j >= n) continue;
			const key = numKey(i, j);
			if (seen.has(key)) continue;
			seen.add(key);
			if (adj[i]!.has(j) || skip(i, j)) continue;
			out.push(i < j ? [i, j] : [j, i]);
		}
	}
	return out;
}

export function suggestLinks(input: LinkInput, options: SuggestOptions = {}): Suggestion[] {
	const w = options.weights ?? NO_COMBINATION;
	const ctx = context(input);
	const { ids } = input;
	const skip = (i: number, j: number): boolean => {
		const key = pairKey(ids[i]!, ids[j]!);
		return options.exclude?.has(key) === true || options.duplicates?.has(key) === true;
	};
	const scored = candidates(input, ctx.adj, skip).map(([i, j]) => {
		const f = features(ctx, i, j);
		return { i, j, f, score: combine(f, w) };
	});
	scored.sort((x, y) => y.score - x.score || x.i - y.i || x.j - y.j);
	return scored.slice(0, options.limit ?? 100).map(({ i, j, f, score }) => ({
		a: ids[i]!,
		b: ids[j]!,
		score,
		cosine: f.cosine,
		adamicAdar: f.adamicAdar,
		tagJaccard: f.tagJaccard,
		commonNeighbours: f.common.map((z) => ids[z]!),
		sharedTags: f.sharedTags,
		twoHop: f.twoHop,
	}));
}

/** Area under the ROC curve: share of (positive, negative) pairs in the right order, ties count half. */
export function auc(positives: readonly number[], negatives: readonly number[]): number {
	if (positives.length === 0 || negatives.length === 0) return Number.NaN;
	const all = [...positives.map((s) => ({ s, p: 1 })), ...negatives.map((s) => ({ s, p: 0 }))].sort((a, b) => a.s - b.s);
	// Mann-Whitney U from mid-ranks.
	let rankSum = 0;
	for (let i = 0; i < all.length; ) {
		let j = i;
		while (j < all.length && all[j]!.s === all[i]!.s) j++;
		const mid = (i + 1 + j) / 2;
		for (let t = i; t < j; t++) if (all[t]!.p === 1) rankSum += mid;
		i = j;
	}
	const np = positives.length;
	return (rankSum - (np * (np + 1)) / 2) / (np * negatives.length);
}

export interface EvaluationOptions {
	/** Share of the links masked (default 0.2), split in a tuning half and a test half. */
	maskShare?: number;
	seed?: number;
	/** Random unlinked pairs per masked link (default 10). */
	negativesPerPositive?: number;
	/** Below this number of masked links in the test half, no verdict (default 15). */
	minPositives?: number;
	/** Precision among the top `k` candidates (default 50). */
	precisionK?: number;
	/** Required AUC gain over the cosine alone (default 0.02). */
	minGain?: number;
	/** Restricts the pairs considered (candidates and random pairs), e.g. to one language. */
	allowPair?: (i: number, j: number) => boolean;
}

export interface ScoreMeasures {
	auc: number;
	precision: number;
}

export type LinkEvaluation =
	| { status: 'insufficient'; links: number; positives: number }
	| {
			status: 'ok';
			links: number;
			/** Masked links in the test half. */
			positives: number;
			precisionK: number;
			cosine: ScoreMeasures;
			combined: ScoreMeasures;
			/** Weights tuned on the other half. */
			tuned: LinkWeights;
			/** The combination beat the cosine alone. */
			kept: boolean;
			/** Weights to use: the tuned ones when kept, zero otherwise. */
			weights: LinkWeights;
	  };

const GRID_AA = [0, 0.05, 0.1, 0.2, 0.4];
const GRID_TAGS = [0, 0.05, 0.1, 0.2, 0.4];

/** Small deterministic generator (mulberry32). */
function generator(seed: number): () => number {
	let s = seed >>> 0;
	return () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = s;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function evaluateLinkScores(input: LinkInput, options: EvaluationOptions = {}): LinkEvaluation {
	const n = input.ids.length;
	const maskShare = options.maskShare ?? 0.2;
	const ratio = options.negativesPerPositive ?? 10;
	const minPositives = options.minPositives ?? 15;
	const precisionK = options.precisionK ?? 50;
	const minGain = options.minGain ?? 0.02;
	const random = generator(options.seed ?? 1);
	const allow = options.allowPair ?? (() => true);

	const full = adjacency(n, input.ids, input.links);
	const edges: [number, number][] = [];
	full.forEach((ns, i) => {
		for (const j of ns) if (i < j) edges.push([i, j]);
	});
	const masked = Math.floor(edges.length * maskShare);
	const half = Math.floor(masked / 2);
	if (masked - half < minPositives) return { status: 'insufficient', links: edges.length, positives: masked - half };

	// Shuffle (Fisher-Yates), mask the first `masked` links: a tuning half and a test half.
	for (let i = edges.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[edges[i], edges[j]] = [edges[j]!, edges[i]!];
	}
	const tune = edges.slice(0, half);
	const test = edges.slice(half, masked);
	const kept = edges.slice(masked);
	const adj = Array.from({ length: n }, () => new Set<number>());
	for (const [a, b] of kept) {
		adj[a]!.add(b);
		adj[b]!.add(a);
	}
	const ctx = context(input, adj);
	const isLink = (i: number, j: number): boolean => full[i]!.has(j);
	const negatives = (count: number): [number, number][] => {
		const out: [number, number][] = [];
		let guard = 0;
		while (out.length < count && guard++ < count * 100) {
			const i = Math.floor(random() * n);
			const j = Math.floor(random() * n);
			if (i !== j && !isLink(i, j) && allow(i, j)) out.push([i, j]);
		}
		return out;
	};
	const tuneNeg = negatives(tune.length * ratio);
	const testNeg = negatives(test.length * ratio);
	const feats = (pairs: [number, number][]): PairFeatures[] => pairs.map(([i, j]) => features(ctx, i, j));
	const fTune = feats(tune);
	const fTuneNeg = feats(tuneNeg);
	const fTest = feats(test);
	const fTestNeg = feats(testNeg);
	const aucOf = (pos: PairFeatures[], neg: PairFeatures[], w: LinkWeights): number =>
		auc(
			pos.map((f) => combine(f, w)),
			neg.map((f) => combine(f, w)),
		);

	// Tune on the first half.
	let tuned: LinkWeights = { ...NO_COMBINATION };
	let best = aucOf(fTune, fTuneNeg, tuned);
	for (const adamicAdar of GRID_AA) {
		for (const tags of GRID_TAGS) {
			const a = aucOf(fTune, fTuneNeg, { adamicAdar, tags });
			if (a > best + 1e-12) {
				best = a;
				tuned = { adamicAdar, tags };
			}
		}
	}

	// Precision among the top candidates: test links found, tuning links known (left out).
	const testKeys = new Set(test.map(([a, b]) => numKey(a, b)));
	const tuneKeys = new Set(tune.map(([a, b]) => numKey(a, b)));
	const pool = candidates(input, adj, (i, j) => tuneKeys.has(numKey(i, j)) || !allow(i, j)).map(([i, j]) => ({ key: numKey(i, j), f: features(ctx, i, j) }));
	const precision = (w: LinkWeights): number => {
		const top = pool
			.map((c) => ({ key: c.key, s: combine(c.f, w) }))
			.sort((x, y) => y.s - x.s || x.key - y.key)
			.slice(0, precisionK);
		return top.length > 0 ? top.filter((c) => testKeys.has(c.key)).length / top.length : 0;
	};

	const cosine = { auc: aucOf(fTest, fTestNeg, NO_COMBINATION), precision: precision(NO_COMBINATION) };
	const combined = { auc: aucOf(fTest, fTestNeg, tuned), precision: precision(tuned) };
	const win = combined.auc >= cosine.auc + minGain && combined.precision >= cosine.precision;
	return {
		status: 'ok',
		links: edges.length,
		positives: test.length,
		precisionK,
		cosine,
		combined,
		tuned,
		kept: win,
		weights: win ? tuned : { ...NO_COMBINATION },
	};
}
