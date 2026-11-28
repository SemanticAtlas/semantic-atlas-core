/** Messages between the main thread and the physics worker. */
import type { ExtraForces, ForceParams } from '@semanticatlas/engine';
import type { PhysicsTriplets } from './graph.js';
export interface PhysicsSetup {
    n: number;
    /** 2 (default) or 3 dimensions. */
    dims?: 2 | 3;
    /** Simulated edges (see `physicsEdges`); weights are stiffnesses. */
    edges: PhysicsTriplets;
    /** Group of each node, for cohesion. */
    groups?: Uint32Array;
    /** Target of each node, for anchoring (a projection). */
    anchors?: {
        x: Float32Array;
        y: Float32Array;
        z?: Float32Array;
    };
    /** Starting positions (a projection, or the previous layout). */
    positions?: {
        x: Float32Array;
        y: Float32Array;
        z?: Float32Array;
    };
    params?: Partial<ForceParams>;
    forces?: Partial<ExtraForces>;
    seed?: number;
    /** Send positions while moving (false: only the stable state, for reduced motion). */
    frames: boolean;
}
export type PhysicsRequest = {
    type: 'init';
    engineWasm: BufferSource;
} | {
    type: 'start';
    setup: PhysicsSetup;
} | {
    type: 'params';
    params: Partial<ForceParams>;
} | {
    type: 'forces';
    forces: Partial<ExtraForces>;
} | {
    type: 'anchors';
    x: Float32Array;
    y: Float32Array;
    z?: Float32Array;
} | {
    type: 'pin';
    i: number;
    x: number;
    y: number;
    z?: number;
} | {
    type: 'unpin';
    i: number;
} | {
    type: 'reheat';
    alpha: number;
} | {
    type: 'freeze';
} | {
    type: 'stop';
};
export type PhysicsResponse = {
    type: 'ready';
} | {
    type: 'frame';
    x: Float32Array;
    y: Float32Array; /** In 3D only. */
    z?: Float32Array;
    alpha: number;
    stable: boolean;
} | {
    type: 'error';
    message: string;
};
//# sourceMappingURL=protocol.d.ts.map