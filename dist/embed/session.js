/**
 * An embedding session: the engine's embed.wasm with one model and its tokenizer. It turns a
 * note into chunk vectors and a note vector, and a query into a vector. Synchronous and
 * CPU-heavy: run it in a Worker (see `workers/embed-worker.ts`).
 */
import { Tokenizer } from '@huggingface/tokenizers';
import { loadEmbedder } from '@semanticatlas/engine/embed';
import { chunkNote } from '../index/chunk.js';
import { combineNoteVector } from '../search/vectors.js';
/** The title and aliases of a note, as one short text: "Title (alias 1, alias 2)". */
export const titleText = (note) => note.aliases.length > 0 ? `${note.title} (${note.aliases.join(', ')})` : note.title;
export async function createEmbeddingSession(config) {
    const embedder = await loadEmbedder(config.embedWasm);
    const tokenizer = new Tokenizer(JSON.parse(config.tokenizerJson), {});
    let model = embedder.createModel(config.weights);
    const live = () => {
        if (!model)
            throw new Error('Embedding session disposed');
        return model;
    };
    const ids = (text) => Uint32Array.from(tokenizer.encode(text).ids);
    // Tokens of the text as embedded, prefix and special tokens included.
    const countTokens = (text) => tokenizer.encode(config.prefix.passage + text).ids.length;
    const maxTokens = Math.min(config.chunk.maxTokens, live().maxTokens);
    return {
        dims: live().dims,
        maxTokens: live().maxTokens,
        embedNote(note) {
            const m = live();
            let truncatedChunks = 0;
            const chunks = chunkNote(note, { ...config.chunk, maxTokens, countTokens }).map((c) => {
                const r = m.embedTruncating(ids(config.prefix.passage + c.text));
                if (r.truncated)
                    truncatedChunks++;
                return { start: c.start, end: c.end, headings: c.headings, tokens: r.usedTokens, vector: r.vector };
            });
            const title = m.embedTruncating(ids(config.prefix.passage + titleText(note))).vector;
            return { id: note.id, vector: combineNoteVector(title, chunks, config.titleWeight), chunks, truncatedChunks };
        },
        embedQuery(text) {
            return live().embedTruncating(ids(config.prefix.query + text)).vector;
        },
        dispose() {
            model?.dispose();
            model = null;
        },
    };
}
//# sourceMappingURL=session.js.map