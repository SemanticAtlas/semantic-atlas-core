const LAYERS = ['link', 'embed', 'property'];
export function totalWeight(m) {
    let s = 0;
    for (const w of m.weights)
        s += w;
    return s;
}
/**
 * Maps note ids to indices and builds one CSR layer per edge kind with `csr`
 * (the engine's builder). Edges to unknown targets become unresolved targets.
 */
export function buildLinkGraph(csr, nodeIds, edges) {
    const index = new Map();
    nodeIds.forEach((id, i) => {
        if (index.has(id))
            throw new Error(`Duplicate node id: ${id}`);
        index.set(id, i);
    });
    const acc = {
        link: { rows: [], cols: [], vals: [] },
        embed: { rows: [], cols: [], vals: [] },
        property: { rows: [], cols: [], vals: [] },
    };
    const unresolved = new Map();
    let ignoredEdges = 0;
    for (const e of edges) {
        if (!Number.isInteger(e.count) || e.count < 1)
            throw new Error(`Edge count must be a positive integer: ${e.from} -> ${e.to}`);
        const from = index.get(e.from);
        if (from === undefined) {
            ignoredEdges++;
            continue;
        }
        const to = e.kind === 'unresolved' ? undefined : index.get(e.to);
        if (to === undefined) {
            const key = `${from}\u0000${e.to}`;
            const prev = unresolved.get(key);
            if (prev)
                prev.count += e.count;
            else
                unresolved.set(key, { from, target: e.to, count: e.count });
            continue;
        }
        const layer = acc[e.kind];
        layer.rows.push(from);
        layer.cols.push(to);
        layer.vals.push(e.count);
    }
    const layers = Object.fromEntries(LAYERS.map((k) => [
        k,
        csr(nodeIds.length, Uint32Array.from(acc[k].rows), Uint32Array.from(acc[k].cols), Float32Array.from(acc[k].vals)),
    ]));
    return {
        nodeIds,
        indexOf: (id) => index.get(id),
        layers,
        unresolved: [...unresolved.values()].sort((a, b) => a.from - b.from || (a.target < b.target ? -1 : a.target > b.target ? 1 : 0)),
        ignoredEdges,
    };
}
//# sourceMappingURL=graph.js.map