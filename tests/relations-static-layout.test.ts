import { describe, expect, it } from 'vitest';
import { relationsStaticLayout } from '../src/relations/static-layout';

describe('deterministic link layout', () => {
	it('uses the same positions regardless of input order and places the focus at the centre', () => {
		const ids = ['work/b.md', 'a.md', 'work/a.md', 'other/c.md'];
		const layout = (order: string[]) => {
			const { xs, ys } = relationsStaticLayout(order, 'a.md');
			return Object.fromEntries(order.map((id, i) => [id, [xs[i], ys[i]]]));
		};
		expect(layout(ids)).toEqual(layout([...ids].reverse()));
		expect(layout(ids)['a.md']).toEqual([0, 0]);
		expect(new Set(Object.values(layout(ids)).map((value) => JSON.stringify(value))).size).toBe(ids.length);
	});
});
