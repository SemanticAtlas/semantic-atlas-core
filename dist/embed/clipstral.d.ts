import { type ChunkOptions } from '../index/chunk.js';
import type { NoteInput } from '../model/contract.js';
import type { Embedder } from '../semantic/index.js';
import { type EmbeddedNote } from './session.js';
/**
 * An explicitly supplied local backend. Text and images must use the pinned Clipstral checkpoint.
 * The transport must truncate text to maxTokens, including special tokens.
 */
export interface ClipstralTransport {
    embedText(text: string, maxTokens: number): Promise<ArrayLike<number>>;
    embedImage(image: Uint8Array): Promise<ArrayLike<number>>;
}
export interface ClipstralOptions {
    transport: ClipstralTransport;
    /** Counts tokens exactly as the backend does, including special tokens. */
    countTokens: (text: string) => number;
    chunk: Omit<ChunkOptions, 'countTokens'>;
    titleWeight: number;
}
/** Constructs the matching tokenizer only after verifying the pinned tokenizer.json. */
export declare function clipstralTokenizer(bytes: Uint8Array): Promise<(text: string) => number>;
/** Shared adapter for SemanticIndex; the host explicitly owns the inference backend and its lifetime. */
export declare class ClipstralEmbedder implements Embedder {
    private readonly options;
    private readonly maxTokens;
    constructor(options: ClipstralOptions);
    private vector;
    embedQuery(text: string): Promise<Float32Array>;
    embedImage(image: Uint8Array): Promise<Float32Array>;
    embedNotes(notes: NoteInput[], onNote: (note: EmbeddedNote) => void, onNoteError?: (noteId: string, message: string) => void): Promise<void>;
}
//# sourceMappingURL=clipstral.d.ts.map