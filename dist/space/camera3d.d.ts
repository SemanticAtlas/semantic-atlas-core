/**
 * Orbit camera of the 3D space: a target, a distance, a yaw and a pitch, perspective projection.
 * Column-major 4 × 4 matrices (WebGL convention). Pure, tested without a browser.
 */
export type Vec3 = [number, number, number];
export interface Orbit {
    target: Vec3;
    distance: number;
    /** Rotation around the vertical axis (radians). */
    yaw: number;
    /** Elevation, clamped to ±89° (radians). */
    pitch: number;
    /** Vertical field of view (radians). */
    fov: number;
    width: number;
    height: number;
}
export declare const MAX_PITCH: number;
export declare function orbitEye(o: Orbit): Vec3;
/** Unit vectors of the camera: right, up and forward (towards the target). */
export declare function cameraAxes(o: Orbit): {
    right: Vec3;
    up: Vec3;
    forward: Vec3;
};
export type SpaceProjection = 'perspective' | 'orthographic';
/** Projection × view matrix (column-major Float32Array of 16). */
export declare function viewProjection(o: Orbit, projection?: SpaceProjection): Float32Array;
/** Screen position (pixels, y down) and depth (0 near to 1 far) of a world point. */
export declare function project(m: Float32Array, p: readonly [number, number, number], width: number, height: number): {
    x: number;
    y: number;
    depth: number;
    visible: boolean;
};
/** The orbit (same angles) that shows every point: centred on their bounding sphere. */
export declare function fitOrbit(xs: Float32Array, ys: Float32Array, zs: Float32Array, o: Orbit): Orbit;
//# sourceMappingURL=camera3d.d.ts.map