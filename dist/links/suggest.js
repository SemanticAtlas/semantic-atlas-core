export const NO_COMBINATION = Object.freeze({ adamicAdar: 0, tags: 0 });
/** Key of an unordered pair of ids. */
export const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const numKey = (i, j) => (i < j ? i * 0x100000 + j : j * 0x100000 + i);
function adjacency(n, ids, links) {
    const index = new Map(ids.map((id, i) => [id, i]));
    const adj = Array.from({ length: n }, () => new Set());
    for (const e of links) {
        if (e.kind === 'unresolved')
            continue;
        const a = index.get(e.from);
        const b = index.get(e.to);
        if (a === undefined || b === undefined || a === b)
            continue;
        adj[a].add(b);
        adj[b].add(a);
    }
    return adj;
}
const context = (input, adj) => ({
    n: input.ids.length,
    adj: adj ?? adjacency(input.ids.length, input.ids, input.links),
    tagSets: input.tags.map((t) => new Set(t)),
    vectors: input.vectors,
    dims: input.dims,
});
function features(ctx, i, j) {
    let cosine = 0;
    for (let d = 0; d < ctx.dims; d++)
        cosine += ctx.vectors[i * ctx.dims + d] * ctx.vectors[j * ctx.dims + d];
    const [small, big] = ctx.adj[i].size <= ctx.adj[j].size ? [ctx.adj[i], ctx.adj[j]] : [ctx.adj[j], ctx.adj[i]];
    const common = [];
    let adamicAdar = 0;
    for (const z of small) {
        if (!big.has(z))
            continue;
        common.push(z);
        // Degree >= 2 since z is linked to both.
        adamicAdar += 1 / Math.log(ctx.adj[z].size);
    }
    common.sort((a, b) => a - b);
    const ta = ctx.tagSets[i];
    const tb = ctx.tagSets[j];
    const sharedTags = [...ta].filter((t) => tb.has(t)).sort();
    const union = ta.size + tb.size - sharedTags.length;
    return { cosine, adamicAdar, tagJaccard: union > 0 ? sharedTags.length / union : 0, common, sharedTags, twoHop: common.length > 0 };
}
/** Features of the pair (i, j) of `input` (indices in `ids`). */
export function linkFeatures(input, i, j) {
    return features(context(input), i, j);
}
/** Combined score: the cosine plus bounded contributions of shared neighbours and tags. */
export const combine = (f, w) => f.cosine + w.adamicAdar * (f.adamicAdar / (1 + f.adamicAdar)) + w.tags * f.tagJaccard;
/** kNN pairs (each once) that are not linked in `adj` and not excluded. */
function candidates(input, adj, skip) {
    const { k, neighbours } = input.knn;
    const n = input.ids.length;
    const seen = new Set();
    const out = [];
    for (let i = 0; i < n; i++) {
        for (let r = 0; r < k; r++) {
            const j = neighbours[i * k + r];
            if (j === i || j >= n)
                continue;
            const key = numKey(i, j);
            if (seen.has(key))
                continue;
            seen.add(key);
            if (adj[i].has(j) || skip(i, j))
                continue;
            out.push(i < j ? [i, j] : [j, i]);
        }
    }
    return out;
}
export function suggestLinks(input, options = {}) {
    const w = options.weights ?? NO_COMBINATION;
    const ctx = context(input);
    const { ids } = input;
    const skip = (i, j) => {
        const key = pairKey(ids[i], ids[j]);
        return options.exclude?.has(key) === true || options.duplicates?.has(key) === true;
    };
    const scored = candidates(input, ctx.adj, skip).map(([i, j]) => {
        const f = features(ctx, i, j);
        return { i, j, f, score: combine(f, w) };
    });
    scored.sort((x, y) => y.score - x.score || x.i - y.i || x.j - y.j);
    return scored.slice(0, options.limit ?? 100).map(({ i, j, f, score }) => ({
        a: ids[i],
        b: ids[j],
        score,
        cosine: f.cosine,
        adamicAdar: f.adamicAdar,
        tagJaccard: f.tagJaccard,
        commonNeighbours: f.common.map((z) => ids[z]),
        sharedTags: f.sharedTags,
        twoHop: f.twoHop,
    }));
}
/** Area under the ROC curve: share of (positive, negative) pairs in the right order, ties count half. */
export function auc(positives, negatives) {
    if (positives.length === 0 || negatives.length === 0)
        return Number.NaN;
    const all = [...positives.map((s) => ({ s, p: 1 })), ...negatives.map((s) => ({ s, p: 0 }))].sort((a, b) => a.s - b.s);
    // Mann-Whitney U from mid-ranks.
    let rankSum = 0;
    for (let i = 0; i < all.length;) {
        let j = i;
        while (j < all.length && all[j].s === all[i].s)
            j++;
        const mid = (i + 1 + j) / 2;
        for (let t = i; t < j; t++)
            if (all[t].p === 1)
                rankSum += mid;
        i = j;
    }
    const np = positives.length;
    return (rankSum - (np * (np + 1)) / 2) / (np * negatives.length);
}
const GRID_AA = [0, 0.05, 0.1, 0.2, 0.4];
const GRID_TAGS = [0, 0.05, 0.1, 0.2, 0.4];
/** Small deterministic generator (mulberry32). */
function generator(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
export function evaluateLinkScores(input, options = {}) {
    const n = input.ids.length;
    const maskShare = options.maskShare ?? 0.2;
    const ratio = options.negativesPerPositive ?? 10;
    const minPositives = options.minPositives ?? 15;
    const precisionK = options.precisionK ?? 50;
    const minGain = options.minGain ?? 0.02;
    const random = generator(options.seed ?? 1);
    const allow = options.allowPair ?? (() => true);
    const full = adjacency(n, input.ids, input.links);
    const edges = [];
    full.forEach((ns, i) => {
        for (const j of ns)
            if (i < j)
                edges.push([i, j]);
    });
    const masked = Math.floor(edges.length * maskShare);
    const half = Math.floor(masked / 2);
    if (masked - half < minPositives)
        return { status: 'insufficient', links: edges.length, positives: masked - half };
    // Shuffle (Fisher-Yates), mask the first `masked` links: a tuning half and a test half.
    for (let i = edges.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [edges[i], edges[j]] = [edges[j], edges[i]];
    }
    const tune = edges.slice(0, half);
    const test = edges.slice(half, masked);
    const kept = edges.slice(masked);
    const adj = Array.from({ length: n }, () => new Set());
    for (const [a, b] of kept) {
        adj[a].add(b);
        adj[b].add(a);
    }
    const ctx = context(input, adj);
    const isLink = (i, j) => full[i].has(j);
    const negatives = (count) => {
        const out = [];
        let guard = 0;
        while (out.length < count && guard++ < count * 100) {
            const i = Math.floor(random() * n);
            const j = Math.floor(random() * n);
            if (i !== j && !isLink(i, j) && allow(i, j))
                out.push([i, j]);
        }
        return out;
    };
    const tuneNeg = negatives(tune.length * ratio);
    const testNeg = negatives(test.length * ratio);
    const feats = (pairs) => pairs.map(([i, j]) => features(ctx, i, j));
    const fTune = feats(tune);
    const fTuneNeg = feats(tuneNeg);
    const fTest = feats(test);
    const fTestNeg = feats(testNeg);
    const aucOf = (pos, neg, w) => auc(pos.map((f) => combine(f, w)), neg.map((f) => combine(f, w)));
    // Tune on the first half.
    let tuned = { ...NO_COMBINATION };
    let best = aucOf(fTune, fTuneNeg, tuned);
    for (const adamicAdar of GRID_AA) {
        for (const tags of GRID_TAGS) {
            const a = aucOf(fTune, fTuneNeg, { adamicAdar, tags });
            if (a > best + 1e-12) {
                best = a;
                tuned = { adamicAdar, tags };
            }
        }
    }
    // Precision among the top candidates: test links found, tuning links known (left out).
    const testKeys = new Set(test.map(([a, b]) => numKey(a, b)));
    const tuneKeys = new Set(tune.map(([a, b]) => numKey(a, b)));
    const pool = candidates(input, adj, (i, j) => tuneKeys.has(numKey(i, j)) || !allow(i, j)).map(([i, j]) => ({ key: numKey(i, j), f: features(ctx, i, j) }));
    const precision = (w) => {
        const top = pool
            .map((c) => ({ key: c.key, s: combine(c.f, w) }))
            .sort((x, y) => y.s - x.s || x.key - y.key)
            .slice(0, precisionK);
        return top.length > 0 ? top.filter((c) => testKeys.has(c.key)).length / top.length : 0;
    };
    const cosine = { auc: aucOf(fTest, fTestNeg, NO_COMBINATION), precision: precision(NO_COMBINATION) };
    const combined = { auc: aucOf(fTest, fTestNeg, tuned), precision: precision(tuned) };
    const win = combined.auc >= cosine.auc + minGain && combined.precision >= cosine.precision;
    return {
        status: 'ok',
        links: edges.length,
        positives: test.length,
        precisionK,
        cosine,
        combined,
        tuned,
        kept: win,
        weights: win ? tuned : { ...NO_COMBINATION },
    };
}
//# sourceMappingURL=suggest.js.map