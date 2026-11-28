/**
 * Time signals on the semantic neighbourhood of notes. Below a minimum number of dated
 * neighbours, a signal is undefined (never 0): too few data to say anything.
 */
const DAY = 86_400_000;

/** Share of neighbours modified in the last `days` days, among dated neighbours. */
export function recentActivity(neighbours: readonly string[], modified: ReadonlyMap<string, number>, now: number, days: number, minDated: number): { value: number | undefined; n: number } {
	const dated = neighbours.filter((id) => modified.has(id));
	if (dated.length < minDated) return { value: undefined, n: dated.length };
	const recent = dated.filter((id) => now - modified.get(id)! <= days * DAY).length;
	return { value: recent / dated.length, n: dated.length };
}

export interface PrecursorSignal {
	/** Share of dated neighbours dated after the note. */
	observed: number;
	/** Share of the vault's dated notes dated after the note (what chance would give). */
	expected: number;
	/** observed − expected: positive when the note came before its neighbourhood. */
	excess: number;
	/** Number of dated neighbours. */
	n: number;
}

/**
 * Whether a note came before the notes that resemble it. `sortedDates` holds the dates of all
 * dated notes of the vault, the note itself included.
 */
export function precursor(id: string, neighbours: readonly string[], dates: ReadonlyMap<string, number>, sortedDates: Float64Array, minDated: number): PrecursorSignal | null {
	const own = dates.get(id);
	if (own === undefined) return null;
	const dated = neighbours.filter((n) => n !== id && dates.has(n));
	if (dated.length < minDated) return null;
	const observed = dated.filter((n) => dates.get(n)! > own).length / dated.length;
	// Later notes in the vault, the note itself excluded.
	const others = sortedDates.length - 1;
	let notLater = 0;
	while (notLater < sortedDates.length && sortedDates[notLater]! <= own) notLater++;
	const expected = others > 0 ? (sortedDates.length - notLater) / others : 0;
	return { observed, expected, excess: observed - expected, n: dated.length };
}

export type Period = 'year' | 'quarter' | 'month';

const periodOf = (t: number, p: Period): string => {
	const d = new Date(t);
	const y = d.getUTCFullYear();
	if (p === 'year') return String(y);
	if (p === 'quarter') return `${y}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
	return `${y}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

const nextPeriod = (key: string, p: Period): string => {
	if (p === 'year') return String(Number(key) + 1);
	const [y, rest] = key.split('-') as [string, string];
	if (p === 'quarter') {
		const q = Number(rest.slice(1));
		return q === 4 ? `${Number(y) + 1}-Q1` : `${y}-Q${q + 1}`;
	}
	const m = Number(rest);
	return m === 12 ? `${Number(y) + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

export interface Growth {
	/** Every period from the first to the last dated note, without gaps. */
	periods: string[];
	/** Notes per period, for each cluster. */
	counts: Map<number, number[]>;
	/** Notes without a date, per cluster. */
	undated: Map<number, number>;
}

/** Number of notes per cluster and per period (by date), to see themes appear, grow and fade. */
export function clusterGrowth(cluster: ReadonlyMap<string, number>, dates: ReadonlyMap<string, number>, period: Period): Growth {
	const keys = [...dates.values()].map((t) => periodOf(t, period)).sort();
	const periods: string[] = [];
	if (keys.length > 0) {
		for (let k = keys[0]!; k <= keys[keys.length - 1]!; k = nextPeriod(k, period)) periods.push(k);
	}
	const index = new Map(periods.map((p, i) => [p, i]));
	const counts = new Map<number, number[]>();
	const undated = new Map<number, number>();
	for (const [id, c] of cluster) {
		const t = dates.get(id);
		if (t === undefined) {
			undated.set(c, (undated.get(c) ?? 0) + 1);
			continue;
		}
		const row = counts.get(c) ?? new Array<number>(periods.length).fill(0);
		row[index.get(periodOf(t, period))!]! += 1;
		counts.set(c, row);
	}
	return { periods, counts, undated };
}
