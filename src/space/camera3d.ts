/**
 * Orbit camera of the 3D space: a target, a distance, a yaw and a pitch, perspective projection.
 * Column-major 4 × 4 matrices (WebGL convention). Pure, tested without a browser.
 */
export type Vec3 = [number, number, number];

export interface Orbit {
	target: Vec3;
	distance: number;
	/** Rotation around the vertical axis (radians). */
	yaw: number;
	/** Elevation, clamped to ±89° (radians). */
	pitch: number;
	/** Vertical field of view (radians). */
	fov: number;
	width: number;
	height: number;
}

export const MAX_PITCH = (89 * Math.PI) / 180;

export function orbitEye(o: Orbit): Vec3 {
	const pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, o.pitch));
	const c = Math.cos(pitch);
	return [o.target[0] + o.distance * c * Math.sin(o.yaw), o.target[1] + o.distance * Math.sin(pitch), o.target[2] + o.distance * c * Math.cos(o.yaw)];
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Vec3): Vec3 => {
	const l = Math.hypot(...a) || 1;
	return [a[0] / l, a[1] / l, a[2] / l];
};

/** Unit vectors of the camera: right, up and forward (towards the target). */
export function cameraAxes(o: Orbit): { right: Vec3; up: Vec3; forward: Vec3 } {
	const forward = norm(sub(o.target, orbitEye(o)));
	const right = norm(cross(forward, [0, 1, 0]));
	const up = cross(right, forward);
	return { right, up, forward };
}

export type SpaceProjection = 'perspective' | 'orthographic';

/** Projection × view matrix (column-major Float32Array of 16). */
export function viewProjection(o: Orbit, projection: SpaceProjection = 'perspective'): Float32Array {
	const eye = orbitEye(o);
	const { right, up, forward } = cameraAxes(o);
	const near = Math.max(o.distance / 1000, 1e-4);
	const far = o.distance * 100 + 1;
	const f = 1 / Math.tan(o.fov / 2);
	const aspect = o.width / Math.max(1, o.height);
	// View: rows right, up, -forward; translation -eye.
	const v = [right[0], up[0], -forward[0], 0, right[1], up[1], -forward[1], 0, right[2], up[2], -forward[2], 0, -dot(right, eye), -dot(up, eye), dot(forward, eye), 1];
	const p = projection === 'orthographic'
		? [f / (aspect * o.distance), 0, 0, 0, 0, f / o.distance, 0, 0, 0, 0, -2 / (far - near), 0, 0, 0, -(far + near) / (far - near), 1]
		: [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
	const out = new Float32Array(16);
	for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
		let s = 0;
		for (let k = 0; k < 4; k++) s += p[k * 4 + r]! * v[c * 4 + k]!;
		out[c * 4 + r] = s;
	}
	return out;
}

/** Screen position (pixels, y down) and depth (0 near to 1 far) of a world point. */
export function project(m: Float32Array, p: readonly [number, number, number], width: number, height: number): { x: number; y: number; depth: number; visible: boolean } {
	const x = m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!;
	const y = m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!;
	const z = m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!;
	const w = m[3]! * p[0] + m[7]! * p[1] + m[11]! * p[2] + m[15]!;
	if (w <= 1e-9) return { x: Number.NaN, y: Number.NaN, depth: Number.POSITIVE_INFINITY, visible: false };
	const nx = x / w;
	const ny = y / w;
	const nz = z / w;
	return { x: ((nx + 1) / 2) * width, y: ((1 - ny) / 2) * height, depth: (nz + 1) / 2, visible: nz >= -1 && nz <= 1 };
}

/** The orbit (same angles) that shows every point: centred on their bounding sphere. */
export function fitOrbit(xs: Float32Array, ys: Float32Array, zs: Float32Array, o: Orbit): Orbit {
	const n = xs.length;
	if (n === 0) return { ...o, target: [0, 0, 0], distance: 10 };
	let cx = 0;
	let cy = 0;
	let cz = 0;
	for (let i = 0; i < n; i++) {
		cx += xs[i]!;
		cy += ys[i]!;
		cz += zs[i]!;
	}
	cx /= n;
	cy /= n;
	cz /= n;
	let r = 0;
	for (let i = 0; i < n; i++) r = Math.max(r, Math.hypot(xs[i]! - cx, ys[i]! - cy, zs[i]! - cz));
	r = Math.max(r, 1e-3);
	const aspect = o.width / Math.max(1, o.height);
	const half = Math.min(o.fov / 2, Math.atan(Math.tan(o.fov / 2) * aspect));
	return { ...o, target: [cx, cy, cz], distance: (r / Math.sin(half)) * 1.1 };
}
