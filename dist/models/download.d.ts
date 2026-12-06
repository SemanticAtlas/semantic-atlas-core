/**
 * Embedding models: pinned registry and download protocol.
 *
 * A model is downloaded only when the host application asks (after the user agreed), from a
 * fixed release, in ranges so that progress is visible and an interrupted download resumes.
 * The SHA-256 is checked before the bytes are returned; a mismatch discards everything.
 * The transport is injected (Obsidian's requestUrl, fetch, ...): the core does no network itself.
 */
export interface ModelAsset {
    name: string;
    url: string;
    size: number;
    sha256: string;
}
export interface ModelSpec {
    id: string;
    /** Where the files come from: a release of SemanticAtlas/semantic-atlas-models, or a pinned Hugging Face repository. */
    release: string;
    name: string;
    license: string;
    licenseUrl: string;
    sourceUrl: string;
    modelType: 'bert' | 'modernbert' | 'qwen3' | 'mistral_contrastive';
    /** Dimensions of the vectors used (after `outputDims`). */
    dims: number;
    maxTokens: number;
    pooling: 'cls' | 'mean' | 'last';
    /** Matryoshka models: keep this many first dimensions of each vector, normalised again. */
    outputDims?: number;
    /** Too heavy for phones and tablets (memory, time). */
    desktopOnly?: boolean;
    prefix: {
        query: string;
        passage: string;
    };
    assets: {
        weights: ModelAsset;
        tokenizer: ModelAsset;
        config: ModelAsset;
    };
    totalBytes: number;
}
/** Clipstral requires its own backend; it cannot be loaded by the current WASM embedder. */
export declare const CLIPSTRAL_MODEL: ModelSpec;
export declare const MODELS: {
    readonly 'granite-r2-q8_0': ModelSpec;
    readonly 'qwen3-0.6b-q8_0': ModelSpec;
};
export type ModelId = keyof typeof MODELS;
export declare const DEFAULT_MODEL: ModelId;
/** Fetches `[start, end]` (inclusive) of `url`. A server ignoring Range answers 200 with the whole file. */
export type RangeTransport = (url: string, range: {
    start: number;
    end: number;
}) => Promise<{
    status: number;
    bytes: ArrayBuffer;
}>;
/** Where the downloaded ranges are kept until the file is complete, so that a download resumes. */
export interface ChunkStore {
    load(sha256: string, index: number): Promise<Uint8Array | null>;
    save(sha256: string, index: number, chunk: Uint8Array): Promise<void>;
    /** Forgets every chunk of this file. */
    clear(sha256: string): Promise<void>;
}
export interface DownloadOptions {
    store: ChunkStore;
    chunkBytes?: number;
    onProgress?: (done: number, total: number) => void;
    signal?: AbortSignal;
}
export declare function sha256Hex(data: Uint8Array): Promise<string>;
export declare function downloadAsset(asset: ModelAsset, transport: RangeTransport, options: DownloadOptions): Promise<Uint8Array>;
//# sourceMappingURL=download.d.ts.map