export const ALL_LAYERS = ['link', 'embed', 'property'];
/** Undirected adjacency lists over the chosen layers. */
export function adjacency(graph, layers = ALL_LAYERS) {
    const n = graph.nodeIds.length;
    const sets = Array.from({ length: n }, () => new Set());
    for (const layer of layers) {
        const m = graph.layers[layer];
        for (let i = 0; i < n; i++) {
            for (let k = m.offsets[i]; k < m.offsets[i + 1]; k++) {
                const j = m.targets[k];
                if (j === i)
                    continue;
                sets[i].add(j);
                sets[j].add(i);
            }
        }
    }
    return sets.map((s) => [...s].sort((a, b) => a - b));
}
/** Indices of the notes within `depth` links of `focus` (breadth-first), sorted increasingly. */
export function neighbourhood(graph, focus, depth, layers = ALL_LAYERS) {
    const adj = adjacency(graph, layers);
    const seen = new Set([focus]);
    let frontier = [focus];
    for (let d = 0; d < depth && frontier.length > 0; d++) {
        const next = [];
        for (const i of frontier) {
            for (const j of adj[i] ?? []) {
                if (!seen.has(j)) {
                    seen.add(j);
                    next.push(j);
                }
            }
        }
        frontier = next;
    }
    return [...seen].sort((a, b) => a - b);
}
/**
 * Directed edges between the notes `nodes` (renumbered by their position in `nodes`), over the
 * chosen layers, in layer order then by source. Duplicates across layers are kept apart.
 */
export function inducedTriplets(graph, nodes, layers = ALL_LAYERS) {
    const local = new Map();
    nodes.forEach((g, i) => local.set(g, i));
    const rows = [];
    const cols = [];
    const vals = [];
    const kinds = [];
    for (const layer of layers) {
        const m = graph.layers[layer];
        for (const g of [...nodes].sort((a, b) => a - b)) {
            const i = local.get(g);
            for (let k = m.offsets[g]; k < m.offsets[g + 1]; k++) {
                const j = local.get(m.targets[k]);
                if (j === undefined)
                    continue;
                rows.push(i);
                cols.push(j);
                vals.push(m.weights[k]);
                kinds.push(layer);
            }
        }
    }
    return { n: nodes.length, rows: Uint32Array.from(rows), cols: Uint32Array.from(cols), vals: Float32Array.from(vals), kinds };
}
//# sourceMappingURL=neighbourhood.js.map