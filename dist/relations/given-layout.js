/**
 * Targets of the given layout: positions chosen by the host (for example notes placed by
 * meaning), scaled to the units of the link graph. Notes without a position stand in a
 * column to the right, so that they are never taken for placed ones.
 */
/** Larger side of the placed notes, per square root of their number (a link is 30 long). */
const SPREAD = 45;
/** Space between the placed notes and the column, and between the notes of the column. */
const GAP = 30;
export function givenTargets(ids, positions) {
    const n = ids.length;
    const xs = new Float32Array(n);
    const ys = new Float32Array(n);
    const placed = ids.map((id) => {
        const p = positions.get(id);
        return !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]);
    });
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, count = 0;
    ids.forEach((id, i) => {
        if (!placed[i])
            return;
        const [x, y] = positions.get(id);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
        count++;
    });
    const span = Math.max(maxX - minX, maxY - minY);
    const k = count > 0 && span > 0 ? (SPREAD * Math.sqrt(count)) / span : 0;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    let right = 0;
    ids.forEach((id, i) => {
        if (!placed[i])
            return;
        const [x, y] = positions.get(id);
        xs[i] = (x - cx) * k;
        ys[i] = (y - cy) * k;
        right = Math.max(right, xs[i]);
    });
    const missing = n - count;
    let row = 0;
    ids.forEach((_, i) => {
        if (placed[i])
            return;
        xs[i] = right + GAP;
        ys[i] = (row++ - (missing - 1) / 2) * GAP;
    });
    return { xs, ys, placed };
}
//# sourceMappingURL=given-layout.js.map