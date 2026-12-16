/**
 * "Relations" view: the graph of explicit links between notes, laid out by the engine's force
 * simulation and drawn on a canvas, with an equivalent table of links for keyboard and
 * screen-reader users.
 *
 * Framework-free and application-neutral: the host gives the atlas, the data, the labels in its
 * language, and receives `onOpen(id)`. `defineRelationsElement` wraps it as `<sa-relations>`.
 */
import type { Atlas, ForceParams, Simulation } from '../atlas.js';
import type { EdgeInput } from '../model/contract.js';
import type { LinkGraph, LinkLayer } from '../model/graph.js';
import { drawGraph, type GraphOverlay } from '../render/canvas2d.js';
import { givenTargets } from './given-layout.js';
import { relationsStaticLayout } from './static-layout.js';
import { clampScale, fitCamera, keepSize, screenToWorld, zoomAt, type Camera } from '../render/camera.js';
import { components, packComponents, type Components } from '../render/pack.js';
import { pickNode } from '../render/hit.js';
import { readTheme, type Theme } from '../render/theme.js';
import { colourOf, isPaletteName, type PaletteName } from '../map/view.js';
import {
	VIEW_CHANGE_DELAY_MS,
	animateCamera,
	cameraFromState,
	cameraState,
	checkViewState,
	debounced,
	type Camera2DState,
	type CenterOptions,
	type RestoreOptions,
	type ViewState,
} from '../render/view-state.js';
import { installPinch, pinchCamera } from '../render/pinch.js';
import { ALL_LAYERS, adjacency, inducedTriplets, neighbourhood, type Triplets } from './neighbourhood.js';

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
	groups?: { id: number; name: string }[];
	/** Undirected overlays; neither changes the explicit links or their layout. */
	overlays?: { from: string; to: string; kind: GraphOverlay['kind'] }[];
}

