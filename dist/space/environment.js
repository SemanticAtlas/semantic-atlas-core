/** Grid on a horizontal plane below the current 3D positions. */
export function groundGrid(xs, ys, zs) {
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
        return new Float32Array(0);
    const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 0.001);
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const half = span * 1.2, y = minY - span * 0.12;
    const vertices = [];
    for (let i = 0; i <= 20; i++) {
        const d = -half + (2 * half * i) / 20;
        vertices.push(cx + d, y, cz - half, cx + d, y, cz + half);
        vertices.push(cx - half, y, cz + d, cx + half, y, cz + d);
    }
    return Float32Array.from(vertices);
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