// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Atlas } from '../src/index';
import { RelationsView, type RelationsData } from '../src/relations/view';
import { ExplorerView } from '../src/explorer/view';
import { drawGraph } from '../src/render/canvas2d';
import { DEFAULT_THEME } from '../src/render/theme';
import { keepSize } from '../src/render/camera';
import { loadAtlas } from './helpers';

let atlas: Atlas;
beforeAll(async () => {
	atlas = await loadAtlas();
});

let host: HTMLElement = document.createElement('div');
afterEach(() => {
	host.remove();
	vi.restoreAllMocks();
});

/** Animation frames run by hand; `now` jumps past the end of the move. */
function frames(): { run(): void } {
	const queue: FrameRequestCallback[] = [];
	vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { queue.push(cb); return queue.length; });
	vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
	return {
		run() {
			vi.spyOn(window.performance, 'now').mockReturnValue(1e9);
			for (let i = 0; i < 50 && queue.length; i++) queue.shift()!(1e9);
		},
	};
}

function sized(canvas: HTMLCanvasElement, width: number, height: number): void {
	Object.defineProperty(canvas, 'clientWidth', { value: width, configurable: true });
	Object.defineProperty(canvas, 'clientHeight', { value: height, configurable: true });
}

const data: RelationsData = {
	nodes: [{ id: 'a.md', label: 'Alpha' }, { id: 'b.md', label: 'Beta' }, { id: 'c.md', label: 'Gamma' }],
	edges: [{ from: 'a.md', to: 'b.md', kind: 'link', count: 1 }],
};

describe('camera size after a resize during a camera move', () => {
	it('keeps the size of the view, whatever the camera it is given', () => {
		expect(keepSize({ x: 1, y: 2, scale: 3, width: 320, height: 241 }, { width: 320, height: 553 })).toEqual({ x: 1, y: 2, scale: 3, width: 320, height: 553 });
	});

	it('link graph: an animated move ends with the new size of the view', () => {
		const f = frames();
		host = document.createElement('div');
		document.body.append(host);
		const view = new RelationsView(host, atlas, { reducedMotion: false });
		view.setLayout('static');
		view.setData(data);
		const canvas = host.querySelector('canvas')!;
		sized(canvas, 320, 241);
		view.notifyResize();
		view.centerOn('a.md', { animate: true });
		sized(canvas, 320, 553);
		view.notifyResize();
		f.run();
		const cam = (view as unknown as { cam: { width: number; height: number } }).cam;
		expect([cam.width, cam.height]).toEqual([320, 553]);
		view.dispose();
	});

	it('explorer: an animated move ends with the new size of the view', () => {
		const f = frames();
		host = document.createElement('div');
		document.body.append(host);
		const view = new ExplorerView(host, { reducedMotion: false });
		view.setData({
			nodes: [{ id: 'a.md', label: 'A', x: 0, y: 0, colour: '#000', size: 1 }, { id: 'b.md', label: 'B', x: 5, y: 5, colour: '#000', size: 1 }],
			edges: [], legend: { type: 'categories', entries: [] },
		});
		const canvas = host.querySelector('canvas')!;
		sized(canvas, 400, 200);
		view.notifyResize();
		view.centerOn('b.md', { animate: true });
		sized(canvas, 400, 600);
		view.notifyResize();
		f.run();
		const cam = (view as unknown as { cam: { width: number; height: number } }).cam;
		expect([cam.width, cam.height]).toEqual([400, 600]);
		view.dispose();
	});

	it('clears the whole canvas, not only the camera rectangle', () => {
		const calls: string[] = [];
		const ctx = {
			canvas: { width: 640, height: 1106 },
			save: vi.fn(), restore: vi.fn(), setLineDash: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(),
			stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(), measureText: vi.fn(() => ({ width: 10 })), strokeText: vi.fn(), fillText: vi.fn(),
			setTransform: vi.fn((...a: number[]) => { calls.push(`transform ${a.join(',')}`); }),
			clearRect: vi.fn((...a: number[]) => { calls.push(`clear ${a.join(',')}`); }),
		};
		drawGraph(ctx as unknown as CanvasRenderingContext2D, {
			cam: { x: 0, y: 0, scale: 1, width: 320, height: 241 },
			xs: Float32Array.of(0), ys: Float32Array.of(0), labels: ['A'], degrees: [0],
			rows: new Uint32Array(0), cols: new Uint32Array(0), kinds: [], ghosts: new Set(),
			selected: -1, hovered: -1, focus: -1, highlighted: new Set([0]),
			showAllLabels: true, showArrows: true, linkWidth: 1, theme: DEFAULT_THEME, pixelRatio: 2,
		});
		expect(calls.slice(0, 3)).toEqual(['transform 1,0,0,1,0,0', 'clear 0,0,640,1106', 'transform 2,0,0,2,0,0']);
	});
});
