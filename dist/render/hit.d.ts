import type { Camera } from './camera.js';
/**
 * Index of the node nearest to the screen point (sx, sy) within `radius` pixels, or -1.
 * `visible` restricts the candidates.
 */
export declare function pickNode(xs: Float32Array, ys: Float32Array, cam: Camera, sx: number, sy: number, radius: number, visible?: (i: number) => boolean): number;
//# sourceMappingURL=hit.d.ts.map