/**
 * Two-finger pinch on a canvas: zoom around the middle of the fingers, and pan as the middle
 * moves. Shared by the 2D views (relations, map, explorer) and the 3D space. A single finger keeps
 * the view's own gestures (pan, select, drag a note); a second finger turns them into a pinch.
 */
import { clampScale, zoomAt, type Camera } from './camera.js';

export interface Pinch {
	/** Middle of the two fingers, in CSS pixels of the canvas. */
	x: number;
	y: number;
	/** Distance between the fingers, in CSS pixels. */
	distance: number;
}

/** The 2D camera after the fingers went from `previous` to `next`. */
export function pinchCamera(camera: Camera, previous: Pinch, next: Pinch): Camera {
	if (previous.distance < 1 || next.distance < 1) return camera;
	const zoomed = zoomAt(camera, previous.x, previous.y, next.distance / previous.distance);
	const scale = clampScale(zoomed.scale);
	return {
		...zoomed,
		scale,
		x: zoomed.x - (next.x - previous.x) / scale,
		y: zoomed.y - (next.y - previous.y) / scale,
	};
}

export interface PinchHandlers {
	/** A second finger touched: cancel the gesture the first one started. */
	start(): void;
	/** The fingers moved. */
	move(previous: Pinch, next: Pinch): void;
}

/**
 * Listens to touch pointers on `canvas` (capture phase). While two fingers are down, their events
 * do not reach the view's own handlers. Returns a function that removes the listeners.
 */
export function installPinch(canvas: HTMLElement, handlers: PinchHandlers): () => void {
	const pointers = new Map<number, { x: number; y: number }>();
	let pinching = false;
	let previous: Pinch | null = null;
	const position = (e: PointerEvent): { x: number; y: number } => {
		const rect = canvas.getBoundingClientRect();
		return { x: e.clientX - rect.left, y: e.clientY - rect.top };
	};
	const measure = (): Pinch | null => {
		const [a, b] = [...pointers.values()];
		if (!a || !b) return null;
		return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
	};
	const down = (e: PointerEvent): void => {
		if (e.pointerType !== 'touch') return;
		pointers.set(e.pointerId, position(e));
		if (!pinching && pointers.size === 2) {
			pinching = true;
			previous = measure();
			handlers.start();
		}
		if (pinching) {
			e.stopImmediatePropagation();
			try {
				canvas.setPointerCapture(e.pointerId);
			} catch {
				// The pointer may already be released (e.g. in tests): the pinch goes on without capture.
			}
		}
	};
	const move = (e: PointerEvent): void => {
		if (e.pointerType !== 'touch' || !pointers.has(e.pointerId)) return;
		pointers.set(e.pointerId, position(e));
		if (!pinching) return;
		e.stopImmediatePropagation();
		e.preventDefault();
		const next = measure();
		if (previous && next) handlers.move(previous, next);
		previous = next;
	};
	const end = (e: PointerEvent): void => {
		if (e.pointerType !== 'touch' || !pointers.has(e.pointerId)) return;
		pointers.delete(e.pointerId);
		if (!pinching) return;
		e.stopImmediatePropagation();
		previous = measure();
		// The pinch ends when every finger has left: a remaining one does not start panning.
		if (pointers.size === 0) pinching = false;
	};
	canvas.addEventListener('pointerdown', down, true);
	canvas.addEventListener('pointermove', move, true);
	canvas.addEventListener('pointerup', end, true);
	canvas.addEventListener('pointercancel', end, true);
	return () => {
		canvas.removeEventListener('pointerdown', down, true);
		canvas.removeEventListener('pointermove', move, true);
		canvas.removeEventListener('pointerup', end, true);
		canvas.removeEventListener('pointercancel', end, true);
	};
}
