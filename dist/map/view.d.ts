import { type CenterOptions, type RestoreOptions, type ViewState } from '../render/view-state.js';
export interface MapPoint {
    id: string;
    label: string;
    group: number;
    x: number;
    y: number;
    /** Relative size, 0 to 1 (e.g. relevance or centrality). */
    size: number;
}
export interface MapGroup {
    id: number;
    name: string;
    /** Agreement between clustering runs; below 0.6 the cluster is marked unstable. */
    stability?: number;
}
export interface MapData {
    points: MapPoint[];
    groups: MapGroup[];
}
export interface MapLabels {
    table: string;
    legend: string;
    canvas: string;
    unstable: string;
    /** Status line, e.g. "120 notes shown of 480". */
    shown: (shown: number, total: number) => string;
    selected: (label: string) => string;
}
export declare const DEFAULT_MAP_LABELS: MapLabels;
/**
 * Paul Tol's "muted" then "light" palettes (18 colours), chosen to stay distinguishable with
 * colour-blindness; beyond 18 clusters colours repeat. The cluster name is always drawn too,
 * so colour is never the only cue.
 */
export declare const PALETTE: readonly ["#CC6677", "#332288", "#DDCC77", "#117733", "#88CCEE", "#882255", "#44AA99", "#999933", "#AA4499", "#77AADD", "#EE8866", "#EEDD88", "#FFAABB", "#99DDFF", "#44BB99", "#BBCC33", "#AAAA00", "#DDDDDD"];
/**
 * Palettes of group colours, all chosen to stay distinguishable with colour-blindness:
 * `muted` (the default, `PALETTE`); `vibrant`, Paul Tol's vibrant palette, more saturated;
 * `okabe-ito`, Okabe and Ito's, with grey instead of black so that it shows on dark backgrounds.
 */
export declare const PALETTES: {
    readonly muted: readonly ["#CC6677", "#332288", "#DDCC77", "#117733", "#88CCEE", "#882255", "#44AA99", "#999933", "#AA4499", "#77AADD", "#EE8866", "#EEDD88", "#FFAABB", "#99DDFF", "#44BB99", "#BBCC33", "#AAAA00", "#DDDDDD"];
    readonly vibrant: readonly ["#EE7733", "#0077BB", "#33BBEE", "#EE3377", "#CC3311", "#009988", "#BBBBBB"];
    readonly 'okabe-ito': readonly ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7", "#999999"];
};
export type PaletteName = keyof typeof PALETTES;
export declare const isPaletteName: (name: unknown) => name is PaletteName;
/** Colour of a group in a palette (`muted` by default); colours repeat beyond its size. */
export declare const colourOf: (group: number, palette?: PaletteName) => string;
export interface MapViewOptions {
    labels: Partial<MapLabels>;
    onOpen: (id: string) => void;
    /** Called after a change of camera, selection or isolated cluster made by the user or `centerOn` (debounced). */
    onViewChange: (state: ViewState) => void;
    /** Moves the camera at once instead of smoothly. Defaults to the user's preference. */
    reducedMotion: boolean;
}
export declare const MAP_CSS = "\n.sa-map { display: flex; flex-direction: column; gap: 0.5rem; height: 100%; min-height: 0; }\n.sa-map-canvas { display: block; flex: 1 1 auto; width: 100%; min-height: 260px; touch-action: none; border-radius: 4px; }\n.sa-map-canvas:focus-visible { outline: 2px solid var(--sa-accent, #7c3aed); outline-offset: 2px; }\n.sa-map-legend { display: flex; flex-wrap: wrap; gap: 0.25rem 0.75rem; }\n.sa-map-legend button { display: inline-flex; align-items: center; gap: 0.35rem; font: inherit; background: none; border: 1px solid transparent; border-radius: 4px; padding: 0.15rem 0.35rem; min-height: 24px; cursor: pointer; color: inherit; }\n.sa-map-legend button[aria-pressed=\"true\"] { border-color: currentColor; }\n.sa-map-swatch { width: 0.8em; height: 0.8em; border-radius: 50%; flex: none; background: var(--sa-swatch); }\n.sa-map-status { margin: 0; font-size: 0.85em; }\n.sa-map-table { overflow: auto; max-height: 35%; }\n.sa-map-table h3 { font-size: 0.95em; margin: 0.5rem 0 0.2rem; }\n.sa-map-table ul { margin: 0; padding-left: 1.2rem; }\n.sa-map-table button { font: inherit; color: inherit; background: none; border: none; padding: 0.1rem; min-height: 24px; cursor: pointer; text-decoration: underline; }\n";
export declare class MapView {
    private readonly options;
    private readonly doc;
    private readonly root;
    private readonly canvas;
    private readonly legend;
    private readonly status;
    private readonly table;
    private readonly labels;
    private readonly cleanups;
    private data;
    private xs;
    private ys;
    private cam;
    private userMovedCamera;
    private filter;
    private isolated;
    private highlightedGroup;
    private hovered;
    private selected;
    private visible;
    private theme;
    private drag;
    private disposed;
    private readonly viewChange;
    private readonly motion;
    constructor(container: HTMLElement, options?: Partial<MapViewOptions>);
    setData(data: MapData): void;
    /** Shows only the notes whose title contains all the words of `text` (accents and case ignored). */
    setFilter(text: string): void;
    /** Shows one cluster alone, or every cluster with `null`. */
    isolate(group: number | null): void;
    /** Ids of the notes shown (filter and isolation applied). */
    visibleIds(): string[];
    refreshTheme(): void;
    notifyResize(): void;
    /** Camera, selection and isolated cluster, as they are now. */
    getViewState(): ViewState;
    /**
     * Restores a state from `getViewState`: the isolated cluster (an unknown one shows them all),
     * the selection (an unknown note selects nothing), then the camera as given. Throws
     * `ViewStateError` for a state of another kind or version.
     */
    setViewState(state: ViewState, options?: RestoreOptions): void;
    /** Selects a shown note and centres the view on it; false, changing nothing, if it is not shown. */
    centerOn(id: string, options?: CenterOptions): boolean;
    dispose(): void;
    private update;
    private renderLegend;
    private renderTable;
    private resize;
    private fit;
    /** Camera showing every note shown. */
    private fittedCamera;
    private radius;
    private draw;
    private count;
    private pick;
    private select;
    private onKey;
    private el;
    private listen;
    /** World coordinates under a screen point (for hosts adding their own interactions). */
    worldAt(sx: number, sy: number): {
        x: number;
        y: number;
    };
}
//# sourceMappingURL=view.d.ts.map