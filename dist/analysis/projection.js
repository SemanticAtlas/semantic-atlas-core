export const PROJECTION_METHODS = ['tsne', 'umap', 'pacmap'];
const QUALITY_K = 10;
const MIN_NOTES = 8;
function rows(vectors, dims, indices) {
    const out = new Float32Array(indices.length * dims);
    indices.forEach((i, r) => {
        out.set(vectors.subarray(i * dims, (i + 1) * dims), r * dims);
    });
    return out;
}
/** Projects `n` vectors (no sampling), from `init` when given. */
function project(engine, vectors, n, dims, method, seed, k, init, out) {
    const start = init ?? engine.pca(vectors, n, dims, out, seed);
    const warm = init !== null;
    if (method === 'pacmap')
        return engine.pacmap(vectors, n, dims, { outDims: out, seed, init: start, warmStart: warm });
    const knn = engine.knnGraph(vectors, n, dims, Math.min(k, n - 1));
    return method === 'tsne' ? engine.tsne(knn, { outDims: out, seed, init: start, warmStart: warm }) : engine.umap(knn, { outDims: out, seed, init: start, warmStart: warm });
}
export function projectVault(engine, input, options) {
    const { ids, vectors, dims } = input;
    const n = ids.length;
    const { method } = options;
    const seed = options.seed ?? 1;
    const out = options.dims ?? 2;
    if (n < MIN_NOTES) {
        return {
            method,
            x: new Float32Array(n),
            y: new Float32Array(n),
            z: new Float32Array(out === 3 ? n : 0),
            dims: out,
            quality: { trustworthiness: Number.NaN, continuity: Number.NaN, knnPreservation: Number.NaN, evaluated: 0, k: QUALITY_K },
            warm: false,
            sampled: null,
            skipped: `${n} notes: at least ${MIN_NOTES} are needed`,
        };
    }
    const k = Math.min(options.k ?? Math.max(15, engine.defaultK(n)), n - 1);
    // Previous map: known notes keep their place, new ones start among their neighbours.
    const prev = new Float32Array(n * out);
    const known = new Uint8Array(n);
    let knownCount = 0;
    ids.forEach((id, i) => {
        const p = options.previous?.get(id);
        if (p && p.length >= out && p.slice(0, out).every(Number.isFinite)) {
            for (let d = 0; d < out; d++)
                prev[out * i + d] = p[d];
            known[i] = 1;
            knownCount++;
        }
    });
    const warm = knownCount >= n / 2 && knownCount >= MIN_NOTES;
    const fullKnn = engine.knnGraph(vectors, n, dims, k);
    const init = warm ? engine.placeAmong(fullKnn, out, prev, known, seed) : null;
    // Sample above the limit: a seeded random subset is projected, the rest placed.
    const limit = options.sampleAbove ?? 5000;
    let embedding;
    let sampled = null;
    if (n > limit) {
        const order = Array.from({ length: n }, (_, i) => i);
        let s = seed >>> 0 || 1;
        for (let i = n - 1; i > 0; i--) {
            s ^= s << 13;
            s ^= s >>> 17;
            s ^= s << 5;
            const j = (s >>> 0) % (i + 1);
            [order[i], order[j]] = [order[j], order[i]];
        }
        const sample = order.slice(0, limit).sort((a, b) => a - b);
        const sub = project(engine, rows(vectors, dims, sample), sample.length, dims, method, seed, k, init ? rows(init, out, sample) : null, out);
        const positions = new Float32Array(n * out);
        const placed = new Uint8Array(n);
        sample.forEach((i, r) => {
            for (let d = 0; d < out; d++)
                positions[out * i + d] = sub[out * r + d];
            placed[i] = 1;
        });
        embedding = engine.placeAmong(fullKnn, out, positions, placed, seed);
        sampled = limit;
    }
    else {
        embedding = project(engine, vectors, n, dims, method, seed, k, init, out);
    }
    // Align on the previous map, on the notes it had.
    if (warm)
        embedding = engine.procrustes(prev, embedding, n, out, Float32Array.from(known));
    // The quality normalisation requires 2n - 3k - 1 > 0. Sampling chooses query
    // points only; neighbours and ranks still span the entire corpus of n notes.
    const qualityK = Math.min(QUALITY_K, Math.floor((2 * n - 2) / 3));
    const quality = engine.projectionQuality(vectors, n, dims, embedding, out, { k: qualityK, sample: options.qualitySample ?? 2000, seed });
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    const z = new Float32Array(out === 3 ? n : 0);
    for (let i = 0; i < n; i++) {
        x[i] = embedding[out * i];
        y[i] = embedding[out * i + 1];
        if (out === 3)
            z[i] = embedding[3 * i + 2];
    }
    return { method, x, y, z, dims: out, quality: { ...quality, k: qualityK }, warm, sampled };
}
//# sourceMappingURL=projection.js.map