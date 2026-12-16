// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Atlas } from '../src/index';
import { RelationsView, defineRelationsElement, type RelationsData } from '../src/relations/view';
import { loadAtlas } from './helpers';

let atlas: Atlas;
beforeAll(async () => {
	atlas = await loadAtlas();
});

const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
const link = (from: string, to: string) => ({ from, to, kind: 'link' as const, count: 1 });
/** Two chains, a-b-c and d-e-f, that no written link joins. */
const data: RelationsData = {
	nodes: ids.map((id) => ({ id, label: id.toUpperCase() })),
	edges: [link('a', 'b'), link('b', 'c'), link('d', 'e'), link('e', 'f')],
};
const semantic = [{ from: 'a', to: 'f', kind: 'semantic' as const }];

const distance = (view: RelationsView, i: number, j: number): number => {
	const { x, y } = view.positions();
	return Math.hypot(x[i]! - x[j]!, y[i]! - y[j]!);
};

describe('semantic force (ATLAS-037)', () => {
	it('is off by default: semantic overlays do not move the notes', () => {
		const host = document.createElement('div');
		document.body.append(host);
		const view = new RelationsView(host, atlas, { reducedMotion: true });
		view.setData(data);
		const before = view.positions();
		expect(view.semanticForce()).toBe(0);
		view.setOverlays(semantic);
		expect(view.positions()).toEqual(before);
		view.dispose();
		host.remove();
	});

	it('pulls the notes joined by semantic overlays together, and lets them go at 0, keeping the camera and the selection', () => {
		const host = document.createElement('div');
		document.body.append(host);
		const view = new RelationsView(host, atlas, { reducedMotion: true });
		view.setData(data);
		view.setOverlays([...semantic, { from: 'c', to: 'd', kind: 'suggested' }]);
		const apart = distance(view, 0, 5);
		view.centerOn('b', { animate: false });
		const state = view.getViewState();

		view.setSemanticForce(1);
		expect(view.semanticForce()).toBe(1);
		const together = distance(view, 0, 5);
		expect(together).toBeLessThan(apart * 0.7);
		expect(view.getViewState()).toEqual(state);

		// Weaker than a written link: a semantic pair stays further apart than a linked one.
		view.setSemanticForce(0.3);
		expect(distance(view, 0, 5)).toBeGreaterThan(distance(view, 0, 1));

		// At 0 the written links alone lay the notes out again, from where they are.
		const simulation = vi.spyOn(atlas, 'createSimulation');
		view.setSemanticForce(0);
		expect(simulation).toHaveBeenCalledOnce();
		expect(simulation.mock.calls[0]![3]).toBeUndefined();
		simulation.mockRestore();
		expect(distance(view, 0, 5)).toBeGreaterThan(together * 1.2);
		expect(view.getViewState()).toEqual(state);
		view.dispose();
		host.remove();
	});

	it('follows the overlays while it is on, and only the semantic ones', () => {
		const host = document.createElement('div');
		document.body.append(host);
		const view = new RelationsView(host, atlas, { reducedMotion: true });
		view.setData(data);
		view.setSemanticForce(1);
		const apart = distance(view, 0, 5);
		view.setOverlays([{ from: 'a', to: 'f', kind: 'suggested' }]);
		expect(distance(view, 0, 5)).toBeGreaterThan(apart * 0.9);
		view.setOverlays(semantic);
		expect(distance(view, 0, 5)).toBeLessThan(apart * 0.6);
		view.dispose();
		host.remove();
	});

	it('is clamped to 0..1 and does not restart the layout when unchanged', () => {
		const host = document.createElement('div');
		document.body.append(host);
		const view = new RelationsView(host, atlas, { reducedMotion: true });
		view.setData(data);
		view.setSemanticForce(5);
		expect(view.semanticForce()).toBe(1);
		const simulation = vi.spyOn(atlas, 'createSimulation');
		view.setSemanticForce(1);
		expect(simulation).not.toHaveBeenCalled();
		view.setSemanticForce(Number.NaN);
		expect(view.semanticForce()).toBe(0);
		view.setSemanticForce(-1);
		expect(view.semanticForce()).toBe(0);
		simulation.mockRestore();
		view.dispose();
		host.remove();
	});

	it('is a property of the element', () => {
		const host = document.createElement('div');
		document.body.append(host);
		defineRelationsElement(customElements);
		const el = document.createElement('sa-relations') as HTMLElement & { atlas: Atlas; data: RelationsData; reducedMotion: boolean; semanticForce: number };
		el.semanticForce = 0.5;
		el.reducedMotion = true;
		el.atlas = atlas;
		el.data = { ...data, overlays: semantic };
		host.append(el);
		expect(el.semanticForce).toBe(0.5);
		el.semanticForce = 2;
		expect(el.semanticForce).toBe(1);
		host.remove();
	});
});
