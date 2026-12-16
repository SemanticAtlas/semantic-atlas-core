/**
 * Canvas 2D drawing of a node-link graph. Shapes, not only colours, tell the edge kinds apart:
 * links are solid, embeds dashed, property links dotted, links to notes that do not exist yet
 * dash-dotted, towards hollow "ghost" nodes.
 */
import type { LinkLayer } from '../model/graph.js';
import { worldToScreen, type Camera } from './camera.js';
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

const DASH: Record<LinkLayer | 'unresolved', number[]> = { link: [], embed: [6, 4], property: [1.5, 3], unresolved: [9, 3, 2, 3] };

export const nodeRadius = (degree: number): number => 4 + Math.sqrt(degree) * 1.5;

/** Radius of a node: from its relative size in [0, 1] when finite, else from its link degree, times `scale`. */
export function graphNodeRadius(node: { degree: number; size?: number | null; scale?: number }): number {
	const { size } = node;
	const base = typeof size === 'number' && Number.isFinite(size) ? 2.5 + 5 * Math.sqrt(Math.min(1, Math.max(0, size))) : nodeRadius(node.degree);
	return base * (node.scale ?? 1);
}

/**
 * Clears the whole bitmap of the canvas, then draws in CSS pixels. Clearing only the camera's
 * rectangle would leave old frames below it when the canvas is larger than the camera.
 */
