/**
 * The explorer: every note placed by meaning (a projection or the free physics), coloured and
 * sized by a variable chosen by the host, with the explicit links of each kind, suggested links,
 * and the path of a drift. Canvas 2D; the host renders the card of the selected note.
 *
 * Keyboard: arrows move the view, + and − zoom, 0 shows everything, N and P go to the next and
 * previous note (announced in the status line), Enter opens the selected note, Escape clears
 * the selection.
 */
import { clampScale, fitCamera, keepSize, screenToWorld, worldToScreen, zoomAt, type Camera } from '../render/camera.js';
import { clearCanvas } from '../render/canvas2d.js';
import {
	CameraMotion,
	VIEW_CHANGE_DELAY_MS,
	cameraFromState,
	cameraState,
	checkViewState,
	debounced,
	prefersReducedMotion,
	type Camera2DState,
	type CenterOptions,
	type RestoreOptions,
	type ViewState,
} from '../render/view-state.js';
import { pickNode } from '../render/hit.js';
import { readTheme, type Theme } from '../render/theme.js';
import { installPinch, pinchCamera } from '../render/pinch.js';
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

export type ExplorerLegend =
	| { type: 'categories'; entries: LegendEntry[] }
	| { type: 'scale'; colours: readonly string[]; minLabel: string; maxLabel: string; missing?: { label: string; colour: string } };

export interface ExplorerData {
	nodes: ExplorerNode[];
	edges: ExplorerEdge[];
	legend: ExplorerLegend;
	/** Names drawn at the centre of their members (clusters). */
	areas?: { name: string; members: number[]; /** Colour of the halo. */ colour?: string }[];
}

export interface ExplorerLabels {
	canvas: string;
	legend: string;
	shown: (shown: number, total: number) => string;
	selected: (label: string) => string;
}

export const DEFAULT_EXPLORER_LABELS: ExplorerLabels = {
	canvas: 'Map of the notes by meaning',
	legend: 'Legend (hover an entry to highlight its notes, select it to show them alone)',
	shown: (shown, total) => `${shown} notes shown of ${total}`,
	selected: (label) => `Selected: ${label}`,
};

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

export const EXPLORER_CSS = `
.sa-explorer { display: flex; flex-direction: column; gap: 0.5rem; height: 100%; min-height: 0; }
.sa-explorer-canvas { display: block; flex: 1 1 auto; width: 100%; min-height: 260px; touch-action: none; }
.sa-explorer-canvas-pointer { cursor: pointer; }
.sa-explorer-canvas:focus-visible { outline: 2px solid var(--sa-accent, #7c3aed); outline-offset: 2px; }
.sa-explorer-legend { display: flex; flex-wrap: wrap; gap: 0.25rem 0.75rem; align-items: center; }
.sa-explorer-legend button { display: inline-flex; align-items: center; gap: 0.35rem; font: inherit; background: none; border: 1px solid transparent; border-radius: 4px; padding: 0.15rem 0.35rem; min-height: 24px; cursor: pointer; color: inherit; }
.sa-explorer-legend button[aria-pressed="true"] { border-color: currentColor; }
.sa-explorer-swatch { width: 0.8em; height: 0.8em; border-radius: 50%; flex: none; background: var(--sa-swatch); }
.sa-explorer-scale { display: inline-flex; height: 0.8em; width: 8em; }
.sa-explorer-scale span { flex: 1; background: var(--sa-swatch); }
.sa-explorer-status { margin: 0; font-size: 0.85em; }
`;

const ALL_KINDS: ExplorerEdgeKind[] = ['link', 'embed', 'property', 'suggested'];

