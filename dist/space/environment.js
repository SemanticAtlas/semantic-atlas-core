import { cameraAxes, orbitEye } from './camera3d.js';
/** Bounds used to keep the light's shadow camera fixed while the user moves the view. */
export function shadowBounds(xs, ys, zs) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < Math.min(xs.length, ys.length, zs.length); i++) {
        const point = [xs[i], ys[i], zs[i]];
        if (!point.every(Number.isFinite))
            continue;
        for (let axis = 0; axis < 3; axis++) {
            min[axis] = Math.min(min[axis], point[axis]);
            max[axis] = Math.max(max[axis], point[axis]);
        }
    }
    if (!Number.isFinite(min[0]))
        return null;
    return {
        center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
        span: Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 0.001),
    };
}
/** Height and grid spacing for an infinite plane below the current 3D positions. */
export function groundPlane(xs, ys, zs) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < Math.min(xs.length, ys.length, zs.length); i++) {
        const x = xs[i], y = ys[i], z = zs[i];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z))
            continue;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
    }
    if (!Number.isFinite(minX))
        return null;
    const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 0.001);
    return { y: minY - span * 0.12, spacing: span * 0.12 };
}
/** Tests whether the plane lies between the near clipping plane and a projected point. */
export function groundOccluder(plane, orbit, projection) {
    const eye = orbitEye(orbit);
    const { right, up, forward } = cameraAxes(orbit);
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const near = Math.max(orbit.distance / 1000, 1e-4);
    return (point) => {
        const relative = [point[0] - eye[0], point[1] - eye[1], point[2] - eye[2]];
        const depth = dot(relative, forward);
        if (depth <= near)
            return false;
        if (projection === 'orthographic') {
            if (Math.abs(forward[1]) < 1e-8)
                return false;
            const originY = eye[1] + right[1] * dot(relative, right) + up[1] * dot(relative, up);
            const intersection = (plane.y - originY) / forward[1];
            if (intersection <= 0 && (plane.y - eye[1]) * forward[1] <= 0)
                return false;
            return intersection < depth;
        }
        const originY = eye[1] + relative[1] * near / depth;
        return (originY - plane.y) * (point[1] - plane.y) < 0;
    };
}
/** Reproducible, evenly distributed stars on a sphere centred on the camera. */
export function starField(count = 400) {
    const vertices = new Float32Array(count * 3);
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
        const y = 1 - (2 * (i + 0.5)) / count;
        const r = Math.sqrt(1 - y * y);
        vertices.set([60 * r * Math.cos(i * golden), 60 * y, 60 * r * Math.sin(i * golden)], i * 3);
    }
    return vertices;
}
//# sourceMappingURL=environment.js.map