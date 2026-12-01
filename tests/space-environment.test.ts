import { describe, expect, it } from 'vitest';
import { groundGrid, starField } from '../src/space/environment';

describe('3D environment geometry', () => {
	it('puts the entire grid below the data and handles empty or invalid points', () => {
		const grid = groundGrid(new Float32Array([0, 4, NaN]), new Float32Array([-2, 3, 0]), new Float32Array([2, -1, 0]));
		expect(grid.length).toBe(21 * 4 * 3);
		for (let i = 0; i < grid.length; i += 3) {
			expect(Number.isFinite(grid[i])).toBe(true);
			expect(grid[i + 1]).toBeLessThan(-2);
			expect(Number.isFinite(grid[i + 2])).toBe(true);
		}
		expect(groundGrid(new Float32Array(0), new Float32Array(0), new Float32Array(0)).length).toBe(0);
		expect(groundGrid(new Float32Array([NaN]), new Float32Array([0]), new Float32Array([0])).length).toBe(0);
	});

	it('creates a deterministic sphere without poles or invalid values', () => {
		const stars = starField();
		expect(stars).toEqual(starField());
		expect(stars.length).toBe(1200);
		for (let i = 0; i < stars.length; i += 3) {
			expect(Math.hypot(stars[i]!, stars[i + 1]!, stars[i + 2]!)).toBeCloseTo(60, 4);
		}
	});
});