export class ExplorerView {
	private readonly doc: Document;
	private readonly root: HTMLDivElement;
	private readonly canvas: HTMLCanvasElement;
	private readonly legendEl: HTMLDivElement;
	private readonly status: HTMLParagraphElement;
	private readonly labels: ExplorerLabels;
	private readonly options: Partial<ExplorerOptions>;
	private readonly cleanups: (() => void)[] = [];
	private data: ExplorerData = { nodes: [], edges: [], legend: { type: 'categories', entries: [] } };
	private xs = new Float32Array(0);
	private ys = new Float32Array(0);
	private cam: Camera = { x: 0, y: 0, scale: 1, width: 300, height: 260 };
	private userMovedCamera = false;
	private kinds = new Set<ExplorerEdgeKind>(['link', 'embed', 'property', 'suggested']);
	private filterWords: string[] = [];
	private isolatedEntry: number | null = null;
	private highlighted: Set<number> | null = null;
	private visible: boolean[] = [];
	private hovered = -1;
	private selected = -1;
	private path: number[] = [];
	private theme: Theme;
	private drag: { x: number; y: number; moved: boolean } | null = null;
	private nodeDrag: { i: number; pin: boolean; moved: boolean; timer: number | null } | null = null;
	private halo = false;
	/** Smoothed positions of the area names (world coordinates), while positions are live. */
	private labelAt = new Map<number, { x: number; y: number }>();
	private smoothLabels = false;
	private areaBoxes: { box: [number, number, number, number]; index: number }[] = [];
	private hoveredArea = -1;
	private frame: number | null = null;
	private animation: number | null = null;
	private disposed = false;

	private readonly viewChange: { schedule(): void; cancel(): void };
	private readonly motion: CameraMotion;

