// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Atlas } from '../src/index';
import { categoricalColours } from '../src/explorer/encode';
import { PALETTE, PALETTES, colourOf, type PaletteName } from '../src/map/view';
import { RelationsView, defineRelationsElement, type RelationsData } from '../src/relations/view';
import { loadAtlas } from './helpers';

let atlas: Atlas;
beforeAll(async () => {
	atlas = await loadAtlas();
});

const data: RelationsData = {
	nodes: [{ id: 'a', label: 'A', group: 0 }, { id: 'b', label: 'B', group: 1 }],
	edges: [{ from: 'a', to: 'b', kind: 'link', count: 1 }],
};

describe('group palettes (ATLAS-039)', () => {
	it('offers named palettes of distinct colours, muted being the default one', () => {
		expect(Object.keys(PALETTES)).toEqual(['muted', 'vibrant', 'okabe-ito']);
		expect(PALETTES.muted).toBe(PALETTE);
		for (const name of Object.keys(PALETTES) as PaletteName[]) {
			const colours = PALETTES[name];
			expect(colours.length).toBeGreaterThanOrEqual(7);
			expect(new Set(colours.map((c) => c.toLowerCase())).size).toBe(colours.length);
			for (const c of colours) expect(c).toMatch(/^#[0-9a-f]{6}$/i);
		}
	});

	it('gives a group the colour of the palette chosen, repeating it beyond its size', () => {
		expect(colourOf(1)).toBe(PALETTE[1]);
		expect(colourOf(1, 'okabe-ito')).toBe(PALETTES['okabe-ito'][1]);
		const n = PALETTES.vibrant.length;
		expect(colourOf(n + 2, 'vibrant')).toBe(PALETTES.vibrant[2]);
		expect(colourOf(-1, 'vibrant')).toBe(PALETTES.vibrant[n - 1]);
	});

	it('encodes categories with the palette chosen, keeping its last colour apart for the other ones', () => {
		const values = ['x', 'x', 'y', 'z'];
		const enc = categoricalColours(values, { palette: 'okabe-ito' });
		expect(enc.colours.slice(0, 3)).toEqual([PALETTES['okabe-ito'][0], PALETTES['okabe-ito'][0], PALETTES['okabe-ito'][1]]);
		const many = Array.from({ length: 12 }, (_, i) => `v${String(i).padStart(2, '0')}`);
		const legend = categoricalColours(many, { palette: 'vibrant', otherLabel: 'Other' }).legend;
		expect(legend).toHaveLength(PALETTES.vibrant.length);
		expect(legend.at(-1)?.label).toBe('Other');
		expect(categoricalColours(values).colours[0]).toBe(PALETTE[0]);
	});

	it('colours the groups of the link graph with the palette chosen, without moving the notes', () => {
		const host = document.createElement('div');
		document.body.append(host);
		const view = new RelationsView(host, atlas, { reducedMotion: true });
		view.setData(data);
		const before = view.positions();
		expect(view.palette()).toBe('muted');
		expect(view.groupColour(1)).toBe(PALETTE[1]);
		const simulation = vi.spyOn(atlas, 'createSimulation');
		view.setPalette('okabe-ito');
		expect(simulation).not.toHaveBeenCalled();
		simulation.mockRestore();
		expect(view.groupColour(1)).toBe(PALETTES['okabe-ito'][1]);
		expect(view.positions()).toEqual(before);
		view.setPalette('nope' as PaletteName);
		expect(view.palette()).toBe('muted');
		view.dispose();

		defineRelationsElement(customElements);
		const el = document.createElement('sa-relations') as HTMLElement & { atlas: Atlas; data: RelationsData; reducedMotion: boolean; palette: PaletteName; groupColour(g: number): string };
		el.palette = 'vibrant';
		el.reducedMotion = true;
		el.atlas = atlas;
		el.data = data;
		host.append(el);
		expect(el.palette).toBe('vibrant');
		expect(el.groupColour(0)).toBe(PALETTES.vibrant[0]);
		host.remove();
	});
});
