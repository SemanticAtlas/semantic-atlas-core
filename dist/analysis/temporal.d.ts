/** Share of neighbours modified in the last `days` days, among dated neighbours. */
export declare function recentActivity(neighbours: readonly string[], modified: ReadonlyMap<string, number>, now: number, days: number, minDated: number): {
    value: number | undefined;
    n: number;
};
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
export declare function precursor(id: string, neighbours: readonly string[], dates: ReadonlyMap<string, number>, sortedDates: Float64Array, minDated: number): PrecursorSignal | null;
export type Period = 'year' | 'quarter' | 'month';
export interface Growth {
    /** Every period from the first to the last dated note, without gaps. */
    periods: string[];
    /** Notes per period, for each cluster. */
    counts: Map<number, number[]>;
    /** Notes without a date, per cluster. */
    undated: Map<number, number>;
}
/** Number of notes per cluster and per period (by date), to see themes appear, grow and fade. */
export declare function clusterGrowth(cluster: ReadonlyMap<string, number>, dates: ReadonlyMap<string, number>, period: Period): Growth;
//# sourceMappingURL=temporal.d.ts.map