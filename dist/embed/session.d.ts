import { type EmbedThreadStart } from '@semanticatlas/engine/embed';
import { type ChunkOptions } from '../index/chunk.js';
import type { NoteInput } from '../model/contract.js';
import type { ChunkRecord } from '../store/idb.js';
export interface SessionConfig {
    /** Bytes of @semanticatlas/engine's embed.wasm, or embed-mt.wasm with `threads`. */
    embedWasm: BufferSource;
    /** Model weights in a supported GGUF or safetensors format. */
    weights: Uint8Array;
    /** Model config.json; required for safetensors, optional for GGUF with embedded config. */
    modelConfigJson?: string;
    /** Override the model's default pooling when its metadata does not specify it. */
    pooling?: 'cls' | 'mean' | 'last';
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
    /**
     * embed-mt.wasm only: kernel threads beside the session's own. The embedding worker starts
     * each in a new worker made from its own script (`workerType` 'classic' by default, 'module'
     * for a module worker). Needs SharedArrayBuffer; the vectors are the same bits as without.
     */
    threads?: {
        helpers: number;
        workerType?: 'classic' | 'module';
    };
}
/** What a session needs from where it runs. */
export interface SessionHost {
    /** Starts a kernel thread (embed-mt.wasm): posts `start` to a new worker that calls `runEmbedThread`. */
    spawn?: (start: EmbedThreadStart) => void;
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
    /** Kernel threads started beside the session's own (0 without embed-mt.wasm). */
    readonly threads: number;
    embedNote(note: NoteInput): EmbeddedNote;
    embedQuery(text: string): Float32Array;
    dispose(): void;
}
/** The first `dims` values of a vector, normalised again (unchanged without a smaller size). */
export declare function truncateVector(v: Float32Array, dims: number | undefined): Float32Array;
/** The title and aliases of a note, as one short text: "Title (alias 1, alias 2)". */
export declare const titleText: (note: Pick<NoteInput, "title" | "aliases">) => string;
export declare function createEmbeddingSession(config: SessionConfig, host?: SessionHost): Promise<EmbeddingSession>;
//# sourceMappingURL=session.d.ts.map