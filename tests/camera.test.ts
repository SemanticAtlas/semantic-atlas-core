import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { fitCamera, screenToWorld, worldToScreen, zoomAt, type Camera } from '../src/render/camera';
import { pickNode } from '../src/render/hit';

const finite = fc.double({ min: -1e4, max: 1e4, noNaN: true });

describe('camera', () => {
	it('converts between world and screen coordinates both ways', () => {
		fc.assert(
			fc.property(finite, finite, fc.double({ min: 0.01, max: 100, noNaN: true }), finite, finite, (cx, cy, scale, x, y) => {
				const cam: Camera = { x: cx, y: cy, scale, width: 800, height: 600 };
				const s = worldToScreen(cam, x, y);
				const w = screenToWorld(cam, s.x, s.y);
				expect(w.x).toBeCloseTo(x, 6);
				expect(w.y).toBeCloseTo(y, 6);
			}),
		);
	});

	it('zooms around the pointer: the point under it stays put', () => {
		const cam: Camera = { x: 10, y: -5, scale: 2, width: 400, height: 300 };
		const before = screenToWorld(cam, 120, 80);
		const zoomed = zoomAt(cam, 120, 80, 1.5);
		const after = screenToWorld(zoomed, 120, 80);
		expect(zoomed.scale).toBeCloseTo(3);
		expect(after.x).toBeCloseTo(before.x);
		expect(after.y).toBeCloseTo(before.y);
	});

	it('clamps the zoom', () => {
		const cam: Camera = { x: 0, y: 0, scale: 1, width: 100, height: 100 };
		expect(zoomAt(cam, 50, 50, 1e9).scale).toBeLessThanOrEqual(64);
		expect(zoomAt(cam, 50, 50, 1e-9).scale).toBeGreaterThanOrEqual(1 / 64);
	});

	it('fits all points inside the view with a margin', () => {
		const xs = Float32Array.of(-100, 300, 50);
		const ys = Float32Array.of(20, -80, 400);
		const cam = fitCamera(xs, ys, 800, 600, 40);
		for (let i = 0; i < 3; i++) {
			const s = worldToScreen(cam, xs[i]!, ys[i]!);
			expect(s.x).toBeGreaterThanOrEqual(39.9);
			expect(s.x).toBeLessThanOrEqual(760.1);
			expect(s.y).toBeGreaterThanOrEqual(39.9);
			expect(s.y).toBeLessThanOrEqual(560.1);
		}
	});

	it('fits with a wider right margin, so that labels drawn to the right of nodes stay visible', () => {
		const xs = Float32Array.of(0, 100);
		const ys = Float32Array.of(0, 100);
		const cam = fitCamera(xs, ys, 400, 400, { top: 20, right: 120, bottom: 20, left: 20 });
		const right = worldToScreen(cam, 100, 50);
		const left = worldToScreen(cam, 0, 50);
		expect(right.x).toBeLessThanOrEqual(400 - 120 + 0.01);
		expect(left.x).toBeGreaterThanOrEqual(20 - 0.01);
	});

	it('fits an empty or single-point layout without dividing by zero', () => {
		expect(fitCamera(new Float32Array(0), new Float32Array(0), 800, 600, 40).scale).toBe(1);
		const one = fitCamera(Float32Array.of(5), Float32Array.of(7), 800, 600, 40);
		expect(Number.isFinite(one.scale)).toBe(true);
		expect(worldToScreen(one, 5, 7)).toEqual({ x: 400, y: 300 });
	});
});

describe('pickNode', () => {
	const cam: Camera = { x: 0, y: 0, scale: 1, width: 200, height: 200 };
	const xs = Float32Array.of(0, 30, -40);
	const ys = Float32Array.of(0, 0, 10);

	it('returns the nearest node within the radius, in screen pixels', () => {
		expect(pickNode(xs, ys, cam, 100 + 28, 100 + 1, 12)).toBe(1);
		expect(pickNode(xs, ys, cam, 100 + 2, 100 - 2, 12)).toBe(0);
	});

	it('returns -1 when no node is close enough', () => {
		expect(pickNode(xs, ys, cam, 190, 190, 12)).toBe(-1);
	});

	it('only considers the visible nodes when a filter is given', () => {
		expect(pickNode(xs, ys, cam, 100, 100, 12, (i) => i !== 0)).toBe(-1);
	});
});
