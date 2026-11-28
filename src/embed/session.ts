/**
 * An embedding session: the engine's embed.wasm with one model and its tokenizer. It turns a
 * note into chunk vectors and a note vector, and a query into a vector. Synchronous and
 * CPU-heavy: run it in a Worker (see `workers/embed-worker.ts`).
 */
import { Tokenizer } from '@huggingface/tokenizers';
import { loadEmbedder, type EmbeddingModel } from '@semanticatlas/engine/embed';
import { chunkNote, type ChunkOptions } from '../index/chunk.js';
import type { NoteInput } from '../model/contract.js';
import { combineNoteVector } from '../search/vectors.js';
import type { ChunkRecord } from '../store/idb.js';

export interface SessionConfig {
	/** Bytes of @semanticatlas/engine's embed.wasm. */
	embedWasm: BufferSource;
	/** Model weights (our GGUF). */
	weights: Uint8Array;
	/** The model's tokenizer.json, as text. */
	tokenizerJson: string;
	prefix: { query: string; passage: string };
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
export function truncateVector(v: Float32Array, dims: number | undefined): Float32Array {
	if (dims === undefined || dims >= v.length) return v;
	const out = v.slice(0, dims);
	let n = 0;
	for (const x of out) n += x * x;
	n = Math.sqrt(n) || 1;
	for (let i = 0; i < dims; i++) out[i]! /= n;
	return out;
}

/** The title and aliases of a note, as one short text: "Title (alias 1, alias 2)". */
export const titleText = (note: Pick<NoteInput, 'title' | 'aliases'>): string =>
	note.aliases.length > 0 ? `${note.title} (${note.aliases.join(', ')})` : note.title;

export async function createEmbeddingSession(config: SessionConfig): Promise<EmbeddingSession> {
	const embedder = await loadEmbedder(config.embedWasm);
	const tokenizer = new Tokenizer(JSON.parse(config.tokenizerJson) as object, {});
	let model: EmbeddingModel | null = embedder.createModel(config.weights);
	const live = (): EmbeddingModel => {
		if (!model) throw new Error('Embedding session disposed');
		return model;
	};
	const ids = (text: string): Uint32Array => Uint32Array.from(tokenizer.encode(text).ids);
	// Tokens of the text as embedded, prefix and special tokens included.
	const countTokens = (text: string): number => tokenizer.encode(config.prefix.passage + text).ids.length;
	const maxTokens = Math.min(config.chunk.maxTokens, live().maxTokens);

	const cut = (v: Float32Array): Float32Array => truncateVector(v, config.outputDims);

	return {
		dims: config.outputDims !== undefined ? Math.min(config.outputDims, live().dims) : live().dims,
		maxTokens: live().maxTokens,
		embedNote(note) {
			const m = live();
			let truncatedChunks = 0;
			const chunks: ChunkRecord[] = chunkNote(note, { ...config.chunk, maxTokens, countTokens }).map((c) => {
				const r = m.embedTruncating(ids(config.prefix.passage + c.text));
				if (r.truncated) truncatedChunks++;
				return { start: c.start, end: c.end, headings: c.headings, tokens: r.usedTokens, vector: cut(r.vector) };
			});
			const title = cut(m.embedTruncating(ids(config.prefix.passage + titleText(note))).vector);
			return { id: note.id, vector: combineNoteVector(title, chunks, config.titleWeight), chunks, truncatedChunks };
		},
		embedQuery(text) {
			return cut(live().embedTruncating(ids(config.prefix.query + text)).vector);
		},
		dispose() {
			model?.dispose();
			model = null;
		},
	};
}
