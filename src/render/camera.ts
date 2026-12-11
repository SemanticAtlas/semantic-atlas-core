/** 2D camera: world centre, zoom, and the size of the drawing area in CSS pixels. */
export interface Camera {
	x: number;
	y: number;
	scale: number;
	width: number;
	height: number;
}

/**
 * `cam` with the size of the view: a camera target or a frame of an animated move was computed
 * with the size at its start, and the view may have been resized since.
 */
export function keepSize(cam: Camera, size: { width: number; height: number }): Camera {
	return { ...cam, width: size.width, height: size.height };
}

export const MIN_SCALE = 1 / 64;
export const MAX_SCALE = 64;

export const clampScale = (s: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

export function worldToScreen(cam: Camera, x: number, y: number): { x: number; y: number } {
	return { x: (x - cam.x) * cam.scale + cam.width / 2, y: (y - cam.y) * cam.scale + cam.height / 2 };
}

export function screenToWorld(cam: Camera, sx: number, sy: number): { x: number; y: number } {
	return { x: (sx - cam.width / 2) / cam.scale + cam.x, y: (sy - cam.height / 2) / cam.scale + cam.y };
}

/** Zooms by `factor` keeping the world point under (sx, sy) in place. */
export function zoomAt(cam: Camera, sx: number, sy: number, factor: number): Camera {
	const anchor = screenToWorld(cam, sx, sy);
	const scale = clampScale(cam.scale * factor);
	return { ...cam, scale, x: anchor.x - (sx - cam.width / 2) / scale, y: anchor.y - (sy - cam.height / 2) / scale };
}

export interface Margins {
	top: number;
	right: number;
	bottom: number;
	left: number;
}

/** Camera showing every point inside the area, `margin` pixels from its edges (one value or one per side). */
export function fitCamera(xs: Float32Array, ys: Float32Array, width: number, height: number, margin: number | Margins): Camera {
	const m: Margins = typeof margin === 'number' ? { top: margin, right: margin, bottom: margin, left: margin } : margin;
	if (xs.length === 0) return { x: 0, y: 0, scale: 1, width, height };
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (let i = 0; i < xs.length; i++) {
		minX = Math.min(minX, xs[i]!);
		maxX = Math.max(maxX, xs[i]!);
		minY = Math.min(minY, ys[i]!);
		maxY = Math.max(maxY, ys[i]!);
	}
	const spanX = Math.max(maxX - minX, 1e-6);
	const spanY = Math.max(maxY - minY, 1e-6);
	const innerW = Math.max(width - m.left - m.right, 1);
	const innerH = Math.max(height - m.top - m.bottom, 1);
	const scale = clampScale(Math.min(innerW / spanX, innerH / spanY));
	// Centre the points in the inner area, which is offset when the margins differ.
	const x = (minX + maxX) / 2 - (m.left - m.right) / 2 / scale;
	const y = (minY + maxY) / 2 - (m.top - m.bottom) / 2 / scale;
	return { x, y, scale, width, height };
}
