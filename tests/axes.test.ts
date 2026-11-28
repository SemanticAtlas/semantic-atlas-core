import { describe, expect, it } from 'vitest';
import { axisFromExamples, centileRank, scoreAxes } from '../src/analysis/axes';
import { normalize } from '../src/search/vectors';

const v = (...xs: number[]) => normalize(Float32Array.from(xs));

describe('axisFromExamples', () => {
	it('is the normalised mean of the example notes', () => {
		const a = axisFromExamples([v(1, 0), v(0, 1)]);
		expect(a[0]).toBeCloseTo(Math.SQRT1_2);
		expect(a[1]).toBeCloseTo(Math.SQRT1_2);
	});
	it('refuses an axis without examples', () => {
		expect(() => axisFromExamples([])).toThrow();
	});
});

describe('centileRank', () => {
	it('gives the share of values below or equal, from 0 to 100', () => {
		const sorted = Float64Array.from([0.1, 0.2, 0.3, 0.4]);
		expect(centileRank(sorted, 0.25)).toBe(50);
		expect(centileRank(sorted, 0.05)).toBe(0);
		expect(centileRank(sorted, 0.9)).toBe(100);
	});
});

describe('scoreAxes', () => {
	const notes = new Map([
		['astro', v(1, 0.1, 0)],
		['cuisine', v(0, 1, 0.1)],
		['mixte', v(0.7, 0.7, 0)],
		['ailleurs', v(0, 0, 1)],
	]);
	const axes = [
		{ id: 'sky', vector: v(1, 0, 0) },
		{ id: 'food', vector: v(0, 1, 0) },
	];
	const result = scoreAxes(notes, axes);

	it('gives each note a score per axis, its relevance (best score) and its nearest axis', () => {
		const astro = result.notes.get('astro')!;
		expect(astro.nearest).toBe('sky');
		expect(astro.relevance).toBeCloseTo(astro.scores[0]!);
		expect(result.notes.get('cuisine')!.nearest).toBe('food');
	});

	it('expresses scores as centiles of the vault, per axis', () => {
		const sky = result.notes.get('astro')!.centiles[0]!;
		const low = result.notes.get('ailleurs')!.centiles[0]!;
		expect(sky).toBe(100);
		expect(low).toBeLessThan(sky);
	});

	it('counts the notes per nearest axis', () => {
		expect(result.countByAxis.get('sky')! + result.countByAxis.get('food')!).toBe(4);
	});

	it('returns nothing to show without axes', () => {
		const empty = scoreAxes(notes, []);
		expect(empty.notes.size).toBe(0);
	});
});
