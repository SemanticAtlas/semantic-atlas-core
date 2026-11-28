// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapView, PALETTE, colourOf, type MapData } from '../src/map/view';
import { ViewStateError, type Camera2DState } from '../src/render/view-state';

const data: MapData = {
	groups: [
		{ id: 1, name: 'Astronomy', stability: 0.95 },
		{ id: 2, name: 'Cooking', stability: 0.4 },
	],
	points: [
		{ id: 'a.md', label: 'Stars and planets', group: 1, x: 0, y: 0, size: 1 },
		{ id: 'b.md', label: 'Galaxies', group: 1, x: 1, y: 0, size: 0.5 },
		{ id: 'c.md', label: 'Bread', group: 2, x: 10, y: 10, size: 0.2 },
	],
};

let host: HTMLElement;
afterEach(() => { host.remove(); });
const mount = (onOpen = vi.fn()) => {
	host = document.createElement('div');
	document.body.append(host);
	const view = new MapView(host, { onOpen, labels: { unstable: '(unstable)' } });
	view.setData(data);
	return { view, onOpen };
};

describe('MapView', () => {
	it('lists each cluster with its notes in a table, unstable clusters marked in words', () => {
		const { view } = mount();
		const captions = [...host.querySelectorAll('.sa-map-table section h3')].map((h) => h.textContent);
		expect(captions).toEqual(['Astronomy (2)', 'Cooking (1) (unstable)']);
		expect(host.querySelectorAll('.sa-map-table li').length).toBe(3);
		view.dispose();
	});

	it('opens a note from the table', () => {
		const { view, onOpen } = mount();
		host.querySelector<HTMLButtonElement>('.sa-map-table li button')?.click();
		expect(onOpen).toHaveBeenCalledWith('a.md');
		view.dispose();
	});

	it('filters by words of the title and announces the number of matches', () => {
		const { view } = mount();
		view.setFilter('galax');
		expect(view.visibleIds()).toEqual(['b.md']);
		expect(host.querySelector('[role="status"]')?.textContent).toMatch(/1/);
		view.setFilter('');
		expect(view.visibleIds()).toHaveLength(3);
		view.dispose();
	});

	it('isolates a cluster from the legend, and shows everything again', () => {
		const { view } = mount();
		const legend = [...host.querySelectorAll<HTMLButtonElement>('.sa-map-legend button')];
		expect(legend.map((b) => b.textContent)).toEqual(['Astronomy', 'Cooking']);
		legend[1]!.click();
		expect(view.visibleIds()).toEqual(['c.md']);
		expect(legend[1]!.getAttribute('aria-pressed')).toBe('true');
		legend[1]!.click();
		expect(view.visibleIds()).toHaveLength(3);
		view.dispose();
	});

	it('gives each cluster a colour from a colour-blind-safe palette, by identifier', () => {
		expect(colourOf(1)).toBe(PALETTE[1 % PALETTE.length]);
		expect(new Set(PALETTE).size).toBe(PALETTE.length);
	});

	it('cleans up on dispose', () => {
		const { view } = mount();
		view.dispose();
		expect(host.children.length).toBe(0);
	});
});

describe('MapView state', () => {
	const make = (options: ConstructorParameters<typeof MapView>[1] = {}) => {
		host = document.createElement('div');
		document.body.append(host);
		const view = new MapView(host, { reducedMotion: true, ...options });
		view.setData(data);
		return view;
	};

	it('centres on a shown note, selects it, and gives the state', () => {
		const view = make();
		expect(view.centerOn('c.md')).toBe(true);
		const s = view.getViewState();
		expect(s).toMatchObject({ version: 1, kind: 'map', selected: 'c.md', group: null });
		expect((s.camera as Camera2DState).x).toBe(10);
		expect((s.camera as Camera2DState).y).toBe(10);
		view.dispose();
	});

	it('returns false for a note filtered out or in another isolated cluster, changing nothing', () => {
		const view = make();
		view.isolate(1);
		const before = view.getViewState();
		expect(before.group).toBe(1);
		expect(view.centerOn('c.md')).toBe(false);
		expect(view.centerOn('nowhere.md')).toBe(false);
		expect(view.getViewState()).toEqual(before);
		view.dispose();
	});

	it('restores camera, selection and isolated cluster exactly', () => {
		const view = make();
		view.isolate(2);
		view.centerOn('c.md', { zoom: 3 });
		const saved = view.getViewState();
		const other = make();
		other.setViewState(saved);
		expect(other.getViewState()).toEqual(saved);
		expect(() => { other.setViewState({ ...saved, kind: 'relations' }); }).toThrow(ViewStateError);
		view.dispose();
		other.dispose();
	});

	it('announces the end of a gesture with the new state', () => {
		vi.useFakeTimers();
		const onViewChange = vi.fn();
		const view = make({ onViewChange });
		host.querySelector('canvas')!.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, cancelable: true }));
		vi.advanceTimersByTime(400);
		expect(onViewChange).toHaveBeenCalledTimes(1);
		expect(onViewChange.mock.calls[0]![0]).toEqual(view.getViewState());
		vi.useRealTimers();
		view.dispose();
	});
});
