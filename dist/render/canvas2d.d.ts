/**
 * Canvas 2D drawing of a node-link graph. Shapes, not only colours, tell the edge kinds apart:
 * links are solid, embeds dashed, property links dotted.
 */
import type { LinkLayer } from '../model/graph.js';
import { type Camera } from './camera.js';
import type { Theme } from './theme.js';
export interface GraphScene {
    cam: Camera;
    xs: Float32Array;
    ys: Float32Array;
    labels: readonly string[];
    degrees: readonly number[];
    rows: Uint32Array;
    cols: Uint32Array;
    kinds: readonly LinkLayer[];
    /** Selected node, or -1. */
    selected: number;
    hovered: number;
    /** Node the local graph is centred on, or -1. */
    focus: number;
    /** Nodes highlighted with the selection (its neighbours). */
    highlighted: ReadonlySet<number>;
    theme: Theme;
    pixelRatio: number;
}
export declare const nodeRadius: (degree: number) => number;
export declare function drawGraph(ctx: CanvasRenderingContext2D, s: GraphScene): void;
//# sourceMappingURL=canvas2d.d.ts.map