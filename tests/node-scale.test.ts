// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from 'vitest';
import type { Atlas } from '../src/index';
import { graphNodeRadius, nodeRadius } from '../src/render/canvas2d';
import { RelationsView, defineRelationsElement, type RelationsData } from '../src/relations/view';
import { loadAtlas } from './helpers';

let atlas: Atlas;
beforeAll(async () => {
	atlas = await loadAtlas();
});

const data: RelationsData = {
	nodes: [{ id: 'a.md', label: 'A' }, { id: 'b.md', label: 'B' }],
	edges: [{ from: 'a.md', to: 'b.md', kind: 'link', count: 1 }],
};

describe('node scale', () => {
	it('multiplies every radius, by degree or by size', () => {
		expect(graphNodeRadius({ degree: 4 })).toBe(nodeRadius(4));
		expect(graphNodeRadius({ degree: 4, scale: 2 })).toBe(2 * nodeRadius(4));
		expect(graphNodeRadius({ degree: 4, size: 1, scale: 0.5 })).toBe(0.5 * 7.5);
		expect(graphNodeRadius({ degree: 4, size: Number.NaN, scale: 3 })).toBe(3 * nodeRadius(4));
	});

	it('is set on the view and the element, clamped to 0.25 to 4, without restarting the layout', () => {
		const host = document.createElement('div');
		document.body.append(host);
		const view = new RelationsView(host, atlas, { reducedMotion: true });
		view.setData(data);
		const before = view.positions();
		expect(view.nodeScale()).toBe(1);
		view.setNodeScale(2.5);
		expect(view.nodeScale()).toBe(2.5);
		view.setNodeScale(40);
		expect(view.nodeScale()).toBe(4);
		view.setNodeScale(0);
		expect(view.nodeScale()).toBe(0.25);
		expect(view.positions()).toEqual(before);
		view.dispose();

		defineRelationsElement(customElements);
		const el = document.createElement('sa-relations') as HTMLElement & { atlas: Atlas; data: RelationsData; reducedMotion: boolean; nodeScale: number };
		el.nodeScale = 2;
		el.reducedMotion = true;
		el.atlas = atlas;
		el.data = data;
		host.append(el);
		expect(el.nodeScale).toBe(2);
		el.nodeScale = 3;
		expect(el.nodeScale).toBe(3);
		host.remove();
	});
});
