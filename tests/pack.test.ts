import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { components, packComponents } from '../src/render/pack';

describe('components', () => {
	it('labels the connected components in order of first appearance', () => {
		const c = components(6, Uint32Array.from([0, 3]), Uint32Array.from([1, 4]));
		expect([...c.labels]).toEqual([0, 0, 1, 2, 2, 3]);
		expect(c.count).toBe(4);
	});
});

describe('packComponents', () => {
	it('leaves a single component where it is', () => {
		const p = packComponents(Float32Array.from([5, 9]), Float32Array.from([1, 2]), { labels: Int32Array.from([0, 0]), count: 1 }, 1, 10);
		expect([...p.x]).toEqual([5, 9]);
	});

	it('brings far apart groups next to each other, without overlap', () => {
		// Two groups 1,000 units apart, and an isolated note far away.
		const xs = Float32Array.from([0, 10, 1000, 1010, -5000]);
		const ys = Float32Array.from([0, 10, 1000, 1010, 3000]);
		const c = { labels: Int32Array.from([0, 0, 1, 1, 2]), count: 3 };
		const p = packComponents(xs, ys, c, 1, 10);
		const span = Math.max(...p.x) - Math.min(...p.x) + Math.max(...p.y) - Math.min(...p.y);
		expect(span).toBeLessThan(80);
		// Inside a group, the shape is kept.
		expect(p.x[1]! - p.x[0]!).toBeCloseTo(10);
		expect(p.y[3]! - p.y[2]!).toBeCloseTo(10);
	});

	it('never overlaps the boxes of two groups', () => {
		fc.assert(
			fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 5 }), fc.double({ min: -500, max: 500, noNaN: true }), fc.double({ min: -500, max: 500, noNaN: true })), { minLength: 2, maxLength: 40 }), fc.double({ min: 0.3, max: 3, noNaN: true }), (pts, aspect) => {
				const used = [...new Set(pts.map((p) => p[0]))];
				const labels = Int32Array.from(pts, (p) => used.indexOf(p[0]));
				const p = packComponents(Float32Array.from(pts, (q) => q[1]), Float32Array.from(pts, (q) => q[2]), { labels, count: used.length }, aspect, 5);
				const boxes = used.map((_, c) => {
					const idx = pts.map((_, i) => i).filter((i) => labels[i] === c);
					return [Math.min(...idx.map((i) => p.x[i]!)), Math.min(...idx.map((i) => p.y[i]!)), Math.max(...idx.map((i) => p.x[i]!)), Math.max(...idx.map((i) => p.y[i]!))];
				});
				for (let a = 0; a < boxes.length; a++)
					for (let b = a + 1; b < boxes.length; b++) {
						const [ax0, ay0, ax1, ay1] = boxes[a]!;
						const [bx0, by0, bx1, by1] = boxes[b]!;
						if (ax0! < bx1! && bx0! < ax1! && ay0! < by1! && by0! < ay1!) return false;
					}
				return true;
			}),
		);
	});
});
