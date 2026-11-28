/**
 * Packing of the connected components of a layout: a force layout pushes disconnected groups
 * and isolated notes far apart, which leaves empty space when the view fits everything. Each
 * component keeps its own shape; the components are placed in rows (largest first) whose width
 * follows the aspect ratio of the view, `gap` apart.
 */
export interface Components {
    /** Component of each node, numbered in order of first appearance. */
    labels: Int32Array;
    count: number;
}
export declare function components(n: number, rows: Uint32Array, cols: Uint32Array): Components;
/** Positions with each component moved into a compact arrangement (one offset per component). */
export declare function packComponents(xs: Float32Array, ys: Float32Array, c: Components, aspect: number, gap: number): {
    x: Float32Array;
    y: Float32Array;
    dx: Float64Array;
    dy: Float64Array;
};
//# sourceMappingURL=pack.d.ts.map