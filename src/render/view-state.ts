/**
 * State of a view (camera, selection, filters) that a host can save and restore: the same shape
 * for `<sa-relations>`, `<sa-map>`, `<sa-explorer>` and `<sa-space>`.
 *
 * Cameras are in the coordinates of the data, not in pixels. A 2D camera keeps the size of the
 * view it was taken in, so that a restored camera shows the same area in a view of another size.
 */
import type { Camera } from './camera.js';
import { clampScale } from './camera.js';

export type ViewKind = 'relations' | 'map' | 'explorer' | 'space';

/** 2D camera: world point at the centre, pixels per world unit, and the view size it was taken in. */
export interface Camera2DState {
	x: number;
	y: number;
	scale: number;
	width: number;
	height: number;
}

/** 3D orbit camera. */
export interface Camera3DState {
	target: [number, number, number];
	distance: number;
	yaw: number;
	pitch: number;
}

export interface ViewState {
	version: 1;
	kind: ViewKind;
	camera: Camera2DState | Camera3DState;
	/** Selected note. */
	selected: string | null;
	/** `<sa-relations>`: note the local graph is centred on, and its depth. */
	focus?: string | null;
	depth?: number;
	/** `<sa-explorer>`: highlighted path (drift). */
	path?: string[];
	/** `<sa-map>`: cluster shown alone (null for all). */
	group?: number | null;
}

export interface RestoreOptions {
	/** Moves the camera smoothly (default false; never with reduced motion). */
	animate?: boolean;
}

export interface CenterOptions {
	/** Moves the camera smoothly (default true; never with reduced motion). */
	animate?: boolean;
	/** Zoom relative to the view showing every note (1); by default the zoom is kept. */
	zoom?: number;
}

/** Thrown by `setViewState` for a state of another kind or version. */
export class ViewStateError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ViewStateError';
	}
}

const finite = (...xs: unknown[]): boolean => xs.every((x) => typeof x === 'number' && Number.isFinite(x));

/** Checks the shape of a state given to a view of `kind`; throws `ViewStateError` otherwise. */
export function checkViewState(state: unknown, kind: ViewKind, dims: 2 | 3): ViewState {
	const s = state as Partial<ViewState> | null;
	if (!s || typeof s !== 'object') throw new ViewStateError('Not a view state');
	if (s.version !== 1) throw new ViewStateError(`View state version ${String(s.version)}, expected 1`);
	if (s.kind !== kind) throw new ViewStateError(`View state of a ${String(s.kind)} view, not of a ${kind} view`);
	const c = s.camera as Partial<Camera2DState & Camera3DState> | undefined;
	const ok =
		dims === 2
			? !!c && finite(c.x, c.y, c.scale, c.width, c.height) && c.scale! > 0 && c.width! > 0 && c.height! > 0
			: !!c && Array.isArray(c.target) && (c.target as unknown[]).length === 3 && finite(...c.target, c.distance, c.yaw, c.pitch) && c.distance! > 0;
	if (!ok) throw new ViewStateError(`Invalid camera for a ${kind} view`);
	if (s.selected !== null && typeof s.selected !== 'string') throw new ViewStateError('Invalid selection');
	return s as ViewState;
}

/** The camera of a 2D view as a state. */
export function cameraState(cam: Camera): Camera2DState {
	return { x: cam.x, y: cam.y, scale: cam.scale, width: cam.width, height: cam.height };
}

/** The 2D camera of a state in a view of this size: the same area stays visible. */
export function cameraFromState(state: Camera2DState, width: number, height: number): Camera {
	const factor = Math.min(width / state.width, height / state.height);
	return { x: state.x, y: state.y, scale: clampScale(state.scale * factor), width, height };
}

/** Calls `emit` once `delayMs` after the last call of the returned function (end of a gesture). */
export function debounced(win: Window | null, delayMs: number, emit: () => void): { schedule(): void; cancel(): void } {
	let timer: number | null = null;
	return {
		schedule() {
			if (!win) return;
			if (timer !== null) win.clearTimeout(timer);
			timer = win.setTimeout(() => {
				timer = null;
				emit();
			}, delayMs);
		},
		cancel() {
			if (timer !== null) win?.clearTimeout(timer);
			timer = null;
		},
	};
}

/** Delay of `sa-viewchange` after the last change. */
export const VIEW_CHANGE_DELAY_MS = 300;
/** Duration of an animated camera move. */
export const CAMERA_MOVE_MS = 350;

/** Moves a 2D camera smoothly to `to` (ease in-out), calling `apply` each frame; returns a cancel function. */
export function animateCamera(win: Window | null, from: Camera, to: Camera, apply: (cam: Camera) => void, done: () => void): () => void {
	if (!win) {
		apply(to);
		done();
		return () => undefined;
	}
	const start = win.performance.now();
	let frame: number | null = null;
	const step = (): void => {
		const t = Math.min(1, (win.performance.now() - start) / CAMERA_MOVE_MS);
		const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
		// Zoom moves geometrically, so that it looks even.
		apply({
			...to,
			x: from.x + (to.x - from.x) * e,
			y: from.y + (to.y - from.y) * e,
			scale: from.scale * (to.scale / from.scale) ** e,
		});
		if (t < 1) frame = win.requestAnimationFrame(step);
		else {
			frame = null;
			done();
		}
	};
	frame = win.requestAnimationFrame(step);
	return () => {
		if (frame !== null) win.cancelAnimationFrame(frame);
		frame = null;
	};
}

/** Moves a 2D camera at once or smoothly, cancelling a move still running. */
export class CameraMotion {
	private cancelMove: (() => void) | null = null;

	constructor(
		private readonly win: Window | null,
		private readonly reducedMotion: () => boolean,
		private readonly get: () => Camera,
		private readonly set: (cam: Camera) => void,
	) {}

	move(to: Camera, animate: boolean): void {
		this.cancel();
		if (!animate || this.reducedMotion()) {
			this.set(to);
			return;
		}
		this.cancelMove = animateCamera(this.win, this.get(), to, this.set, () => {
			this.cancelMove = null;
		});
	}

	cancel(): void {
		this.cancelMove?.();
		this.cancelMove = null;
	}
}

/** Whether the user asked for reduced motion. */
export function prefersReducedMotion(win: Window | null): boolean {
	return win?.matchMedia('(prefers-reduced-motion: reduce)').matches ?? false;
}
