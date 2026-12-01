// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { SpaceView } from '../src/space/view';

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

it('draws and restores the optional environment, and stops drawing it when disabled', () => {
	vi.useFakeTimers();
	const gl = {
		VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4, ARRAY_BUFFER: 5,
		DYNAMIC_DRAW: 6, FLOAT: 7, COLOR_BUFFER_BIT: 8, DEPTH_BUFFER_BIT: 16, DEPTH_TEST: 9,
		BLEND: 10, SRC_ALPHA: 11, ONE_MINUS_SRC_ALPHA: 12, POINTS: 13, LINES: 14, TRIANGLES: 15,
		TEXTURE_2D: 20, DEPTH_COMPONENT24: 21, DEPTH_COMPONENT: 22, UNSIGNED_INT: 23, TEXTURE_MIN_FILTER: 24,
		TEXTURE_MAG_FILTER: 25, NEAREST: 26, TEXTURE_WRAP_S: 27, TEXTURE_WRAP_T: 28, CLAMP_TO_EDGE: 29,
		FRAMEBUFFER: 30, DEPTH_ATTACHMENT: 31, NONE: 0, FRAMEBUFFER_COMPLETE: 32, TEXTURE0: 33,
		createFramebuffer: vi.fn(() => ({})), createTexture: vi.fn(() => ({})), bindTexture: vi.fn(), texImage2D: vi.fn(),
		texParameteri: vi.fn(), bindFramebuffer: vi.fn(), framebufferTexture2D: vi.fn(), drawBuffers: vi.fn(), readBuffer: vi.fn(),
		checkFramebufferStatus: vi.fn(() => 32), activeTexture: vi.fn(), deleteFramebuffer: vi.fn(), deleteTexture: vi.fn(),
		createShader: vi.fn(() => ({})), shaderSource: vi.fn(), compileShader: vi.fn(), getShaderParameter: vi.fn(() => true),
		createProgram: vi.fn(() => ({})), attachShader: vi.fn(), bindAttribLocation: vi.fn(), linkProgram: vi.fn(), getProgramParameter: vi.fn(() => true),
		createVertexArray: vi.fn(() => ({})), createBuffer: vi.fn(() => ({})), bindVertexArray: vi.fn(),
		bindBuffer: vi.fn(), bufferData: vi.fn(), enableVertexAttribArray: vi.fn(), vertexAttribPointer: vi.fn(),
		viewport: vi.fn(), clearColor: vi.fn(), clear: vi.fn(), enable: vi.fn(), disable: vi.fn(), blendFunc: vi.fn(),
		useProgram: vi.fn(), getUniformLocation: vi.fn((_program: unknown, name: string) => name), uniformMatrix4fv: vi.fn(), uniform1f: vi.fn(), uniform1i: vi.fn(), uniform2f: vi.fn(), uniform3f: vi.fn(),
		depthMask: vi.fn(), drawArrays: vi.fn(), deleteBuffer: vi.fn(), deleteVertexArray: vi.fn(), deleteProgram: vi.fn(),
		getExtension: vi.fn(() => null),
	};
	vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
		((kind: string) => kind === 'webgl2' ? gl : null) as typeof HTMLCanvasElement.prototype.getContext,
	);
	const host = document.createElement('div');
	document.body.append(host);
	const view = new SpaceView(host, { environment: { grid: true, stars: true } });
	view.setData({ nodes: [{ id: 'a', label: 'A', x: 0, y: 1, z: 0, colour: '#ffffff', size: 1 }], edges: [] });
	vi.advanceTimersByTime(40);
	expect(gl.drawArrays.mock.calls).toEqual([[gl.POINTS, 0, 1], [gl.POINTS, 0, 400], [gl.TRIANGLES, 0, 3], [gl.POINTS, 0, 1]]);

	view.setDisplay({ projection: 'orthographic', lighting: 'zenith', appearance: 'dark', exposure: 1.5 });
	vi.advanceTimersByTime(40);
	expect(gl.uniform1f).toHaveBeenCalledWith('exposure', 1.5);
	expect(gl.uniform1f).toHaveBeenCalledWith('ambient', 0.28);
	expect(gl.uniform1f).toHaveBeenCalledWith('pointScale', 7);
	expect(gl.uniform1i).toHaveBeenCalledWith('shaded', 1);
	expect(gl.clearColor).toHaveBeenLastCalledWith(17 / 255, 24 / 255, 39 / 255, 1);

	const uploads = gl.bufferData.mock.calls.length;
	view.setDisplay({ projection: 'perspective', lighting: 'interior', appearance: 'dark', exposure: 0.75 });
	vi.advanceTimersByTime(40);
	expect(gl.bufferData.mock.calls.length).toBe(uploads);
	expect(gl.uniform1f).toHaveBeenCalledWith('ambient', 0.75);
	expect(gl.uniform3f).toHaveBeenCalledWith('lightTint', 1, 0.92, 0.82);

	gl.drawArrays.mockClear();
	const canvas = host.querySelector('canvas')!;
	canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
	canvas.dispatchEvent(new Event('webglcontextrestored'));
	vi.advanceTimersByTime(40);
	expect(gl.drawArrays.mock.calls).toEqual([[gl.POINTS, 0, 1], [gl.POINTS, 0, 400], [gl.TRIANGLES, 0, 3], [gl.POINTS, 0, 1]]);

	gl.drawArrays.mockClear();
	view.setEnvironment({ grid: false, stars: false });
	view.setDisplay({ ...view.getDisplay(), shadows: false });
	vi.advanceTimersByTime(40);
	expect(gl.drawArrays.mock.calls).toEqual([[gl.POINTS, 0, 1]]);
	view.dispose();
	expect(gl.deleteFramebuffer).toHaveBeenCalled();
	expect(gl.deleteTexture).toHaveBeenCalled();
	host.remove();
});
