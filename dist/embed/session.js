/**
 * An embedding session: the engine's embed.wasm with one model and its tokenizer. It turns a
 * note into chunk vectors and a note vector, and a query into a vector. Synchronous and
 * CPU-heavy: run it in a Worker (see `workers/embed-worker.ts`).
 */
import { Tokenizer } from '@huggingface/tokenizers';
import { loadEmbedder } from '@semanticatlas/engine/embed';
import { chunkNote } from '../index/chunk.js';
import { combineNoteVector } from '../search/vectors.js';
/** The first `dims` values of a vector, normalised again (unchanged without a smaller size). */
export function truncateVector(v, dims) {
    if (dims === undefined || dims >= v.length)
        return v;
    const out = v.slice(0, dims);
    let n = 0;
    for (const x of out)
        n += x * x;
    n = Math.sqrt(n) || 1;
    for (let i = 0; i < dims; i++)
        out[i] /= n;
    return out;
}
/** The title and aliases of a note, as one short text: "Title (alias 1, alias 2)". */
export const titleText = (note) => note.aliases.length > 0 ? `${note.title} (${note.aliases.join(', ')})` : note.title;
export async function createEmbeddingSession(config, host = {}) {
    const helpers = config.threads?.helpers ?? 0;
    const embedder = await loadEmbedder(config.embedWasm, helpers > 0 && host.spawn ? { threads: { helpers, spawn: host.spawn } } : {});
    const tokenizer = new Tokenizer(JSON.parse(config.tokenizerJson), {});
    let model = embedder.createModel(config.weights, config.modelConfigJson, config.pooling ? { pooling: config.pooling } : undefined);
    const live = () => {
        if (!model)
            throw new Error('Embedding session disposed');
        return model;
    };
    const ids = (text) => Uint32Array.from(tokenizer.encode(text).ids);
    // Tokens of the text as embedded, prefix and special tokens included.
    const countTokens = (text) => tokenizer.encode(config.prefix.passage + text).ids.length;
    const maxTokens = Math.min(config.chunk.maxTokens, live().maxTokens);
    const cut = (v) => truncateVector(v, config.outputDims);
    return {
        threads: embedder.threads,
        dims: config.outputDims !== undefined ? Math.min(config.outputDims, live().dims) : live().dims,
        maxTokens: live().maxTokens,
        embedNote(note) {
            const m = live();
            let truncatedChunks = 0;
            const chunks = chunkNote(note, { ...config.chunk, maxTokens, countTokens }).map((c) => {
                const r = m.embedTruncating(ids(config.prefix.passage + c.text));
                if (r.truncated)
                    truncatedChunks++;
                return { start: c.start, end: c.end, headings: c.headings, tokens: r.usedTokens, vector: cut(r.vector) };
            });
            const title = cut(m.embedTruncating(ids(config.prefix.passage + titleText(note))).vector);
            return { id: note.id, vector: combineNoteVector(title, chunks, config.titleWeight), chunks, truncatedChunks };
        },
        embedQuery(text) {
            return cut(live().embedTruncating(ids(config.prefix.query + text)).vector);
        },
        dispose() {
            model?.dispose();
            model = null;
        },
    };
}
//# sourceMappingURL=session.js.map