/**
 * The semantic index of a set of notes, independent of the host application: notes are
 * embedded (by the embedding worker) only when their content changed, vectors are kept in the
 * index store (IndexedDB), and the index answers related notes and hybrid search (vectors of
 * passages and notes, words by BM25, merged by rank). A different model, format or passage
 * settings rebuild it, never read it partially.
 */
import { cleanMarkdown } from '../index/chunk.js';
import { sha256Hex } from '../models/download.js';
import { TextIndex } from '../search/bm25.js';
import { reciprocalRankFusion } from '../search/fusion.js';
import { VectorIndex } from '../search/vectors.js';
import { INDEX_FORMAT_VERSION } from '../store/idb.js';
import { LanguageCentring, detectLanguage } from '../search/centring.js';
import { axisFromExamples, centileRank, scoreAxes } from '../analysis/axes.js';
export const DEFAULT_SEMANTIC_SETTINGS = Object.freeze({ titleWeight: 0.2, maxChunkTokens: 256, overlapTokens: 32, minTokens: 8, includeCode: false });
/** The passage settings as the embedding session expects them. */
export function chunkSettings(s) {
    return { maxTokens: s.maxChunkTokens, overlapTokens: s.overlapTokens, minTokens: s.minTokens, excludeKinds: s.includeCode ? ['query'] : ['code', 'query'], boundary: s.passageBoundary ?? 'heading' };
}
/** Random pairs drawn for the centiles (enough for 0.5-point precision). */
const CENTILE_PAIRS = 4000;
const SEP = '\u0000';
/** An axis that cannot be used: no text and no indexed example, or an id given twice. */
export class AxisError extends Error {
    axis;
    constructor(message, axis) {
        super(message);
        this.axis = axis;
        this.name = 'AxisError';
    }
}
/** Similarities of up to CENTILE_PAIRS random pairs of the `n` vectors, sorted (deterministic draw). */
function drawPairs(vectors, n, dims) {
    const count = n < 2 ? 0 : Math.min(CENTILE_PAIRS, (n * (n - 1)) / 2);
    const sims = new Float64Array(count);
    // Deterministic draw (xorshift), so that the centiles do not change from one call to the next.
    let s = 0x9e3779b9;
    const next = (m) => {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        return (s >>> 0) % m;
    };
    for (let p = 0; p < count; p++) {
        const a = next(n);
        let b = next(n - 1);
        if (b >= a)
            b++;
        let dot = 0;
        for (let d = 0; d < dims; d++)
            dot += vectors[a * dims + d] * vectors[b * dims + d];
        sims[p] = dot;
    }
    return sims.sort();
}
/** Centile (0 to 100) of `x` among sorted similarities; NaN without any. */
function rankOf(sims, x) {
    if (sims.length === 0)
        return Number.NaN;
    let lo = 0;
    let hi = sims.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sims[mid] < x)
            lo = mid + 1;
        else
            hi = mid;
    }
    return (100 * lo) / sims.length;
}
/** Id of a passage: its note's id, `#`, and its order in the note. */
export const passageId = (note, index) => `${note}#${index}`;
/** Note of a passage id (the part before the last `#`). */
export const passageNote = (id) => id.slice(0, id.lastIndexOf('#'));
export class SemanticIndex {
    embedder;
    store;
    spec;
    settingsKey;
    /** Centred vectors (rebuilt from the raw records when the language means change). */
    notes;
    passages;
    centredChunks = new Map();
    centredVersion = -1;
    dirty = true;
    /** Raw records, as stored. */
    records = new Map();
    centring;
    words = new TextIndex();
    chunks = new Map();
    hashes = new Map();
    /** Sorted similarities of random pairs, and the index size they were drawn for. */
    baseline = null;
    passageBaseline = null;
    constructor(embedder, store, spec, settingsKey, centring) {
        this.embedder = embedder;
        this.store = store;
        this.spec = spec;
        this.settingsKey = settingsKey;
        this.notes = new VectorIndex(spec.dims);
        this.passages = new VectorIndex(spec.dims);
        this.centring = centring === 'language' ? new LanguageCentring(spec.dims) : null;
    }
    /** Opens the index of a store: its vectors are read back, or it is emptied if built otherwise. */
    /**
     * `centring` (default 'language'): vectors are centred on the mean of the notes of their
     * language (decision D14), so that neighbours and clusters follow topics across languages.
     */
    static async open(options) {
        const s = { ...DEFAULT_SEMANTIC_SETTINGS, ...options.settings };
        // The default boundary keeps the key of indexes made before it existed (no rebuild).
        const key = JSON.stringify([options.spec.assets.weights.sha256, s.titleWeight, s.maxChunkTokens, s.overlapTokens, s.minTokens, s.includeCode, ...(s.passageBoundary === 'section' ? ['section'] : [])]);
        const index = new SemanticIndex(options.embedder, options.store, options.spec, key, options.centring ?? 'language');
        const meta = await options.store.meta();
        if (!meta || meta.formatVersion !== INDEX_FORMAT_VERSION || meta.modelId !== options.spec.id || meta.settingsHash !== key) {
            await options.store.clear();
            await options.store.setMeta({ formatVersion: INDEX_FORMAT_VERSION, modelId: options.spec.id, modelSha256: options.spec.assets.weights.sha256, settingsHash: key });
        }
        for (const r of await options.store.allNotes())
            index.remember(r, null);
        return index;
    }
    get size() {
        return this.records.size;
    }
    has(id) {
        return this.records.has(id);
    }
    remember(r, text) {
        this.forget(r.id);
        const lang = text !== null ? detectLanguage(`${r.title} ${text}`) : (r.lang ?? null);
        const record = { ...r, lang };
        this.records.set(r.id, record);
        this.centring?.add(r.id, r.vector, lang);
        this.chunks.set(r.id, r.chunks);
        this.hashes.set(r.id, r.hash);
        if (text !== null)
            this.words.set(r.id, r.title, cleanMarkdown(text));
        this.dirty = true;
    }
    forget(id) {
        if (!this.records.has(id))
            return;
        this.records.delete(id);
        this.centring?.remove(id);
        this.chunks.delete(id);
        this.hashes.delete(id);
        this.words.delete(id);
        this.dirty = true;
    }
    /** Centres a vector for its language (or leaves it raw without centring). */
    centre(vector, lang) {
        return this.centring ? this.centring.centre(vector, lang) : vector;
    }
    /** Rebuilds the centred indexes when notes or language means changed since the last query. */
    ensure() {
        const version = this.centring?.version ?? 0;
        if (!this.dirty && version === this.centredVersion)
            return;
        const dims = this.spec.dims;
        this.notes = new VectorIndex(dims);
        this.passages = new VectorIndex(dims);
        this.centredChunks = new Map();
        for (const r of this.records.values()) {
            const lang = r.lang ?? null;
            this.notes.set(r.id, this.centre(r.vector, lang));
            const cs = r.chunks.map((c) => this.centre(c.vector, lang));
            cs.forEach((v, i) => {
                this.passages.set(`${r.id}${SEP}${i}`, v);
            });
            this.centredChunks.set(r.id, cs);
        }
        this.dirty = false;
        this.centredVersion = version;
        this.baseline = null;
        this.passageBaseline = null;
    }
    hash(note) {
        return sha256Hex(new TextEncoder().encode(`${this.settingsKey}${SEP}${note.id}${SEP}${note.title}${SEP}${note.text}`));
    }
    /**
     * Embeds the notes whose content changed since they were indexed (or that are new), in
     * batches; the words of every given note are indexed too. Notes not given are kept: remove
     * them with `remove`.
     */
    async update(notes, options = {}) {
        const changed = [];
        const hashes = new Map();
        const relabelled = [];
        for (const n of notes) {
            const h = await this.hash(n);
            hashes.set(n.id, h);
            if (this.hashes.get(n.id) === h) {
                this.words.set(n.id, n.title, cleanMarkdown(n.text));
                // Records written before the language was kept: guess it now, and keep it.
                const r = this.records.get(n.id);
                if (r && r.lang === null && detectLanguage(`${n.title} ${n.text}`) !== null) {
                    this.remember(r, n.text);
                    relabelled.push(this.records.get(n.id));
                }
            }
            else
                changed.push(n);
        }
        if (relabelled.length > 0)
            await this.store.putNotes(relabelled);
        const batch = Math.max(1, options.batch ?? 4);
        let done = 0;
        for (let i = 0; i < changed.length; i += batch) {
            if (options.signal?.aborted)
                throw new Error('Indexing cancelled');
            const part = changed.slice(i, i + batch);
            const texts = new Map(part.map((n) => [n.id, n]));
            const records = [];
            await this.embedder.embedNotes(part, (e) => {
                const n = texts.get(e.id);
                if (n)
                    records.push({ id: e.id, hash: hashes.get(e.id), title: n.title, vector: e.vector, chunks: e.chunks, lang: detectLanguage(`${n.title} ${n.text}`) });
            });
            await this.store.putNotes(records);
            for (const r of records)
                this.remember(r, texts.get(r.id).text);
            done += part.length;
            options.onProgress?.(done, changed.length);
        }
        return { embedded: changed.length, unchanged: notes.length - changed.length };
    }
    async remove(ids) {
        await this.store.deleteNotes(ids);
        for (const id of ids)
            this.forget(id);
    }
    bestPassage(id, query) {
        const chunks = this.chunks.get(id) ?? [];
        const vectors = this.centredChunks.get(id) ?? [];
        let best = null;
        let bestScore = -Infinity;
        chunks.forEach((c, k) => {
            const v = vectors[k] ?? c.vector;
            let s = 0;
            for (let i = 0; i < query.length; i++)
                s += query[i] * v[i];
            if (s > bestScore) {
                bestScore = s;
                best = c;
            }
        });
        const b = best;
        return b ? { start: b.start, end: b.end, headings: b.headings } : null;
    }
    /** Similarities of random pairs of notes, sorted; drawn again when the index grew or shrank by 10 %. */
    randomPairs() {
        const n = this.notes.size;
        if (this.baseline && Math.abs(this.baseline.size - n) <= 0.1 * this.baseline.size)
            return this.baseline.sims;
        const { ids, vectors, dims } = this.noteVectors();
        this.baseline = { sims: drawPairs(vectors, ids.length, dims), size: n };
        return this.baseline.sims;
    }
    /** Centile of a similarity among random pairs of passages. */
    passageCentile(similarity) {
        const n = this.passages.size;
        if (!this.passageBaseline || Math.abs(this.passageBaseline.size - n) > 0.1 * this.passageBaseline.size) {
            const { ids, vectors, dims } = this.passageVectors();
            this.passageBaseline = { sims: drawPairs(vectors, ids.length, dims), size: n };
        }
        return rankOf(this.passageBaseline.sims, similarity);
    }
    /** Centile (0 to 100) of a similarity among random pairs of notes of this index. */
    centileOf(similarity) {
        return rankOf(this.randomPairs(), similarity);
    }
    /**
     * Notes closest in meaning to `id`, with the passage that makes them close and their centile
     * among random pairs; `minCentile` leaves out the pairs below it (e.g. 90).
     */
    related(id, k, options = {}) {
        this.ensure();
        const v = this.notes.get(id);
        if (!v)
            return [];
        const min = options.minCentile ?? 0;
        return this.notes
            .search(v, k, (other) => other !== id)
            .map((h) => ({ id: h.id, score: h.score, passage: this.bestPassage(h.id, v), centile: this.centileOf(h.score) }))
            .filter((h) => !(h.centile < min));
    }
    /** Hybrid search: passages and notes by meaning, words by BM25, merged by rank. */
    async search(query, k) {
        if (!query.trim())
            return [];
        const q = this.centre(await this.embedder.embedQuery(query), detectLanguage(query));
        this.ensure();
        const byNote = new Map();
        for (const h of this.passages.search(q, 200)) {
            const id = h.id.split(SEP)[0];
            if (!byNote.has(id))
                byNote.set(id, h.score);
        }
        for (const h of this.notes.search(q, 50))
            if (!byNote.has(h.id))
                byNote.set(h.id, h.score);
        const semantic = [...byNote.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id).slice(0, 50);
        const words = this.words.search(query, 50).map((h) => h.id).filter((id) => this.records.has(id));
        return reciprocalRankFusion([semantic, words])
            .slice(0, k)
            .map((h) => ({ id: h.id, score: h.score, passage: this.bestPassage(h.id, q) }));
    }
    /** Vector of a free text (an interest axis), centred like the notes. */
    async embedText(text) {
        return this.centre(await this.embedder.embedQuery(text), detectLanguage(text));
    }
    /**
     * Cosine of every note with each axis (vectors centred by language), the nearest axis, and
     * the centiles of each score among **all** the indexed notes, so that asking for some notes
     * (`ids`) does not change them. `countByAxis` counts the notes returned. Throws `AxisError`
     * for an axis without any vector, or an id given twice.
     */
    async scoreAxes(axes, options = {}) {
        const all = this.noteVectorMap();
        const seen = new Set();
        const report = [];
        const vectors = [];
        for (const a of axes) {
            if (seen.has(a.id))
                throw new AxisError(`Axis "${a.id}" is given twice`, a.id);
            seen.add(a.id);
            const examples = (a.examples ?? []).map((id) => all.get(id));
            const found = examples.filter((v) => v !== undefined);
            const parts = [];
            if (a.text?.trim())
                parts.push(await this.embedText(a.text));
            if (found.length > 0)
                parts.push(axisFromExamples(found));
            if (parts.length === 0)
                throw new AxisError(`Axis "${a.id}" has no text and none of its example notes is indexed`, a.id);
            vectors.push({ id: a.id, vector: parts.length === 1 ? parts[0] : axisFromExamples(parts) });
            report.push({ id: a.id, missingExamples: (a.examples ?? []).filter((_, i) => examples[i] === undefined) });
        }
        const scored = scoreAxes(all, vectors);
        if (!options.ids)
            return { ...scored, missing: [], axes: report };
        const notes = new Map();
        const missing = [];
        const countByAxis = new Map(vectors.map((v) => [v.id, 0]));
        for (const id of options.ids) {
            const n = scored.notes.get(id);
            if (!n) {
                missing.push(id);
                continue;
            }
            notes.set(id, n);
            countByAxis.set(n.nearest, (countByAxis.get(n.nearest) ?? 0) + 1);
        }
        return { notes, countByAxis, missing, axes: report };
    }
    /**
     * Notes ranked by their cosine with a free text (centred like the notes), with the centile of
     * each score among all the indexed notes; `ids` restricts the notes returned.
     */
    async scoreText(text, options = {}) {
        const q = await this.embedText(text);
        const all = options.level === 'passages' ? this.passageVectorMap() : this.noteVectorMap();
        const scores = new Map();
        for (const [id, v] of all) {
            let s = 0;
            for (let i = 0; i < v.length; i++)
                s += v[i] * q[i];
            scores.set(id, s);
        }
        const sorted = Float64Array.from(scores.values()).sort();
        const wanted = options.ids ?? [...scores.keys()];
        const missing = wanted.filter((id) => !scores.has(id));
        const hits = wanted
            .filter((id) => scores.has(id))
            .map((id) => ({ id, score: scores.get(id), centile: centileRank(sorted, scores.get(id)) }))
            .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
        return { hits, missing };
    }
    passageVectorMap() {
        const { ids, vectors, dims } = this.passageVectors();
        return new Map(ids.map((id, i) => [id, vectors.subarray(i * dims, (i + 1) * dims)]));
    }
    /**
     * Passages closest to the passage `id` (`note#k`), with their centile among random pairs of
     * passages; `otherNotes` keeps only passages of other notes (bridges between documents).
     */
    relatedPassages(id, k, options = {}) {
        this.ensure();
        const note = passageNote(id);
        const index = Number(id.slice(note.length + 1));
        const records = this.chunks.get(note);
        const v = Number.isInteger(index) ? this.centredChunks.get(note)?.[index] : undefined;
        if (!records || !v)
            return [];
        const self = `${note}${SEP}${index}`;
        const min = options.minCentile ?? 0;
        return this.passages
            .search(v, k, (other) => other !== self && (!options.otherNotes || !other.startsWith(`${note}${SEP}`)))
            .map((h) => {
            const [n, i] = h.id.split(SEP);
            const c = this.chunks.get(n)[Number(i)];
            const passage = { id: passageId(n, Number(i)), note: n, index: Number(i), start: c.start, end: c.end, headings: [...c.headings] };
            return { id: passage.id, score: h.score, centile: this.passageCentile(h.score), passage };
        })
            .filter((h) => !(h.centile < min));
    }
    /**
     * Sections of the indexed notes (or of `notes`): the consecutive passages of a note under one
     * heading path, with the normalised mean of their vectors. Ids `note#s<k>`. For an analysis or
     * a map between notes and passages, from the same index.
     */
    sectionVectors(options = {}) {
        const { passages, vectors, dims } = this.passageVectors(options);
        const sections = [];
        const sums = [];
        passages.forEach((p, i) => {
            const prev = sections[sections.length - 1];
            const same = prev && prev.note === p.note && prev.headings.join('\u0000') === p.headings.join('\u0000');
            let sum;
            if (same) {
                prev.passages.push(p.id);
                prev.start = Math.min(prev.start, p.start);
                prev.end = Math.max(prev.end, p.end);
                sum = sums[sums.length - 1];
            }
            else {
                const index = prev && prev.note === p.note ? prev.index + 1 : 0;
                sections.push({ id: `${p.note}#s${index}`, note: p.note, index, start: p.start, end: p.end, headings: [...p.headings], passages: [p.id] });
                sum = new Float32Array(dims);
                sums.push(sum);
            }
            for (let d = 0; d < dims; d++)
                sum[d] += vectors[i * dims + d];
        });
        const flat = new Float32Array(sections.length * dims);
        sums.forEach((sum, i) => {
            const norm = Math.hypot(...sum) || 1;
            for (let d = 0; d < dims; d++)
                flat[i * dims + d] = sum[d] / norm;
        });
        return { ids: sections.map((x) => x.id), sections, vectors: flat, dims };
    }
    noteVectorMap() {
        const { ids, vectors, dims } = this.noteVectors();
        return new Map(ids.map((id, i) => [id, vectors.subarray(i * dims, (i + 1) * dims)]));
    }
    /**
     * Every passage of the indexed notes (or of `notes`), sorted by note then order, with its
     * vector centred like the notes': the vectors the model computed while indexing, so nothing is
     * embedded again. For an analysis or a map of passages rather than notes.
     */
    passageVectors(options = {}) {
        this.ensure();
        const wanted = options.notes ? [...new Set(options.notes)].filter((id) => this.chunks.has(id)).sort() : [...this.chunks.keys()].sort();
        const dims = this.spec.dims;
        const passages = [];
        const vectors = [];
        for (const note of wanted) {
            const records = this.chunks.get(note) ?? [];
            const centred = this.centredChunks.get(note) ?? [];
            records.forEach((c, index) => {
                const v = centred[index];
                if (!v)
                    return;
                passages.push({ id: passageId(note, index), note, index, start: c.start, end: c.end, headings: [...c.headings] });
                vectors.push(v);
            });
        }
        const flat = new Float32Array(vectors.length * dims);
        vectors.forEach((v, i) => {
            flat.set(v, i * dims);
        });
        return { ids: passages.map((p) => p.id), passages, vectors: flat, dims };
    }
    /** Ids (sorted) and vectors of the indexed notes, for the analysis. */
    noteVectors() {
        this.ensure();
        const ids = [...this.chunks.keys()].filter((id) => this.notes.has(id)).sort();
        const dims = this.spec.dims;
        const vectors = new Float32Array(ids.length * dims);
        ids.forEach((id, i) => {
            const v = this.notes.get(id);
            if (v)
                vectors.set(v, i * dims);
        });
        return { ids, vectors, dims };
    }
    close() {
        this.store.close();
    }
}
//# sourceMappingURL=index.js.map