import type { NoteInput } from '../model/contract.js';
import type { ModelSpec } from '../models/download.js';
import { type IndexStore } from '../store/idb.js';
import type { EmbeddedNote } from '../embed/session.js';
import { type AxesResult } from '../analysis/axes.js';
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
    /**
     * What a passage may not go across: 'heading' (default: the sections under one heading are
     * cut together) or 'section' (each section, e.g. a paragraph, is cut on its own).
     */
    passageBoundary?: 'heading' | 'section';
}
export declare const DEFAULT_SEMANTIC_SETTINGS: Readonly<SemanticIndexSettings>;
/** The passage settings as the embedding session expects them. */
export declare function chunkSettings(s: SemanticIndexSettings): {
    maxTokens: number;
    overlapTokens: number;
    minTokens: number;
    excludeKinds: ('code' | 'query')[];
    boundary: 'heading' | 'section';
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
/** An interest axis: a free text (embedded like a query), example notes (the mean of their vectors), or both. */
export interface AxisInput {
    id: string;
    text?: string;
    examples?: readonly string[];
}
export interface AxisScores extends AxesResult {
    /** Notes asked for (`ids`) that have no vector (not indexed, or too short). */
    missing: string[];
    /** For each axis, in order: its example notes that have no vector. */
    axes: {
        id: string;
        missingExamples: string[];
    }[];
}
/** An axis that cannot be used: no text and no indexed example, or an id given twice. */
export declare class AxisError extends Error {
    readonly axis: string;
    constructor(message: string, axis: string);
}
/** A passage of a note: the unit the model embeds (see `passageVectors`). */
export interface PassageItem {
    /** `${note}#${index}`. */
    id: string;
    note: string;
    /** Order of the passage in its note, from 0. */
    index: number;
    /** Characters `[start, end)` of the text given to `update` for the note. */
    start: number;
    end: number;
    headings: string[];
}
/** A section: the consecutive passages of a note under one heading path (see `sectionVectors`). */
export interface SectionItem {
    /** `${note}#s${index}`. */
    id: string;
    note: string;
    /** Order of the section in its note, from 0. */
    index: number;
    /** From the start of its first passage to the end of its last one. */
    start: number;
    end: number;
    headings: string[];
    /** Ids of its passages. */
    passages: string[];
}
/** A passage close to another one, or to a text. */
export interface PassageHit {
    id: string;
    score: number;
    /** Centile of the score among random pairs of passages. */
    centile: number;
    passage: PassageItem;
}
/** Id of a passage: its note's id, `#`, and its order in the note. */
export declare const passageId: (note: string, index: number) => string;
/** Note of a passage id (the part before the last `#`). */
export declare const passageNote: (id: string) => string;
export declare class SemanticIndex {
    private readonly embedder;
    private readonly store;
    private readonly spec;
    private readonly settingsKey;
    /** Centred vectors (rebuilt from the raw records when the language means change). */
    private notes;
    private passages;
    private centredChunks;
    private centredVersion;
    private dirty;
    /** Raw records, as stored. */
    private readonly records;
    private readonly centring;
    private readonly words;
    private readonly chunks;
    private readonly hashes;
    /** Sorted similarities of random pairs, and the index size they were drawn for. */
    private baseline;
    private passageBaseline;
    private constructor();
    /** Opens the index of a store: its vectors are read back, or it is emptied if built otherwise. */
    /**
     * `centring` (default 'language'): vectors are centred on the mean of the notes of their
     * language (decision D14), so that neighbours and clusters follow topics across languages.
     */
    static open(options: {
        embedder: Embedder;
        store: IndexStore;
        spec: ModelSpec;
        settings?: Partial<SemanticIndexSettings>;
        centring?: 'language' | 'none';
    }): Promise<SemanticIndex>;
    get size(): number;
    has(id: string): boolean;
    private remember;
    private forget;
    /** Centres a vector for its language (or leaves it raw without centring). */
    private centre;
    /** Rebuilds the centred indexes when notes or language means changed since the last query. */
    private ensure;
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
    /** Centile of a similarity among random pairs of passages. */
    private passageCentile;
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
    /** Vector of a free text (an interest axis), centred like the notes. */
    embedText(text: string): Promise<Float32Array>;
    /**
     * Cosine of every note with each axis (vectors centred by language), the nearest axis, and
     * the centiles of each score among **all** the indexed notes, so that asking for some notes
     * (`ids`) does not change them. `countByAxis` counts the notes returned. Throws `AxisError`
     * for an axis without any vector, or an id given twice.
     */
    scoreAxes(axes: readonly AxisInput[], options?: {
        ids?: readonly string[];
    }): Promise<AxisScores>;
    /**
     * Notes ranked by their cosine with a free text (centred like the notes), with the centile of
     * each score among all the indexed notes; `ids` restricts the notes returned.
     */
    scoreText(text: string, options?: {
        ids?: readonly string[];
        level?: 'notes' | 'passages';
    }): Promise<{
        hits: {
            id: string;
            score: number;
            centile: number;
        }[];
        missing: string[];
    }>;
    private passageVectorMap;
    /**
     * Passages closest to the passage `id` (`note#k`), with their centile among random pairs of
     * passages; `otherNotes` keeps only passages of other notes (bridges between documents).
     */
    relatedPassages(id: string, k: number, options?: {
        otherNotes?: boolean;
        minCentile?: number;
    }): PassageHit[];
    /**
     * Sections of the indexed notes (or of `notes`): the consecutive passages of a note under one
     * heading path, with the normalised mean of their vectors. Ids `note#s<k>`. For an analysis or
     * a map between notes and passages, from the same index.
     */
    sectionVectors(options?: {
        notes?: readonly string[];
    }): {
        ids: string[];
        sections: SectionItem[];
        vectors: Float32Array;
        dims: number;
    };
    private noteVectorMap;
    /**
     * Every passage of the indexed notes (or of `notes`), sorted by note then order, with its
     * vector centred like the notes': the vectors the model computed while indexing, so nothing is
     * embedded again. For an analysis or a map of passages rather than notes.
     */
    passageVectors(options?: {
        notes?: readonly string[];
    }): {
        ids: string[];
        passages: PassageItem[];
        vectors: Float32Array;
        dims: number;
    };
    /** Ids (sorted) and vectors of the indexed notes, for the analysis. */
    noteVectors(): {
        ids: string[];
        vectors: Float32Array;
        dims: number;
    };
    close(): void;
}
//# sourceMappingURL=index.d.ts.map