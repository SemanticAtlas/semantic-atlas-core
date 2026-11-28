import type { NoteInput } from '../model/contract.js';
import type { ModelSpec } from '../models/download.js';
import { type IndexStore } from '../store/idb.js';
import type { EmbeddedNote } from '../embed/session.js';
/** What computes vectors: the core's `EmbeddingClient` (embedding worker), or a test double. */
export interface Embedder {
    embedNotes(notes: NoteInput[], onNote: (note: EmbeddedNote) => void, onNoteError?: (noteId: string, message: string) => void): Promise<void>;
    embedQuery(text: string): Promise<Float32Array>;
}
export interface SemanticIndexSettings {
    /** Weight of the title in a note's vector (0 to 1). */
    titleWeight: number;
    maxChunkTokens: number;
    overlapTokens: number;
    minTokens: number;
    /** Keep code blocks in the passages. */
    includeCode: boolean;
}
export declare const DEFAULT_SEMANTIC_SETTINGS: Readonly<SemanticIndexSettings>;
/** The passage settings as the embedding session expects them. */
export declare function chunkSettings(s: SemanticIndexSettings): {
    maxTokens: number;
    overlapTokens: number;
    minTokens: number;
    excludeKinds: ('code' | 'query')[];
};
export interface Passage {
    start: number;
    end: number;
    headings: string[];
}
export interface IndexHit {
    id: string;
    score: number;
    /** Best passage of the note for the query (null when the note has none). */
    passage: Passage | null;
    /**
     * For related notes: share (0 to 100) of random pairs of notes of this index that are less
     * similar than this pair. A raw cosine means little on its own; a pair below about the 90th
     * centile is hardly related (frequent with very short notes or a small index).
     */
    centile?: number;
}
export declare class SemanticIndex {
    private readonly embedder;
    private readonly store;
    private readonly spec;
    private readonly settingsKey;
    private readonly notes;
    private readonly passages;
    private readonly words;
    private readonly chunks;
    private readonly hashes;
    /** Sorted similarities of random pairs, and the index size they were drawn for. */
    private baseline;
    private constructor();
    /** Opens the index of a store: its vectors are read back, or it is emptied if built otherwise. */
    static open(options: {
        embedder: Embedder;
        store: IndexStore;
        spec: ModelSpec;
        settings?: Partial<SemanticIndexSettings>;
    }): Promise<SemanticIndex>;
    get size(): number;
    has(id: string): boolean;
    private remember;
    private forget;
    private hash;
    /**
     * Embeds the notes whose content changed since they were indexed (or that are new), in
     * batches; the words of every given note are indexed too. Notes not given are kept: remove
     * them with `remove`.
     */
    update(notes: readonly NoteInput[], options?: {
        batch?: number;
        onProgress?: (done: number, total: number) => void;
        signal?: AbortSignal;
    }): Promise<{
        embedded: number;
        unchanged: number;
    }>;
    remove(ids: readonly string[]): Promise<void>;
    private bestPassage;
    /** Similarities of random pairs of notes, sorted; drawn again when the index grew or shrank by 10 %. */
    private randomPairs;
    /** Centile (0 to 100) of a similarity among random pairs of notes of this index. */
    centileOf(similarity: number): number;
    /**
     * Notes closest in meaning to `id`, with the passage that makes them close and their centile
     * among random pairs; `minCentile` leaves out the pairs below it (e.g. 90).
     */
    related(id: string, k: number, options?: {
        minCentile?: number;
    }): IndexHit[];
    /** Hybrid search: passages and notes by meaning, words by BM25, merged by rank. */
    search(query: string, k: number): Promise<IndexHit[]>;
    /** Vector of a free text (an interest axis). */
    embedText(text: string): Promise<Float32Array>;
    /** Ids (sorted) and vectors of the indexed notes, for the analysis. */
    noteVectors(): {
        ids: string[];
        vectors: Float32Array;
        dims: number;
    };
    close(): void;
}
//# sourceMappingURL=index.d.ts.map