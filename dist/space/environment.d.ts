import { type Orbit, type SpaceProjection, type Vec3 } from './camera3d.js';
export interface GroundPlane {
    y: number;
    spacing: number;
}
/** Bounds used to keep the light's shadow camera fixed while the user moves the view. */
export declare function shadowBounds(xs: Float32Array, ys: Float32Array, zs: Float32Array): {
    center: Vec3;
    span: number;
} | null;
/** Height and grid spacing for an infinite plane below the current 3D positions. */
export declare function groundPlane(xs: Float32Array, ys: Float32Array, zs: Float32Array): GroundPlane | null;
/** Tests whether the plane lies between the near clipping plane and a projected point. */
export declare function groundOccluder(plane: GroundPlane, orbit: Orbit, projection: SpaceProjection): (point: Vec3) => boolean;
/** Reproducible, evenly distributed stars on a sphere centred on the camera. */
export declare function starField(count?: number): Float32Array;
//# sourceMappingURL=environment.d.ts.map