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
export declare class PhysicsClient {
    private readonly worker;
    private ready;
    private resolveReady;
    private rejectReady;
    private listener;
    private errorListener;
    constructor(worker: PhysicsWorkerLike);
    init(engineWasm: BufferSource): Promise<void>;
    onFrame(listener: (frame: PhysicsFrame) => void): void;
    onError(listener: (message: string) => void): void;
    /** Starts (or restarts) a simulation; the arrays are copied. */
    start(setup: PhysicsSetup): void;
    setParams(params: Partial<ForceParams>): void;
    setForces(forces: Partial<ExtraForces>): void;
    setAnchors(x: Float32Array, y: Float32Array, z?: Float32Array): void;
    pin(i: number, x: number, y: number, z?: number): void;
    unpin(i: number): void;
    reheat(alpha?: number): void;
    freeze(): void;
    stop(): void;
    terminate(): void;
}
//# sourceMappingURL=client.d.ts.map