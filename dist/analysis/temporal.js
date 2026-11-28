/**
 * Time signals on the semantic neighbourhood of notes. Below a minimum number of dated
 * neighbours, a signal is undefined (never 0): too few data to say anything.
 */
const DAY = 86_400_000;
/** Share of neighbours modified in the last `days` days, among dated neighbours. */
export function recentActivity(neighbours, modified, now, days, minDated) {
    const dated = neighbours.filter((id) => modified.has(id));
    if (dated.length < minDated)
        return { value: undefined, n: dated.length };
    const recent = dated.filter((id) => now - modified.get(id) <= days * DAY).length;
    return { value: recent / dated.length, n: dated.length };
}
/**
 * Whether a note came before the notes that resemble it. `sortedDates` holds the dates of all
 * dated notes of the vault, the note itself included.
 */
export function precursor(id, neighbours, dates, sortedDates, minDated) {
    const own = dates.get(id);
    if (own === undefined)
        return null;
    const dated = neighbours.filter((n) => n !== id && dates.has(n));
    if (dated.length < minDated)
        return null;
    const observed = dated.filter((n) => dates.get(n) > own).length / dated.length;
    // Later notes in the vault, the note itself excluded.
    const others = sortedDates.length - 1;
    let notLater = 0;
    while (notLater < sortedDates.length && sortedDates[notLater] <= own)
        notLater++;
    const expected = others > 0 ? (sortedDates.length - notLater) / others : 0;
    return { observed, expected, excess: observed - expected, n: dated.length };
}
const periodOf = (t, p) => {
    const d = new Date(t);
    const y = d.getUTCFullYear();
    if (p === 'year')
        return String(y);
    if (p === 'quarter')
        return `${y}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
    return `${y}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const nextPeriod = (key, p) => {
    if (p === 'year')
        return String(Number(key) + 1);
    const [y, rest] = key.split('-');
    if (p === 'quarter') {
        const q = Number(rest.slice(1));
        return q === 4 ? `${Number(y) + 1}-Q1` : `${y}-Q${q + 1}`;
    }
    const m = Number(rest);
    return m === 12 ? `${Number(y) + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
/** Number of notes per cluster and per period (by date), to see themes appear, grow and fade. */
export function clusterGrowth(cluster, dates, period) {
    const keys = [...dates.values()].map((t) => periodOf(t, period)).sort();
    const periods = [];
    if (keys.length > 0) {
        for (let k = keys[0]; k <= keys[keys.length - 1]; k = nextPeriod(k, period))
            periods.push(k);
    }
    const index = new Map(periods.map((p, i) => [p, i]));
    const counts = new Map();
    const undated = new Map();
    for (const [id, c] of cluster) {
        const t = dates.get(id);
        if (t === undefined) {
            undated.set(c, (undated.get(c) ?? 0) + 1);
            continue;
        }
        const row = counts.get(c) ?? new Array(periods.length).fill(0);
        row[index.get(periodOf(t, period))] += 1;
        counts.set(c, row);
    }
    return { periods, counts, undated };
}
//# sourceMappingURL=temporal.js.map