/**
 * Canvas 2D drawing of a node-link graph. Shapes, not only colours, tell the edge kinds apart:
 * links are solid, embeds dashed, property links dotted, links to notes that do not exist yet
 * dash-dotted, towards hollow "ghost" nodes.
 */
import type { LinkLayer } from '../model/graph.js';
import { type Camera } from './camera.js';
import type { Theme } from './theme.js';
export interface GraphOverlay {
    a: number;
    b: number;
    kind: 'semantic' | 'suggested';
}
export interface GraphScene {
    cam: Camera;
    xs: Float32Array;
    ys: Float32Array;
    labels: readonly string[];
    degrees: readonly number[];
    rows: Uint32Array;
    cols: Uint32Array;
    kinds: readonly (LinkLayer | 'unresolved')[];
    /** Undirected overlays, independent of the explicit links and their layout. */
    overlays?: readonly GraphOverlay[];
    /** Notes that do not exist yet (ghosts): drawn hollow and faded. */
    ghosts: ReadonlySet<number>;
    /** Selected node, or -1. */
    selected: number;
    hovered: number;
    /** Node the local graph is centred on, or -1. */
    focus: number;
    /** Nodes highlighted with the selection (its neighbours). */
    highlighted: ReadonlySet<number>;
    /** Fill of each note (e.g. its group's colour); null or absent for the theme's. */
    colours?: readonly (string | null)[];
    /** Relative sizes in [0, 1]; absent or non-finite values use the link degree. */
    sizes?: readonly (number | null)[];
    /** Factor applied to every node radius (default 1). */
    nodeScale?: number;
    /** False limits labels to selected, focused and hovered nodes; true shows all without overlaps. */
    showAllLabels?: boolean;
    showArrows?: boolean;
    linkWidth?: number;
    /** Zoom threshold below which non-focused labels fade; zero disables fading. */
    labelFade?: number;
    theme: Theme;
    pixelRatio: number;
}
export declare const nodeRadius: (degree: number) => number;
/** Radius of a node: from its relative size in [0, 1] when finite, else from its link degree, times `scale`. */
export declare function graphNodeRadius(node: {
    degree: number;
    size?: number | null;
    scale?: number;
}): number;
/**
 * Clears the whole bitmap of the canvas, then draws in CSS pixels. Clearing only the camera's
 * rectangle would leave old frames below it when the canvas is larger than the camera.
 */
export declare function clearCanvas(ctx: CanvasRenderingContext2D, ratio: number, cam: {
    width: number;
    height: number;
}): void;
export declare function drawGraph(ctx: CanvasRenderingContext2D, s: GraphScene): void;
//# sourceMappingURL=canvas2d.d.ts.map