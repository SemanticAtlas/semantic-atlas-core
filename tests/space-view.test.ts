// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpaceView } from '../src/space/view';
import { ViewStateError, type Camera3DState } from '../src/render/view-state';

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
