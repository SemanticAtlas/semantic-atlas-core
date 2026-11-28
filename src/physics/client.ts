/**
 * Main-thread client of the physics worker. Frames arrive as they are computed; `onFrame` gets
 * the latest positions (the host draws them at its own pace, with requestAnimationFrame).
 */
import type { ExtraForces, ForceParams } from '@semanticatlas/engine';
import type { PhysicsRequest, PhysicsResponse, PhysicsSetup } from './protocol.js';

export interface PhysicsWorkerLike {
	postMessage(message: PhysicsRequest, transfer?: Transferable[]): void;
	addEventListener(type: 'message', listener: (event: MessageEvent<PhysicsResponse>) => void): void;
	addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
	terminate(): void;
}

export interface PhysicsFrame {
	x: Float32Array;
	y: Float32Array;
	/** In 3D only. */
	z?: Float32Array;
	alpha: number;
	stable: boolean;
}

export class PhysicsClient {
	private ready: Promise<void> | null = null;
	private resolveReady: (() => void) | null = null;
	private rejectReady: ((e: Error) => void) | null = null;
	private listener: ((frame: PhysicsFrame) => void) | null = null;
	private errorListener: ((message: string) => void) | null = null;

	constructor(private readonly worker: PhysicsWorkerLike) {
		worker.addEventListener('message', (event) => {
			const m = event.data;
			if (m.type === 'ready') this.resolveReady?.();
			else if (m.type === 'frame') this.listener?.(m.z ? { x: m.x, y: m.y, z: m.z, alpha: m.alpha, stable: m.stable } : { x: m.x, y: m.y, alpha: m.alpha, stable: m.stable });
			else {
				this.rejectReady?.(new Error(m.message));
				this.errorListener?.(m.message);
			}
		});
		worker.addEventListener('error', (event) => {
			const message = event.message || 'Physics worker crashed';
			this.rejectReady?.(new Error(message));
			this.errorListener?.(message);
		});
	}

	init(engineWasm: BufferSource): Promise<void> {
		this.ready ??= new Promise<void>((resolve, reject) => {
			this.resolveReady = resolve;
			this.rejectReady = reject;
			this.worker.postMessage({ type: 'init', engineWasm });
		});
		return this.ready;
	}

	onFrame(listener: (frame: PhysicsFrame) => void): void {
		this.listener = listener;
	}

	onError(listener: (message: string) => void): void {
		this.errorListener = listener;
	}

	/** Starts (or restarts) a simulation; the arrays are copied. */
	start(setup: PhysicsSetup): void {
		this.worker.postMessage({ type: 'start', setup });
	}

	setParams(params: Partial<ForceParams>): void {
		this.worker.postMessage({ type: 'params', params });
	}

	setForces(forces: Partial<ExtraForces>): void {
		this.worker.postMessage({ type: 'forces', forces });
	}

	setAnchors(x: Float32Array, y: Float32Array, z?: Float32Array): void {
		this.worker.postMessage(z ? { type: 'anchors', x, y, z } : { type: 'anchors', x, y });
	}

	pin(i: number, x: number, y: number, z?: number): void {
		this.worker.postMessage(z === undefined ? { type: 'pin', i, x, y } : { type: 'pin', i, x, y, z });
	}

	unpin(i: number): void {
		this.worker.postMessage({ type: 'unpin', i });
	}

	reheat(alpha = 1): void {
		this.worker.postMessage({ type: 'reheat', alpha });
	}

	freeze(): void {
		this.worker.postMessage({ type: 'freeze' });
	}

	stop(): void {
		this.worker.postMessage({ type: 'stop' });
	}

	terminate(): void {
		this.worker.terminate();
		this.listener = null;
	}
}
