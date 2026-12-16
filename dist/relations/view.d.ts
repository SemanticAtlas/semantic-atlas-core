/**
 * "Relations" view: the graph of explicit links between notes, laid out by the engine's force
 * simulation and drawn on a canvas, with an equivalent table of links for keyboard and
 * screen-reader users.
 *
 * Framework-free and application-neutral: the host gives the atlas, the data, the labels in its
 * language, and receives `onOpen(id)`. `defineRelationsElement` wraps it as `<sa-relations>`.
 */
import type { Atlas, ForceParams } from '../atlas.js';
import type { EdgeInput } from '../model/contract.js';
import type { LinkLayer } from '../model/graph.js';
import { type GraphOverlay } from '../render/canvas2d.js';
import { type Theme } from '../render/theme.js';
import { type PaletteName } from '../map/view.js';
import { type CenterOptions, type RestoreOptions, type ViewState } from '../render/view-state.js';
export interface RelationsNode {
    id: string;
    label: string;
    /** Group (cluster) of the note: drawn in the colour `colourOf(group)`, as in `<sa-map>`. */
    group?: number;
    /** Overrides the group colour; null uses the theme colour. */
    colour?: string | null;
    /** Relative size in [0, 1], like the explorer. Absent or non-finite uses link degree. */
    size?: number;
    /** Human-readable values for the accessible table. */
    colourLabel?: string;
    sizeLabel?: string;
}
export type RelationsNodeStyle = Pick<RelationsNode, 'id' | 'colour' | 'size' | 'colourLabel' | 'sizeLabel'>;
export interface RelationsData {
    nodes: RelationsNode[];
    edges: EdgeInput[];
    /** Names of the groups, shown in the table and when hovering a note. */
    groups?: {
        id: number;
        name: string;
    }[];
    /** Undirected overlays; neither changes the explicit links or their layout. */
    overlays?: {
        from: string;
        to: string;
        kind: GraphOverlay['kind'];
    }[];
}
export interface RelationsLabels {
    /** Caption of the table of links. */
    list: string;
    note: string;
    outgoing: string;
    incoming: string;
    /** Accessible name of the canvas. */
    canvas: string;
    /** Status line, e.g. "4 notes, 2 links, 1 unresolved link". */
    summary: (notes: number, links: number, unresolved: number) => string;
    /** Announced when a note is selected from the keyboard. */
    selected: (label: string) => string;
    /** Appended to the name of a note that does not exist yet, e.g. "(not created)". */
    unresolvedNote: string;
    /** Header of the group column (shown when the notes have groups). */
    group: string;
    semantic: string;
    suggested: string;
    colour: string;
    size: string;
}
/** Extra information given with `onOpen` / `sa-open` for a note that does not exist yet. */
export interface OpenInfo {
    unresolved: true;
}
export declare const DEFAULT_LABELS: RelationsLabels;
/** How the link graph places its notes, see `RelationsView.setLayout`. */
export type RelationsLayout = 'force' | 'static' | 'given';
export interface RelationsViewOptions {
    labels: Partial<RelationsLabels>;
    /** `info` is given only for a note that does not exist yet (a ghost). */
    onOpen: (id: string, info?: OpenInfo) => void;
    /** Draws the targets of unresolved links as ghost notes. Off by default. */
    showUnresolved: boolean;
    /** Computes the layout off screen and only draws the stable result. Defaults to the user's preference. */
    reducedMotion: boolean;
    layers: readonly LinkLayer[];
    params: Partial<ForceParams>;
    seed: number;
    /**
     * Places disconnected groups and isolated notes next to each other when that shows the
     * notes clearly larger (default true), instead of the far places the forces push them to.
     */
    pack: boolean;
    /** Called after a change of camera, selection or focus made by the user or `centerOn` (debounced). */
    onViewChange: (state: ViewState) => void;
}
/** Stylesheet for the view; class names are prefixed with `sa-`. */
export declare const RELATIONS_CSS = "\n.sa-relations { display: flex; flex-direction: column; gap: 0.5rem; height: 100%; min-height: 0; }\n.sa-relations-canvas { display: block; flex: 1 1 auto; width: 100%; min-height: 240px; touch-action: none; border-radius: 4px; background: var(--sa-background, transparent); }\n.sa-relations-canvas-pointer { cursor: pointer; }\n.sa-relations-canvas:focus-visible { outline: 2px solid var(--sa-accent, #7c3aed); outline-offset: 2px; }\n.sa-relations-status { margin: 0; font-size: 0.85em; }\n.sa-relations-list { overflow: auto; max-height: 40%; }\n.sa-relations-list table { border-collapse: collapse; width: 100%; font-size: 0.9em; }\n.sa-relations-list caption { text-align: start; font-weight: 600; padding: 0.25rem 0; }\n.sa-relations-list th, .sa-relations-list td { text-align: start; vertical-align: top; padding: 0.15rem 0.4rem; }\n.sa-relations-list button { font: inherit; color: inherit; background: none; border: none; padding: 0.2rem 0.1rem; min-height: 24px; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }\n.sa-relations-list button.sa-relations-ghost { font-style: italic; opacity: 0.8; }\n.sa-relations-list button:focus-visible { outline: 2px solid var(--sa-accent, #7c3aed); }\n";
export declare class RelationsView {
    private readonly container;
    private readonly atlas;
    private readonly doc;
    private readonly root;
    private readonly canvas;
    private readonly status;
    private readonly tbody;
    private readonly groupHeader;
    private readonly headRow;
    private readonly labels;
    private readonly options;
    private readonly cleanups;
    private data;
    private graph;
    private focusId;
    private depth;
    /** Global indices of the visible notes, in data order. */
    private visible;
    /** Notes drawn: the visible notes, then the ghosts. */
    private items;
    /** Room kept to the right of the layout for labels, measured once per data change. */
    private labelSpace;
    private triplets;
    private overlays;
    /** Weight of the semantic overlays in the layout, 0 (none) to 1 (a written link's). */
    private semantic;
    private localAdjacency;
    private degrees;
    private sim;
    /** Drawn positions: the simulation's, with each component moved by its packing offset. */
    private xs;
    private ys;
    private simX;
    private simY;
    private comps;
    private offX;
    private offY;
    /** Whether the packed arrangement is in use (it is only when it shows the notes larger). */
    private packed;
    private cam;
    private userMovedCamera;
    private selected;
    private hovered;
    /** Fill of each drawn note: its group's colour, or null for the theme's. */
    private colours;
    private sizes;
    private scale;
    private paletteName;
    private display;
    private layout;
    /** Positions chosen by the host for the given layout, by note id. */
    private given;
    private theme;
    private frame;
    private disposed;
    private pointer;
    private readonly viewChange;
    private cancelMove;
    constructor(container: HTMLElement, atlas: Atlas, options?: Partial<RelationsViewOptions>);
    /** Replaces the notes and links shown. */
    setData(data: RelationsData): void;
    /** Changes overlays without restarting the layout or changing the camera and selection. */
    setOverlays(overlays: NonNullable<RelationsData['overlays']>): void;
    /**
     * Strength of the semantic overlays in the layout, from 0 (the default: they do not move
     * the notes) to 1 (as strong as a written link). Changing it goes on from where the notes
     * are, keeping the camera and the selection; at 0 only the written links lay the notes out.
     */
    setSemanticForce(strength: number): void;
    semanticForce(): number;
    /** Replaces node styles without restarting the layout or changing the camera and selection. */
    setNodeStyles(styles: readonly RelationsNodeStyle[]): void;
    /** Shows only the notes within `depth` links of `id`; `null` shows everything. */
    /** Multiplies every node radius by `scale` (0.25 to 4; 1 by default), without moving the notes. */
    setNodeScale(scale: number): void;
    nodeScale(): number;
    /** Update graph drawing without restarting the layout or changing the camera. */
    setDisplay(display: {
        showAllLabels: boolean;
        showArrows: boolean;
        linkWidth: number;
        labelFade?: number;
    }): void;
    /**
     * Switch layout without changing the selected note: `force` (links), `static` (radial, by
     * folder) or `given` (the positions of `setGivenPositions`, for example by meaning). Between
     * `force` and `given` the notes move from where they are.
     */
    setLayout(layout: RelationsLayout): void;
    layoutMode(): RelationsLayout;
    /**
     * Positions of the given layout, by note id, in any unit: they are scaled to the graph.
     * Notes without one stand in a column to the right. Without any, the given layout is the
     * force layout.
     */
    setGivenPositions(positions: ReadonlyMap<string, readonly [number, number]>): void;
    setFocus(id: string | null, depth?: number): void;
    /** Re-reads the colours (call it when the theme changes). */
    refreshTheme(): void;
    /** Colours in use (read from the CSS custom properties). */
    currentTheme(): Theme;
    /** Re-measures the canvas and re-reads the colours (also done automatically on resize). */
    notifyResize(): void;
    isAnimating(): boolean;
    /** Copy of the positions of the visible notes (in the order of the table). */
    positions(): {
        x: Float32Array;
        y: Float32Array;
    };
    /** Camera, selection, focus and depth, as they are now. */
    getViewState(): ViewState;
    /**
     * Restores a state from `getViewState`: focus and depth (an unknown focus shows every note),
     * then the selection (an unknown or hidden note selects nothing), then the camera as given.
     * Throws `ViewStateError` for a state of another kind or version.
     */
    setViewState(state: ViewState, options?: RestoreOptions): void;
    /**
     * Selects a visible note and centres the view on it, keeping the focus and depth. Returns
     * false, and changes nothing, when the note is not shown.
     */
    centerOn(id: string, options?: CenterOptions): boolean;
    /** Colour of a group's notes in the palette chosen (`muted`, as in `<sa-map>`, by default), for a legend. */
    groupColour(group: number): string;
    /** Palette of the groups' colours; an unknown name gives `muted`. The notes do not move. */
    setPalette(name: PaletteName): void;
    palette(): PaletteName;
    dispose(): void;
    private rebuild;
    private updateNodeStyles;
    private updateOverlays;
    private restartSimulation;
    /** Semantic overlays that take part in the layout: none while their force is 0. */
    private semanticPairs;
    /** Components to pack, joined by the written links and the semantic overlays in the layout. */
    private resetComponents;
    private newSimulation;
    /** Rebuilds the forces and goes on from where the notes are drawn, keeping the camera. */
    private continueSimulation;
    /** Whether the given layout is in use and places at least one drawn note. */
    private givenActive;
    /** In the given layout, springs every note to its target, the other forces fading. */
    private applyAnchors;
    /**
     * Reads the simulation's positions and packs the components. While it moves, the offsets
     * follow their target smoothly (no jumps when the packing changes); `snap` sets them at once.
     */
    private readPositions;
    private renderTable;
    private hasGroups;
    private groupName;
    private openButton;
    private openItem;
    private renderStatus;
    private startLoop;
    private stopLoop;
    private reheat;
    private resize;
    private fit;
    /** Camera showing every note. */
    private fittedCamera;
    /** Index of a shown note (not a ghost), or -1. */
    private indexOfNote;
    private selectedId;
    /** Sets the camera (the user's from then on), smoothly unless motion is reduced. */
    private moveCamera;
    /** Width of the longest label in pixels (estimated when the canvas cannot measure text). */
    private measureLabels;
    private draw;
    private local;
    private pick;
    private onPointerDown;
    private onPointerMove;
    private onPointerUp;
    private onPointerCancel;
    private onDoubleClick;
    private onWheel;
    private onKeyDown;
    private select;
    private setHovered;
    private open;
    private el;
    private listen;
}
export interface RelationsElement extends HTMLElement {
    atlas: Atlas | null;
    data: RelationsData;
    labels: Partial<RelationsLabels>;
    /** Note the local graph is centred on, or null for the whole graph. */
    focusNote: string | null;
    depth: number;
    reducedMotion: boolean | undefined;
    /** Draws notes that do not exist yet as ghosts; read when the element is first rendered. */
    showUnresolved: boolean;
    /** Replaces overlays without restarting the layout. */
    setOverlays(overlays: NonNullable<RelationsData['overlays']>): void;
    /** Replaces node styles without restarting the layout. */
    setNodeStyles(styles: readonly RelationsNodeStyle[]): void;
    /** Factor applied to every node radius (0.25 to 4; 1 by default). */
    nodeScale: number;
    /** Strength of the semantic overlays in the layout (0 to 1; 0 by default, they move nothing). */
    semanticForce: number;
    /** `force` (default), `static` or `given`, see `RelationsView.setLayout`. */
    layout: RelationsLayout;
    /** Positions of the `given` layout, by note id. */
    givenPositions: ReadonlyMap<string, readonly [number, number]>;
    refreshTheme(): void;
    /** State of the view now (null before it is first rendered). */
    getViewState(): ViewState | null;
    /** Restores a state (kept until the view is rendered if it is not yet). */
    setViewState(state: ViewState, options?: RestoreOptions): void;
    /** Selects and centres a shown note; false if it is not shown. */
    centerOn(id: string, options?: CenterOptions): boolean;
    /** Colour of a group's notes, for a legend. */
    groupColour(group: number): string;
    /** Palette of the groups' colours (`muted` by default), see `PALETTES`. */
    palette: PaletteName;
}
/**
 * Defines `<sa-relations>` in `registry` (each window has its own registry). The element
 * renders in its shadow root and dispatches `sa-open` (detail `{ id }`) when a note is opened,
 * and `sa-viewchange` (detail: the `ViewState`) after the user moved the camera or selected a note.
 * Does nothing if the name is already defined.
 */
export declare function defineRelationsElement(registry: CustomElementRegistry, name?: string, Base?: typeof HTMLElement): void;
//# sourceMappingURL=view.d.ts.map