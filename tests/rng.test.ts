import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createRng, rngFromState } from '../src/rng/xoshiro';

describe('xoshiro128**', () => {
	it('matches the reference implementation for the state [1, 2, 3, 4]', () => {
		const rng = rngFromState([1, 2, 3, 4]);
		const out = Array.from({ length: 6 }, () => rng.nextUint32());
		// Values computed with an independent implementation of the reference C code.
		expect(out).toEqual([11520, 0, 5927040, 70819200, 2031721883, 1637235492]);
	});

	it('is deterministic for a given seed and differs between seeds', () => {
		const a = createRng(42);
		const b = createRng(42);
		const c = createRng(43);
		const seqA = Array.from({ length: 100 }, () => a.nextUint32());
		expect(Array.from({ length: 100 }, () => b.nextUint32())).toEqual(seqA);
		expect(Array.from({ length: 100 }, () => c.nextUint32())).not.toEqual(seqA);
	});

	it('rejects an all-zero state, which would only produce zeros', () => {
		expect(() => rngFromState([0, 0, 0, 0])).toThrow();
	});

	it('produces floats in [0, 1)', () => {
		fc.assert(
			fc.property(fc.integer(), (seed) => {
				const rng = createRng(seed);
				for (let i = 0; i < 50; i++) {
					const x = rng.float();
					expect(x).toBeGreaterThanOrEqual(0);
					expect(x).toBeLessThan(1);
				}
			}),
		);
	});

	it('produces integers in [0, n) for any n up to 2^32', () => {
		fc.assert(
			fc.property(fc.integer(), fc.integer({ min: 1, max: 2 ** 32 }), (seed, n) => {
				const rng = createRng(seed);
				for (let i = 0; i < 20; i++) {
					const k = rng.int(n);
					expect(Number.isInteger(k)).toBe(true);
					expect(k).toBeGreaterThanOrEqual(0);
					expect(k).toBeLessThan(n);
				}
			}),
		);
	});

	it('draws roughly uniform integers', () => {
		const rng = createRng(7);
		const counts = new Array<number>(10).fill(0);
		const draws = 100_000;
		for (let i = 0; i < draws; i++) counts[rng.int(10)]!++;
		// chi-square with 9 degrees of freedom; 27.88 is the 0.999 quantile
		const expected = draws / 10;
		const chi2 = counts.reduce((acc, c) => acc + (c - expected) ** 2 / expected, 0);
		expect(chi2).toBeLessThan(27.88);
	});

	it('shuffles into a permutation, deterministically', () => {
		fc.assert(
			fc.property(fc.integer(), fc.array(fc.integer(), { maxLength: 50 }), (seed, values) => {
				const a = createRng(seed).shuffle([...values]);
				const b = createRng(seed).shuffle([...values]);
				expect(a).toEqual(b);
				expect([...a].sort((x, y) => x - y)).toEqual([...values].sort((x, y) => x - y));
			}),
		);
	});

	it('can save and restore its state to resume a sequence', () => {
		const rng = createRng(99);
		rng.nextUint32();
		const saved = rng.state();
		const next = rng.nextUint32();
		expect(rngFromState(saved).nextUint32()).toBe(next);
	});
});
