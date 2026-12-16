// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Atlas } from '../src/index';
import { givenTargets } from '../src/relations/given-layout';
import { RelationsView, defineRelationsElement, type RelationsData } from '../src/relations/view';
import { loadAtlas } from './helpers';

let atlas: Atlas;
beforeAll(async () => {
	atlas = await loadAtlas();
});

const link = (from: string, to: string) => ({ from, to, kind: 'link' as const, count: 1 });
/** a and b are linked, but far apart in meaning; c is close to a; d has no position. */
const data: RelationsData = {
	nodes: ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id.toUpperCase() })),
	edges: [link('a', 'b'), link('b', 'c')],
};
const meaning = new Map<string, readonly [number, number]>([
	['a', [-1, 0]],
	['b', [1, 0]],
	['c', [-0.9, 0.1]],
]);

const distance = (view: RelationsView, i: number, j: number): number => {
	const { x, y } = view.positions();
	return Math.hypot(x[i]! - x[j]!, y[i]! - y[j]!);
};

describe('given layout (ATLAS-038)', () => {
	it('scales the given positions around the origin and puts the notes without one in a column to their right', () => {
		const t = givenTargets(['a', 'b', 'c', 'd', 'e'], meaning);
		expect(t.placed).toEqual([true, true, true, false, false]);
		expect(t.xs[0]).toBeLessThan(t.xs[2]!);
		expect(t.xs[2]).toBeLessThan(t.xs[1]!);
		expect(t.xs[0]! + t.xs[1]!).toBeCloseTo(0, 3);
		const side = t.xs[1]! - t.xs[0]!;
		expect(side).toBeGreaterThan(60);
		expect(t.xs[3]).toBeGreaterThan(t.xs[1]!);
		expect(t.xs[4]).toBe(t.xs[3]);
		expect(t.ys[4]).toBeGreaterThan(t.ys[3]!);
		const none = givenTargets(['a'], new Map());
		expect(none.placed).toEqual([false]);
		const one = givenTargets(['a'], new Map([['a', [5, 5]]]));
		expect([one.xs[0], one.ys[0]]).toEqual([0, 0]);
	});

	it('moves the notes to their given positions and back to the force layout, keeping the selection', () => {
		const host = document.createElement('div');
		document.body.append(host);
		const view = new RelationsView(host, atlas, { reducedMotion: true });
		view.setData(data);
		view.centerOn('c', { animate: false });
		const selection = view.getViewState().selected;
		const linked = distance(view, 0, 1);

		view.setGivenPositions(meaning);
		view.setLayout('given');
		expect(view.getViewState().selected).toBe(selection);
		// a and c are close in meaning, a and b far apart although linked.
		expect(distance(view, 0, 2)).toBeLessThan(distance(view, 0, 1) / 3);
		expect(distance(view, 0, 1)).toBeGreaterThan(linked * 1.5);
		const { x } = view.positions();
		expect(x[3]).toBeGreaterThan(Math.max(x[0]!, x[1]!, x[2]!));

		view.setLayout('force');
		expect(view.getViewState().selected).toBe(selection);
		expect(distance(view, 0, 1)).toBeLessThan(linked * 1.5);
		view.dispose();
		host.remove();
	});

	it('follows new positions while given, and uses the force layout while it has none', () => {
		const host = document.createElement('div');
		document.body.append(host);
		const view = new RelationsView(host, atlas, { reducedMotion: true });
		view.setData(data);
		const force = view.positions();
		view.setLayout('given');
		expect(view.positions()).toEqual(force);
		view.setGivenPositions(meaning);
		expect(distance(view, 0, 2)).toBeLessThan(distance(view, 0, 1) / 3);
		view.setGivenPositions(new Map([['a', [1, 0]], ['b', [-1, 0]], ['c', [0.9, 0.1]]]));
		const { x } = view.positions();
		expect(x[0]).toBeGreaterThan(x[1]!);
		view.dispose();
		host.remove();
	});

	it('does not restart the simulation when the layout is unchanged', () => {
		const host = document.createElement('div');
		document.body.append(host);
		const view = new RelationsView(host, atlas, { reducedMotion: true });
		view.setData(data);
		view.setGivenPositions(meaning);
		view.setLayout('given');
		const simulation = vi.spyOn(atlas, 'createSimulation');
		view.setLayout('given');
		expect(simulation).not.toHaveBeenCalled();
		simulation.mockRestore();
		expect(view.layoutMode()).toBe('given');
		view.dispose();
		host.remove();
	});

	it('is a property of the element', () => {
		const host = document.createElement('div');
		document.body.append(host);
		defineRelationsElement(customElements);
		const el = document.createElement('sa-relations') as HTMLElement & {
			atlas: Atlas; data: RelationsData; reducedMotion: boolean;
			layout: 'force' | 'static' | 'given'; givenPositions: ReadonlyMap<string, readonly [number, number]>;
		};
		el.givenPositions = meaning;
		el.layout = 'given';
		el.reducedMotion = true;
		el.atlas = atlas;
		el.data = data;
		host.append(el);
		expect(el.layout).toBe('given');
		expect(el.givenPositions).toBe(meaning);
		el.layout = 'force';
		expect(el.layout).toBe('force');
		host.remove();
	});
});
