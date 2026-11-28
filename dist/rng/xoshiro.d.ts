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
export declare function rngFromState(initial: Readonly<RngState>): Rng;
/** Creates a generator from any integer seed (only its low 32 bits are used). */
export declare function createRng(seed: number): Rng;
//# sourceMappingURL=xoshiro.d.ts.map