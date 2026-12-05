// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Atlas } from '../src/index';
import { ExplorerView, type ExplorerData } from '../src/explorer/view';
import { MapView } from '../src/map/view';
import { RelationsView } from '../src/relations/view';
import { SpaceView } from '../src/space/view';
import { pinchCamera } from '../src/render/pinch';
import type { Camera2DState, Camera3DState } from '../src/render/view-state';
import { loadAtlas } from './helpers';

let atlas: Atlas;
beforeAll(async () => {
	atlas = await loadAtlas();
});

const touch = (canvas: Element, type: string, pointerId: number, x: number, y: number): void => {
	canvas.dispatchEvent(new PointerEvent(type, { pointerId, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
};
/** Two fingers 100 px apart moving to 200 px apart around the same middle: zoom x2. */
const pinch = (canvas: Element): void => {
	touch(canvas, 'pointerdown', 1, 100, 100);
	touch(canvas, 'pointerdown', 2, 200, 100);
	touch(canvas, 'pointermove', 1, 50, 100);
	touch(canvas, 'pointermove', 2, 250, 100);
	touch(canvas, 'pointerup', 1, 50, 100);
	touch(canvas, 'pointerup', 2, 250, 100);
};
const host = (): HTMLElement => {
	const h = document.createElement('div');
	document.body.append(h);
	return h;
};

describe('pinch', () => {
	it('zooms around the middle of the fingers and follows it', () => {
		const cam = { x: 0, y: 0, scale: 1, width: 300, height: 200 };
		const next = pinchCamera(cam, { x: 150, y: 100, distance: 100 }, { x: 150, y: 100, distance: 200 });
		expect(next.scale).toBeCloseTo(2);
		expect(next.x).toBeCloseTo(0);
		const moved = pinchCamera(cam, { x: 150, y: 100, distance: 100 }, { x: 170, y: 100, distance: 100 });
		expect(moved.x).toBeCloseTo(-20);
	});

	it('zooms the map, without selecting or panning', () => {
		const h = host();
		const onViewChange = vi.fn();
		const view = new MapView(h, { reducedMotion: true, onViewChange });
		view.setData({ groups: [{ id: 1, name: 'A' }], points: [{ id: 'a', label: 'A', group: 1, x: 0, y: 0, size: 1 }, { id: 'b', label: 'B', group: 1, x: 10, y: 10, size: 1 }] });
		const before = view.getViewState().camera as Camera2DState;
		pinch(h.querySelector('canvas')!);
		const after = view.getViewState();
		expect((after.camera as Camera2DState).scale).toBeCloseTo(before.scale * 2, 5);
		expect(after.selected).toBeNull();
		view.dispose();
	});

	it('zooms the explorer, without selecting or dragging a note', () => {
		const h = host();
		const onNodeDrag = vi.fn();
		const data: ExplorerData = { nodes: [{ id: 'a', label: 'A', x: 0, y: 0, colour: '#000', size: 1 }, { id: 'b', label: 'B', x: 10, y: 10, colour: '#000', size: 1 }], edges: [], legend: { type: 'categories', entries: [] } };
		const view = new ExplorerView(h, { reducedMotion: true, onNodeDrag });
		view.setData(data);
		const before = view.getViewState().camera as Camera2DState;
		pinch(h.querySelector('canvas')!);
		expect((view.getViewState().camera as Camera2DState).scale).toBeCloseTo(before.scale * 2, 5);
		expect(view.getViewState().selected).toBeNull();
		expect(onNodeDrag).not.toHaveBeenCalled();
		view.dispose();
	});

	it('zooms the link graph', () => {
		const h = host();
		const view = new RelationsView(h, atlas, { reducedMotion: true });
		view.setData({ nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b', kind: 'link', count: 1 }] });
		const before = view.getViewState().camera as Camera2DState;
		pinch(h.querySelector('canvas')!);
		expect((view.getViewState().camera as Camera2DState).scale).toBeCloseTo(before.scale * 2, 5);
		view.dispose();
	});

	it('brings the 3D camera closer', () => {
		const h = host();
		const view = new SpaceView(h, { reducedMotion: true });
		view.setData({ nodes: [{ id: 'a', label: 'A', x: 0, y: 0, z: 0, colour: '#000', size: 1 }, { id: 'b', label: 'B', x: 1, y: 2, z: 3, colour: '#000', size: 1 }], edges: [] });
		const before = view.getViewState().camera as Camera3DState;
		pinch(h.querySelector('canvas')!);
		expect((view.getViewState().camera as Camera3DState).distance).toBeCloseTo(before.distance / 2, 5);
		view.dispose();
	});

	it('leaves a single finger to pan as before', () => {
		const h = host();
		const view = new MapView(h, { reducedMotion: true });
		view.setData({ groups: [{ id: 1, name: 'A' }], points: [{ id: 'a', label: 'A', group: 1, x: 0, y: 0, size: 1 }, { id: 'b', label: 'B', group: 1, x: 10, y: 10, size: 1 }] });
		const before = view.getViewState().camera as Camera2DState;
		const canvas = h.querySelector('canvas')!;
		touch(canvas, 'pointerdown', 1, 100, 100);
		touch(canvas, 'pointermove', 1, 150, 100);
		touch(canvas, 'pointerup', 1, 150, 100);
		const after = view.getViewState().camera as Camera2DState;
		expect(after.scale).toBeCloseTo(before.scale, 5);
		expect(after.x).not.toBeCloseTo(before.x, 5);
		view.dispose();
	});
});
