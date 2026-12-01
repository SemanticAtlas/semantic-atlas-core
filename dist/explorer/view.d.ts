import { type CenterOptions, type RestoreOptions, type ViewState } from '../render/view-state.js';
import type { LegendEntry } from './encode.js';
export type ExplorerEdgeKind = 'link' | 'embed' | 'property' | 'suggested';
export interface ExplorerNode {
    id: string;
    label: string;
    x: number;
    y: number;
    colour: string;
    /** Relative size, 0 to 1. */
    size: number;
}
export interface ExplorerEdge {
    a: number;
    b: number;
    kind: ExplorerEdgeKind;
}
export type ExplorerLegend = {
    type: 'categories';
    entries: LegendEntry[];
} | {
    type: 'scale';
    colours: readonly string[];
    minLabel: string;
    maxLabel: string;
    missing?: {
        label: string;
        colour: string;
    };
};
export interface ExplorerData {
    nodes: ExplorerNode[];
    edges: ExplorerEdge[];
    legend: ExplorerLegend;
    /** Names drawn at the centre of their members (clusters). */
    areas?: {
        name: string;
        members: number[]; /** Colour of the halo. */
        colour?: string;
    }[];
}
export interface ExplorerLabels {
    canvas: string;
    legend: string;
    shown: (shown: number, total: number) => string;
    selected: (label: string) => string;
}
export declare const DEFAULT_EXPLORER_LABELS: ExplorerLabels;
export interface ExplorerOptions {
    labels: Partial<ExplorerLabels>;
    /** The selection changed (null: cleared). */
    onSelect: (id: string | null) => void;
    /** The note under a mouse or pen changed (null: none). Does not change the selection. */
    onHover: (id: string | null) => void;
    onOpen: (id: string) => void;
    /** Above this number of edges, only those of the hovered or selected note are drawn. */
    maxEdges: number;
    /**
     * Nodes can be dragged (the view pans otherwise). `pin` is true with Shift or a long press:
     * the host keeps the node where it is dropped.
     */
    onNodeDrag: (index: number, x: number, y: number, phase: 'start' | 'move' | 'end', pin: boolean) => void;
    /** Double-click on an area name (for example, open the sub-map of a cluster). */
    onAreaOpen: (index: number) => void;
    /** A selected note highlights its direct neighbours (the edges drawn). */
    neighbourHighlight: boolean;
    /** Called after a change of camera or selection made by the user or `centerOn` (debounced). */
    onViewChange: (state: ViewState) => void;
    /** Moves the camera at once instead of smoothly. Defaults to the user's preference. */
    reducedMotion: boolean;
}
export declare const EXPLORER_CSS = "\n.sa-explorer { display: flex; flex-direction: column; gap: 0.5rem; height: 100%; min-height: 0; }\n.sa-explorer-canvas { display: block; flex: 1 1 auto; width: 100%; min-height: 260px; touch-action: none; }\n.sa-explorer-canvas-pointer { cursor: pointer; }\n.sa-explorer-canvas:focus-visible { outline: 2px solid var(--sa-accent, #7c3aed); outline-offset: 2px; }\n.sa-explorer-legend { display: flex; flex-wrap: wrap; gap: 0.25rem 0.75rem; align-items: center; }\n.sa-explorer-legend button { display: inline-flex; align-items: center; gap: 0.35rem; font: inherit; background: none; border: 1px solid transparent; border-radius: 4px; padding: 0.15rem 0.35rem; min-height: 24px; cursor: pointer; color: inherit; }\n.sa-explorer-legend button[aria-pressed=\"true\"] { border-color: currentColor; }\n.sa-explorer-swatch { width: 0.8em; height: 0.8em; border-radius: 50%; flex: none; background: var(--sa-swatch); }\n.sa-explorer-scale { display: inline-flex; height: 0.8em; width: 8em; }\n.sa-explorer-scale span { flex: 1; background: var(--sa-swatch); }\n.sa-explorer-status { margin: 0; font-size: 0.85em; }\n";
export declare class ExplorerView {
    private readonly doc;
    private readonly root;
    private readonly canvas;
    private readonly legendEl;
    private readonly status;
    private readonly labels;
    private readonly options;
    private readonly cleanups;
    private data;
    private xs;
    private ys;
    private cam;
    private userMovedCamera;
    private kinds;
    private filterWords;
    private isolatedEntry;
    private highlighted;
    private visible;
    private hovered;
    private selected;
    private path;
    private theme;
    private drag;
    private nodeDrag;
    private halo;
    /** Smoothed positions of the area names (world coordinates), while positions are live. */
    private labelAt;
    private smoothLabels;
    private areaBoxes;
    private hoveredArea;
    private frame;
    private animation;
    private disposed;
    private readonly viewChange;
    private readonly motion;
    constructor(container: HTMLElement, options?: Partial<ExplorerOptions>);
    /** Replaces everything; the selection is kept when its note is still there. */
    setData(data: ExplorerData): void;
    /** Moves the notes to new positions (same order), animated unless reduced motion is asked. */
    setPositions(xs: Float32Array, ys: Float32Array, animate?: boolean): void;
    /**
     * Positions computed elsewhere, frame after frame (the free physics): no animation and no
     * refit; drawn at the next animation frame; area names follow smoothly.
     */
    setLivePositions(xs: Float32Array, ys: Float32Array): void;
    /** Translucent halo of each area under its notes. */
    setHalo(on: boolean): void;
    /** Kinds of edges drawn. */
    setEdgeKinds(kinds: Iterable<ExplorerEdgeKind>): void;
    /** Shows only the notes whose title contains all the words of `text` (accents and case ignored). */
    setFilter(text: string): void;
    /** Highlights some notes (others are dimmed), or none with null. */
    highlight(indices: Iterable<number> | null): void;
    /** The path of a drift, drawn as a line through the notes. */
    setPath(ids: readonly string[]): void;
    select(id: string | null, options?: {
        centre?: boolean;
    }): void;
    selectedId(): string | null;
    /** Camera, selection and drift path, as they are now. */
    getViewState(): ViewState;
    /**
     * Restores a state from `getViewState`: the path and the selection (unknown notes are left
     * out), then the camera as given. Throws `ViewStateError` for a state of another kind or version.
     */
    setViewState(state: ViewState, options?: RestoreOptions): void;
    /** Selects a shown note and centres the view on it; false, changing nothing, if it is not shown. */
    centerOn(id: string, options?: CenterOptions): boolean;
    /** Ids of the notes shown (filter and legend isolation applied). */
    visibleIds(): string[];
    /** Shows every visible note. */
    fitAll(): void;
    refreshTheme(): void;
    notifyResize(): void;
    dispose(): void;
    private update;
    private setHovered;
    private announce;
    private renderLegend;
    private requestDraw;
    private stopAnimation;
    private resize;
    private fit;
    /** Camera showing every note shown. */
    private fittedCamera;
    /** Moves the camera to a note, smoothly unless reduced motion is asked. */
    private centreOn;
    /** Follows a note (drift): centres the camera on it and selects it. */
    follow(id: string): void;
    private radius;
    private draw;
    private pick;
    /** Index of the area whose name is under the pointer, or -1. */
    private pickArea;
    private centreOnArea;
    private selectIndex;
    private onKey;
    /** World coordinates under a screen point (for hosts adding their own interactions). */
    worldAt(sx: number, sy: number): {
        x: number;
        y: number;
    };
    private el;
    private listen;
}
export declare const EDGE_KINDS: readonly ExplorerEdgeKind[];
//# sourceMappingURL=view.d.ts.map