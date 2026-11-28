import { type ChunkOptions } from '../index/chunk.js';
import type { NoteInput } from '../model/contract.js';
import type { ChunkRecord } from '../store/idb.js';
export interface SessionConfig {
    /** Bytes of @semanticatlas/engine's embed.wasm. */
    embedWasm: BufferSource;
    /** Model weights (our GGUF). */
    weights: Uint8Array;
    /** The model's tokenizer.json, as text. */
    tokenizerJson: string;
    prefix: {
        query: string;
        passage: string;
    };
    chunk: Omit<ChunkOptions, 'countTokens'>;
    /** Weight of the title in the note vector (0 to 1). */
    titleWeight: number;
    /** Matryoshka models: keep this many first dimensions, normalised again. */
    outputDims?: number;
}
export interface EmbeddedNote {
    id: string;
    vector: Float32Array;
    chunks: ChunkRecord[];
    /** Chunks longer than the model accepts, cut before embedding (reported, never silent). */
    truncatedChunks: number;
}
export interface EmbeddingSession {
    readonly dims: number;
    readonly maxTokens: number;
    embedNote(note: NoteInput): EmbeddedNote;
    embedQuery(text: string): Float32Array;
    dispose(): void;
}
/** The first `dims` values of a vector, normalised again (unchanged without a smaller size). */
export declare function truncateVector(v: Float32Array, dims: number | undefined): Float32Array;
/** The title and aliases of a note, as one short text: "Title (alias 1, alias 2)". */
export declare const titleText: (note: Pick<NoteInput, "title" | "aliases">) => string;
export declare function createEmbeddingSession(config: SessionConfig): Promise<EmbeddingSession>;
//# sourceMappingURL=session.d.ts.map