function withNodeStyles(data: RelationsData, styles: readonly RelationsNodeStyle[]): RelationsData {
	const byId = new Map(styles.map((style) => [style.id, style]));
	return {
		...data,
		nodes: data.nodes.map((node) => {
			const next = { ...node };
			delete next.colour;
			delete next.size;
			delete next.colourLabel;
			delete next.sizeLabel;
			return Object.assign(next, byId.get(node.id));
		}),
	};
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

interface DisplayNode {
	id: string;
	label: string;
	ghost: boolean;
}

export const DEFAULT_LABELS: RelationsLabels = {
	list: 'Links between notes',
	note: 'Note',
	outgoing: 'Links to',
	incoming: 'Linked from',
	canvas: 'Graph of the links between notes. Use the table below to browse it with the keyboard.',
	summary: (notes, links, unresolved) =>
		`${notes} ${notes === 1 ? 'note' : 'notes'}, ${links} ${links === 1 ? 'link' : 'links'}, ${unresolved} unresolved ${unresolved === 1 ? 'link' : 'links'}`,
	selected: (label) => `Selected: ${label}`,
	unresolvedNote: '(not created)',
	group: 'Group',
	semantic: 'Semantic neighbours',
	suggested: 'Suggested links',
	colour: 'Colour value',
	size: 'Size value',
};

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
export const RELATIONS_CSS = `
.sa-relations { display: flex; flex-direction: column; gap: 0.5rem; height: 100%; min-height: 0; }
.sa-relations-canvas { display: block; flex: 1 1 auto; width: 100%; min-height: 240px; touch-action: none; border-radius: 4px; background: var(--sa-background, transparent); }
.sa-relations-canvas-pointer { cursor: pointer; }
.sa-relations-canvas:focus-visible { outline: 2px solid var(--sa-accent, #7c3aed); outline-offset: 2px; }
.sa-relations-status { margin: 0; font-size: 0.85em; }
.sa-relations-list { overflow: auto; max-height: 40%; }
.sa-relations-list table { border-collapse: collapse; width: 100%; font-size: 0.9em; }
.sa-relations-list caption { text-align: start; font-weight: 600; padding: 0.25rem 0; }
.sa-relations-list th, .sa-relations-list td { text-align: start; vertical-align: top; padding: 0.15rem 0.4rem; }
.sa-relations-list button { font: inherit; color: inherit; background: none; border: none; padding: 0.2rem 0.1rem; min-height: 24px; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.sa-relations-list button.sa-relations-ghost { font-style: italic; opacity: 0.8; }
.sa-relations-list button:focus-visible { outline: 2px solid var(--sa-accent, #7c3aed); }
`;

const MAX_SETTLE_TICKS = 5000;
/** Temperature the layout goes on from when the forces change (semantic overlays). */
const REFORCE_ALPHA = 0.5;
/** Space between packed components, in layout units (a link is 30 long by default). */
const PACK_GAP = 40;
/** The packing is used when it makes the fitted view at least this much larger. */
const PACK_MIN_GAIN = 1.08;

/** Relative scale at which a view of this aspect ratio shows all the points. */
function fitScale(xs: Float32Array, ys: Float32Array, aspect: number): number {
	let minX = Infinity;
	let maxX = -Infinity;
	let minY = Infinity;
	let maxY = -Infinity;
	for (let i = 0; i < xs.length; i++) {
		minX = Math.min(minX, xs[i]!);
		maxX = Math.max(maxX, xs[i]!);
		minY = Math.min(minY, ys[i]!);
		maxY = Math.max(maxY, ys[i]!);
	}
	return Math.min(aspect / Math.max(maxX - minX, 1e-6), 1 / Math.max(maxY - minY, 1e-6));
}
const DRAG_THRESHOLD = 4;
const PICK_RADIUS = 14;

export class RelationsView {
	private readonly doc: Document;
	private readonly root: HTMLDivElement;
	private readonly canvas: HTMLCanvasElement;
	private readonly status: HTMLParagraphElement;
	private readonly tbody: HTMLTableSectionElement;
	private readonly groupHeader: HTMLTableCellElement;
	private readonly headRow: HTMLTableRowElement;
	private readonly labels: RelationsLabels;
	private readonly options: Omit<RelationsViewOptions, 'labels'>;
	private readonly cleanups: (() => void)[] = [];

	private data: RelationsData = { nodes: [], edges: [] };
	private graph: LinkGraph | null = null;
	private focusId: string | null = null;
	private depth = 1;
	/** Global indices of the visible notes, in data order. */
	private visible: number[] = [];
	/** Notes drawn: the visible notes, then the ghosts. */
	private items: DisplayNode[] = [];
	/** Room kept to the right of the layout for labels, measured once per data change. */
	private labelSpace = 0;
	private triplets: Triplets = { n: 0, rows: new Uint32Array(0), cols: new Uint32Array(0), vals: new Float32Array(0), kinds: [] };
	private overlays: GraphOverlay[] = [];
	/** Weight of the semantic overlays in the layout, 0 (none) to 1 (a written link's). */
	private semantic = 0;
	private localAdjacency: number[][] = [];
	private degrees: number[] = [];
	private sim: Simulation | null = null;
	/** Drawn positions: the simulation's, with each component moved by its packing offset. */
	private xs = new Float32Array(0);
	private ys = new Float32Array(0);
	private simX = new Float32Array(0);
	private simY = new Float32Array(0);
	private comps: Components = { labels: new Int32Array(0), count: 0 };
	private offX = new Float64Array(0);
	private offY = new Float64Array(0);
	/** Whether the packed arrangement is in use (it is only when it shows the notes larger). */
	private packed = false;
	private cam: Camera = { x: 0, y: 0, scale: 1, width: 300, height: 240 };
	private userMovedCamera = false;
	private selected = -1;
	private hovered = -1;
	/** Fill of each drawn note: its group's colour, or null for the theme's. */
	private colours: (string | null)[] = [];
	private sizes: (number | null)[] = [];
	private scale = 1;
	private paletteName: PaletteName = 'muted';
	private display: { showAllLabels: boolean; showArrows: boolean; linkWidth: number; labelFade: number } | null = null;
	private layout: RelationsLayout = 'force';
	/** Positions chosen by the host for the given layout, by note id. */
	private given: ReadonlyMap<string, readonly [number, number]> = new Map();
	private theme: Theme;
	private frame: number | null = null;
	private disposed = false;
	private pointer: { id: number; startX: number; startY: number; node: number; moved: boolean; lastX: number; lastY: number } | null = null;
	private readonly viewChange: { schedule(): void; cancel(): void };
	private cancelMove: (() => void) | null = null;

	constructor(
		private readonly container: HTMLElement,
		private readonly atlas: Atlas,
		options: Partial<RelationsViewOptions> = {},
	) {
		this.doc = container.ownerDocument;
		const win = this.doc.defaultView;
		this.labels = { ...DEFAULT_LABELS, ...options.labels };
		this.options = {
			onOpen: options.onOpen ?? ((): void => undefined),
			showUnresolved: options.showUnresolved ?? false,
			reducedMotion: options.reducedMotion ?? (win ? win.matchMedia('(prefers-reduced-motion: reduce)').matches : false),
			layers: options.layers ?? ALL_LAYERS,
			params: options.params ?? {},
			seed: options.seed ?? 0,
			pack: options.pack ?? true,
			onViewChange: options.onViewChange ?? ((): void => undefined),
		};
		this.viewChange = debounced(win, VIEW_CHANGE_DELAY_MS, () => {
			if (!this.disposed) this.options.onViewChange(this.getViewState());
		});

		this.root = this.el('div', 'sa-relations');
		this.canvas = this.el('canvas', 'sa-relations-canvas');
		this.canvas.tabIndex = 0;
		this.canvas.setAttribute('role', 'img');
		this.canvas.setAttribute('aria-label', this.labels.canvas);
		this.status = this.el('p', 'sa-relations-status');
		this.status.setAttribute('role', 'status');
		this.status.setAttribute('aria-live', 'polite');
		const list = this.el('div', 'sa-relations-list');
		const table = this.el('table');
		const caption = this.el('caption');
		caption.textContent = this.labels.list;
		const head = this.el('thead');
		const headRow = this.el('tr');
		for (const text of [this.labels.note, this.labels.outgoing, this.labels.incoming]) {
			const th = this.el('th');
			th.scope = 'col';
			th.textContent = text;
			headRow.append(th);
		}
		this.groupHeader = this.el('th');
		this.groupHeader.scope = 'col';
		this.groupHeader.textContent = this.labels.group;
		this.headRow = headRow;
		head.append(headRow);
		this.tbody = this.el('tbody');
		table.append(caption, head, this.tbody);
		list.append(table);
		this.root.append(this.canvas, this.status, list);
		container.append(this.root);
		this.theme = readTheme(this.canvas);

		// Two fingers zoom and pan (installed first: it takes their events from the gestures below).
		this.cleanups.push(installPinch(this.canvas, {
			start: () => {
				this.onPointerCancel();
				this.cancelMove?.();
			},
			move: (previous, next) => {
				this.cam = pinchCamera(this.cam, previous, next);
				this.userMovedCamera = true;
				this.draw();
				this.viewChange.schedule();
			},
		}));
		this.listen(this.canvas, 'pointerdown', (e) => { this.onPointerDown(e); });
		this.listen(this.canvas, 'pointermove', (e) => { this.onPointerMove(e); });
		this.listen(this.canvas, 'pointerup', (e) => { this.onPointerUp(e); });
		this.listen(this.canvas, 'pointercancel', () => { this.onPointerCancel(); });
		this.listen(this.canvas, 'pointerleave', () => { this.setHovered(-1); });
		this.listen(this.canvas, 'dblclick', (e) => { this.onDoubleClick(e); });
		this.listen(this.canvas, 'wheel', (e) => { this.onWheel(e); }, { passive: false });
		this.listen(this.canvas, 'keydown', (e) => { this.onKeyDown(e); });

		if (win && 'ResizeObserver' in win) {
			const observer = new win.ResizeObserver(() => { this.resize(); });
			observer.observe(this.canvas);
			this.cleanups.push(() => { observer.disconnect(); });
		}
		this.resize();
	}

	/** Replaces the notes and links shown. */
	setData(data: RelationsData): void {
		this.data = data;
		this.graph = this.atlas.buildLinkGraph(
			data.nodes.map((n) => n.id),
			data.edges,
		);
		this.rebuild();
	}

	/** Changes overlays without restarting the layout or changing the camera and selection. */
	setOverlays(overlays: NonNullable<RelationsData['overlays']>): void {
		this.data = { ...this.data, overlays };
		this.updateOverlays();
		if (this.semantic > 0) this.continueSimulation();
		this.renderTable();
		this.draw();
	}

	/**
	 * Strength of the semantic overlays in the layout, from 0 (the default: they do not move
	 * the notes) to 1 (as strong as a written link). Changing it goes on from where the notes
	 * are, keeping the camera and the selection; at 0 only the written links lay the notes out.
	 */
	setSemanticForce(strength: number): void {
		const value = Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : 0;
		if (value === this.semantic) return;
		this.semantic = value;
		this.continueSimulation();
	}

	semanticForce(): number {
		return this.semantic;
	}

	/** Replaces node styles without restarting the layout or changing the camera and selection. */
	setNodeStyles(styles: readonly RelationsNodeStyle[]): void {
		this.data = withNodeStyles(this.data, styles);
		this.updateNodeStyles();
		this.renderTable();
		this.draw();
	}

	/** Shows only the notes within `depth` links of `id`; `null` shows everything. */
	/** Multiplies every node radius by `scale` (0.25 to 4; 1 by default), without moving the notes. */
	setNodeScale(scale: number): void {
		this.scale = Number.isFinite(scale) ? Math.min(4, Math.max(0.25, scale)) : 1;
		this.draw();
	}

	nodeScale(): number {
		return this.scale;
	}

	/** Update graph drawing without restarting the layout or changing the camera. */
	setDisplay(display: { showAllLabels: boolean; showArrows: boolean; linkWidth: number; labelFade?: number }): void {
		this.display = { ...display, linkWidth: Number.isFinite(display.linkWidth) ? Math.min(4, Math.max(0.25, display.linkWidth)) : 1,
			labelFade: typeof display.labelFade === 'number' && Number.isFinite(display.labelFade) ? Math.min(4, Math.max(0, display.labelFade)) : 0 };
		this.draw();
	}

	/**
	 * Switch layout without changing the selected note: `force` (links), `static` (radial, by
	 * folder) or `given` (the positions of `setGivenPositions`, for example by meaning). Between
	 * `force` and `given` the notes move from where they are.
	 */
	setLayout(layout: RelationsLayout): void {
		if (layout === this.layout) return;
		const previous = this.layout;
		const wasGiven = this.givenActive();
		this.layout = layout;
		if (!this.graph) return;
		if (this.sim && previous !== 'static' && layout !== 'static') {
			if (wasGiven !== this.givenActive()) this.continueSimulation();
		}
		else this.restartSimulation();
	}

	layoutMode(): RelationsLayout {
		return this.layout;
	}

	/**
	 * Positions of the given layout, by note id, in any unit: they are scaled to the graph.
	 * Notes without one stand in a column to the right. Without any, the given layout is the
	 * force layout.
	 */
	setGivenPositions(positions: ReadonlyMap<string, readonly [number, number]>): void {
		const was = this.givenActive();
		this.given = positions;
		if (this.layout === 'given' && this.sim && (was || this.givenActive())) this.continueSimulation();
	}

	setFocus(id: string | null, depth = this.depth): void {
		this.focusId = id;
		this.depth = Math.max(0, Math.floor(depth));
		this.rebuild();
	}

	/** Re-reads the colours (call it when the theme changes). */
	refreshTheme(): void {
		this.theme = readTheme(this.canvas);
		this.labelSpace = this.measureLabels();
		this.draw();
	}

	/** Colours in use (read from the CSS custom properties). */
	currentTheme(): Theme {
		return { ...this.theme };
	}

	/** Re-measures the canvas and re-reads the colours (also done automatically on resize). */
	notifyResize(): void {
		this.resize();
	}

	isAnimating(): boolean {
		return this.frame !== null;
	}

	/** Copy of the positions of the visible notes (in the order of the table). */
	positions(): { x: Float32Array; y: Float32Array } {
		return { x: this.xs.slice(), y: this.ys.slice() };
	}

	/** Camera, selection, focus and depth, as they are now. */
	getViewState(): ViewState {
		return {
			version: 1,
			kind: 'relations',
			camera: cameraState(this.cam),
			selected: this.selectedId(),
			focus: this.focusId,
			depth: this.depth,
		};
	}

	/**
	 * Restores a state from `getViewState`: focus and depth (an unknown focus shows every note),
	 * then the selection (an unknown or hidden note selects nothing), then the camera as given.
	 * Throws `ViewStateError` for a state of another kind or version.
	 */
	setViewState(state: ViewState, options: RestoreOptions = {}): void {
		const s = checkViewState(state, 'relations', 2);
		const focus = s.focus && this.graph?.indexOf(s.focus) !== undefined ? s.focus : null;
		const depth = Math.max(0, Math.floor(s.depth ?? this.depth));
		if (focus !== this.focusId || depth !== this.depth) {
			this.focusId = focus;
			this.depth = depth;
			this.rebuild();
		}
		this.selected = s.selected === null ? -1 : this.indexOfNote(s.selected);
		this.renderStatus();
		this.moveCamera(cameraFromState(s.camera as Camera2DState, this.cam.width, this.cam.height), options.animate ?? false);
	}

	/**
	 * Selects a visible note and centres the view on it, keeping the focus and depth. Returns
	 * false, and changes nothing, when the note is not shown.
	 */
	centerOn(id: string, options: CenterOptions = {}): boolean {
		const i = this.indexOfNote(id);
		if (i < 0) return false;
		this.select(i);
		const scale = options.zoom !== undefined ? clampScale(this.fittedCamera().scale * options.zoom) : this.cam.scale;
		this.moveCamera({ ...this.cam, x: this.xs[i]!, y: this.ys[i]!, scale }, options.animate ?? true);
		this.viewChange.schedule();
		return true;
	}

	/** Colour of a group's notes in the palette chosen (`muted`, as in `<sa-map>`, by default), for a legend. */
	groupColour(group: number): string {
		return colourOf(group, this.paletteName);
	}

	/** Palette of the groups' colours; an unknown name gives `muted`. The notes do not move. */
	setPalette(name: PaletteName): void {
		this.paletteName = isPaletteName(name) ? name : 'muted';
		this.updateNodeStyles();
		this.draw();
	}

	palette(): PaletteName {
		return this.paletteName;
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.viewChange.cancel();
		this.cancelMove?.();
		this.stopLoop();
		this.sim?.dispose();
		this.sim = null;
		for (const cleanup of this.cleanups.splice(0)) cleanup();
		this.root.remove();
	}

	// ---- building ---------------------------------------------------------------------------

	private rebuild(): void {
		if (this.disposed || !this.graph) return;
		const graph = this.graph;
		const focus = this.focusId === null ? undefined : graph.indexOf(this.focusId);
		this.visible =
			focus === undefined
				? graph.nodeIds.map((_, i) => i)
				: neighbourhood(graph, focus, this.depth, this.options.layers);
		const induced = inducedTriplets(graph, this.visible, this.options.layers);
		const fullAdjacency = adjacency(graph, this.options.layers);
		const position = new Map(this.visible.map((g, i) => [g, i]));
		this.items = this.visible.map((g) => ({ id: graph.nodeIds[g] ?? '', label: this.data.nodes[g]?.label ?? '', ghost: false }));
		this.updateOverlays();
		this.degrees = this.visible.map((g) => fullAdjacency[g]?.length ?? 0);
		this.updateNodeStyles();
		const rows = Array.from(induced.rows);
		const cols = Array.from(induced.cols);
		const vals = Array.from(induced.vals);
		const kinds = [...induced.kinds];
		if (this.options.showUnresolved) {
			const ghostIndex = new Map<string, number>();
			for (const u of graph.unresolved) {
				const from = position.get(u.from);
				if (from === undefined) continue;
				let g = ghostIndex.get(u.target);
				if (g === undefined) {
					g = this.items.length;
					ghostIndex.set(u.target, g);
					this.items.push({ id: u.target, label: u.target, ghost: true });
					this.degrees.push(0);
					this.colours.push(null);
					this.sizes.push(null);
				}
				this.degrees[g]! += 1;
				rows.push(from);
				cols.push(g);
				vals.push(u.count);
				kinds.push('unresolved');
			}
		}
		const n = this.items.length;
		this.triplets = { n, rows: Uint32Array.from(rows), cols: Uint32Array.from(cols), vals: Float32Array.from(vals), kinds };
		this.localAdjacency = Array.from({ length: n }, () => [] as number[]);
		for (let k = 0; k < this.triplets.rows.length; k++) {
			const i = this.triplets.rows[k]!;
			const j = this.triplets.cols[k]!;
			if (i === j) continue;
			if (!this.localAdjacency[i]!.includes(j)) this.localAdjacency[i]!.push(j);
			if (!this.localAdjacency[j]!.includes(i)) this.localAdjacency[j]!.push(i);
		}
		this.selected = focus === undefined ? -1 : (position.get(focus) ?? -1);
		this.hovered = -1;
		this.labelSpace = this.measureLabels();
		this.renderTable();
		this.renderStatus();
		this.restartSimulation();
	}

	private updateNodeStyles(): void {
		this.colours = this.visible.map((g) => {
			const node = this.data.nodes[g];
			if (node?.colour !== undefined) return node.colour;
			return node?.group === undefined ? null : colourOf(node.group, this.paletteName);
		});
		this.sizes = this.visible.map((g) => this.data.nodes[g]?.size ?? null);
		for (const item of this.items.slice(this.visible.length)) {
			if (item.ghost) {
				this.colours.push(null);
				this.sizes.push(null);
			}
		}
	}

	private updateOverlays(): void {
		const graph = this.graph;
		this.overlays = [];
		if (!graph) return;
		const position = new Map(this.visible.map((g, i) => [g, i]));
		const seen = new Set<string>();
		for (const edge of this.data.overlays ?? []) {
			const from = graph.indexOf(edge.from);
			const to = graph.indexOf(edge.to);
			const a = from === undefined ? undefined : position.get(from);
			const b = to === undefined ? undefined : position.get(to);
			if (a === undefined || b === undefined || a === b) continue;
			const key = `${Math.min(a, b)},${Math.max(a, b)},${edge.kind}`;
			if (seen.has(key)) continue;
			seen.add(key);
			this.overlays.push({ a, b, kind: edge.kind });
		}
	}

	private restartSimulation(): void {
		this.stopLoop();
		this.sim?.dispose();
		this.sim = null;
		const n = this.items.length;
		this.xs = new Float32Array(n);
		this.ys = new Float32Array(n);
		this.simX = new Float32Array(n);
		this.simY = new Float32Array(n);
		this.userMovedCamera = false;
		if (n === 0) {
			this.draw();
			return;
		}
		if (this.layout === 'static') {
			const positions = relationsStaticLayout(this.items.map((item) => item.id), this.focusId);
			this.xs.set(positions.xs);
			this.ys.set(positions.ys);
			this.fit();
			this.draw();
			return;
		}
		this.resetComponents(n);
		this.sim = this.newSimulation(n);
		this.applyAnchors();
		if (this.options.reducedMotion) {
			this.sim.step(MAX_SETTLE_TICKS);
			this.readPositions(true);
			this.fit();
			this.draw();
		} else {
			this.readPositions(true);
			this.fit();
			this.startLoop();
		}
	}

	/** Semantic overlays that take part in the layout: none while their force is 0. */
	private semanticPairs(): GraphOverlay[] {
		return this.semantic > 0 ? this.overlays.filter((edge) => edge.kind === 'semantic') : [];
	}

	/** Components to pack, joined by the written links and the semantic overlays in the layout. */
	private resetComponents(n: number): void {
		const t = this.triplets;
		const extra = this.semanticPairs();
		const rows = extra.length ? Uint32Array.from([...t.rows, ...extra.map((e) => e.a)]) : t.rows;
		const cols = extra.length ? Uint32Array.from([...t.cols, ...extra.map((e) => e.b)]) : t.cols;
		this.comps = !this.options.pack || this.givenActive() ? { labels: new Int32Array(n), count: 1 } : components(n, rows, cols);
		this.offX = new Float64Array(this.comps.count);
		this.offY = new Float64Array(this.comps.count);
		this.packed = false;
	}

	private newSimulation(n: number): Simulation {
		const t = this.triplets;
		const extra = this.semanticPairs();
		if (!extra.length) {
			const matrix = this.atlas.symmetrize(this.atlas.csrFromTriplets(n, t.rows, t.cols, new Float32Array(t.rows.length).fill(1)));
			return this.atlas.createSimulation(matrix, this.options.params, this.options.seed);
		}
		// Each pair once: weight 1 when a written link joins it, the semantic force otherwise.
		const weights = new Map<number, number>();
		for (let k = 0; k < t.rows.length; k++) {
			const i = t.rows[k]!;
			const j = t.cols[k]!;
			if (i !== j) weights.set(Math.min(i, j) * n + Math.max(i, j), 1);
		}
		for (const { a, b } of extra) {
			const key = Math.min(a, b) * n + Math.max(a, b);
			weights.set(key, Math.max(weights.get(key) ?? 0, this.semantic));
		}
		const rows = new Uint32Array(2 * weights.size);
		const cols = new Uint32Array(2 * weights.size);
		const vals = new Float32Array(2 * weights.size);
		let k = 0;
		for (const [key, w] of weights) {
			const i = Math.floor(key / n);
			const j = key - i * n;
			rows[k] = i; cols[k] = j; vals[k++] = w;
			rows[k] = j; cols[k] = i; vals[k++] = w;
		}
		return this.atlas.createSimulation(this.atlas.csrFromTriplets(n, rows, cols, vals), this.options.params, this.options.seed, { weighted: true });
	}

	/** Rebuilds the forces and goes on from where the notes are drawn, keeping the camera. */
	private continueSimulation(): void {
		if (!this.sim || this.layout === 'static') return;
		const n = this.items.length;
		const x = this.xs.slice();
		const y = this.ys.slice();
		this.stopLoop();
		this.sim.dispose();
		this.resetComponents(n);
		this.sim = this.newSimulation(n);
		this.sim.setPositions(x, y);
		this.applyAnchors();
		this.sim.reheat(REFORCE_ALPHA);
		this.reheat(REFORCE_ALPHA);
		if (this.options.reducedMotion && !this.userMovedCamera) {
			this.fit();
			this.draw();
		}
	}

	/** Whether the given layout is in use and places at least one drawn note. */
	private givenActive(): boolean {
		return this.layout === 'given' && this.items.some((item) => {
			const p = this.given.get(item.id);
			return !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]);
		});
	}

	/** In the given layout, springs every note to its target, the other forces fading. */
	private applyAnchors(): void {
		if (!this.sim || !this.givenActive()) return;
		const t = givenTargets(this.items.map((item) => item.id), this.given);
		this.sim.setAnchors(t.xs, t.ys);
		this.sim.setForces({ anchor: 1 });
	}

	/**
	 * Reads the simulation's positions and packs the components. While it moves, the offsets
	 * follow their target smoothly (no jumps when the packing changes); `snap` sets them at once.
	 */
	private readPositions(snap: boolean): void {
		if (!this.sim) return;
		this.sim.positionsInto(this.simX, this.simY);
		const aspect = this.cam.width / Math.max(1, this.cam.height);
		const p = packComponents(this.simX, this.simY, this.comps, aspect, PACK_GAP);
		// Use the packing only when a view of this shape shows the notes clearly larger with it
		// (with some hysteresis, so that it does not switch back and forth).
		if (this.comps.count > 1) {
			const gain = fitScale(p.x, p.y, aspect) / fitScale(this.simX, this.simY, aspect);
			this.packed = this.packed ? gain > 1.02 : gain > PACK_MIN_GAIN;
		}
		const k = snap ? 1 : 0.2;
		for (let c = 0; c < this.comps.count; c++) {
			const tx = this.packed ? p.dx[c]! : 0;
			const ty = this.packed ? p.dy[c]! : 0;
			this.offX[c]! += (tx - this.offX[c]!) * k;
			this.offY[c]! += (ty - this.offY[c]!) * k;
		}
		const labels = this.comps.labels;
		for (let i = 0; i < this.simX.length; i++) {
			this.xs[i] = this.simX[i]! + this.offX[labels[i]!]!;
			this.ys[i] = this.simY[i]! + this.offY[labels[i]!]!;
		}
	}

	// ---- table and status -------------------------------------------------------------------

	private renderTable(): void {
		const items = this.items;
		const outgoing = Array.from({ length: items.length }, () => new Set<number>());
		const incoming = Array.from({ length: items.length }, () => new Set<number>());
		for (let k = 0; k < this.triplets.rows.length; k++) {
			const i = this.triplets.rows[k]!;
			const j = this.triplets.cols[k]!;
			if (i === j) continue;
			outgoing[i]!.add(j);
			incoming[j]!.add(i);
		}
		this.tbody.replaceChildren();
		if (this.hasGroups()) this.headRow.append(this.groupHeader);
		else this.groupHeader.remove();
		const styleFields = (['colour', 'size'] as const).filter((field) => this.data.nodes.some((node) => node[`${field}Label`] !== undefined));
		for (const old of this.headRow.querySelectorAll('.sa-relations-style-header')) old.remove();
		for (const field of styleFields) {
			const th = this.el('th', 'sa-relations-style-header');
			th.scope = 'col';
			th.textContent = this.labels[field];
			this.headRow.append(th);
		}
		const overlayKinds = (['semantic', 'suggested'] as const).filter((kind) => this.overlays.some((edge) => edge.kind === kind));
		for (const old of this.headRow.querySelectorAll('.sa-relations-overlay-header')) old.remove();
		for (const kind of overlayKinds) {
			const th = this.el('th', 'sa-relations-overlay-header');
			th.scope = 'col';
			th.textContent = this.labels[kind];
			this.headRow.append(th);
		}
		const overlayNeighbours = new Map(overlayKinds.map((kind) => [kind, Array.from({ length: items.length }, () => new Set<number>())]));
		for (const { a, b, kind } of this.overlays) {
			overlayNeighbours.get(kind)?.[a]?.add(b);
			overlayNeighbours.get(kind)?.[b]?.add(a);
		}
		items.forEach((node, i) => {
			const row = this.el('tr');
			const th = this.el('th');
			th.scope = 'row';
			th.append(this.openButton(node));
			const cells = [outgoing[i]!, incoming[i]!].map((set) => {
				const td = this.el('td');
				[...set]
					.sort((a, b) => a - b)
					.forEach((j, k) => {
						const other = items[j];
						if (!other) return;
						if (k > 0) td.append(this.doc.createTextNode(', '));
						td.append(this.openButton(other));
					});
				return td;
			});
			row.append(th, ...cells);
			if (this.hasGroups()) {
				const td = this.el('td');
				td.textContent = this.groupName(node);
				row.append(td);
			}
			for (const field of styleFields) {
				const td = this.el('td');
				const g = node.ghost ? undefined : this.graph?.indexOf(node.id);
				td.textContent = g === undefined ? '' : (this.data.nodes[g]?.[`${field}Label`] ?? '');
				row.append(td);
			}
			for (const kind of overlayKinds) {
				const td = this.el('td');
				const neighbours = [...(overlayNeighbours.get(kind)?.[i] ?? [])].sort((a, b) => a - b);
				neighbours.forEach((j, k) => {
					if (k > 0) td.append(this.doc.createTextNode(', '));
					td.append(this.openButton(items[j]!));
				});
				row.append(td);
			}
			this.tbody.append(row);
		});
	}

	private hasGroups(): boolean {
		return this.data.nodes.some((n) => n.group !== undefined);
	}

	private groupName(node: DisplayNode): string {
		if (node.ghost) return '';
		const g = this.graph?.indexOf(node.id);
		const group = g === undefined ? undefined : this.data.nodes[g]?.group;
		if (group === undefined) return '';
		return this.data.groups?.find((x) => x.id === group)?.name ?? String(group);
	}

	private openButton(node: DisplayNode): HTMLButtonElement {
		const button = this.el('button');
		button.type = 'button';
		button.textContent = node.ghost ? `${node.label} ${this.labels.unresolvedNote}` : node.label;
		if (node.ghost) button.classList.add('sa-relations-ghost');
		button.addEventListener('click', () => {
			this.openItem(node);
		});
		return button;
	}

	private openItem(node: DisplayNode): void {
		if (node.ghost) this.options.onOpen(node.id, { unresolved: true });
		else this.options.onOpen(node.id);
	}

	private renderStatus(extra?: string): void {
		const visibleSet = new Set(this.visible);
		const pairs = new Set<string>();
		for (let k = 0; k < this.triplets.rows.length; k++) {
			if (this.triplets.kinds[k] === 'unresolved') continue;
			if (this.triplets.rows[k] !== this.triplets.cols[k]) pairs.add(`${this.triplets.rows[k]},${this.triplets.cols[k]}`);
		}
		const unresolved = (this.graph?.unresolved ?? []).filter((u) => visibleSet.has(u.from)).length;
		const summary = this.labels.summary(this.visible.length, pairs.size, unresolved);
		this.status.textContent = extra ? `${summary}. ${extra}` : summary;
	}

	// ---- animation and drawing --------------------------------------------------------------

	private startLoop(): void {
		const win = this.doc.defaultView;
		if (!win || this.frame !== null || this.disposed || !this.sim) return;
		const tick = (): void => {
			this.frame = null;
			const sim = this.sim;
			if (this.disposed || !sim) return;
			sim.step(1);
			this.readPositions(sim.isStable());
			if (!this.userMovedCamera) this.fit();
			this.draw();
			if (!sim.isStable() && this.doc.visibilityState !== 'hidden') this.frame = win.requestAnimationFrame(tick);
		};
		this.frame = win.requestAnimationFrame(tick);
	}

	private stopLoop(): void {
		if (this.frame !== null) this.doc.defaultView?.cancelAnimationFrame(this.frame);
		this.frame = null;
	}

	private reheat(alpha: number): void {
		if (!this.sim) return;
		if (this.options.reducedMotion) {
			this.sim.reheat(alpha);
			this.sim.step(MAX_SETTLE_TICKS);
			this.readPositions(true);
			this.draw();
		} else {
			this.sim.reheat(Math.max(alpha, this.sim.alpha()));
			this.startLoop();
		}
	}

	private resize(): void {
		// A view built before being attached (e.g. a restored tab) read the default colours:
		// read them again now that the canvas is in the document.
		if (this.canvas.isConnected) this.theme = readTheme(this.canvas);
		const win = this.doc.defaultView;
		const ratio = win?.devicePixelRatio ?? 1;
		const width = Math.max(1, this.canvas.clientWidth || this.cam.width);
		const height = Math.max(1, this.canvas.clientHeight || this.cam.height);
		this.canvas.width = Math.round(width * ratio);
		this.canvas.height = Math.round(height * ratio);
		this.cam = { ...this.cam, width, height };
		if (!this.userMovedCamera) this.fit();
		this.draw();
	}

	private fit(): void {
		this.cam = this.fittedCamera();
	}

	/** Camera showing every note. */
	private fittedCamera(): Camera {
		// Labels are drawn to the right of the nodes: keep room for them on that side.
		const right = Math.min(this.cam.width / 3, 24 + this.labelSpace);
		return fitCamera(this.xs, this.ys, this.cam.width, this.cam.height, { top: 24, right, bottom: 24, left: 24 });
	}

	/** Index of a shown note (not a ghost), or -1. */
	private indexOfNote(id: string): number {
		return this.items.findIndex((item) => !item.ghost && item.id === id);
	}

	private selectedId(): string | null {
		const item = this.selected >= 0 ? this.items[this.selected] : undefined;
		return item && !item.ghost ? item.id : null;
	}

	/** Sets the camera (the user's from then on), smoothly unless motion is reduced. */
	private moveCamera(to: Camera, animate: boolean): void {
		this.cancelMove?.();
		this.cancelMove = null;
		this.userMovedCamera = true;
		if (!animate || this.options.reducedMotion) {
			this.cam = keepSize(to, this.cam);
			this.draw();
			return;
		}
		this.cancelMove = animateCamera(
			this.doc.defaultView,
			this.cam,
			to,
			(cam) => {
				this.cam = keepSize(cam, this.cam);
				this.draw();
			},
			() => {
				this.cancelMove = null;
			},
		);
	}

	/** Width of the longest label in pixels (estimated when the canvas cannot measure text). */
	private measureLabels(): number {
		const ctx = this.canvas.getContext('2d');
		let longest = 0;
		for (const item of this.items) {
			if (ctx) {
				ctx.font = this.theme.font;
				longest = Math.max(longest, ctx.measureText(item.label).width);
			} else {
				longest = Math.max(longest, item.label.length * 7);
			}
		}
		return Math.min(longest, 160) + 12;
	}

	private draw(): void {
		if (this.disposed) return;
		const ctx = this.canvas.getContext('2d');
		if (!ctx) return;
		const highlighted = new Set(this.selected >= 0 ? (this.localAdjacency[this.selected] ?? []) : []);
		const focusGlobal = this.focusId === null ? undefined : this.graph?.indexOf(this.focusId);
		drawGraph(ctx, {
			cam: this.cam,
			xs: this.xs,
			ys: this.ys,
			labels: this.items.map((item) => item.label),
			degrees: this.degrees,
			rows: this.triplets.rows,
			cols: this.triplets.cols,
			kinds: this.triplets.kinds,
			overlays: this.overlays,
			ghosts: new Set(this.items.flatMap((item, i) => (item.ghost ? [i] : []))),
			selected: this.selected,
			hovered: this.hovered,
			focus: focusGlobal === undefined ? -1 : this.visible.indexOf(focusGlobal),
			highlighted,
			colours: this.colours,
			sizes: this.sizes,
			nodeScale: this.scale,
			...(this.display ?? {}),
			theme: this.theme,
			pixelRatio: this.doc.defaultView?.devicePixelRatio ?? 1,
		});
	}

	// ---- interaction ------------------------------------------------------------------------

	private local(e: MouseEvent): { x: number; y: number } {
		const rect = this.canvas.getBoundingClientRect();
		return { x: e.clientX - rect.left, y: e.clientY - rect.top };
	}

	private pick(e: MouseEvent): number {
		const p = this.local(e);
		// Generous radius: easy to hit with a finger, and larger nodes are easier still.
		return pickNode(this.xs, this.ys, this.cam, p.x, p.y, PICK_RADIUS * Math.max(1, this.scale));
	}

	private onPointerDown(e: PointerEvent): void {
		const p = this.local(e);
		this.pointer = { id: e.pointerId, startX: p.x, startY: p.y, lastX: p.x, lastY: p.y, node: this.pick(e), moved: false };
		this.canvas.setPointerCapture(e.pointerId);
	}

	private onPointerMove(e: PointerEvent): void {
		const p = this.local(e);
		const ptr = this.pointer;
		if (!ptr || ptr.id !== e.pointerId) {
			this.setHovered(this.pick(e));
			return;
		}
		if (!ptr.moved && Math.hypot(p.x - ptr.startX, p.y - ptr.startY) < DRAG_THRESHOLD) return;
		ptr.moved = true;
		if (ptr.node >= 0 && this.sim) {
			const w = screenToWorld(this.cam, p.x, p.y);
			// From the drawn (packed) place back to the simulation's.
			const c = this.comps.labels[ptr.node] ?? 0;
			this.sim.pin(ptr.node, w.x - (this.offX[c] ?? 0), w.y - (this.offY[c] ?? 0));
			this.userMovedCamera = true;
			this.reheat(0.3);
		} else if (ptr.node < 0) {
			this.cancelMove?.();
			this.cam = { ...this.cam, x: this.cam.x - (p.x - ptr.lastX) / this.cam.scale, y: this.cam.y - (p.y - ptr.lastY) / this.cam.scale };
			this.userMovedCamera = true;
			this.draw();
			this.viewChange.schedule();
		}
		ptr.lastX = p.x;
		ptr.lastY = p.y;
	}

	private onPointerUp(e: PointerEvent): void {
		const ptr = this.pointer;
		this.pointer = null;
		if (!ptr || ptr.id !== e.pointerId) return;
		if (!ptr.moved) {
			this.select(ptr.node);
			this.viewChange.schedule();
			return;
		}
		// A dragged note stays pinned with Shift; otherwise it is released.
		if (ptr.node >= 0 && this.sim && !e.shiftKey) {
			this.sim.unpin(ptr.node);
			this.reheat(0.1);
		}
	}

	private onPointerCancel(): void {
		const ptr = this.pointer;
		this.pointer = null;
		if (ptr && ptr.node >= 0 && ptr.moved) this.sim?.unpin(ptr.node);
	}

	private onDoubleClick(e: MouseEvent): void {
		const i = this.pick(e);
		if (i >= 0) this.open(i);
	}

	private onWheel(e: WheelEvent): void {
		e.preventDefault();
		const p = this.local(e);
		this.cancelMove?.();
		this.cam = zoomAt(this.cam, p.x, p.y, Math.exp(-e.deltaY * 0.0015));
		this.userMovedCamera = true;
		this.draw();
		this.viewChange.schedule();
	}

	private onKeyDown(e: KeyboardEvent): void {
		const step = 40 / this.cam.scale;
		const n = this.visible.length;
		const handled = ((): boolean => {
			switch (e.key) {
				case '+':
				case '=':
					this.cam = zoomAt(this.cam, this.cam.width / 2, this.cam.height / 2, 1.25);
					break;
				case '-':
					this.cam = zoomAt(this.cam, this.cam.width / 2, this.cam.height / 2, 0.8);
					break;
				case '0':
					this.userMovedCamera = false;
					this.fit();
					break;
				case 'ArrowLeft':
					this.cam = { ...this.cam, x: this.cam.x - step };
					break;
				case 'ArrowRight':
					this.cam = { ...this.cam, x: this.cam.x + step };
					break;
				case 'ArrowUp':
					this.cam = { ...this.cam, y: this.cam.y - step };
					break;
				case 'ArrowDown':
					this.cam = { ...this.cam, y: this.cam.y + step };
					break;
				case 'n':
				case 'p':
					if (n > 0) this.select(((this.selected < 0 ? (e.key === 'n' ? -1 : 0) : this.selected) + (e.key === 'n' ? 1 : n - 1)) % n, true);
					return true;
				case 'Enter':
					if (this.selected >= 0) this.open(this.selected);
					return true;
				case 'Escape':
					this.select(-1);
					return true;
				default:
					return false;
			}
			if (e.key !== '0') this.userMovedCamera = true;
			this.draw();
			return true;
		})();
		if (handled) {
			e.preventDefault();
			this.viewChange.schedule();
		}
	}

	private select(i: number, announce = false): void {
		this.selected = i;
		const label = i >= 0 ? this.items[i]?.label : undefined;
		this.renderStatus(announce && label ? this.labels.selected(label) : undefined);
		this.draw();
	}

	private setHovered(i: number): void {
		if (i === this.hovered) return;
		this.hovered = i;
		this.canvas.classList.toggle('sa-relations-canvas-pointer', i >= 0);
		const item = i >= 0 ? this.items[i] : undefined;
		const group = item ? this.groupName(item) : '';
		this.canvas.title = item ? (group ? `${item.label} (${group})` : item.label) : '';
		this.draw();
	}

	private open(i: number): void {
		const node = this.items[i];
		if (node) this.openItem(node);
	}

	// ---- helpers ----------------------------------------------------------------------------

	private el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] {
		const el = this.doc.createElement(tag);
		if (cls) el.className = cls;
		return el;
	}

	private listen<K extends keyof HTMLElementEventMap>(
		target: HTMLElement,
		type: K,
		handler: (e: HTMLElementEventMap[K]) => void,
		options?: AddEventListenerOptions,
	): void {
		target.addEventListener(type, handler, options);
		this.cleanups.push(() => { target.removeEventListener(type, handler, options); });
	}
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
export function defineRelationsElement(
	registry: CustomElementRegistry,
	name = 'sa-relations',
	Base: typeof HTMLElement = HTMLElement,
): void {
	if (registry.get(name)) return;

	class SaRelations extends Base implements RelationsElement {
		atlas: Atlas | null = null;
		private dataValue: RelationsData = { nodes: [], edges: [] };
		labels: Partial<RelationsLabels> = {};
		private focusValue: string | null = null;
		private depthValue = 1;
		private scaleValue = 1;
		private forceValue = 0;
		private layoutValue: RelationsLayout = 'force';
		private givenValue: ReadonlyMap<string, readonly [number, number]> = new Map();
		private paletteValue: PaletteName = 'muted';
		reducedMotion: boolean | undefined = undefined;
		showUnresolved = false;
		private view: RelationsView | null = null;
		private pendingState: { state: ViewState; options: RestoreOptions } | null = null;

		get data(): RelationsData {
			return this.dataValue;
		}
		get nodeScale(): number {
			return this.view?.nodeScale() ?? this.scaleValue;
		}
		set nodeScale(value: number) {
			this.scaleValue = value;
			this.view?.setNodeScale(value);
		}
		get layout(): RelationsLayout {
			return this.view?.layoutMode() ?? this.layoutValue;
		}
		set layout(value: RelationsLayout) {
			this.layoutValue = value;
			this.view?.setLayout(value);
		}
		get givenPositions(): ReadonlyMap<string, readonly [number, number]> {
			return this.givenValue;
		}
		set givenPositions(value: ReadonlyMap<string, readonly [number, number]>) {
			this.givenValue = value;
			this.view?.setGivenPositions(value);
		}
		get semanticForce(): number {
			return this.view?.semanticForce() ?? this.forceValue;
		}
		set semanticForce(value: number) {
			this.forceValue = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
			this.view?.setSemanticForce(this.forceValue);
		}
		set data(value: RelationsData) {
			this.dataValue = value;
			this.view?.setData(value);
			this.mount();
		}
		get focusNote(): string | null {
			return this.focusValue;
		}
		set focusNote(value: string | null) {
			this.focusValue = value;
			this.view?.setFocus(value, this.depthValue);
		}
		get depth(): number {
			return this.depthValue;
		}
		set depth(value: number) {
			this.depthValue = value;
			this.view?.setFocus(this.focusValue, value);
		}

		connectedCallback(): void {
			this.mount();
		}

		disconnectedCallback(): void {
			this.view?.dispose();
			this.view = null;
		}

		refreshTheme(): void {
			this.view?.refreshTheme();
		}

		setOverlays(overlays: NonNullable<RelationsData['overlays']>): void {
			this.dataValue = { ...this.dataValue, overlays };
			this.view?.setOverlays(overlays);
		}

		setNodeStyles(styles: readonly RelationsNodeStyle[]): void {
			this.dataValue = withNodeStyles(this.dataValue, styles);
			this.view?.setNodeStyles(styles);
		}

		getViewState(): ViewState | null {
			return this.view?.getViewState() ?? null;
		}

		setViewState(state: ViewState, options: RestoreOptions = {}): void {
			checkViewState(state, 'relations', 2);
			if (this.view) {
				this.view.setViewState(state, options);
				this.syncFocus();
			} else this.pendingState = { state, options };
		}

		centerOn(id: string, options: CenterOptions = {}): boolean {
			return this.view?.centerOn(id, options) ?? false;
		}

		groupColour(group: number): string {
			return this.view?.groupColour(group) ?? colourOf(group, this.paletteValue);
		}
		get palette(): PaletteName {
			return this.view?.palette() ?? this.paletteValue;
		}
		set palette(value: PaletteName) {
			this.paletteValue = isPaletteName(value) ? value : 'muted';
			this.view?.setPalette(this.paletteValue);
		}

		/** Keeps `focusNote` and `depth` equal to the view's after a restore. */
		private syncFocus(): void {
			const s = this.view?.getViewState();
			if (!s) return;
			this.focusValue = s.focus ?? null;
			this.depthValue = s.depth ?? this.depthValue;
		}

		private mount(): void {
			if (this.view || !this.isConnected || !this.atlas) return;
			const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
			if (!shadow.querySelector('style')) {
				const style = this.ownerDocument.createElement('style');
				style.textContent = `:host { display: block; }\n${RELATIONS_CSS}`;
				shadow.append(style);
			}
			const container = this.ownerDocument.createElement('div');
			container.className = 'sa-relations-host';
			shadow.append(container);
			const options: Partial<RelationsViewOptions> = {
				labels: this.labels,
				showUnresolved: this.showUnresolved,
				onOpen: (id, info) =>
					this.dispatchEvent(new CustomEvent('sa-open', { detail: info ? { id, ...info } : { id }, bubbles: true, composed: true })),
				onViewChange: (state) => this.dispatchEvent(new CustomEvent('sa-viewchange', { detail: state, bubbles: true, composed: true })),
			};
			if (this.reducedMotion !== undefined) options.reducedMotion = this.reducedMotion;
			this.view = new RelationsView(container, this.atlas, options);
			this.view.setNodeScale(this.scaleValue);
			this.view.setSemanticForce(this.forceValue);
			this.view.setGivenPositions(this.givenValue);
			this.view.setLayout(this.layoutValue);
			this.view.setPalette(this.paletteValue);
			this.view.setData(this.dataValue);
			if (this.focusValue !== null) this.view.setFocus(this.focusValue, this.depthValue);
			if (this.pendingState) {
				this.view.setViewState(this.pendingState.state, this.pendingState.options);
				this.pendingState = null;
				this.syncFocus();
			}
		}
	}

	registry.define(name, SaRelations);
}
