import { Tokenizer } from '@huggingface/tokenizers';
import { chunkNote } from '../index/chunk.js';
import { CLIPSTRAL_MODEL, sha256Hex } from '../models/download.js';
import { combineNoteVector, normalize } from '../search/vectors.js';
import { titleText } from './session.js';
/** Constructs the matching tokenizer only after verifying the pinned tokenizer.json. */
export async function clipstralTokenizer(bytes) {
    if (await sha256Hex(bytes) !== CLIPSTRAL_MODEL.assets.tokenizer.sha256)
        throw new Error('Clipstral tokenizer SHA-256 mismatch');
    const tokenizer = new Tokenizer(JSON.parse(new TextDecoder().decode(bytes)), {});
    return (text) => tokenizer.encode(text).ids.length;
}
/** Shared adapter for SemanticIndex; the host explicitly owns the inference backend and its lifetime. */
export class ClipstralEmbedder {
    options;
    maxTokens;
    constructor(options) {
        this.options = options;
        const { chunk, titleWeight } = options;
        if (!Number.isInteger(chunk.maxTokens) || chunk.maxTokens < 2 || chunk.maxTokens > CLIPSTRAL_MODEL.maxTokens)
            throw new Error('Invalid Clipstral chunk token budget');
        if (!Number.isInteger(chunk.overlapTokens) || chunk.overlapTokens < 0 || chunk.overlapTokens >= chunk.maxTokens)
            throw new Error('Invalid Clipstral overlap');
        if (!Number.isInteger(chunk.minTokens) || chunk.minTokens < 0)
            throw new Error('Invalid Clipstral minimum token count');
        if (!Number.isFinite(titleWeight) || titleWeight < 0 || titleWeight > 1)
            throw new Error('Invalid title weight');
        this.maxTokens = chunk.maxTokens;
    }
    vector(values) {
        if (values.length !== CLIPSTRAL_MODEL.dims)
            throw new Error(`Clipstral vector must have ${CLIPSTRAL_MODEL.dims} dimensions`);
        const vector = Float32Array.from(values);
        if (!vector.every(Number.isFinite) || !vector.some((x) => x !== 0))
            throw new Error('Invalid Clipstral vector');
        return normalize(vector);
    }
    async embedQuery(text) {
        return this.vector(await this.options.transport.embedText(text, this.maxTokens));
    }
    async embedImage(image) {
        if (image.length === 0)
            throw new Error('Image is empty');
        return this.vector(await this.options.transport.embedImage(image));
    }
    async embedNotes(notes, onNote, onNoteError) {
        for (const note of notes) {
            try {
                const chunks = [];
                let truncatedChunks = 0;
                for (const chunk of chunkNote(note, { ...this.options.chunk, countTokens: this.options.countTokens })) {
                    const tokens = this.options.countTokens(chunk.text);
                    if (tokens > this.maxTokens)
                        truncatedChunks++;
                    chunks.push({ ...chunk, tokens: Math.min(tokens, this.maxTokens), vector: await this.embedQuery(chunk.text) });
                }
                const title = await this.embedQuery(titleText(note));
                onNote({ id: note.id, vector: combineNoteVector(title, chunks, this.options.titleWeight), chunks, truncatedChunks });
            }
            catch (error) {
                if (!onNoteError)
                    throw error;
                onNoteError(note.id, error instanceof Error ? error.message : String(error));
            }
        }
    }
}
//# sourceMappingURL=clipstral.js.map