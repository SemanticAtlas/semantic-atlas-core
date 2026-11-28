// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Atlas } from '../src/index';
import { RelationsView, defineRelationsElement, type RelationsData } from '../src/relations/view';
import { loadAtlas } from './helpers';

let atlas: Atlas;
beforeAll(async () => {
	atlas = await loadAtlas();
});

const data: RelationsData = {
	nodes: [
		{ id: 'a.md', label: 'Alpha' },
		{ id: 'b.md', label: 'Beta' },
		{ id: 'c.md', label: 'Gamma' },
		{ id: 'd.md', label: 'Delta' },
	],
	edges: [
		{ from: 'a.md', to: 'b.md', kind: 'link', count: 2 },
		{ from: 'c.md', to: 'a.md', kind: 'embed', count: 1 },
		{ from: 'a.md', to: 'missing', kind: 'unresolved', count: 1 },
	],
};

let host: HTMLElement;
afterEach(() => { host.remove(); });

const mount = (options: Partial<ConstructorParameters<typeof RelationsView>[2]> = {}) => {
	host = document.createElement('div');
	document.body.append(host);
	return new RelationsView(host, atlas, { reducedMotion: true, ...options });
};

describe('RelationsView', () => {
	it('lists every visible note with its outgoing and incoming links', () => {
		const view = mount();
		view.setData(data);
		const rows = [...host.querySelectorAll('tbody tr')];
		expect(rows.map((r) => r.querySelector('th')?.textContent)).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
		const alpha = rows[0]!;
		expect(alpha.querySelectorAll('td')[0]?.textContent).toContain('Beta');
		expect(alpha.querySelectorAll('td')[1]?.textContent).toContain('Gamma');
		view.dispose();
	});

	it('restricts the view to the neighbourhood of the focused note', () => {
		const view = mount();
		view.setData(data);
		view.setFocus('b.md', 1);
		expect([...host.querySelectorAll('tbody th')].map((t) => t.textContent)).toEqual(['Alpha', 'Beta']);
		view.setFocus(null);
		expect(host.querySelectorAll('tbody tr').length).toBe(4);
		view.dispose();
	});

	it('opens a note from the list with the keyboard or a click', () => {
		const onOpen = vi.fn();
		const view = mount({ onOpen });
		view.setData(data);
		const button = host.querySelector<HTMLButtonElement>('tbody th button');
		button?.click();
		expect(onOpen).toHaveBeenCalledWith('a.md');
		view.dispose();
	});

	it('uses the labels given by the host application', () => {
		const view = mount({ labels: { list: 'Liste des liens', outgoing: 'Sortants', incoming: 'Entrants', note: 'Note' } });
		view.setData(data);
		expect(host.querySelector('caption')?.textContent).toBe('Liste des liens');
		expect([...host.querySelectorAll('thead th')].map((t) => t.textContent)).toEqual(['Note', 'Sortants', 'Entrants']);
		view.dispose();
	});

	it('announces the size of the graph and the unresolved links', () => {
		const view = mount();
		view.setData(data);
		const status = host.querySelector('[role="status"]');
		expect(status?.textContent).toMatch(/4/);
		expect(status?.textContent).toMatch(/1/);
		view.dispose();
	});

	it('settles the layout off screen when motion is reduced, then stops', () => {
		const view = mount();
		view.setData(data);
		expect(view.isAnimating()).toBe(false);
		const { x } = view.positions();
		expect(x.length).toBe(4);
		expect([...x].every(Number.isFinite)).toBe(true);
		view.dispose();
	});

	it('cleans up on dispose: no DOM left, no frame scheduled', () => {
		const view = mount({ reducedMotion: false });
		view.setData(data);
		view.dispose();
		expect(host.children.length).toBe(0);
		expect(view.isAnimating()).toBe(false);
	});

	it('is safe to use with an empty graph', () => {
		const view = mount();
		view.setData({ nodes: [], edges: [] });
		expect(host.querySelectorAll('tbody tr').length).toBe(0);
		view.dispose();
	});
});

describe('<sa-relations>', () => {
	it('is defined on demand, takes its data as properties and emits sa-open', () => {
		defineRelationsElement(customElements);
		host = document.createElement('div');
		document.body.append(host);
		const el = document.createElement('sa-relations') as HTMLElement & { atlas: Atlas; data: RelationsData; reducedMotion: boolean };
		el.reducedMotion = true;
		el.atlas = atlas;
		el.data = data;
		host.append(el);
		const opened = vi.fn();
		el.addEventListener('sa-open', (e) => {
			opened((e as CustomEvent<{ id: string }>).detail.id);
		});
		el.shadowRoot?.querySelector<HTMLButtonElement>('tbody th button')?.click();
		expect(opened).toHaveBeenCalledWith('a.md');
	});

	it('can be defined twice without throwing', () => {
		expect(() => { defineRelationsElement(customElements); }).not.toThrow();
	});
});
