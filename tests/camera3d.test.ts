import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { fitOrbit, orbitEye, project, viewProjection, type Orbit } from '../src/space/camera3d';

const base: Orbit = { target: [0, 0, 0], distance: 10, yaw: 0, pitch: 0, fov: Math.PI / 3, width: 400, height: 300 };

describe('orbit camera', () => {
	it('places the eye at the distance from the target', () => {
		const e = orbitEye(base);
		expect(Math.hypot(...e)).toBeCloseTo(10);
		const e2 = orbitEye({ ...base, yaw: 1.2, pitch: 0.4 });
		expect(Math.hypot(...e2)).toBeCloseTo(10);
	});

	it('projects the target to the centre of the screen, in front of the camera', () => {
		const m = viewProjection(base);
		const p = project(m, [0, 0, 0], base.width, base.height);
		expect(p.x).toBeCloseTo(200);
		expect(p.y).toBeCloseTo(150);
		expect(p.depth).toBeGreaterThan(0);
		expect(p.depth).toBeLessThan(1);
	});

	it('puts points behind the camera out of view', () => {
		const m = viewProjection(base);
		const eye = orbitEye(base);
		const behind: [number, number, number] = [eye[0] * 2, eye[1] * 2, eye[2] * 2];
		expect(project(m, behind, 400, 300).visible).toBe(false);
	});

	it('nearer points are drawn larger in perspective (their depth is smaller)', () => {
		const m = viewProjection(base);
		const eye = orbitEye(base);
		const near = project(m, [eye[0] * 0.5, eye[1] * 0.5, eye[2] * 0.5], 400, 300);
		const far = project(m, [-eye[0], -eye[1], -eye[2]], 400, 300);
		expect(near.depth).toBeLessThan(far.depth);
	});

	it('keeps projected scale independent of depth in orthographic mode and zooms with distance', () => {
		const orthographic = viewProjection(base, 'orthographic');
		const near = project(orthographic, [1, 0, 5], 400, 300);
		const far = project(orthographic, [1, 0, -5], 400, 300);
		expect(near.x).toBeCloseTo(far.x);
		expect(near.depth).toBeLessThan(far.depth);
		expect(project(orthographic, [0, 0, 20], 400, 300).visible).toBe(false);
		const closer = project(viewProjection({ ...base, distance: 5 }, 'orthographic'), [1, 0, 0], 400, 300);
		expect(closer.x - 200).toBeCloseTo((near.x - 200) * 2);
		expect(project(viewProjection(base), [1, 0, 5], 400, 300).x).toBeGreaterThan(project(viewProjection(base), [1, 0, -5], 400, 300).x);
	});

	it('fits a cloud of points in view', () => {
		fc.assert(
			fc.property(fc.array(fc.tuple(fc.double({ min: -100, max: 100, noNaN: true }), fc.double({ min: -100, max: 100, noNaN: true }), fc.double({ min: -100, max: 100, noNaN: true })), { minLength: 2, maxLength: 30 }), (pts) => {
				const xs = Float32Array.from(pts, (p) => p[0]);
				const ys = Float32Array.from(pts, (p) => p[1]);
				const zs = Float32Array.from(pts, (p) => p[2]);
				const o = fitOrbit(xs, ys, zs, base);
				const m = viewProjection(o);
				return pts.every((p) => {
					const s = project(m, p, o.width, o.height);
					return s.visible && s.x >= -1 && s.x <= o.width + 1 && s.y >= -1 && s.y <= o.height + 1;
				});
			}),
		);
	});
});
