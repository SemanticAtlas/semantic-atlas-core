// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExplorerView, type ExplorerData } from '../src/explorer/view';
import { categoricalColours } from '../src/explorer/encode';
import { ViewStateError, type Camera2DState, type ViewState } from '../src/render/view-state';
import { worldToScreen } from '../src/render/camera';

const enc = categoricalColours(['Astronomy', 'Astronomy', 'Cooking']);
const data = (): ExplorerData => ({
	nodes: [
		{ id: 'a.md', label: 'Stars and planets', x: 0, y: 0, colour: enc.colours[0]!, size: 1 },
		{ id: 'b.md', label: 'Galaxies', x: 1, y: 0, colour: enc.colours[1]!, size: 0.5 },
		{ id: 'c.md', label: 'Bread', x: 10, y: 10, colour: enc.colours[2]!, size: 0.2 },
	],
	edges: [
		{ a: 0, b: 1, kind: 'link' },
		{ a: 1, b: 2, kind: 'suggested' },
	],
	legend: { type: 'categories', entries: enc.legend },
	areas: [{ name: 'Astronomy', members: [0, 1] }],
});

let host: HTMLElement;
afterEach(() => {
	host.remove();
});
const mount = (options: ConstructorParameters<typeof ExplorerView>[1] = {}) => {
	host = document.createElement('div');
	document.body.append(host);
	const view = new ExplorerView(host, options);
	view.setData(data());
	return view;
};

describe('ExplorerView', () => {
	it('renders a legend entry per category with its count, and announces what is shown', () => {
		const view = mount();
		expect([...host.querySelectorAll('.sa-explorer-legend button')].map((b) => b.textContent)).toEqual(['Astronomy (2)', 'Cooking (1)']);
		expect(host.querySelector('.sa-explorer-status')?.textContent).toBe('3 notes shown of 3');
		view.dispose();
	});

	it('shows one category alone when its legend entry is pressed, and back', () => {
		const view = mount();
		const button = host.querySelector<HTMLButtonElement>('.sa-explorer-legend button')!;
		button.click();
		expect(view.visibleIds()).toEqual(['a.md', 'b.md']);
		expect(button.getAttribute('aria-pressed')).toBe('true');
		button.click();
		expect(view.visibleIds()).toEqual(['a.md', 'b.md', 'c.md']);
		view.dispose();
	});

	it('filters by title words, accents and case ignored', () => {
		const view = mount();
		view.setFilter('GALAX');
		expect(view.visibleIds()).toEqual(['b.md']);
		view.dispose();
	});

	it('selects with the keyboard, tells the host and opens with Enter', () => {
		const onSelect = vi.fn();
		const onOpen = vi.fn();
		const view = mount({ onSelect, onOpen });
		const canvas = host.querySelector('canvas')!;
		canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'n' }));
		expect(onSelect).toHaveBeenLastCalledWith('a.md');
		expect(host.querySelector('.sa-explorer-status')?.textContent).toContain('Stars and planets');
		canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		expect(onOpen).toHaveBeenCalledWith('a.md');
		canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		expect(onSelect).toHaveBeenLastCalledWith(null);
		view.dispose();
	});

	it('keeps the selection when the data is replaced, and selects from the host without echo', () => {
		const onSelect = vi.fn();
		const view = mount({ onSelect });
		view.select('c.md', { centre: true });
		expect(view.selectedId()).toBe('c.md');
		expect(onSelect).not.toHaveBeenCalled();
		view.setData(data());
		expect(view.selectedId()).toBe('c.md');
		view.dispose();
	});

	it('reports mouse hover independently of selection and clears it on leave, filtering or data replacement', () => {
		const onHover = vi.fn();
		const onSelect = vi.fn();
		const view = mount({ onHover, onSelect });
		const canvas = host.querySelector('canvas')!;
		const position = (): { x: number; y: number } => worldToScreen(view.getViewState().camera as Camera2DState, 0, 0);
		const move = (pointerType = 'mouse'): void => {
			const point = position();
			canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: point.x, clientY: point.y, pointerType }));
		};
		move();
		move();
		expect(onHover.mock.calls).toEqual([['a.md']]);
		expect(onSelect).not.toHaveBeenCalled();
		canvas.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
		expect(onHover).toHaveBeenLastCalledWith(null);
		move();
		view.setFilter('bread');
		expect(onHover).toHaveBeenLastCalledWith(null);
		view.setFilter('');
		move();
		view.setData(data());
		expect(onHover).toHaveBeenLastCalledWith(null);
		move('touch');
		expect(onHover).toHaveBeenLastCalledWith(null);
		view.dispose();
	});

	it('moves the notes without animation when asked, and rejects positions of the wrong length', () => {
		const view = mount();
		view.setPositions(Float32Array.from([5, 6, 7]), Float32Array.from([1, 1, 1]), false);
		expect(() => { view.setPositions(new Float32Array(2), new Float32Array(2)); }).toThrow();
		view.dispose();
	});

	it('shows a colour scale legend for numbers', () => {
		const view = mount();
		view.setData({ ...data(), legend: { type: 'scale', colours: ['#000', '#fff'], minLabel: '2019', maxLabel: '2026', missing: { label: 'No date', colour: '#999' } } });
		expect(host.querySelector('.sa-explorer-legend')?.textContent).toBe('20192026 No date');
		view.dispose();
	});

	it('removes itself on dispose', () => {
		const view = mount();
		view.dispose();
		expect(host.querySelector('.sa-explorer')).toBeNull();
	});
});

describe('ExplorerView state', () => {
	it('centres on a shown note, gives and restores camera, selection and path exactly', () => {
		const view = mount({ reducedMotion: true });
		view.setPath(['a.md', 'b.md', 'nowhere.md']);
		expect(view.centerOn('c.md', { zoom: 2 })).toBe(true);
		const s = view.getViewState();
		expect(s).toMatchObject({ version: 1, kind: 'explorer', selected: 'c.md', path: ['a.md', 'b.md'] });
		expect((s.camera as Camera2DState).x).toBe(10);
		const other = mount({ reducedMotion: true });
		other.setViewState(s);
		expect(other.getViewState()).toEqual(s);
		expect(() => { other.setViewState({ ...s, version: 3 } as unknown as ViewState); }).toThrow(ViewStateError);
		view.dispose();
		other.dispose();
	});

	it('returns false for a note filtered out, changing nothing', () => {
		const view = mount({ reducedMotion: true });
		view.setFilter('bread');
		const before = view.getViewState();
		expect(view.centerOn('a.md')).toBe(false);
		expect(view.getViewState()).toEqual(before);
		view.dispose();
	});

	it('announces the end of a gesture with the new state', () => {
		vi.useFakeTimers();
		const onViewChange = vi.fn();
		const view = mount({ reducedMotion: true, onViewChange });
		host.querySelector('canvas')!.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }));
		vi.advanceTimersByTime(400);
		expect(onViewChange).toHaveBeenCalledTimes(1);
		expect(onViewChange.mock.calls[0]![0]).toEqual(view.getViewState());
		vi.useRealTimers();
		view.dispose();
	});
});
