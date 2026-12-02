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
	prefix: { query: string; passage: string };
	assets: { weights: ModelAsset; tokenizer: ModelAsset; config: ModelAsset };
	totalBytes: number;
}

const RELEASES = 'https://github.com/SemanticAtlas/semantic-atlas-models/releases/download';

const spec = (s: Omit<ModelSpec, 'totalBytes'>): ModelSpec => ({
	...s,
	totalBytes: s.assets.weights.size + s.assets.tokenizer.size + s.assets.config.size,
});

/** Clipstral requires its own backend; it cannot be loaded by the current WASM embedder. */
export const CLIPSTRAL_MODEL: ModelSpec = spec({
	id: 'clipstral-1b-bfdaf7bd',
	release: 'mistralai/Mistral-Multimodal-Embed-1B@bfdaf7bd',
	name: 'Mistral Multimodal Embed 1B (Clipstral)',
	license: 'Apache-2.0',
	licenseUrl: 'https://www.apache.org/licenses/LICENSE-2.0',
	sourceUrl: 'https://huggingface.co/mistralai/Mistral-Multimodal-Embed-1B',
	modelType: 'mistral_contrastive',
	dims: 1024,
	// Conservative indexing budget, not the model's advertised maximum.
	maxTokens: 512,
	pooling: 'last',
	desktopOnly: true,
	prefix: { query: '', passage: '' },
	assets: {
		weights: {
			name: 'model.safetensors',
			url: 'https://huggingface.co/mistralai/Mistral-Multimodal-Embed-1B/resolve/bfdaf7bd6fd65a1c3c5cbb3cecf884ce153751ff/model.safetensors',
			size: 2483290508,
			sha256: 'e1ce98fbbe92b6110f5ce54a6e3dcc80d045f0b85409c63fae2358eb36e00641',
		},
		tokenizer: {
			name: 'tokenizer.json',
			url: 'https://huggingface.co/mistralai/Mistral-Multimodal-Embed-1B/resolve/bfdaf7bd6fd65a1c3c5cbb3cecf884ce153751ff/tokenizer.json',
			size: 17078379,
			sha256: '4cf03ba7a9f5527b5fb6f948b14d683a17a12e152ff9c7195aef3964b2e98471',
		},
		config: {
			name: 'config.json',
			url: 'https://huggingface.co/mistralai/Mistral-Multimodal-Embed-1B/resolve/bfdaf7bd6fd65a1c3c5cbb3cecf884ce153751ff/config.json',
			size: 1100,
			sha256: 'f8306d1cbdb96398bb60968cc9077f50b6b398c1a3d8c4812493248249b6fe65',
		},
	},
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
	'qwen3-0.6b-q8_0': spec({
		id: 'qwen3-0.6b-q8_0',
		release: 'Qwen/Qwen3-Embedding-0.6B-GGUF@370f27d7',
		name: 'Qwen3-Embedding-0.6B (Qwen), Q8_0, 512 dimensions',
		license: 'Apache-2.0',
		licenseUrl: 'https://www.apache.org/licenses/LICENSE-2.0',
		sourceUrl: 'https://huggingface.co/Qwen/Qwen3-Embedding-0.6B',
		modelType: 'qwen3',
		dims: 512,
		maxTokens: 1024,
		pooling: 'last',
		// Queries carry the retrieval instruction of the model card; documents nothing (spike S5).
		prefix: { query: 'Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery: ', passage: '' },
		outputDims: 512,
		desktopOnly: true,
		assets: {
			weights: {
				name: 'Qwen3-Embedding-0.6B-Q8_0.gguf',
				url: 'https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/resolve/370f27d7550e0def9b39c1f16d3fbaa13aa67728/Qwen3-Embedding-0.6B-Q8_0.gguf',
				size: 639150592,
				sha256: '06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439',
			},
			tokenizer: {
				name: 'qwen3-embedding-tokenizer.json',
				url: 'https://huggingface.co/Qwen/Qwen3-Embedding-0.6B/resolve/97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3/tokenizer.json',
				size: 11423705,
				sha256: 'def76fb086971c7867b829c23a26261e38d9d74e02139253b38aeb9df8b4b50a',
			},
			config: {
				name: 'qwen3-embedding-config.json',
				url: 'https://huggingface.co/Qwen/Qwen3-Embedding-0.6B/resolve/97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3/config.json',
				size: 727,
				sha256: 'b5bf1f51fc45be473a54718cef92448d90a1be001bf9b9a44b8c7f10a19feaa9',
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
