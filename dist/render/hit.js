/**
 * Index of the node nearest to the screen point (sx, sy) within `radius` pixels, or -1.
 * `visible` restricts the candidates.
 */
export function pickNode(xs, ys, cam, sx, sy, radius, visible = () => true) {
    let best = -1;
    let bestD2 = radius * radius;
    for (let i = 0; i < xs.length; i++) {
        if (!visible(i))
            continue;
        const dx = (xs[i] - cam.x) * cam.scale + cam.width / 2 - sx;
        const dy = (ys[i] - cam.y) * cam.scale + cam.height / 2 - sy;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestD2) {
            bestD2 = d2;
            best = i;
        }
    }
    return best;
}
//# sourceMappingURL=hit.js.map