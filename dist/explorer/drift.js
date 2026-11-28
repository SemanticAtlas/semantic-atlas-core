export function driftStep(current, knn, visited) {
    const { k, neighbours, similarities } = knn;
    const row = (i) => {
        const out = [];
        for (let r = 0; r < k; r++) {
            const j = neighbours[i * k + r];
            if (j === undefined || j === i)
                continue;
            out.push({ j, s: similarities[i * k + r] });
        }
        return out;
    };
    const first = row(current);
    for (const { j, s } of first)
        if (!visited.has(j))
            return { next: j, similarity: s };
    let best = null;
    for (const { j, s } of first) {
        for (const { j: m, s: t } of row(j)) {
            if (m === current || visited.has(m))
                continue;
            const sim = s * t;
            if (!best || sim > best.similarity || (sim === best.similarity && m < best.next))
                best = { next: m, similarity: sim };
        }
    }
    return best;
}
//# sourceMappingURL=drift.js.map