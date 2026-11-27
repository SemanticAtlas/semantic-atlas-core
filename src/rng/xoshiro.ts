/**
 * Seeded pseudo-random numbers: xoshiro128** 1.1 (Blackman and Vigna, 2018),
 * seeded with splitmix32. Every random step of the core takes an explicit seed,
 * so results are reproducible across runs and platforms.
 */

export type RngState = [number, number, number, number];

export interface Rng {
	/** Next 32-bit unsigned integer. */
	nextUint32(): number;
	/** Float in [0, 1) with 32 bits of randomness. */
	float(): number;
	/** Unbiased integer in [0, n), for 1 <= n <= 2^32. */
	int(n: number): number;
	/** Fisher-Yates shuffle, in place; returns the array. */
	shuffle<T>(values: T[]): T[];
	/** Copy of the internal state, to resume the sequence later. */
	state(): RngState;
}

const TWO_32 = 4294967296;

const rotl = (x: number, k: number): number => (x << k) | (x >>> (32 - k));

/** splitmix32: spreads a 32-bit seed into well-mixed words. */
function splitmix32(seed: number): () => number {
	let s = seed | 0;
	return () => {
		s = (s + 0x9e3779b9) | 0;
		let z = s;
		z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
		z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
		return (z ^ (z >>> 15)) >>> 0;
	};
}

export function rngFromState(initial: Readonly<RngState>): Rng {
	const s = Uint32Array.from(initial);
	if (s[0] === 0 && s[1] === 0 && s[2] === 0 && s[3] === 0) {
		throw new Error('xoshiro128** state must not be all zero');
	}

	const nextUint32 = (): number => {
		const s0 = s[0]!;
		const s1 = s[1]!;
		const result = Math.imul(rotl(Math.imul(s1, 5), 7), 9) >>> 0;
		const t = s1 << 9;
		s[2] = s[2]! ^ s0;
		s[3] = s[3]! ^ s1;
		s[1] = s1 ^ s[2];
		s[0] = s0 ^ s[3];
		s[2] = s[2] ^ t;
		s[3] = rotl(s[3], 11);
		return result;
	};

	const int = (n: number): number => {
		if (!Number.isInteger(n) || n < 1 || n > TWO_32) throw new RangeError(`int(n) needs 1 <= n <= 2^32, got ${n}`);
		// Rejection sampling: drop the incomplete last block to avoid modulo bias.
		const limit = TWO_32 - (TWO_32 % n);
		for (;;) {
			const x = nextUint32();
			if (x < limit) return x % n;
		}
	};

	return {
		nextUint32,
		float: () => nextUint32() / TWO_32,
		int,
		shuffle<T>(values: T[]): T[] {
			for (let i = values.length - 1; i > 0; i--) {
				const j = int(i + 1);
				const tmp = values[i]!;
				values[i] = values[j]!;
				values[j] = tmp;
			}
			return values;
		},
		state: () => [s[0]!, s[1]!, s[2]!, s[3]!],
	};
}

/** Creates a generator from any integer seed (only its low 32 bits are used). */
export function createRng(seed: number): Rng {
	const mix = splitmix32(seed);
	const state: RngState = [mix(), mix(), mix(), mix()];
	if (state.every((x) => x === 0)) state[0] = 1;
	return rngFromState(state);
}
