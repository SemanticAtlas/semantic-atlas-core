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
	/** Release of SemanticAtlas/semantic-atlas-models the files come from. */
	release: string;
	name: string;
	license: string;
	licenseUrl: string;
	sourceUrl: string;
	modelType: 'bert' | 'modernbert';
	dims: number;
	maxTokens: number;
	pooling: 'cls' | 'mean';
	prefix: { query: string; passage: string };
	assets: { weights: ModelAsset; tokenizer: ModelAsset; config: ModelAsset };
	totalBytes: number;
}

const RELEASES = 'https://github.com/SemanticAtlas/semantic-atlas-models/releases/download';

const spec = (s: Omit<ModelSpec, 'totalBytes'>): ModelSpec => ({
	...s,
	totalBytes: s.assets.weights.size + s.assets.tokenizer.size + s.assets.config.size,
});

export const MODELS = {
	'granite-r2-q8_0': spec({
		id: 'granite-r2-q8_0',
		release: 'granite-r2-q8_0-v1',
		name: 'granite-embedding-97m-multilingual-r2 (IBM), Q8_0',
		license: 'Apache-2.0',
		licenseUrl: `${RELEASES}/granite-r2-q8_0-v1/LICENSE-Apache-2.0.txt`,
		sourceUrl: 'https://huggingface.co/ibm-granite/granite-embedding-97m-multilingual-r2',
		modelType: 'modernbert',
		dims: 384,
		maxTokens: 512,
		pooling: 'cls',
		prefix: { query: '', passage: '' },
		assets: {
			weights: {
				name: 'granite-r2-q8_0.gguf',
				url: `${RELEASES}/granite-r2-q8_0-v1/granite-r2-q8_0.gguf`,
				size: 103565952,
				sha256: '719ab1b32b70af994c03e0761f9be8f6034124ddeec8cfe8ac12f79d131caf29',
			},
			tokenizer: {
				name: 'granite-r2-tokenizer.json',
				url: `${RELEASES}/granite-r2-q8_0-v1/granite-r2-tokenizer.json`,
				size: 25301672,
				sha256: '4f2842d568e2724370aec203652a42ac783c7937f8347a1a2cc7506d71f1582f',
			},
			config: {
				name: 'granite-r2-config.json',
				url: `${RELEASES}/granite-r2-q8_0-v1/granite-r2-config.json`,
				size: 1216,
				sha256: 'de948b0bdc6f356afad7a84b276d8dd7e7fe10fb9add1bb5e610621c28e41ebc',
			},
		},
	}),
} as const satisfies Record<string, ModelSpec>;

export type ModelId = keyof typeof MODELS;
export const DEFAULT_MODEL: ModelId = 'granite-r2-q8_0';

/** Fetches `[start, end]` (inclusive) of `url`. A server ignoring Range answers 200 with the whole file. */
export type RangeTransport = (url: string, range: { start: number; end: number }) => Promise<{ status: number; bytes: ArrayBuffer }>;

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

export async function sha256Hex(data: Uint8Array): Promise<string> {
	const digest = await globalThis.crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>);
	return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const DEFAULT_CHUNK = 8 * 1024 * 1024;

export async function downloadAsset(asset: ModelAsset, transport: RangeTransport, options: DownloadOptions): Promise<Uint8Array> {
	const { store, signal } = options;
	const chunkBytes = options.chunkBytes ?? DEFAULT_CHUNK;
	const count = Math.max(1, Math.ceil(asset.size / chunkBytes));
	const out = new Uint8Array(asset.size);
	let done = 0;
	const checkCancelled = (): void => {
		if (signal?.aborted) throw new Error('Download cancelled');
	};

	for (let i = 0; i < count; i++) {
		checkCancelled();
		const start = i * chunkBytes;
		const end = Math.min(asset.size, start + chunkBytes) - 1;
		let chunk = await store.load(asset.sha256, i);
		if (!chunk || chunk.length !== end - start + 1) {
			const res = await transport(asset.url, { start, end });
			checkCancelled();
			const body = new Uint8Array(res.bytes);
			if (res.status === 200 && body.length === asset.size) {
				// The server ignored Range: it sent the whole file.
				out.set(body);
				done = asset.size;
				options.onProgress?.(done, asset.size);
				break;
			}
			if (body.length !== end - start + 1) {
				throw new Error(`${asset.name}: range ${start}-${end} has length ${body.length}, expected ${end - start + 1}`);
			}
			chunk = body;
			await store.save(asset.sha256, i, chunk);
		}
		out.set(chunk, start);
		done = end + 1;
		options.onProgress?.(done, asset.size);
	}

	const actual = await sha256Hex(out);
	if (actual !== asset.sha256) {
		await store.clear(asset.sha256);
		throw new Error(`${asset.name}: SHA-256 is ${actual}, expected ${asset.sha256}; the file was discarded`);
	}
	await store.clear(asset.sha256);
	return out;
}
