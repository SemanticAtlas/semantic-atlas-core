/** 2D camera: world centre, zoom, and the size of the drawing area in CSS pixels. */
export interface Camera {
    x: number;
    y: number;
    scale: number;
    width: number;
    height: number;
}
export declare const MIN_SCALE: number;
export declare const MAX_SCALE = 64;
export declare const clampScale: (s: number) => number;
export declare function worldToScreen(cam: Camera, x: number, y: number): {
    x: number;
    y: number;
};
export declare function screenToWorld(cam: Camera, sx: number, sy: number): {
    x: number;
    y: number;
};
/** Zooms by `factor` keeping the world point under (sx, sy) in place. */
export declare function zoomAt(cam: Camera, sx: number, sy: number, factor: number): Camera;
export interface Margins {
    top: number;
    right: number;
    bottom: number;
    left: number;
}
/** Camera showing every point inside the area, `margin` pixels from its edges (one value or one per side). */
export declare function fitCamera(xs: Float32Array, ys: Float32Array, width: number, height: number, margin: number | Margins): Camera;
//# sourceMappingURL=camera.d.ts.map