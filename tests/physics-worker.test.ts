import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { PhysicsRequest, PhysicsResponse } from '../src/physics/protocol';

const wasm = readFileSync(createRequire(import.meta.url).resolve('@semanticatlas/engine/engine.wasm'));

/** Runs the worker module in this thread, with a fake worker scope. */
async function worker(): Promise<{ send: (m: PhysicsRequest) => void; next: (type: PhysicsResponse['type']) => Promise<PhysicsResponse>; all: PhysicsResponse[] }> {
	const all: PhysicsResponse[] = [];
	const waiting: { type: string; resolve: (m: PhysicsResponse) => void }[] = [];
	const scope = globalThis as unknown as { postMessage: (m: PhysicsResponse) => void; onmessage: ((e: { data: PhysicsRequest }) => void) | null };
	scope.postMessage = (m) => {
		all.push(m);
		const w = waiting.findIndex((x) => x.type === m.type);
		if (w >= 0) waiting.splice(w, 1)[0]!.resolve(m);
	};
	await import('../src/workers/physics-worker');
	return {
		send: (m) => scope.onmessage?.({ data: m }),
		next: (type) => new Promise((resolve) => waiting.push({ type, resolve })),
		all,
	};
}

describe('physics worker', () => {
	it('runs a simulation to rest, sends frames, and stops when stable', async () => {
		const w = await worker();
		const ready = w.next('ready');
		w.send({ type: 'init', engineWasm: wasm });
		await ready;
		const n = 30;
		const rows = Uint32Array.from({ length: n }, (_, i) => i);
		const cols = Uint32Array.from({ length: n }, (_, i) => (i + 1) % n);
		// Reduced motion: only the stable state is sent (after the first frame).
		w.send({ type: 'start', setup: { n, edges: { rows, cols, weights: new Float32Array(n).fill(1) }, groups: new Uint32Array(n), forces: { cohesion: 0.5, collide: 2 }, frames: false } });
		const stable = await new Promise<PhysicsResponse>((resolve) => {
			const t = setInterval(() => {
				const last = w.all[w.all.length - 1];
				if (last?.type === 'frame' && last.stable) {
					clearInterval(t);
					resolve(last);
				}
			}, 10);
		});
		if (stable.type !== 'frame') throw new Error('no frame');
		expect(stable.x.length).toBe(n);
		expect([...stable.x, ...stable.y].every(Number.isFinite)).toBe(true);
		const count = w.all.length;
		await new Promise((r) => setTimeout(r, 60));
		// At rest: nothing more is sent.
		expect(w.all.length).toBe(count);
		// A reheat starts it again.
		w.send({ type: 'reheat', alpha: 0.5 });
		await new Promise((r) => setTimeout(r, 60));
		expect(w.all.length).toBeGreaterThan(count);
		w.send({ type: 'stop' });
	});

	it('runs in 3D too and sends the third coordinate', async () => {
		const w = await worker();
		const ready = w.next('ready');
		w.send({ type: 'init', engineWasm: wasm });
		await ready;
		const n = 20;
		const rows = Uint32Array.from({ length: n }, (_, i) => i);
		const cols = Uint32Array.from({ length: n }, (_, i) => (i + 1) % n);
		const before = w.all.length;
		w.send({ type: 'start', setup: { n, dims: 3, edges: { rows, cols, weights: new Float32Array(n).fill(1) }, frames: false } });
		const frame = await new Promise<PhysicsResponse>((resolve) => {
			const t = setInterval(() => {
				const last = w.all[w.all.length - 1];
				if (w.all.length > before && last?.type === 'frame' && last.stable) {
					clearInterval(t);
					resolve(last);
				}
			}, 10);
		});
		if (frame.type !== 'frame') throw new Error('no frame');
		expect(frame.z?.length).toBe(n);
		expect(new Set([...frame.z!].map((v) => Math.round(v))).size).toBeGreaterThan(1);
		w.send({ type: 'stop' });
	});
});
