/**
 * IndexedDB storage, local to the device. Everything here is a cache that can be rebuilt:
 * mobile systems may evict it, and it is never synced.
 *
 * - `semantic-atlas/models` (shared by every vault): download ranges and complete model files,
 *   keyed by SHA-256.
 * - `semantic-atlas/<vault key>/index`: one record per note (content hash, note vector, chunk
 *   vectors), plus the format, model and settings that built them. A different format, model
 *   or settings means the index is rebuilt, never read partially.
 */
export declare const INDEX_FORMAT_VERSION = 1;
export interface ChunkRecord {
    start: number;
    end: number;
    headings: string[];
    tokens: number;
    vector: Float32Array;
}
export interface NoteRecord {
    id: string;
    /** Hash of what was embedded (content and settings): unchanged means no work. */
    hash: string;
    title: string;
    vector: Float32Array;
    chunks: ChunkRecord[];
    /** Language guessed from the note's common words (for per-language centring); absent in older records. */
    lang?: 'fr' | 'en' | null;
}
/** What is kept of the last analysis: enough to keep identifiers, names and the map stable. */
export interface AnalysisSnapshot {
    createdAt: number;
    clusterOf: Record<string, number>;
    positions: Record<string, [number, number]>;
    clusters: {
        id: number;
        name: string;
        manual: boolean;
        members: string[];
    }[];
}
export interface IndexMeta {
    formatVersion: number;
    modelId: string;
    modelSha256: string;
    settingsHash: string;
}
export interface ModelStore {
    load(sha256: string, index: number): Promise<Uint8Array | null>;
    save(sha256: string, index: number, chunk: Uint8Array): Promise<void>;
    clear(sha256: string): Promise<void>;
    getFile(sha256: string): Promise<Uint8Array | null>;
    putFile(sha256: string, name: string, bytes: Uint8Array): Promise<void>;
    deleteFile(sha256: string): Promise<void>;
    listFiles(): Promise<{
        sha256: string;
        name: string;
        size: number;
    }[]>;
    close(): void;
}
export declare function openModelStore(factory?: IDBFactory): Promise<ModelStore>;
export interface IndexStore {
    meta(): Promise<IndexMeta | null>;
    setMeta(meta: IndexMeta): Promise<void>;
    getNote(id: string): Promise<NoteRecord | null>;
    putNotes(records: readonly NoteRecord[]): Promise<void>;
    deleteNotes(ids: readonly string[]): Promise<void>;
    allNotes(): Promise<NoteRecord[]>;
    /** Content hash of every indexed note. */
    hashes(): Promise<Map<string, string>>;
    analysis(): Promise<AnalysisSnapshot | null>;
    setAnalysis(snapshot: AnalysisSnapshot): Promise<void>;
    /** Empties the index (notes and meta). */
    clear(): Promise<void>;
    close(): void;
}
export declare function openIndexStore(vaultKey: string, factory?: IDBFactory): Promise<IndexStore>;
/** Deletes the index of a vault, and the downloaded models if `models` is true. */
export declare function deleteAllData(vaultKey: string, factory: IDBFactory | undefined, options: {
    models: boolean;
}): Promise<void>;
//# sourceMappingURL=idb.d.ts.map