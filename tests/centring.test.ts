import { describe, expect, it } from 'vitest';
import { LanguageCentring, detectLanguage } from '../src/search/centring';

describe('detectLanguage', () => {
	it('tells French from English by their common words', () => {
		expect(detectLanguage('La trompette est un instrument de la famille des cuivres.')).toBe('fr');
		expect(detectLanguage('The trumpet is a brass instrument of the orchestra.')).toBe('en');
	});
	it('is undecided without common words or on a tie', () => {
		expect(detectLanguage('Trompette')).toBeNull();
		expect(detectLanguage('le the')).toBeNull();
		expect(detectLanguage('')).toBeNull();
	});
});

const unit = (...x: number[]): Float32Array => {
	const n = Math.hypot(...x);
	return Float32Array.from(x, (v) => v / n);
};
const dot = (a: Float32Array, b: Float32Array): number => a.reduce((s, v, i) => s + v * b[i]!, 0);

describe('LanguageCentring', () => {
	// Two topics (axis 0 and 1) in two languages; the language adds a shared offset on axis 2.
	const fr = (t: number): Float32Array => unit(t === 0 ? 1 : 0, t === 1 ? 1 : 0, 1.5);
	const en = (t: number): Float32Array => unit(t === 0 ? 1 : 0, t === 1 ? 1 : 0, -1.5);

	it('removes what notes of one language share, so that a translation is closer than the same language', () => {
		const c = new LanguageCentring(3);
		c.add('fr0', fr(0), 'fr');
		c.add('fr1', fr(1), 'fr');
		c.add('en0', en(0), 'en');
		c.add('en1', en(1), 'en');
		// Raw: same language, other topic is closer than the translation.
		expect(dot(fr(0), fr(1))).toBeGreaterThan(dot(fr(0), en(0)));
		const f0 = c.centre(fr(0), 'fr');
		const f1 = c.centre(fr(1), 'fr');
		const e0 = c.centre(en(0), 'en');
		expect(dot(f0, e0)).toBeGreaterThan(dot(f0, f1));
		expect(Math.hypot(...f0)).toBeCloseTo(1);
	});

	it('uses the mean of all notes for an undecided language, and follows additions and removals', () => {
		const c = new LanguageCentring(3);
		c.add('a', fr(0), 'fr');
		c.add('b', en(1), 'en');
		const v0 = c.version;
		const q = c.centre(unit(1, 0, 0), null);
		expect(Math.hypot(...q)).toBeCloseTo(1);
		c.remove('b');
		expect(c.version).toBeGreaterThan(v0);
		expect(c.size).toBe(1);
		c.remove('missing');
		expect(c.size).toBe(1);
	});

	it('leaves vectors as they are with no note', () => {
		const c = new LanguageCentring(3);
		expect([...c.centre(unit(1, 2, 3), 'fr')]).toEqual([...unit(1, 2, 3)]);
	});
});
