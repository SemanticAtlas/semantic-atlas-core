/**
 * Reciprocal Rank Fusion (Cormack, Clarke and Büttcher, 2009): each list gives an item
 * 1 / (k + rank); the sums rank the fused list. k = 60 is the usual value.
 */
export function reciprocalRankFusion(lists, k = 60) {
    const scores = new Map();
    for (const list of lists) {
        list.forEach((id, rank) => {
            scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1));
        });
    }
    return [...scores.entries()].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
}
//# sourceMappingURL=fusion.js.map