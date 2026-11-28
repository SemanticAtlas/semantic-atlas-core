/**
 * Vector search over L2-normalised embeddings (cosine = dot product), exact, in a flat
 * `Float32Array` that grows by doubling. Exact search costs n x d multiply-adds per query:
 * about 15 ms for 40,000 passages of 384 dimensions. The engine's HNSW will take over for
 * larger vaults.
 */
export function normalize(v) {
    let n = 0;
    for (const x of v)
        n += x * x;
    n = Math.sqrt(n);
    if (n > 0)
        for (let i = 0; i < v.length; i++)
            v[i] /= n;
    return v;
}
/**
 * Vector of a note: `alpha` x title vector + (1 - alpha) x mean of the chunk vectors weighted
 * by their number of tokens, normalised. A note without chunks gets its title vector.
 */
export function combineNoteVector(title, chunks, alpha) {
    if (chunks.length === 0)
        return normalize(Float32Array.from(title));
    const dims = title.length;
    const mean = new Float32Array(dims);
    let weight = 0;
    for (const c of chunks) {
        const w = Math.max(1, c.tokens);
        weight += w;
        for (let i = 0; i < dims; i++)
            mean[i] += w * c.vector[i];
    }
    const out = new Float32Array(dims);
    for (let i = 0; i < dims; i++)
        out[i] = alpha * title[i] + ((1 - alpha) * mean[i]) / weight;
    return normalize(out);
}
export class VectorIndex {
    dims;
    data;
    ids = [];
    slot = new Map();
    constructor(dims) {
        this.dims = dims;
        this.data = new Float32Array(dims * 64);
    }
    get size() {
        return this.ids.length;
    }
    has(id) {
        return this.slot.has(id);
    }
    /** Adds or replaces the vector of `id`. */
    set(id, vector) {
        if (vector.length !== this.dims)
            throw new Error(`vector of ${vector.length} dimensions, expected ${this.dims}`);
        let k = this.slot.get(id);
        if (k === undefined) {
            k = this.ids.length;
            if ((k + 1) * this.dims > this.data.length) {
                const bigger = new Float32Array(this.data.length * 2);
                bigger.set(this.data);
                this.data = bigger;
            }
            this.ids.push(id);
            this.slot.set(id, k);
        }
        this.data.set(vector, k * this.dims);
    }
    get(id) {
        const k = this.slot.get(id);
        return k === undefined ? null : this.data.slice(k * this.dims, (k + 1) * this.dims);
    }
    /** Removes `id` by moving the last item into its slot. */
    delete(id) {
        const k = this.slot.get(id);
        if (k === undefined)
            return;
        const last = this.ids.length - 1;
        if (k !== last) {
            const lastId = this.ids[last];
            this.data.copyWithin(k * this.dims, last * this.dims, (last + 1) * this.dims);
            this.ids[k] = lastId;
            this.slot.set(lastId, k);
        }
        this.ids.pop();
        this.slot.delete(id);
    }
    /** The `k` items most similar to `query`, best first (ties by id); `keep` filters ids. */
    search(query, k, keep) {
        const d = this.dims;
        const scores = [];
        for (let i = 0; i < this.ids.length; i++) {
            const id = this.ids[i];
            if (keep && !keep(id))
                continue;
            let s = 0;
            const base = i * d;
            for (let j = 0; j < d; j++)
                s += query[j] * this.data[base + j];
            scores.push({ id, score: s });
        }
        scores.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        return scores.slice(0, k);
    }
}
//# sourceMappingURL=vectors.js.map