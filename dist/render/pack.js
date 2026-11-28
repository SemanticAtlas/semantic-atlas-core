/**
 * Packing of the connected components of a layout: a force layout pushes disconnected groups
 * and isolated notes far apart, which leaves empty space when the view fits everything. Each
 * component keeps its own shape; the components are placed in rows (largest first) whose width
 * follows the aspect ratio of the view, `gap` apart.
 */
export function components(n, rows, cols) {
    const parent = Int32Array.from({ length: n }, (_, i) => i);
    const find = (i) => {
        while (parent[i] !== i) {
            parent[i] = parent[parent[i]];
            i = parent[i];
        }
        return i;
    };
    for (let k = 0; k < rows.length; k++) {
        const a = find(rows[k]);
        const b = find(cols[k]);
        if (a !== b)
            parent[Math.max(a, b)] = Math.min(a, b);
    }
    const labels = new Int32Array(n);
    const index = new Map();
    for (let i = 0; i < n; i++) {
        const root = find(i);
        let l = index.get(root);
        if (l === undefined) {
            l = index.size;
            index.set(root, l);
        }
        labels[i] = l;
    }
    return { labels, count: index.size };
}
/** Positions with each component moved into a compact arrangement (one offset per component). */
export function packComponents(xs, ys, c, aspect, gap) {
    const n = xs.length;
    const dx = new Float64Array(c.count);
    const dy = new Float64Array(c.count);
    if (c.count <= 1)
        return { x: Float32Array.from(xs), y: Float32Array.from(ys), dx, dy };
    const minX = new Float64Array(c.count).fill(Infinity);
    const minY = new Float64Array(c.count).fill(Infinity);
    const maxX = new Float64Array(c.count).fill(-Infinity);
    const maxY = new Float64Array(c.count).fill(-Infinity);
    const size = new Int32Array(c.count);
    for (let i = 0; i < n; i++) {
        const l = c.labels[i];
        minX[l] = Math.min(minX[l], xs[i]);
        minY[l] = Math.min(minY[l], ys[i]);
        maxX[l] = Math.max(maxX[l], xs[i]);
        maxY[l] = Math.max(maxY[l], ys[i]);
        size[l]++;
    }
    const w = (l) => maxX[l] - minX[l] + gap;
    const h = (l) => maxY[l] - minY[l] + gap;
    // Largest components first; ties by label, so the order is stable from frame to frame.
    const order = Array.from({ length: c.count }, (_, l) => l).sort((a, b) => size[b] - size[a] || a - b);
    let area = 0;
    let widest = 0;
    for (const l of order) {
        area += w(l) * h(l);
        widest = Math.max(widest, w(l));
    }
    /** Rows of at most `rowWidth`; returns the size of the arrangement and fills dx, dy. */
    const shelves = (rowWidth) => {
        let x = 0;
        let y = 0;
        let rowHeight = 0;
        let width = 0;
        for (const l of order) {
            if (x > 0 && x + w(l) > rowWidth) {
                x = 0;
                y += rowHeight;
                rowHeight = 0;
            }
            dx[l] = x - minX[l];
            dy[l] = y - minY[l];
            x += w(l);
            width = Math.max(width, x);
            rowHeight = Math.max(rowHeight, h(l));
        }
        return { width, height: y + rowHeight };
    };
    // Several row widths; keep the one that the view, of this aspect ratio, shows the largest.
    const a = Math.max(0.1, aspect);
    const ideal = Math.sqrt(area * a);
    const candidates = [widest, ...[0.75, 1, 1.25, 1.5, 2, 3].map((f) => Math.max(widest, ideal * f)), widest * 1.5, widest * 2];
    let best = candidates[0];
    let bestScale = -Infinity;
    for (const c of candidates) {
        const { width, height } = shelves(c);
        const scale = Math.min(a / width, 1 / height);
        if (scale > bestScale + 1e-12) {
            bestScale = scale;
            best = c;
        }
    }
    shelves(best);
    const out = { x: new Float32Array(n), y: new Float32Array(n), dx, dy };
    for (let i = 0; i < n; i++) {
        out.x[i] = xs[i] + dx[c.labels[i]];
        out.y[i] = ys[i] + dy[c.labels[i]];
    }
    return out;
}
//# sourceMappingURL=pack.js.map