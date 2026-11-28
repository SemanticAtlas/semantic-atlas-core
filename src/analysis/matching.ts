/**
 * Stability of clusters across runs: identifiers carried over by maximal overlap, and names
 * carried over when a cluster keeps most of its members (Jaccard >= 0.6). A name given by
 * the user always wins.
 */

export function jaccard<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): number {
	if (a.size === 0 && b.size === 0) return 0;
	let inter = 0;
	for (const x of a) if (b.has(x)) inter++;
	return inter / (a.size + b.size - inter);
}

/**
 * Identifier of each new cluster: the previous cluster with which it shares the most members
 * (greedy, largest overlaps first, each previous identifier used once), or a new identifier.
 */
export function matchClusters(previous: ReadonlyMap<number, ReadonlySet<string>>, next: readonly (readonly string[])[]): number[] {
	const pairs: { prev: number; next: number; overlap: number }[] = [];
	next.forEach((members, j) => {
		for (const [id, set] of previous) {
			let overlap = 0;
			for (const m of members) if (set.has(m)) overlap++;
			if (overlap > 0) pairs.push({ prev: id, next: j, overlap });
		}
	});
	pairs.sort((a, b) => b.overlap - a.overlap || a.prev - b.prev || a.next - b.next);
	const ids = new Array<number>(next.length).fill(-1);
	const used = new Set<number>();
	for (const p of pairs) {
		if (ids[p.next] !== -1 || used.has(p.prev)) continue;
		ids[p.next] = p.prev;
		used.add(p.prev);
	}
	let fresh = Math.max(0, ...previous.keys()) + 1;
	return ids.map((id) => (id === -1 ? fresh++ : id));
}

export interface NamedCluster {
	members: ReadonlySet<string>;
	name: string;
	manual: boolean;
}

export const NAME_JACCARD = 0.6;

/** Name kept by each new cluster (or null): manual names first, then the best overlap. */
export function carryNames(named: readonly NamedCluster[], next: readonly (readonly string[])[], threshold = NAME_JACCARD): ({ name: string; manual: boolean } | null)[] {
	const sets = next.map((m) => new Set(m));
	const pairs: { cluster: number; named: number; j: number; manual: boolean }[] = [];
	sets.forEach((set, c) => {
		named.forEach((n, k) => {
			const j = jaccard(set, n.members);
			if (j >= threshold) pairs.push({ cluster: c, named: k, j, manual: n.manual });
		});
	});
	pairs.sort((a, b) => Number(b.manual) - Number(a.manual) || b.j - a.j || a.cluster - b.cluster || a.named - b.named);
	const out: ({ name: string; manual: boolean } | null)[] = next.map(() => null);
	const used = new Set<number>();
	for (const p of pairs) {
		if (out[p.cluster] || used.has(p.named)) continue;
		const n = named[p.named]!;
		out[p.cluster] = { name: n.name, manual: n.manual };
		used.add(p.named);
	}
	return out;
}
