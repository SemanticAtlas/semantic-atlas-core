import { type CenterOptions, type RestoreOptions, type ViewState } from '../render/view-state.js';
export interface SpaceNode {
    id: string;
    label: string;
    x: number;
    y: number;
    z: number;
    /** CSS colour (#rrggbb). */
    colour: string;
    size: number;
}
export interface SpaceData {
    nodes: SpaceNode[];
    edges: {
        a: number;
        b: number;
    }[];
    areas?: {
        name: string;
        members: number[];
    }[];
}
export interface SpaceLabels {
    canvas: string;
    noWebgl: string;
    shown: (shown: number, total: number) => string;
    selected: (label: string) => string;
}
export declare const DEFAULT_SPACE_LABELS: SpaceLabels;
export interface SpaceOptions {
    labels: Partial<SpaceLabels>;
    onSelect: (id: string | null) => void;
    onOpen: (id: string) => void;
    /** Called after a change of camera or selection made by the user or `centerOn` (debounced). */
    onViewChange: (state: ViewState) => void;
    /** Moves the camera at once instead of smoothly. Defaults to the user's preference. */
    reducedMotion: boolean;
}
export declare const SPACE_CSS = "\n.sa-space { position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; }\n.sa-space-stage { position: relative; flex: 1 1 auto; min-height: 260px; }\n.sa-space-stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; }\n.sa-space-gl:focus-visible { outline: 2px solid var(--sa-accent, #7c3aed); outline-offset: 2px; }\n.sa-space-overlay { pointer-events: none; }\n.sa-space-status { margin: 0; font-size: 0.85em; }\n";
export declare class SpaceView {
    private readonly options;
    private readonly doc;
    private readonly root;
    private readonly canvas;
    private readonly overlay;
    private readonly status;
    private readonly labels;
    private readonly cleanups;
    private data;
    private xs;
    private ys;
    private zs;
    private orbit;
    private fitted;
    private gl;
    private theme;
    private selected;
    private hovered;
    private drag;
    private frame;
    private disposed;
    private readonly viewChange;
    private moveFrame;
    constructor(container: HTMLElement, options?: Partial<SpaceOptions>);
    /** False when WebGL 2 is not available (a message is shown instead). */
    supported(): boolean;
    setData(data: SpaceData): void;
    /** Positions computed elsewhere, frame after frame (3D physics). */
    setLivePositions(xs: Float32Array, ys: Float32Array, zs: Float32Array): void;
    fitAll(): void;
    select(id: string | null): void;
    /** Orbit camera and selection, as they are now. */
    getViewState(): ViewState;
    /**
     * Restores a state from `getViewState`: the selection (an unknown note selects nothing), then
     * the camera as given. Throws `ViewStateError` for a state of another kind or version.
     */
    setViewState(state: ViewState, options?: RestoreOptions): void;
    /** Selects a note and turns the orbit around it; false, changing nothing, for an unknown note. */
    centerOn(id: string, options?: CenterOptions): boolean;
    /** Sets the orbit, smoothly unless motion is reduced. */
    private moveOrbit;
    refreshTheme(): void;
    notifyResize(): void;
    dispose(): void;
    private initGl;
    private attribute;
    private positionsArray;
    private lineArrays;
    /** Sends everything to the GPU (after setData or a restored context). */
    private upload;
    private uploadPositions;
    private requestDraw;
    private resize;
    private draw;
    /** Cluster names (facing the camera, fading with distance) and the focused labels. */
    private drawOverlay;
    private rotate;
    private zoom;
    /** Moves the target in the screen plane (pixels). */
    private pan;
    /** Flies forward (towards the target direction) by a share of the distance. */
    private fly;
    private pick;
    private announce;
    private selectIndex;
    private onKey;
    private el;
    private listen;
}
//# sourceMappingURL=view.d.ts.map