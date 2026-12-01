// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpaceView } from '../src/space/view';
import { ViewStateError, type Camera3DState } from '../src/render/view-state';
import { project, viewProjection } from '../src/space/camera3d';

let host: HTMLElement;
afterEach(() => {
	host.remove();
});

const data = {
	nodes: [
		{ id: 'a', label: 'Alpha', x: 0, y: 0, z: 0, colour: '#ff0000', size: 1 },
		{ id: 'b', label: 'Beta', x: 1, y: 2, z: 3, colour: '#00ff00', size: 0.5 },
	],
	edges: [{ a: 0, b: 1 }],
	areas: [{ name: 'Both', members: [0, 1] }],
};

describe('SpaceView', () => {
	it('says when WebGL 2 is not available, and still selects and opens with the keyboard', () => {
		host = document.createElement('div');
		document.body.append(host);
		const onSelect = vi.fn();
		const onOpen = vi.fn();
		const view = new SpaceView(host, { onSelect, onOpen, labels: { noWebgl: 'No 3D here' } });
		view.setData(data);
		expect(view.supported()).toBe(false);
		expect(view.getEnvironment()).toEqual({ grid: false, stars: false });
		view.setEnvironment({ grid: true, stars: false });
		expect(view.getEnvironment()).toEqual({ grid: true, stars: false });
		expect(host.querySelector('.sa-space-status')?.textContent).toBe('No 3D here');
		const canvas = host.querySelector('canvas')!;
		canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'n' }));
		expect(onSelect).toHaveBeenLastCalledWith('a');
		canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		expect(onOpen).toHaveBeenCalledWith('a');
		view.setLivePositions(Float32Array.from([1, 2]), Float32Array.from([3, 4]), Float32Array.from([5, 6]));
		view.dispose();
		expect(host.querySelector('.sa-space')).toBeNull();
	});
});

describe('SpaceView state', () => {
	const make = (options: ConstructorParameters<typeof SpaceView>[1] = {}) => {
		host = document.createElement('div');
		document.body.append(host);
		const view = new SpaceView(host, { reducedMotion: true, ...options });
		view.setData(data);
		return view;
	};

	it('reports pointer hover independently of selection and clears it on leave and data replacement', () => {
		const onHover = vi.fn();
		const onSelect = vi.fn();
		const view = make({ onHover, onSelect });
		const canvas = host.querySelector('canvas')!;
		const camera = view.getViewState().camera as Camera3DState;
		const matrix = viewProjection({ ...camera, fov: Math.PI / 3, width: 300, height: 260 });
		const point = project(matrix, [0, 0, 0], 300, 260);
		const move = (pointerType = 'mouse'): void => {
			canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: point.x, clientY: point.y, pointerType }));
		};
		move();
		move();
		expect(onHover.mock.calls).toEqual([['a']]);
		expect(onSelect).not.toHaveBeenCalled();
		canvas.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
		expect(onHover).toHaveBeenLastCalledWith(null);
		move();
		view.setData(data);
		expect(onHover).toHaveBeenLastCalledWith(null);
		move('touch');
		expect(onHover).toHaveBeenLastCalledWith(null);
		view.dispose();
	});

	it('does not pick notes hidden behind the opaque ground', () => {
		const onHover = vi.fn();
		const view = make({ onHover, environment: { grid: true, stars: false } });
		const canvas = host.querySelector('canvas')!;
		const camera: Camera3DState = { target: [0, 0, 0], distance: 4, yaw: 0, pitch: -1 };
		view.setViewState({ version: 1, kind: 'space', camera, selected: null });
		for (const projection of ['perspective', 'orthographic'] as const) {
			view.setDisplay({ projection, lighting: 'exterior', appearance: 'auto', exposure: 1 });
			const matrix = viewProjection({ ...camera, fov: Math.PI / 3, width: 300, height: 260 }, projection);
			const point = project(matrix, [0, 0, 0], 300, 260);
			canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: point.x, clientY: point.y, pointerType: 'mouse' }));
			expect(onHover).not.toHaveBeenCalled();
		}
		view.setEnvironment({ grid: false, stars: false });
		const matrix = viewProjection({ ...camera, fov: Math.PI / 3, width: 300, height: 260 }, 'orthographic');
		const point = project(matrix, [0, 0, 0], 300, 260);
		canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: point.x, clientY: point.y, pointerType: 'mouse' }));
		expect(onHover).toHaveBeenLastCalledWith('a');
		view.dispose();
	});

	it('centres on a note, gives and restores the orbit and selection exactly', () => {
		const view = make();
		const fitted = (view.getViewState().camera as Camera3DState).distance;
		expect(view.centerOn('b', { zoom: 2 })).toBe(true);
		expect(view.centerOn('nowhere')).toBe(false);
		const s = view.getViewState();
		const c = s.camera as Camera3DState;
		expect(s).toMatchObject({ version: 1, kind: 'space', selected: 'b' });
		expect(c.target).toEqual([data.nodes[1]!.x, data.nodes[1]!.y, data.nodes[1]!.z]);
		expect(c.distance).toBeCloseTo(fitted / 2, 6);
		const other = make();
		other.setViewState(s);
		expect(other.getViewState()).toEqual(s);
		expect(() => { other.setViewState({ ...s, camera: { x: 0, y: 0, scale: 1, width: 1, height: 1 } }); }).toThrow(ViewStateError);
		view.dispose();
		other.dispose();
	});

	it('applies display options without changing the camera or selection and rejects invalid values', () => {
		const view = make();
		view.select('a');
		const camera = view.getViewState();
		const display = { projection: 'orthographic', lighting: 'zenith', appearance: 'dark', exposure: 1.5 } as const;
		view.setDisplay(display);
		expect(view.getDisplay()).toEqual(display);
		expect(view.getViewState()).toEqual(camera);
		expect(() => { view.setDisplay({ ...display, exposure: Number.NaN }); }).toThrow(RangeError);
		expect(view.getDisplay()).toEqual(display);
		view.dispose();
	});

	it('picks the projected note in orthographic mode', () => {
		const onHover = vi.fn();
		const view = make({ onHover });
		view.setDisplay({ projection: 'orthographic', lighting: 'exterior', appearance: 'auto', exposure: 1 });
		const camera = view.getViewState().camera as Camera3DState;
		const point = project(viewProjection({ ...camera, fov: Math.PI / 3, width: 300, height: 260 }, 'orthographic'), [0, 0, 0], 300, 260);
		host.querySelector('canvas')!.dispatchEvent(new PointerEvent('pointermove', { clientX: point.x, clientY: point.y, pointerType: 'mouse' }));
		expect(onHover).toHaveBeenLastCalledWith('a');
		view.dispose();
	});

	it('announces the end of a gesture with the new state', () => {
		vi.useFakeTimers();
		const onViewChange = vi.fn();
		const view = make({ onViewChange });
		const canvas = host.querySelector('canvas')!;
		canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
		vi.advanceTimersByTime(400);
		expect(onViewChange).toHaveBeenCalledTimes(1);
		expect(onViewChange.mock.calls[0]![0]).toEqual(view.getViewState());
		vi.useRealTimers();
		view.dispose();
	});
});