	constructor(container: HTMLElement, options: Partial<ExplorerOptions> = {}) {
		this.options = options;
		this.doc = container.ownerDocument;
		const view = this.doc.defaultView;
		this.viewChange = debounced(view, VIEW_CHANGE_DELAY_MS, () => {
			if (!this.disposed) this.options.onViewChange?.(this.getViewState());
		});
		this.motion = new CameraMotion(
			view,
			() => this.options.reducedMotion ?? prefersReducedMotion(view),
			() => this.cam,
			(cam) => {
				this.cam = keepSize(cam, this.cam);
				this.draw();
			},
		);
		this.labels = { ...DEFAULT_EXPLORER_LABELS, ...options.labels };
		this.root = this.el('div', 'sa-explorer');
		this.canvas = this.el('canvas', 'sa-explorer-canvas');
		this.canvas.tabIndex = 0;
		this.canvas.setAttribute('role', 'img');
		this.canvas.setAttribute('aria-label', this.labels.canvas);
		this.legendEl = this.el('div', 'sa-explorer-legend');
		this.legendEl.setAttribute('role', 'group');
		this.legendEl.setAttribute('aria-label', this.labels.legend);
		this.status = this.el('p', 'sa-explorer-status');
		this.status.setAttribute('role', 'status');
		this.status.setAttribute('aria-live', 'polite');
		this.root.append(this.canvas, this.legendEl, this.status);
		container.append(this.root);
		this.theme = readTheme(this.canvas);

		// Two fingers zoom and pan (installed first: it takes their events from the gestures below).
		this.cleanups.push(installPinch(this.canvas, {
			start: () => {
				const d = this.nodeDrag;
				if (d) {
					if (d.timer !== null) this.doc.defaultView?.clearTimeout(d.timer);
					if (d.moved) this.options.onNodeDrag?.(d.i, this.xs[d.i]!, this.ys[d.i]!, 'end', d.pin);
				}
				this.nodeDrag = null;
				this.drag = null;
				this.motion.cancel();
			},
			move: (previous, next) => {
				this.cam = pinchCamera(this.cam, previous, next);
				this.userMovedCamera = true;
				this.draw();
				this.viewChange.schedule();
			},
		}));
		this.listen(this.canvas, 'pointerdown', (e) => {
			this.setHovered(-1);
			this.canvas.setPointerCapture(e.pointerId);
			const i = this.options.onNodeDrag ? this.pick(e) : -1;
			if (i >= 0) {
				const drag = { i, pin: e.shiftKey, moved: false, timer: null as number | null };
				// A long press pins the node too.
				drag.timer = this.doc.defaultView?.setTimeout(() => {
					drag.pin = true;
				}, 500) ?? null;
				this.nodeDrag = drag;
				return;
			}
			this.drag = { x: e.clientX, y: e.clientY, moved: false };
		});
		this.listen(this.canvas, 'pointermove', (e) => {
			if (this.nodeDrag) {
				const d = this.nodeDrag;
				const r = this.canvas.getBoundingClientRect();
				const w = screenToWorld(this.cam, e.clientX - r.left, e.clientY - r.top);
				if (!d.moved) {
					d.moved = true;
					if (d.timer !== null) this.doc.defaultView?.clearTimeout(d.timer);
					this.options.onNodeDrag?.(d.i, w.x, w.y, 'start', d.pin);
				}
				this.xs[d.i] = w.x;
				this.ys[d.i] = w.y;
				this.options.onNodeDrag?.(d.i, w.x, w.y, 'move', d.pin);
				this.requestDraw();
				return;
			}
			if (this.drag) {
				const dx = e.clientX - this.drag.x;
				const dy = e.clientY - this.drag.y;
				if (!this.drag.moved && Math.hypot(dx, dy) < 4) return;
				this.drag = { x: e.clientX, y: e.clientY, moved: true };
				this.motion.cancel();
				this.cam = { ...this.cam, x: this.cam.x - dx / this.cam.scale, y: this.cam.y - dy / this.cam.scale };
				this.userMovedCamera = true;
				this.draw();
				this.viewChange.schedule();
				return;
			}
			const i = e.pointerType === 'touch' ? -1 : this.pick(e);
			const area = i < 0 && e.pointerType !== 'touch' ? this.pickArea(e) : -1;
			if (i !== this.hovered || area !== this.hoveredArea) {
				this.setHovered(i);
				if (area !== this.hoveredArea) {
					this.hoveredArea = area;
					this.highlight(area >= 0 ? (this.data.areas?.[area]?.members ?? null) : null);
				}
				this.canvas.classList.toggle('sa-explorer-canvas-pointer', i >= 0 || area >= 0);
				this.draw();
			}
		});
		this.listen(this.canvas, 'pointerleave', () => {
			this.setHovered(-1);
			if (this.hoveredArea !== -1) {
				this.hoveredArea = -1;
				this.highlight(null);
			}
			this.canvas.classList.remove('sa-explorer-canvas-pointer');
			this.draw();
		});
		this.listen(this.canvas, 'pointerup', (e) => {
			if (this.nodeDrag) {
				const d = this.nodeDrag;
				this.nodeDrag = null;
				if (d.timer !== null) this.doc.defaultView?.clearTimeout(d.timer);
				if (d.moved) this.options.onNodeDrag?.(d.i, this.xs[d.i]!, this.ys[d.i]!, 'end', d.pin);
				else this.selectIndex(d.i);
				this.viewChange.schedule();
				return;
			}
			const click = this.drag && !this.drag.moved;
			this.drag = null;
			if (!click) return;
			const i = this.pick(e);
			const area = i < 0 ? this.pickArea(e) : -1;
			if (area >= 0) this.centreOnArea(area);
			else this.selectIndex(i);
			this.viewChange.schedule();
		});
		this.listen(this.canvas, 'dblclick', (e) => {
			const n = this.data.nodes[this.pick(e)];
			if (n) {
				this.options.onOpen?.(n.id);
				return;
			}
			const area = this.pickArea(e);
			if (area >= 0) this.options.onAreaOpen?.(area);
		});
		this.listen(
			this.canvas,
			'wheel',
			(e) => {
				e.preventDefault();
				const r = this.canvas.getBoundingClientRect();
				this.motion.cancel();
				this.cam = zoomAt(this.cam, e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
				this.userMovedCamera = true;
				this.draw();
				this.viewChange.schedule();
			},
			{ passive: false },
		);
		this.listen(this.canvas, 'keydown', (e) => {
			this.onKey(e);
		});
		const win = this.doc.defaultView;
		if (win && 'ResizeObserver' in win) {
			const observer = new win.ResizeObserver(() => {
				this.resize();
			});
			observer.observe(this.canvas);
			this.cleanups.push(() => {
				observer.disconnect();
			});
		}
		this.resize();
	}

	// ---- data -------------------------------------------------------------------------------

	/** Replaces everything; the selection is kept when its note is still there. */
	setData(data: ExplorerData): void {
		const selectedId = this.data.nodes[this.selected]?.id;
		const pathIds = this.path.map((i) => this.data.nodes[i]?.id);
		this.stopAnimation();
		this.setHovered(-1);
		this.data = data;
		this.xs = Float32Array.from(data.nodes.map((n) => n.x));
		this.ys = Float32Array.from(data.nodes.map((n) => n.y));
		const index = new Map(data.nodes.map((n, i) => [n.id, i]));
		this.selected = selectedId !== undefined ? (index.get(selectedId) ?? -1) : -1;
		this.path = pathIds.map((id) => (id === undefined ? -1 : (index.get(id) ?? -1))).filter((i) => i >= 0);
		this.hovered = -1;
		this.hoveredArea = -1;
		this.highlighted = null;
		this.isolatedEntry = null;
		this.labelAt.clear();
		this.smoothLabels = false;
		this.renderLegend();
		this.update();
	}

	/** Moves the notes to new positions (same order), animated unless reduced motion is asked. */
	setPositions(xs: Float32Array, ys: Float32Array, animate = true): void {
		if (xs.length !== this.data.nodes.length || ys.length !== this.data.nodes.length) throw new Error('setPositions: one position per note is expected');
		this.stopAnimation();
		const win = this.doc.defaultView;
		const reduce = win ? win.matchMedia('(prefers-reduced-motion: reduce)').matches : false;
		const raf = win ? win.requestAnimationFrame.bind(win) : null;
		const commit = (): void => {
			this.xs = Float32Array.from(xs);
			this.ys = Float32Array.from(ys);
			this.data.nodes.forEach((n, i) => {
				n.x = xs[i]!;
				n.y = ys[i]!;
			});
			if (!this.userMovedCamera) this.fit();
			this.draw();
		};
		if (!animate || reduce || !raf) {
			commit();
			return;
		}
		const fromX = Float32Array.from(this.xs);
		const fromY = Float32Array.from(this.ys);
		const start = win!.performance.now();
		const duration = 450;
		const frame = (now: number): void => {
			const t = Math.min(1, (now - start) / duration);
			const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
			for (let i = 0; i < fromX.length; i++) {
				this.xs[i] = fromX[i]! + (xs[i]! - fromX[i]!) * e;
				this.ys[i] = fromY[i]! + (ys[i]! - fromY[i]!) * e;
			}
			if (t < 1) {
				this.draw();
				this.animation = raf(frame);
			} else {
				this.animation = null;
				commit();
			}
		};
		this.animation = raf(frame);
	}

	/**
	 * Positions computed elsewhere, frame after frame (the free physics): no animation and no
	 * refit; drawn at the next animation frame; area names follow smoothly.
	 */
	setLivePositions(xs: Float32Array, ys: Float32Array): void {
		if (xs.length !== this.data.nodes.length || ys.length !== this.data.nodes.length) return;
		this.stopAnimation();
		const dragged = this.nodeDrag?.moved ? this.nodeDrag.i : -1;
		for (let i = 0; i < xs.length; i++) {
			if (i === dragged) continue;
			this.xs[i] = xs[i]!;
			this.ys[i] = ys[i]!;
		}
		this.smoothLabels = true;
		this.requestDraw();
	}

	/** Translucent halo of each area under its notes. */
	setHalo(on: boolean): void {
		this.halo = on;
		this.draw();
	}

	/** Kinds of edges drawn. */
	setEdgeKinds(kinds: Iterable<ExplorerEdgeKind>): void {
		this.kinds = new Set(kinds);
		this.draw();
	}

	/** Shows only the notes whose title contains all the words of `text` (accents and case ignored). */
	setFilter(text: string): void {
		this.filterWords = fold(text).split(/\s+/).filter(Boolean);
		this.update();
	}

	/** Highlights some notes (others are dimmed), or none with null. */
	highlight(indices: Iterable<number> | null): void {
		this.highlighted = indices ? new Set(indices) : null;
		this.draw();
	}

	/** The path of a drift, drawn as a line through the notes. */
	setPath(ids: readonly string[]): void {
		const index = new Map(this.data.nodes.map((n, i) => [n.id, i]));
		this.path = ids.map((id) => index.get(id) ?? -1).filter((i) => i >= 0);
		this.draw();
	}

	select(id: string | null, options: { centre?: boolean } = {}): void {
		const i = id === null ? -1 : this.data.nodes.findIndex((n) => n.id === id);
		this.selectIndex(i, false);
		if (i >= 0 && options.centre) this.centreOn(i);
	}

	selectedId(): string | null {
		return this.data.nodes[this.selected]?.id ?? null;
	}

	/** Camera, selection and drift path, as they are now. */
	getViewState(): ViewState {
		return {
			version: 1,
			kind: 'explorer',
			camera: cameraState(this.cam),
			selected: this.selectedId(),
			path: this.path.map((i) => this.data.nodes[i]!.id),
		};
	}

	/**
	 * Restores a state from `getViewState`: the path and the selection (unknown notes are left
	 * out), then the camera as given. Throws `ViewStateError` for a state of another kind or version.
	 */
	setViewState(state: ViewState, options: RestoreOptions = {}): void {
		const s = checkViewState(state, 'explorer', 2);
		this.setPath(s.path ?? []);
		this.selectIndex(s.selected === null ? -1 : this.data.nodes.findIndex((n) => n.id === s.selected), false);
		this.userMovedCamera = true;
		this.motion.move(cameraFromState(s.camera as Camera2DState, this.cam.width, this.cam.height), options.animate ?? false);
	}

	/** Selects a shown note and centres the view on it; false, changing nothing, if it is not shown. */
	centerOn(id: string, options: CenterOptions = {}): boolean {
		const i = this.data.nodes.findIndex((n) => n.id === id);
		if (i < 0 || !this.visible[i]) return false;
		this.selectIndex(i);
		const scale = options.zoom !== undefined ? clampScale(this.fittedCamera().scale * options.zoom) : this.cam.scale;
		this.userMovedCamera = true;
		this.motion.move({ ...this.cam, x: this.xs[i]!, y: this.ys[i]!, scale }, options.animate ?? true);
		this.viewChange.schedule();
		return true;
	}

	/** Ids of the notes shown (filter and legend isolation applied). */
	visibleIds(): string[] {
		return this.data.nodes.filter((_, i) => this.visible[i]).map((n) => n.id);
	}

	/** Shows every visible note. */
	fitAll(): void {
		this.userMovedCamera = false;
		this.fit();
		this.draw();
	}

	refreshTheme(): void {
		this.theme = readTheme(this.canvas);
		this.draw();
	}

	notifyResize(): void {
		this.resize();
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.viewChange.cancel();
		this.motion.cancel();
		this.stopAnimation();
		if (this.frame !== null) this.doc.defaultView?.cancelAnimationFrame(this.frame);
		if (this.nodeDrag?.timer != null) this.doc.defaultView?.clearTimeout(this.nodeDrag.timer);
		for (const c of this.cleanups.splice(0)) c();
		this.root.remove();
	}

	// ---- state ------------------------------------------------------------------------------

	private update(): void {
		const entry = this.isolatedEntry !== null && this.data.legend.type === 'categories' ? this.data.legend.entries[this.isolatedEntry] : undefined;
		const inEntry = entry ? new Set(entry.members) : null;
		this.visible = this.data.nodes.map((n, i) => (inEntry === null || inEntry.has(i)) && this.filterWords.every((w) => fold(n.label).includes(w)));
		if (this.hovered >= 0 && !this.visible[this.hovered]) this.setHovered(-1);
		this.announce();
		if (!this.userMovedCamera) this.fit();
		this.draw();
	}

	private setHovered(index: number): void {
		if (index === this.hovered) return;
		this.hovered = index;
		this.options.onHover?.(this.data.nodes[index]?.id ?? null);
	}

	private announce(): void {
		const base = this.labels.shown(this.visible.filter(Boolean).length, this.data.nodes.length);
		const n = this.data.nodes[this.selected];
		this.status.textContent = n ? `${base}. ${this.labels.selected(n.label)}` : base;
	}

	private renderLegend(): void {
		this.legendEl.replaceChildren();
		const legend = this.data.legend;
		if (legend.type === 'scale') {
			const min = this.el('span');
			min.textContent = legend.minLabel;
			const scale = this.el('span', 'sa-explorer-scale');
			scale.setAttribute('aria-hidden', 'true');
			for (const c of legend.colours) {
				const s = this.el('span');
				s.style.setProperty('--sa-swatch', c);
				scale.append(s);
			}
			const max = this.el('span');
			max.textContent = legend.maxLabel;
			this.legendEl.append(min, scale, max);
			if (legend.missing) {
				const m = this.el('span');
				const sw = this.el('span', 'sa-explorer-swatch');
				sw.style.setProperty('--sa-swatch', legend.missing.colour);
				m.append(sw, this.doc.createTextNode(` ${legend.missing.label}`));
				this.legendEl.append(m);
			}
			return;
		}
		legend.entries.forEach((entry, k) => {
			const b = this.el('button');
			b.type = 'button';
			b.dataset.entry = String(k);
			b.setAttribute('aria-pressed', String(this.isolatedEntry === k));
			const sw = this.el('span', 'sa-explorer-swatch');
			sw.style.setProperty('--sa-swatch', entry.colour);
			b.append(sw, this.doc.createTextNode(`${entry.label} (${entry.count})`));
			const on = (): void => {
				this.highlight(entry.members);
			};
			const off = (): void => {
				this.highlight(null);
			};
			b.addEventListener('mouseenter', on);
			b.addEventListener('focus', on);
			b.addEventListener('mouseleave', off);
			b.addEventListener('blur', off);
			b.addEventListener('click', () => {
				this.isolatedEntry = this.isolatedEntry === k ? null : k;
				this.legendEl.querySelectorAll<HTMLButtonElement>('button').forEach((x) => {
					x.setAttribute('aria-pressed', String(Number(x.dataset.entry) === this.isolatedEntry));
				});
				this.update();
			});
			this.legendEl.append(b);
		});
	}

	// ---- drawing ----------------------------------------------------------------------------

	private requestDraw(): void {
		const win = this.doc.defaultView;
		if (!win || this.frame !== null) return;
		this.frame = win.requestAnimationFrame(() => {
			this.frame = null;
			this.draw();
		});
	}

	private stopAnimation(): void {
		if (this.animation !== null) this.doc.defaultView?.cancelAnimationFrame(this.animation);
		this.animation = null;
	}

	private resize(): void {
		if (this.canvas.isConnected) this.theme = readTheme(this.canvas);
		const ratio = this.doc.defaultView?.devicePixelRatio ?? 1;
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

	/** Camera showing every note shown. */
	private fittedCamera(): Camera {
		const keep = this.visible.some(Boolean) ? this.visible : this.data.nodes.map(() => true);
		const xs = Float32Array.from(this.xs.filter((_, i) => keep[i]));
		const ys = Float32Array.from(this.ys.filter((_, i) => keep[i]));
		return fitCamera(xs, ys, this.cam.width, this.cam.height, 28);
	}

	/** Moves the camera to a note, smoothly unless reduced motion is asked. */
	private centreOn(i: number): void {
		const x = this.xs[i];
		const y = this.ys[i];
		if (x === undefined || y === undefined) return;
		this.userMovedCamera = true;
		this.motion.move({ ...this.cam, x, y }, true);
	}

	/** Follows a note (drift): centres the camera on it and selects it. */
	follow(id: string): void {
		this.select(id, { centre: true });
	}

	private radius(i: number): number {
		return 2.5 + 5 * Math.sqrt(Math.max(0, Math.min(1, this.data.nodes[i]?.size ?? 0)));
	}

	private draw(): void {
		if (this.disposed) return;
		const ctx = this.canvas.getContext('2d');
		if (!ctx) return;
		const { cam, theme } = this;
		const ratio = this.doc.defaultView?.devicePixelRatio ?? 1;
		ctx.save();
		clearCanvas(ctx, ratio, cam);
		const nodes = this.data.nodes;
		const on = (i: number): boolean => this.visible[i] === true && (this.highlighted === null || this.highlighted.has(i));
		const screen = (i: number): { x: number; y: number } => worldToScreen(cam, this.xs[i]!, this.ys[i]!);

		// Edges: all of them when few, else only those of the hovered or selected note.
		const edges = this.data.edges.filter((e) => this.kinds.has(e.kind) && this.visible[e.a] && this.visible[e.b]);
		const focus = new Set([this.hovered, this.selected].filter((i) => i >= 0));
		const maxEdges = this.options.maxEdges ?? 3000;
		const drawn = edges.length <= maxEdges ? edges : edges.filter((e) => focus.has(e.a) || focus.has(e.b));
		for (const e of drawn) {
			const a = screen(e.a);
			const b = screen(e.b);
			const active = focus.has(e.a) || focus.has(e.b);
			ctx.globalAlpha = active ? 0.9 : on(e.a) && on(e.b) ? 0.35 : 0.06;
			ctx.strokeStyle = e.kind === 'suggested' ? theme.accent : theme.edge;
			ctx.lineWidth = active ? 1.5 : 1;
			ctx.setLineDash(e.kind === 'suggested' ? [4, 3] : e.kind === 'embed' ? [1, 2] : e.kind === 'property' ? [6, 2, 1, 2] : []);
			ctx.beginPath();
			ctx.moveTo(a.x, a.y);
			ctx.lineTo(b.x, b.y);
			ctx.stroke();
		}
		ctx.setLineDash([]);

		// Drift path.
		if (this.path.length > 1) {
			ctx.globalAlpha = 0.9;
			ctx.strokeStyle = theme.accent;
			ctx.lineWidth = 2.5;
			ctx.beginPath();
			this.path.forEach((i, k) => {
				const s = screen(i);
				if (k === 0) ctx.moveTo(s.x, s.y);
				else ctx.lineTo(s.x, s.y);
			});
			ctx.stroke();
		}

		// Halos: soft discs of each area's colour under its notes.
		if (this.halo) {
			const r = Math.max(10, 18 * Math.sqrt(cam.scale));
			for (const a of this.data.areas ?? []) {
				if (!a.colour) continue;
				ctx.fillStyle = a.colour;
				ctx.globalAlpha = 0.07;
				for (const i of a.members) {
					if (!this.visible[i]) continue;
					const s = screen(i);
					ctx.beginPath();
					ctx.arc(s.x, s.y, r, 0, 2 * Math.PI);
					ctx.fill();
				}
			}
		}

		// Notes.
		for (let i = 0; i < nodes.length; i++) {
			const s = screen(i);
			ctx.globalAlpha = on(i) ? 0.9 : 0.1;
			ctx.fillStyle = nodes[i]!.colour;
			ctx.beginPath();
			ctx.arc(s.x, s.y, this.radius(i), 0, 2 * Math.PI);
			ctx.fill();
			if (focus.has(i)) {
				ctx.globalAlpha = 1;
				ctx.strokeStyle = theme.text;
				ctx.lineWidth = 2;
				ctx.beginPath();
				ctx.arc(s.x, s.y, this.radius(i) + 3, 0, 2 * Math.PI);
				ctx.stroke();
			}
		}

		// Area names at the centre of their visible members; overlapping names are skipped.
		ctx.globalAlpha = 1;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.lineJoin = 'round';
		const family = theme.font.replace(/^[\d.]+px\s*/, '');
		const boxes: [number, number, number, number][] = [];
		this.areaBoxes = [];
		const areas = (this.data.areas ?? [])
			.map((a, index) => ({ index, name: a.name, members: a.members.filter((i) => this.visible[i]) }))
			.filter((a) => a.members.length > 0)
			.sort((a, b) => b.members.length - a.members.length);
		const biggest = Math.max(1, ...areas.map((a) => a.members.length));
		for (const a of areas) {
			let sx = 0;
			let sy = 0;
			for (const i of a.members) {
				sx += this.xs[i]!;
				sy += this.ys[i]!;
			}
			// While positions are live, the name follows its notes with smoothing.
			const target = { x: sx / a.members.length, y: sy / a.members.length };
			const prev = this.labelAt.get(a.index);
			const at = this.smoothLabels && prev ? { x: prev.x + (target.x - prev.x) * 0.25, y: prev.y + (target.y - prev.y) * 0.25 } : target;
			this.labelAt.set(a.index, at);
			if (this.smoothLabels && prev && Math.hypot(at.x - target.x, at.y - target.y) * cam.scale > 0.5) this.requestDraw();
			const c = worldToScreen(cam, at.x, at.y);
			const size = Math.round(11 + 6 * Math.sqrt(a.members.length / biggest));
			ctx.font = `600 ${size}px ${family}`;
			const w = ctx.measureText(a.name).width;
			const x = Math.min(cam.width - w / 2 - 4, Math.max(w / 2 + 4, c.x));
			const y = Math.min(cam.height - size, Math.max(size, c.y));
			const box: [number, number, number, number] = [x - w / 2, y - size / 2, x + w / 2, y + size / 2];
			if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
			boxes.push(box);
			this.areaBoxes.push({ box, index: a.index });
			ctx.strokeStyle = theme.background;
			ctx.lineWidth = 4;
			ctx.strokeText(a.name, x, y);
			ctx.fillStyle = theme.text;
			ctx.fillText(a.name, x, y);
		}

		// Label of the hovered and selected notes.
		ctx.font = theme.font;
		ctx.textAlign = 'left';
		for (const i of focus) {
			const s = screen(i);
			const label = nodes[i]!.label;
			ctx.strokeStyle = theme.background;
			ctx.lineWidth = 3;
			ctx.strokeText(label, s.x + this.radius(i) + 6, s.y);
			ctx.fillStyle = theme.text;
			ctx.fillText(label, s.x + this.radius(i) + 6, s.y);
		}
		ctx.restore();
	}

	// ---- interaction ------------------------------------------------------------------------

	private pick(e: MouseEvent): number {
		const r = this.canvas.getBoundingClientRect();
		return pickNode(this.xs, this.ys, this.cam, e.clientX - r.left, e.clientY - r.top, 12, (i) => this.visible[i] === true);
	}

	/** Index of the area whose name is under the pointer, or -1. */
	private pickArea(e: MouseEvent): number {
		const r = this.canvas.getBoundingClientRect();
		const x = e.clientX - r.left;
		const y = e.clientY - r.top;
		return this.areaBoxes.find(({ box }) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3])?.index ?? -1;
	}

	private centreOnArea(index: number): void {
		const at = this.labelAt.get(index);
		if (!at) return;
		this.userMovedCamera = true;
		this.cam = { ...this.cam, x: at.x, y: at.y };
		this.draw();
	}

	private selectIndex(i: number, notify = true): void {
		const changed = i !== this.selected;
		this.selected = i;
		if (this.options.neighbourHighlight) {
			if (i < 0) this.highlighted = null;
			else {
				const near = new Set([i]);
				for (const e of this.data.edges) {
					if (!this.kinds.has(e.kind)) continue;
					if (e.a === i) near.add(e.b);
					else if (e.b === i) near.add(e.a);
				}
				this.highlighted = near;
			}
		}
		this.announce();
		this.draw();
		if (changed && notify) this.options.onSelect?.(this.data.nodes[i]?.id ?? null);
	}

	private onKey(e: KeyboardEvent): void {
		const step = 40 / this.cam.scale;
		let handled = true;
		switch (e.key) {
			case '+':
			case '=':
				this.cam = zoomAt(this.cam, this.cam.width / 2, this.cam.height / 2, 1.25);
				this.userMovedCamera = true;
				break;
			case '-':
				this.cam = zoomAt(this.cam, this.cam.width / 2, this.cam.height / 2, 0.8);
				this.userMovedCamera = true;
				break;
			case '0':
				this.userMovedCamera = false;
				this.fit();
				break;
			case 'ArrowLeft':
			case 'ArrowRight':
			case 'ArrowUp':
			case 'ArrowDown': {
				const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
				this.cam = { ...this.cam, x: this.cam.x + d[0]!, y: this.cam.y + d[1]! };
				this.userMovedCamera = true;
				break;
			}
			case 'n':
			case 'p': {
				const visible = this.data.nodes.map((_, i) => i).filter((i) => this.visible[i]);
				if (visible.length === 0) break;
				const at = visible.indexOf(this.selected);
				const next = e.key === 'n' ? (at + 1) % visible.length : (at <= 0 ? visible.length : at) - 1;
				this.selectIndex(visible[next]!);
				this.centreOn(visible[next]!);
				break;
			}
			case 'Enter': {
				const n = this.data.nodes[this.selected];
				if (n) this.options.onOpen?.(n.id);
				break;
			}
			case 'Escape':
				this.selectIndex(-1);
				break;
			default:
				handled = false;
		}
		if (handled) {
			e.preventDefault();
			this.draw();
			this.viewChange.schedule();
		}
	}

	/** World coordinates under a screen point (for hosts adding their own interactions). */
	worldAt(sx: number, sy: number): { x: number; y: number } {
		return screenToWorld(this.cam, sx, sy);
	}

	// ---- helpers ----------------------------------------------------------------------------

	private el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] {
		const el = this.doc.createElement(tag);
		if (cls) el.className = cls;
		return el;
	}

	private listen<K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, handler: (e: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions): void {
		target.addEventListener(type, handler, options);
		this.cleanups.push(() => {
			target.removeEventListener(type, handler, options);
		});
	}
}

export const EDGE_KINDS: readonly ExplorerEdgeKind[] = ALL_KINDS;

const fold = (s: string): string => s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();
