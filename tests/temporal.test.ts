import { describe, expect, it } from 'vitest';
import { clusterGrowth, precursor, recentActivity } from '../src/analysis/temporal';

const DAY = 86_400_000;
const now = 100 * DAY;

describe('recentActivity', () => {
	it('is the share of neighbours modified in the last N days', () => {
		const modified = new Map([
			['a', now - 2 * DAY],
			['b', now - 40 * DAY],
			['c', now - 1 * DAY],
			['d', now - 5 * DAY],
		]);
		expect(recentActivity(['a', 'b', 'c', 'd'], modified, now, 7, 3)).toEqual({ value: 0.75, n: 4 });
	});

	it('is undefined, not 0, below the minimum number of dated neighbours', () => {
		expect(recentActivity(['a', 'zz'], new Map([['a', now]]), now, 7, 3)).toEqual({ value: undefined, n: 1 });
	});
});

describe('precursor', () => {
	// Vault dates: the note is early, most of its neighbours came after it.
	const dates = new Map<string, number>([
		['note', 10 * DAY],
		['n1', 20 * DAY],
		['n2', 30 * DAY],
		['n3', 40 * DAY],
		['n4', 5 * DAY],
		['x1', 50 * DAY],
		['x2', 1 * DAY],
		['x3', 2 * DAY],
		['x4', 3 * DAY],
	]);
	const sorted = Float64Array.from([...dates.values()]).sort();

	it('compares the share of later neighbours with the share expected from the vault', () => {
		const p = precursor('note', ['n1', 'n2', 'n3', 'n4'], dates, sorted, 4)!;
		expect(p.observed).toBe(0.75);
		// 4 of the 8 other dated notes are later than the note.
		expect(p.expected).toBeCloseTo(4 / 8, 5);
		expect(p.n).toBe(4);
		expect(p.excess).toBeCloseTo(0.75 - 4 / 8, 5);
	});

	it('is not computed for an undated note or too few dated neighbours', () => {
		expect(precursor('nodate', ['n1', 'n2', 'n3', 'n4'], dates, sorted, 4)).toBeNull();
		expect(precursor('note', ['n1', 'zz'], dates, sorted, 4)).toBeNull();
	});
});

describe('clusterGrowth', () => {
	it('counts notes per cluster and per period, and the undated ones apart', () => {
		const g = clusterGrowth(
			new Map([
				['a', 1],
				['b', 1],
				['c', 2],
				['d', 2],
			]),
			new Map([
				['a', Date.UTC(2024, 0, 15)],
				['b', Date.UTC(2024, 5, 1)],
				['c', Date.UTC(2024, 0, 2)],
			]),
			'year',
		);
		expect(g.periods).toEqual(['2024']);
		expect(g.counts.get(1)).toEqual([2]);
		expect(g.counts.get(2)).toEqual([1]);
		expect(g.undated.get(2)).toBe(1);
	});

	it('can count by month', () => {
		const g = clusterGrowth(new Map([['a', 1], ['b', 1]]), new Map([['a', Date.UTC(2024, 0, 15)], ['b', Date.UTC(2024, 2, 1)]]), 'month');
		expect(g.periods).toEqual(['2024-01', '2024-02', '2024-03']);
		expect(g.counts.get(1)).toEqual([1, 0, 1]);
	});
});
