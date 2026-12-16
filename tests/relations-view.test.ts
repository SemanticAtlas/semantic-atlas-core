// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Atlas } from '../src/index';
import { RelationsView, defineRelationsElement, type RelationsData, type RelationsNodeStyle } from '../src/relations/view';
import { colourOf } from '../src/map/view';
import { drawGraph } from '../src/render/canvas2d';
import { DEFAULT_THEME, readTheme } from '../src/render/theme';
import { ViewStateError, type Camera2DState, type ViewState } from '../src/render/view-state';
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
	it('uses no simulation in deterministic mode and restores the force layout when selected', () => {
		const simulation = vi.spyOn(atlas, 'createSimulation');
		const view = mount();
		view.setLayout('static');
		view.setData(data);
		expect(simulation).not.toHaveBeenCalled();
		view.setLayout('force');
		expect(simulation).toHaveBeenCalledOnce();
		view.dispose();
		simulation.mockRestore();
	});
	it('can show only focused and hovered labels and hide explicit arrowheads', () => {
		host = document.createElement('div');
		const ctx = {
			save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), clearRect: vi.fn(), setLineDash: vi.fn(),
			beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(),
			measureText: vi.fn(() => ({ width: 10 })), strokeText: vi.fn(), fillText: vi.fn<CanvasRenderingContext2D['fillText']>(),
		};
		drawGraph(ctx as unknown as CanvasRenderingContext2D, {
			cam: { x: 0, y: 0, scale: 4, width: 300, height: 100 },
			xs: Float32Array.of(-20, 0, 20), ys: Float32Array.of(0, 0, 0), labels: ['A', 'B', 'C'], degrees: [1, 2, 1],
			rows: Uint32Array.of(0), cols: Uint32Array.of(1), kinds: ['link'], ghosts: new Set(),
			selected: 1, hovered: 2, focus: 1, highlighted: new Set([0, 2]),
			showAllLabels: false, showArrows: false, linkWidth: 3,
			theme: DEFAULT_THEME, pixelRatio: 1,
		});
		expect(ctx.fillText.mock.calls.map((call) => call[0])).toEqual(['B', 'C']);
		expect(ctx.closePath).not.toHaveBeenCalled();
	});
	it('fades ordinary labels below the configured zoom threshold', () => {
		host = document.createElement('div');
		const alpha: number[] = [];
		const ctx = {
			globalAlpha: 1, save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), clearRect: vi.fn(), setLineDash: vi.fn(),
			beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(),
			measureText: vi.fn(() => ({ width: 10 })), strokeText: vi.fn(), fillText: vi.fn(() => { alpha.push(ctx.globalAlpha); }),
		};
		drawGraph(ctx as unknown as CanvasRenderingContext2D, {
			cam: { x: 0, y: 0, scale: 1, width: 200, height: 100 }, xs: Float32Array.of(0, 40), ys: Float32Array.of(0, 0),
			labels: ['selected', 'other'], degrees: [0, 0], rows: new Uint32Array(0), cols: new Uint32Array(0), kinds: [], ghosts: new Set(),
			selected: 0, hovered: -1, focus: -1, highlighted: new Set(), showAllLabels: true, labelFade: 2, theme: DEFAULT_THEME, pixelRatio: 1,
		});
		expect(alpha).toEqual([1, 0.5]);
	});
	it('draws semantic and suggested overlays with distinct undirected line styles', () => {
		host = document.createElement('div');
		const ctx = {
			save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), clearRect: vi.fn(), setLineDash: vi.fn(),
			beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(),
			measureText: vi.fn(() => ({ width: 10 })), strokeText: vi.fn(), fillText: vi.fn(),
		};
		drawGraph(ctx as unknown as CanvasRenderingContext2D, {
			cam: { x: 0, y: 0, scale: 1, width: 100, height: 100 },
			xs: Float32Array.of(0, 10), ys: Float32Array.of(0, 10), labels: ['', ''], degrees: [0, 0],
			rows: new Uint32Array(0), cols: new Uint32Array(0), kinds: [],
			overlays: [{ a: 0, b: 1, kind: 'semantic' }, { a: 0, b: 1, kind: 'suggested' }],
			ghosts: new Set(), selected: -1, hovered: -1, focus: -1, highlighted: new Set(),
			theme: DEFAULT_THEME, pixelRatio: 1,
		});
		expect(ctx.setLineDash).toHaveBeenCalledWith([2, 6]);
		expect(ctx.setLineDash).toHaveBeenCalledWith([8, 4, 2, 4, 2, 4]);
		expect(ctx.stroke).toHaveBeenCalledTimes(2);
	});

	it('draws semantic overlays in their own theme colour, kept apart from the links and the selection (ATLAS-036)', () => {
		host = document.createElement('div');
		const styles: string[] = [];
		const ctx = {
			save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), clearRect: vi.fn(), setLineDash: vi.fn(),
			beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), arc: vi.fn(), fill: vi.fn(),
			stroke: vi.fn(function (this: { strokeStyle: string }) { styles.push(this.strokeStyle); }),
			measureText: vi.fn(() => ({ width: 10 })), strokeText: vi.fn(), fillText: vi.fn(), strokeStyle: '',
		};
		const theme = { ...DEFAULT_THEME, semantic: '#0f766e' };
		const scene = {
			cam: { x: 0, y: 0, scale: 1, width: 100, height: 100 },
			xs: Float32Array.of(0, 10, 20), ys: Float32Array.of(0, 10, 0), labels: ['', '', ''], degrees: [1, 1, 0],
			rows: Uint32Array.of(0), cols: Uint32Array.of(2), kinds: ['link' as const],
			overlays: [{ a: 0, b: 1, kind: 'semantic' as const }, { a: 1, b: 2, kind: 'suggested' as const }],
			ghosts: new Set<number>(), hovered: -1, focus: -1, theme, pixelRatio: 1, showLabels: false,
		};
		drawGraph(ctx as unknown as CanvasRenderingContext2D, { ...scene, selected: -1, highlighted: new Set() });
		expect(styles.slice(1, 3)).toEqual(['#0f766e', DEFAULT_THEME.edge]);
		styles.length = 0;
		drawGraph(ctx as unknown as CanvasRenderingContext2D, { ...scene, selected: 0, highlighted: new Set([1, 2]) });
		expect(styles[0]).toBe(DEFAULT_THEME.accent);
		expect(styles[1]).toBe('#0f766e');
		drawGraph(ctx as unknown as CanvasRenderingContext2D, { ...scene, theme: DEFAULT_THEME, selected: -1, highlighted: new Set() });
		expect(DEFAULT_THEME.semantic).toBeDefined();
		expect(new Set([DEFAULT_THEME.semantic, DEFAULT_THEME.edge, DEFAULT_THEME.accent]).size).toBe(3);
	});

	it('reads the semantic overlay colour from --sa-semantic, with a default (ATLAS-036)', () => {
		host = document.createElement('div');
		document.body.append(host);
		expect(readTheme(host).semantic).toBe(DEFAULT_THEME.semantic);
		host.style.setProperty('--sa-semantic', '#123456');
		expect(readTheme(host).semantic).toBe('#123456');
	});

	it('uses relative sizes for nodes, arrow endpoints and labels, falling back to degree', () => {
		host = document.createElement('div');
		const ctx = {
			save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), clearRect: vi.fn(), setLineDash: vi.fn(),
			beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), stroke: vi.fn(), arc: vi.fn<CanvasRenderingContext2D['arc']>(), fill: vi.fn(),
			measureText: vi.fn(() => ({ width: 10 })), strokeText: vi.fn(), fillText: vi.fn(),
		};
		drawGraph(ctx as unknown as CanvasRenderingContext2D, {
			cam: { x: 0, y: 0, scale: 2, width: 200, height: 100 },
			xs: Float32Array.of(0, 20, -20), ys: Float32Array.of(0, 0, 0), labels: ['A', 'B', 'C'], degrees: [0, 0, 4],
			rows: Uint32Array.of(0), cols: Uint32Array.of(1), kinds: ['link'],
			sizes: [-2, 4, Number.NaN], ghosts: new Set(), selected: -1, hovered: -1, focus: -1, highlighted: new Set(),
			theme: DEFAULT_THEME, pixelRatio: 1,
		});
		expect(ctx.arc.mock.calls.map((call) => call[2])).toEqual([2.5, 7.5, 7]);
		expect(ctx.lineTo).toHaveBeenCalledWith(131.5, 50);
		expect(ctx.fillText).toHaveBeenCalledWith('B', 154.5, 50);
	});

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

	it('shows distinct undirected overlays without changing links, layout, or local neighbourhoods', () => {
		const view = mount();
		view.setData(data);
		view.centerOn('a.md', { animate: false });
		const before = view.positions();
		const state = view.getViewState();
		const summary = host.querySelector('[role="status"]')?.textContent;
		view.setOverlays([
			{ from: 'a.md', to: 'd.md', kind: 'semantic' },
			{ from: 'd.md', to: 'a.md', kind: 'semantic' },
			{ from: 'a.md', to: 'd.md', kind: 'suggested' },
			{ from: 'a.md', to: 'missing', kind: 'semantic' },
			{ from: 'a.md', to: 'a.md', kind: 'semantic' },
		]);
		expect(view.positions()).toEqual(before);
		expect(view.getViewState()).toEqual(state);
		expect(host.querySelector('[role="status"]')?.textContent).toBe(summary);
		expect([...host.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual([
			'Note', 'Links to', 'Linked from', 'Semantic neighbours', 'Suggested links',
		]);
		const rows = host.querySelectorAll('tbody tr');
		expect([...rows[0]!.querySelectorAll('td')].map((td) => td.textContent)).toEqual(['Beta', 'Gamma', 'Delta', 'Delta']);
		expect([...rows[3]!.querySelectorAll('td')].map((td) => td.textContent)).toEqual(['', '', 'Alpha', 'Alpha']);
		view.setFocus('b.md', 1);
		expect([...host.querySelectorAll('tbody th')].map((th) => th.textContent)).toEqual(['Alpha', 'Beta']);
		expect([...host.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual(['Note', 'Links to', 'Linked from']);
		view.setFocus(null);
		view.setData(data);
		expect([...host.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual(['Note', 'Links to', 'Linked from']);
		view.dispose();
	});

	it('updates colours, sizes and accessible values without restarting the layout', () => {
		const view = mount({ showUnresolved: true });
		view.setData({
			...data,
			nodes: data.nodes.map((node, i) => ({ ...node, group: i % 2 })),
			groups: [{ id: 0, name: 'Music' }, { id: 1, name: 'Bread' }],
			overlays: [{ from: 'a.md', to: 'b.md', kind: 'semantic' }],
		});
		view.centerOn('a.md', { animate: false });
		const before = view.positions();
		const state = view.getViewState();
		view.setNodeStyles([
			{ id: 'a.md', colour: '#123456', size: 1, colourLabel: 'Archive', sizeLabel: '0.95' },
			{ id: 'b.md', colour: null, size: 0, colourLabel: 'No value', sizeLabel: '0' },
			{ id: 'not-present', colour: '#ffffff', size: 0.5 },
		]);
		expect(view.positions()).toEqual(before);
		expect(view.getViewState()).toEqual(state);
		const internal = view as unknown as { colours: (string | null)[]; sizes: (number | null)[] };
		expect(internal.colours).toEqual(['#123456', null, colourOf(0), colourOf(1), null]);
		expect(internal.sizes).toEqual([1, 0, null, null, null]);
		expect([...host.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual([
			'Note', 'Links to', 'Linked from', 'Group', 'Colour value', 'Size value', 'Semantic neighbours',
		]);
		expect(host.querySelector('tbody tr')?.textContent).toContain('Archive0.95');
		view.setFocus('b.md', 1);
		expect(internal.colours).toEqual(['#123456', null, null]);
		expect(internal.sizes).toEqual([1, 0, null]);
		view.setNodeStyles([]);
		expect(internal.colours).toEqual([colourOf(0), colourOf(1), null]);
		expect([...host.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual([
			'Note', 'Links to', 'Linked from', 'Group', 'Semantic neighbours',
		]);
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

	it('hides links to notes that do not exist by default', () => {
		const view = mount();
		view.setData(data);
		expect([...host.querySelectorAll('tbody th')].map((t) => t.textContent)).not.toContain('missing');
		expect(view.positions().x.length).toBe(4);
		view.dispose();
	});

	it('draws notes that do not exist yet as ghost nodes, listed and openable as such', () => {
		const onOpen = vi.fn();
		const view = mount({ showUnresolved: true, onOpen, labels: { unresolvedNote: '(not created)' } });
		view.setData(data);
		expect(view.positions().x.length).toBe(5);
		const ghostRow = [...host.querySelectorAll('tbody tr')].find((r) => r.querySelector('th')?.textContent.includes('missing'));
		expect(ghostRow?.querySelector('th')?.textContent).toBe('missing (not created)');
		expect(ghostRow?.querySelectorAll('td')[1]?.textContent).toContain('Alpha');
		ghostRow?.querySelector<HTMLButtonElement>('th button')?.click();
		expect(onOpen).toHaveBeenCalledWith('missing', { unresolved: true });
		const alphaRow = host.querySelector('tbody tr');
		expect(alphaRow?.querySelectorAll('td')[0]?.textContent).toContain('missing');
		view.dispose();
	});

	it('keeps one ghost per missing target, shared by its sources', () => {
		const view = mount({ showUnresolved: true });
		view.setData({
			nodes: data.nodes,
			edges: [
				{ from: 'a.md', to: 'todo', kind: 'unresolved', count: 1 },
				{ from: 'b.md', to: 'todo', kind: 'unresolved', count: 2 },
			],
		});
		expect(view.positions().x.length).toBe(5);
		view.dispose();
	});

	it('only shows the ghosts of the visible notes in a local graph', () => {
		const view = mount({ showUnresolved: true });
		view.setData(data);
		view.setFocus('b.md', 0);
		expect(view.positions().x.length).toBe(1);
		view.setFocus('a.md', 0);
		expect(view.positions().x.length).toBe(2);
		view.dispose();
	});

	it('packs disconnected groups and isolated notes close together', () => {
		host = document.createElement('div');
		document.body.append(host);
		// Eight small rings and twenty isolated notes: the forces push them apart, leaving empty space.
		const ids = Array.from({ length: 68 }, (_, i) => `n${i}`);
		const nodes = ids.map((id) => ({ id, label: id }));
		const link = (a: number, b: number) => ({ from: ids[a]!, to: ids[b]!, kind: 'link' as const, target: 'note' as const, count: 1 });
		const edges = Array.from({ length: 8 }, (_, r) => Array.from({ length: 6 }, (_, i) => link(r * 6 + i, r * 6 + ((i + 1) % 6)))).flat();
		const spread = (pack: boolean): number => {
			const view = new RelationsView(host, atlas, { reducedMotion: true, pack });
			view.setData({ nodes, edges });
			const v = view as unknown as { xs: Float32Array; ys: Float32Array; cam: { width: number; height: number } };
			const w = Math.max(...v.xs) - Math.min(...v.xs);
			const h = Math.max(...v.ys) - Math.min(...v.ys);
			// Scale of the fitted view: larger means less empty space.
			const scale = Math.min(v.cam.width / w, v.cam.height / h);
			view.dispose();
			return scale;
		};
		expect(spread(true)).toBeGreaterThan(1.08 * spread(false));
	});

	it('keeps the layout as it is when packing would not show the notes larger', () => {
		host = document.createElement('div');
		document.body.append(host);
		// Four rings of fifteen notes sit well together without packing.
		const ids = Array.from({ length: 60 }, (_, i) => `n${i}`);
		const nodes = ids.map((id) => ({ id, label: id }));
		const link = (a: number, b: number) => ({ from: ids[a]!, to: ids[b]!, kind: 'link' as const, target: 'note' as const, count: 1 });
		const edges = Array.from({ length: 4 }, (_, r) => Array.from({ length: 15 }, (_, i) => link(r * 15 + i, r * 15 + ((i + 1) % 15)))).flat();
		const positions = (pack: boolean): number[] => {
			const view = new RelationsView(host, atlas, { reducedMotion: true, pack });
			view.setData({ nodes, edges });
			const out = [...(view as unknown as { xs: Float32Array }).xs];
			view.dispose();
			return out;
		};
		expect(positions(true)).toEqual(positions(false));
	});

	it('is safe to use with an empty graph', () => {
		const view = mount();
		view.setData({ nodes: [], edges: [] });
		expect(host.querySelectorAll('tbody tr').length).toBe(0);
		view.dispose();
	});
});

describe('RelationsView state', () => {
	const at = (view: RelationsView, id: string): { x: number; y: number } => {
		const i = [...host.querySelectorAll('tbody th')].findIndex((t) => t.textContent === ({ 'a.md': 'Alpha', 'b.md': 'Beta', 'c.md': 'Gamma', 'd.md': 'Delta' } as Record<string, string>)[id]);
		const p = view.positions();
		return { x: p.x[i]!, y: p.y[i]! };
	};

	it('gives its camera, selection, focus and depth', () => {
		const view = mount();
		view.setData(data);
		view.setFocus('a.md', 1);
		const s = view.getViewState();
		expect(s).toMatchObject({ version: 1, kind: 'relations', selected: 'a.md', focus: 'a.md', depth: 1 });
		const c = s.camera as Camera2DState;
		expect(c.scale).toBeGreaterThan(0);
		expect(c.width).toBeGreaterThan(0);
		view.dispose();
	});

	it('centres on a visible note and selects it, keeping the focus and depth', () => {
		const view = mount();
		view.setData(data);
		view.setFocus('a.md', 1);
		expect(view.centerOn('b.md')).toBe(true);
		const s = view.getViewState();
		expect(s.selected).toBe('b.md');
		expect(s.focus).toBe('a.md');
		expect(s.depth).toBe(1);
		const p = at(view, 'b.md');
		expect((s.camera as Camera2DState).x).toBeCloseTo(p.x, 5);
		expect((s.camera as Camera2DState).y).toBeCloseTo(p.y, 5);
		expect(host.querySelectorAll('tbody tr').length).toBe(3);
		view.dispose();
	});

	it('returns false for a hidden or unknown note and leaves the view as it was', () => {
		const view = mount();
		view.setData(data);
		view.setFocus('b.md', 1);
		const before = view.getViewState();
		expect(view.centerOn('d.md')).toBe(false);
		expect(view.centerOn('nowhere.md')).toBe(false);
		expect(view.getViewState()).toEqual(before);
		view.dispose();
	});

	it('zooms relative to the view of every note', () => {
		const view = mount();
		view.setData(data);
		const fitted = (view.getViewState().camera as Camera2DState).scale;
		view.centerOn('c.md', { zoom: 2 });
		expect((view.getViewState().camera as Camera2DState).scale).toBeCloseTo(fitted * 2, 5);
		view.dispose();
	});

	it('restores a state exactly, the selection without moving the camera', () => {
		const view = mount();
		view.setData(data);
		view.setFocus('a.md', 1);
		view.centerOn('c.md', { zoom: 1.5 });
		const saved = view.getViewState();
		const other = mount();
		other.setData(data);
		other.setViewState(saved);
		expect(other.getViewState()).toEqual(saved);
		// The camera given wins over the selection.
		const moved: ViewState = { ...saved, camera: { ...(saved.camera as Camera2DState), x: 123, y: -45 }, selected: 'b.md' };
		other.setViewState(moved);
		expect(other.getViewState()).toEqual(moved);
		view.dispose();
		other.dispose();
	});

	it('shows the same area in a view of another size, and ignores unknown notes', () => {
		const view = mount();
		view.setData(data);
		const s = view.getViewState();
		const c = s.camera as Camera2DState;
		view.setViewState({ ...s, camera: { ...c, width: c.width * 2, height: c.height * 3 }, selected: 'nowhere.md' });
		const r = view.getViewState();
		// The whole saved area stays visible: the smaller of the two ratios.
		expect((r.camera as Camera2DState).scale).toBeCloseTo(c.scale / 3, 5);
		expect(r.selected).toBeNull();
		view.setViewState({ ...s, focus: 'nowhere.md' });
		expect(view.getViewState().focus).toBeNull();
		expect(host.querySelectorAll('tbody tr').length).toBe(4);
		view.dispose();
	});

	it('refuses a state of another kind or version', () => {
		const view = mount();
		view.setData(data);
		const s = view.getViewState();
		expect(() => { view.setViewState({ ...s, kind: 'map' }); }).toThrow(ViewStateError);
		expect(() => { view.setViewState({ ...s, version: 2 } as unknown as ViewState); }).toThrow(ViewStateError);
		view.dispose();
	});

	it('announces the end of a gesture with the new state', () => {
		vi.useFakeTimers();
		const onViewChange = vi.fn();
		const view = mount({ onViewChange });
		view.setData(data);
		const canvas = host.querySelector('canvas')!;
		canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: 10, clientY: 10, cancelable: true }));
		canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: 10, clientY: 10, cancelable: true }));
		expect(onViewChange).not.toHaveBeenCalled();
		vi.advanceTimersByTime(400);
		expect(onViewChange).toHaveBeenCalledTimes(1);
		expect(onViewChange.mock.calls[0]![0]).toEqual(view.getViewState());
		vi.useRealTimers();
		view.dispose();
	});

	it('names the group of each note in the table and colours it as the map does', () => {
		const view = mount();
		view.setData({ ...data, nodes: data.nodes.map((n, i) => ({ ...n, group: i % 2 })), groups: [{ id: 0, name: 'Music' }, { id: 1, name: 'Bread' }] });
		const header = [...host.querySelectorAll('thead th')].map((t) => t.textContent);
		expect(header).toContain('Group');
		const first = host.querySelector('tbody tr')!;
		expect(first.textContent).toContain('Music');
		expect(view.groupColour(1)).toBe(colourOf(1));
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

	it('marks ghost notes in sa-open', () => {
		host = document.createElement('div');
		document.body.append(host);
		const el = document.createElement('sa-relations') as HTMLElement & {
			atlas: Atlas;
			data: RelationsData;
			reducedMotion: boolean;
			showUnresolved: boolean;
		};
		el.reducedMotion = true;
		el.showUnresolved = true;
		el.atlas = atlas;
		el.data = data;
		host.append(el);
		const opened = vi.fn();
		el.addEventListener('sa-open', (e) => {
			opened((e as CustomEvent).detail);
		});
		const rows = [...(el.shadowRoot?.querySelectorAll('tbody tr') ?? [])];
		rows.find((r) => r.querySelector('th')?.textContent.startsWith('missing'))?.querySelector<HTMLButtonElement>('th button')?.click();
		expect(opened).toHaveBeenCalledWith({ id: 'missing', unresolved: true });
	});

	it('accepts overlays before mounting and updates them without remounting', () => {
		host = document.createElement('div');
		document.body.append(host);
		const el = document.createElement('sa-relations') as HTMLElement & {
			atlas: Atlas;
			data: RelationsData;
			reducedMotion: boolean;
			setOverlays(overlays: NonNullable<RelationsData['overlays']>): void;
		};
		el.reducedMotion = true;
		el.atlas = atlas;
		el.data = data;
		el.setOverlays([{ from: 'a.md', to: 'd.md', kind: 'semantic' }]);
		host.append(el);
		expect(el.shadowRoot?.querySelector('thead')?.textContent).toContain('Semantic neighbours');
		el.setOverlays([]);
		expect(el.shadowRoot?.querySelector('thead')?.textContent).not.toContain('Semantic neighbours');
	});

	it('accepts node styles before mounting and replaces them afterwards', () => {
		host = document.createElement('div');
		document.body.append(host);
		const el = document.createElement('sa-relations') as HTMLElement & {
			atlas: Atlas;
			data: RelationsData;
			reducedMotion: boolean;
			setNodeStyles(styles: readonly RelationsNodeStyle[]): void;
		};
		el.reducedMotion = true;
		el.atlas = atlas;
		el.data = data;
		el.setNodeStyles([{ id: 'a.md', colour: '#123456', size: 1, colourLabel: 'Archive' }]);
		host.append(el);
		expect(el.shadowRoot?.querySelector('tbody tr')?.textContent).toContain('Archive');
		el.setNodeStyles([]);
		expect(el.shadowRoot?.querySelector('thead')?.textContent).not.toContain('Colour value');
	});

	it('gives and restores its state, centres on a note and emits sa-viewchange', () => {
		vi.useFakeTimers();
		host = document.createElement('div');
		document.body.append(host);
		const el = document.createElement('sa-relations') as HTMLElement & {
			atlas: Atlas;
			data: RelationsData;
			reducedMotion: boolean;
			getViewState(): ViewState;
			setViewState(s: ViewState): void;
			centerOn(id: string): boolean;
			groupColour(id: number): string;
		};
		el.reducedMotion = true;
		el.atlas = atlas;
		el.data = data;
		host.append(el);
		const changes: ViewState[] = [];
		el.addEventListener('sa-viewchange', (e) => changes.push((e as CustomEvent<ViewState>).detail));
		expect(el.centerOn('b.md')).toBe(true);
		const s = el.getViewState();
		expect(s.selected).toBe('b.md');
		vi.advanceTimersByTime(400);
		expect(changes.at(-1)).toEqual(s);
		el.setViewState({ ...s, selected: null });
		expect(el.getViewState().selected).toBeNull();
		expect(el.groupColour(3)).toBe(colourOf(3));
		vi.useRealTimers();
	});

	it('can be defined twice without throwing', () => {
		expect(() => { defineRelationsElement(customElements); }).not.toThrow();
	});
});

describe('theme', () => {
	it('reads the colours again once attached, so a view built off screen gets the real theme', () => {
		const detached = document.createElement('div');
		const view = new RelationsView(detached, atlas, { reducedMotion: true });
		view.setData(data);
		document.body.append(detached);
		// Set on the canvas itself: the test DOM does not inherit custom properties.
		detached.querySelector('canvas')?.style.setProperty('--sa-text', 'rgb(1, 2, 3)');
		view.notifyResize();
		expect(view.currentTheme().text).toBe('rgb(1, 2, 3)');
		view.dispose();
		detached.remove();
	});
});
