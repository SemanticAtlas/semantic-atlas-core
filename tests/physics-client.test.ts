import { describe, expect, it } from 'vitest';
import { PhysicsClient, type PhysicsFrame, type PhysicsWorkerLike } from '../src/physics/client';
import type { PhysicsRequest, PhysicsResponse } from '../src/physics/protocol';

const fake = () => {
	const sent: PhysicsRequest[] = [];
	const listeners: { message: ((e: MessageEvent<PhysicsResponse>) => void)[]; error: ((e: ErrorEvent) => void)[] } = { message: [], error: [] };
	const emit = (m: PhysicsResponse) => {
		for (const l of listeners.message) l({ data: m } as MessageEvent<PhysicsResponse>);
	};
	const worker: PhysicsWorkerLike = {
		postMessage(m: PhysicsRequest) {
			sent.push(m);
			if (m.type === 'init') queueMicrotask(() => { emit({ type: 'ready' }); });
		},
		addEventListener(type: 'message' | 'error', l: never) {
			(listeners[type] as unknown[]).push(l);
		},
		terminate() {},
	};
	return { worker, sent, emit };
};

describe('PhysicsClient', () => {
	it('initialises once, sends the commands and forwards the frames', async () => {
		const { worker, sent, emit } = fake();
		const client = new PhysicsClient(worker);
		await Promise.all([client.init(new ArrayBuffer(0)), client.init(new ArrayBuffer(0))]);
		expect(sent.filter((m) => m.type === 'init').length).toBe(1);
		const frames: PhysicsFrame[] = [];
		client.onFrame((f) => frames.push(f));
		client.start({ n: 2, edges: { rows: new Uint32Array(0), cols: new Uint32Array(0), weights: new Float32Array(0) }, frames: true });
		client.setForces({ cohesion: 0.5 });
		client.pin(1, 3, 4);
		client.unpin(1);
		client.reheat();
		client.freeze();
		expect(sent.map((m) => m.type)).toEqual(['init', 'start', 'forces', 'pin', 'unpin', 'reheat', 'freeze']);
		emit({ type: 'frame', x: Float32Array.from([1, 2]), y: Float32Array.from([3, 4]), alpha: 0.5, stable: false });
		expect(frames).toHaveLength(1);
		expect(frames[0]!.alpha).toBe(0.5);
	});

	it('reports errors', async () => {
		const { worker, emit } = fake();
		const client = new PhysicsClient(worker);
		await client.init(new ArrayBuffer(0));
		const errors: string[] = [];
		client.onError((m) => errors.push(m));
		emit({ type: 'error', message: 'boom' });
		expect(errors).toEqual(['boom']);
	});
});
