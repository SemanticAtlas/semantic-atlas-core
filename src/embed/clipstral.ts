import { Tokenizer } from '@huggingface/tokenizers';
import { chunkNote, type ChunkOptions } from '../index/chunk.js';
import type { NoteInput } from '../model/contract.js';
import { CLIPSTRAL_MODEL, sha256Hex } from '../models/download.js';
import { combineNoteVector, normalize } from '../search/vectors.js';
import type { Embedder } from '../semantic/index.js';
import type { ChunkRecord } from '../store/idb.js';
import { titleText, type EmbeddedNote } from './session.js';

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
export async function clipstralTokenizer(bytes: Uint8Array): Promise<(text: string) => number> {
	if (await sha256Hex(bytes) !== CLIPSTRAL_MODEL.assets.tokenizer.sha256) throw new Error('Clipstral tokenizer SHA-256 mismatch');
	const tokenizer = new Tokenizer(JSON.parse(new TextDecoder().decode(bytes)) as object, {});
	return (text) => tokenizer.encode(text).ids.length;
}

/** Shared adapter for SemanticIndex; the host explicitly owns the inference backend and its lifetime. */
export class ClipstralEmbedder implements Embedder {
	private readonly maxTokens: number;

	constructor(private readonly options: ClipstralOptions) {
		const { chunk, titleWeight } = options;
		if (!Number.isInteger(chunk.maxTokens) || chunk.maxTokens < 2 || chunk.maxTokens > CLIPSTRAL_MODEL.maxTokens) throw new Error('Invalid Clipstral chunk token budget');
		if (!Number.isInteger(chunk.overlapTokens) || chunk.overlapTokens < 0 || chunk.overlapTokens >= chunk.maxTokens) throw new Error('Invalid Clipstral overlap');
		if (!Number.isInteger(chunk.minTokens) || chunk.minTokens < 0) throw new Error('Invalid Clipstral minimum token count');
		if (!Number.isFinite(titleWeight) || titleWeight < 0 || titleWeight > 1) throw new Error('Invalid title weight');
		this.maxTokens = chunk.maxTokens;
	}

	private vector(values: ArrayLike<number>): Float32Array {
		if (values.length !== CLIPSTRAL_MODEL.dims) throw new Error(`Clipstral vector must have ${CLIPSTRAL_MODEL.dims} dimensions`);
		const vector = Float32Array.from(values);
		if (!vector.every(Number.isFinite) || !vector.some((x) => x !== 0)) throw new Error('Invalid Clipstral vector');
		return normalize(vector);
	}

	async embedQuery(text: string): Promise<Float32Array> {
		return this.vector(await this.options.transport.embedText(text, this.maxTokens));
	}

	async embedImage(image: Uint8Array): Promise<Float32Array> {
		if (image.length === 0) throw new Error('Image is empty');
		return this.vector(await this.options.transport.embedImage(image));
	}

	async embedNotes(notes: NoteInput[], onNote: (note: EmbeddedNote) => void, onNoteError?: (noteId: string, message: string) => void): Promise<void> {
		for (const note of notes) {
			try {
				const chunks: ChunkRecord[] = [];
				let truncatedChunks = 0;
				for (const chunk of chunkNote(note, { ...this.options.chunk, countTokens: this.options.countTokens })) {
					const tokens = this.options.countTokens(chunk.text);
					if (tokens > this.maxTokens) truncatedChunks++;
					chunks.push({ ...chunk, tokens: Math.min(tokens, this.maxTokens), vector: await this.embedQuery(chunk.text) });
				}
				const title = await this.embedQuery(titleText(note));
				onNote({ id: note.id, vector: combineNoteVector(title, chunks, this.options.titleWeight), chunks, truncatedChunks });
			} catch (error) {
				if (!onNoteError) throw error;
				onNoteError(note.id, error instanceof Error ? error.message : String(error));
			}
		}
	}
}
