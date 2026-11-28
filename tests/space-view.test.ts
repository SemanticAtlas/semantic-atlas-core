// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpaceView } from '../src/space/view';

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
