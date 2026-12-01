import { describe, expect, it } from 'vitest';
import { groundOccluder, groundPlane, starField } from '../src/space/environment';
import type { Orbit } from '../src/space/camera3d';

describe('3D environment geometry', () => {
	it('places the infinite plane below the data and handles empty or invalid points', () => {
		const plane = groundPlane(new Float32Array([0, 4, NaN]), new Float32Array([-2, 3, 0]), new Float32Array([2, -1, 0]));
		expect(plane!.y).toBeLessThan(-2);
		expect(plane!.spacing).toBeGreaterThan(0);
		expect(groundPlane(new Float32Array(0), new Float32Array(0), new Float32Array(0))).toBeNull();
		expect(groundPlane(new Float32Array([NaN]), new Float32Array([0]), new Float32Array([0]))).toBeNull();
	});

	it('occludes points behind the ground in perspective and orthographic views', () => {
		const plane = { y: 0, spacing: 1 };
		const orbit: Orbit = { target: [0, 1, 0], distance: 4, yaw: 0, pitch: -Math.PI / 4, fov: Math.PI / 3, width: 800, height: 600 };
		for (const projection of ['perspective', 'orthographic'] as const) {
			expect(groundOccluder(plane, orbit, projection)([0, 1, 0])).toBe(true);
			expect(groundOccluder(plane, { ...orbit, pitch: Math.PI / 4 }, projection)([0, 1, 0])).toBe(false);
		}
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
