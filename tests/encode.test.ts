import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { categoricalColours, numericColours, sizes, SEQUENTIAL, MISSING_COLOUR, OTHER_COLOUR } from '../src/explorer/encode';
import { PALETTE } from '../src/map/view';

describe('categoricalColours', () => {
	it('gives the most frequent categories their own colour, the rest "other", missing values grey', () => {
		const values = ['a', 'b', 'a', null, 'c', 'a', 'b'];
		const e = categoricalColours(values, { max: 2, otherLabel: 'Other', missingLabel: 'None' });
		expect(e.legend.map((l) => [l.label, l.count])).toEqual([
			['a', 3],
			['b', 2],
			['Other', 1],
			['None', 1],
		]);
		expect(e.colours[0]).toBe(e.colours[2]);
		expect(e.colours[4]).toBe(OTHER_COLOUR);
		expect(e.colours[3]).toBe(MISSING_COLOUR);
		expect(e.legend[0]!.members).toEqual([0, 2, 5]);
	});

	it('can fix the colour of each category (clusters keep their colour)', () => {
		const e = categoricalColours(['x', 'y'], { colourOf: (v) => (v === 'x' ? '#000000' : '#ffffff') });
		expect(e.colours).toEqual(['#000000', '#ffffff']);
	});

	it('uses the palette in order of frequency', () => {
		const e = categoricalColours(['b', 'a', 'a']);
		expect(e.colours).toEqual([PALETTE[1], PALETTE[0], PALETTE[0]]);
	});
});

describe('numericColours', () => {
	it('maps the values to a sequential scale by rank, missing values grey and kept apart', () => {
		const e = numericColours([0, 10, Number.NaN, 5, 1000]);
		expect(e.colours[0]).toBe(SEQUENTIAL[0]);
		expect(e.colours[4]).toBe(SEQUENTIAL[SEQUENTIAL.length - 1]);
		expect(e.colours[2]).toBe(MISSING_COLOUR);
		expect(e.missing).toBe(1);
		expect(e.min).toBe(0);
		expect(e.max).toBe(1000);
	});

	it('is monotonic', () => {
		fc.assert(
			fc.property(fc.array(fc.double({ noNaN: true, min: -1e6, max: 1e6 }), { minLength: 2, maxLength: 50 }), (xs) => {
				const e = numericColours(xs);
				const order = xs.map((x, i) => [x, (SEQUENTIAL as readonly string[]).indexOf(e.colours[i]!)] as const).sort((a, b) => a[0] - b[0]);
				for (let i = 1; i < order.length; i++) if (order[i]![1] < order[i - 1]![1]) return false;
				return true;
			}),
		);
	});
});

describe('sizes', () => {
	it('maps values to 0..1 by rank, missing values and a fixed size to the middle', () => {
		expect(sizes([3, 1, 2])).toEqual([1, 0, 0.5]);
		expect(sizes([1, Number.NaN, 3])).toEqual([0, 0.5, 1]);
		expect(sizes([1])).toEqual([0.5]);
		expect(sizes([4, 4, 4])).toEqual([0.5, 0.5, 0.5]);
		expect(sizes(null, 3)).toEqual([0.5, 0.5, 0.5]);
	});
});
