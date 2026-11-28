/** 2D camera: world centre, zoom, and the size of the drawing area in CSS pixels. */
export interface Camera {
	x: number;
	y: number;
	scale: number;
	width: number;
	height: number;
}

export const MIN_SCALE = 1 / 64;
export const MAX_SCALE = 64;

const clampScale = (s: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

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

/** Camera showing every point inside the area, `margin` pixels from its edges. */
export function fitCamera(xs: Float32Array, ys: Float32Array, width: number, height: number, margin: number): Camera {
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
	const scale = clampScale(Math.min(Math.max(width - 2 * margin, 1) / spanX, Math.max(height - 2 * margin, 1) / spanY));
	return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, scale, width, height };
}