export function clearCanvas(ctx: CanvasRenderingContext2D, ratio: number, cam: { width: number; height: number }): void {
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	// A context of a test, or of an offscreen surface, may come without its canvas.
	const canvas = (ctx as { canvas?: { width: number; height: number } }).canvas;
	ctx.clearRect(0, 0, canvas ? canvas.width : cam.width * ratio, canvas ? canvas.height : cam.height * ratio);
	ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

export function drawGraph(ctx: CanvasRenderingContext2D, s: GraphScene): void {
	const { cam, theme } = s;
	ctx.save();
	clearCanvas(ctx, s.pixelRatio, cam);
	const dimmed = s.selected >= 0;
	const touchesSelection = (i: number, j: number): boolean => i === s.selected || j === s.selected;
	const radius = (i: number): number => graphNodeRadius({ degree: s.degrees[i] ?? 0, size: s.sizes?.[i] ?? null, scale: s.nodeScale ?? 1 });

	// Edges, with an arrowhead at the target.
	for (let k = 0; k < s.rows.length; k++) {
		const i = s.rows[k]!;
		const j = s.cols[k]!;
		if (i === j) continue;
		const a = worldToScreen(cam, s.xs[i]!, s.ys[i]!);
		const b = worldToScreen(cam, s.xs[j]!, s.ys[j]!);
		const strong = dimmed && touchesSelection(i, j);
		ctx.globalAlpha = dimmed && !strong ? 0.25 : 0.8;
		ctx.strokeStyle = strong ? theme.accent : theme.edge;
		ctx.fillStyle = ctx.strokeStyle;
		ctx.lineWidth = (strong ? 2 : 1) * (s.linkWidth ?? 1);
		ctx.setLineDash(DASH[s.kinds[k] ?? 'link']);
		const len = Math.hypot(b.x - a.x, b.y - a.y);
		if (len < 1e-3) continue;
		const ux = (b.x - a.x) / len;
		const uy = (b.y - a.y) / len;
		const end = radius(j) + 1;
		const tipX = b.x - ux * end;
		const tipY = b.y - uy * end;
		ctx.beginPath();
		ctx.moveTo(a.x, a.y);
		ctx.lineTo(tipX, tipY);
		ctx.stroke();
		if (s.showArrows !== false && len > 3 * end) {
			ctx.setLineDash([]);
			ctx.beginPath();
			ctx.moveTo(tipX, tipY);
			ctx.lineTo(tipX - ux * 7 - uy * 3.5, tipY - uy * 7 + ux * 3.5);
			ctx.lineTo(tipX - ux * 7 + uy * 3.5, tipY - uy * 7 - ux * 3.5);
			ctx.closePath();
			ctx.fill();
		}
	}
	ctx.setLineDash([]);

	for (const { a: i, b: j, kind } of s.overlays ?? []) {
		if (i === j || i < 0 || j < 0 || i >= s.xs.length || j >= s.xs.length) continue;
		const a = worldToScreen(cam, s.xs[i]!, s.ys[i]!);
		const b = worldToScreen(cam, s.xs[j]!, s.ys[j]!);
		const strong = dimmed && touchesSelection(i, j);
		ctx.globalAlpha = dimmed && !strong ? 0.2 : 0.65;
		// A semantic overlay keeps its own colour, even next to the selection, so it is never taken for a link.
		ctx.strokeStyle = kind === 'semantic' ? (theme.semantic ?? theme.edge) : strong ? theme.accent : theme.edge;
		ctx.lineWidth = (strong ? 2 : 1) * (s.linkWidth ?? 1);
		ctx.setLineDash(kind === 'semantic' ? [2, 6] : [8, 4, 2, 4, 2, 4]);
		ctx.beginPath();
		ctx.moveTo(a.x, a.y);
		ctx.lineTo(b.x, b.y);
		ctx.stroke();
	}
	ctx.setLineDash([]);

	// Nodes: the selection and the focus get a ring, so colour is never the only cue.
	for (let i = 0; i < s.xs.length; i++) {
		const p = worldToScreen(cam, s.xs[i]!, s.ys[i]!);
		const r = radius(i);
		const strong = i === s.selected || s.highlighted.has(i) || i === s.hovered;
		const ghost = s.ghosts.has(i);
		ctx.globalAlpha = (dimmed && !strong ? 0.35 : 1) * (ghost ? 0.7 : 1);
		const colour = i === s.selected || i === s.hovered ? theme.accent : (s.colours?.[i] ?? theme.node);
		ctx.beginPath();
		ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
		if (ghost) {
			ctx.fillStyle = theme.background;
			ctx.fill();
			ctx.strokeStyle = colour;
			ctx.lineWidth = 1.5;
			ctx.setLineDash([3, 2]);
			ctx.stroke();
			ctx.setLineDash([]);
		} else {
			ctx.fillStyle = colour;
			ctx.fill();
		}
		if (i === s.selected || i === s.focus) {
			ctx.globalAlpha = 1;
			ctx.strokeStyle = theme.accent;
			ctx.lineWidth = 2;
			ctx.beginPath();
			ctx.arc(p.x, p.y, r + 3, 0, 2 * Math.PI);
			ctx.stroke();
		}
	}

	// Labels: always for the selection, the hovered node, the focus and the highlighted nodes;
	// for everyone else when zoomed in, the most linked first, skipping overlaps.
	ctx.globalAlpha = 1;
	ctx.font = theme.font;
	ctx.textBaseline = 'middle';
	ctx.lineJoin = 'round';
	const priority = (i: number): number =>
		i === s.selected || i === s.hovered || i === s.focus ? 3 : s.showAllLabels === false ? 0 : s.highlighted.has(i) ? 2 : s.showAllLabels === true || cam.scale >= 1.2 ? 1 : 0;
	const order = Array.from({ length: s.xs.length }, (_, i) => i)
		.filter((i) => priority(i) > 0)
		.sort((a, b) => priority(b) - priority(a) || (s.degrees[b] ?? 0) - (s.degrees[a] ?? 0) || a - b);
	const boxes: [number, number, number, number][] = [];
	for (const i of order) {
		const threshold = s.labelFade ?? 0;
		ctx.globalAlpha = priority(i) === 3 || threshold <= 0 ? 1 : Math.min(1, Math.max(0, cam.scale / threshold));
		if (ctx.globalAlpha === 0) continue;
		const label = s.labels[i] ?? '';
		if (!label) continue;
		const p = worldToScreen(cam, s.xs[i]!, s.ys[i]!);
		const x = p.x + radius(i) + 7; // clear of the selection ring (radius + 3)
		const w = ctx.measureText(label).width;
		const h = 14;
		const box: [number, number, number, number] = [x, p.y - h / 2, x + w, p.y + h / 2];
		const overlaps = boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
		if (overlaps && priority(i) < 3) continue;
		if (box[2] < 0 || box[0] > cam.width || box[3] < 0 || box[1] > cam.height) continue;
		boxes.push(box);
		ctx.strokeStyle = theme.background;
		ctx.lineWidth = 3;
		ctx.strokeText(label, x, p.y);
		ctx.fillStyle = theme.text;
		ctx.fillText(label, x, p.y);
	}
	ctx.restore();
}
