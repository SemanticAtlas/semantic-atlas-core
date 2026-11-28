/**
 * The semantic index of a set of notes, independent of the host application: notes are
 * embedded (by the embedding worker) only when their content changed, vectors are kept in the
 * index store (IndexedDB), and the index answers related notes and hybrid search (vectors of
 * passages and notes, words by BM25, merged by rank). A different model, format or passage
 * settings rebuild it, never read it partially.
 */
import { cleanMarkdown } from '../index/chunk.js';
import type { NoteInput } from '../model/contract.js';
import type { ModelSpec } from '../models/download.js';
import { sha256Hex } from '../models/download.js';
import { TextIndex } from '../search/bm25.js';
import { reciprocalRankFusion } from '../search/fusion.js';
import { VectorIndex } from '../search/vectors.js';
import { INDEX_FORMAT_VERSION, type ChunkRecord, type IndexStore, type NoteRecord } from '../store/idb.js';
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

export const DEFAULT_SEMANTIC_SETTINGS: Readonly<SemanticIndexSettings> = Object.freeze({ titleWeight: 0.2, maxChunkTokens: 256, overlapTokens: 32, minTokens: 8, includeCode: false });

/** The passage settings as the embedding session expects them. */
export function chunkSettings(s: SemanticIndexSettings): { maxTokens: number; overlapTokens: number; minTokens: number; excludeKinds: ('code' | 'query')[] } {
	return { maxTokens: s.maxChunkTokens, overlapTokens: s.overlapTokens, minTokens: s.minTokens, excludeKinds: s.includeCode ? ['query'] : ['code', 'query'] };
}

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

/** Random pairs drawn for the centiles (enough for 0.5-point precision). */
const CENTILE_PAIRS = 4000;

const SEP = '\u0000';

export class SemanticIndex {
	private readonly notes: VectorIndex;
	private readonly passages: VectorIndex;
	private readonly words = new TextIndex();
	private readonly chunks = new Map<string, ChunkRecord[]>();
	private readonly hashes = new Map<string, string>();
	/** Sorted similarities of random pairs, and the index size they were drawn for. */
	private baseline: { sims: Float64Array; size: number } | null = null;

	private constructor(
		private readonly embedder: Embedder,
		private readonly store: IndexStore,
		private readonly spec: ModelSpec,
		private readonly settingsKey: string,
	) {
		this.notes = new VectorIndex(spec.dims);
		this.passages = new VectorIndex(spec.dims);
	}

	/** Opens the index of a store: its vectors are read back, or it is emptied if built otherwise. */
	static async open(options: { embedder: Embedder; store: IndexStore; spec: ModelSpec; settings?: Partial<SemanticIndexSettings> }): Promise<SemanticIndex> {
		const s = { ...DEFAULT_SEMANTIC_SETTINGS, ...options.settings };
		const key = JSON.stringify([options.spec.assets.weights.sha256, s.titleWeight, s.maxChunkTokens, s.overlapTokens, s.minTokens, s.includeCode]);
		const index = new SemanticIndex(options.embedder, options.store, options.spec, key);
		const meta = await options.store.meta();
		if (!meta || meta.formatVersion !== INDEX_FORMAT_VERSION || meta.modelId !== options.spec.id || meta.settingsHash !== key) {
			await options.store.clear();
			await options.store.setMeta({ formatVersion: INDEX_FORMAT_VERSION, modelId: options.spec.id, modelSha256: options.spec.assets.weights.sha256, settingsHash: key });
		}
		for (const r of await options.store.allNotes()) index.remember(r, null);
		return index;
	}

	get size(): number {
		return this.notes.size;
	}

	has(id: string): boolean {
		return this.notes.has(id);
	}

	private remember(r: NoteRecord, text: string | null): void {
		this.forget(r.id);
		this.notes.set(r.id, r.vector);
		r.chunks.forEach((c, i) => {
			this.passages.set(`${r.id}${SEP}${i}`, c.vector);
		});
		this.chunks.set(r.id, r.chunks);
		this.hashes.set(r.id, r.hash);
		if (text !== null) this.words.set(r.id, r.title, cleanMarkdown(text));
	}

	private forget(id: string): void {
		this.notes.delete(id);
		for (let i = 0; i < (this.chunks.get(id)?.length ?? 0); i++) this.passages.delete(`${id}${SEP}${i}`);
		this.chunks.delete(id);
		this.hashes.delete(id);
		this.words.delete(id);
	}

	private hash(note: NoteInput): Promise<string> {
		return sha256Hex(new TextEncoder().encode(`${this.settingsKey}${SEP}${note.id}${SEP}${note.title}${SEP}${note.text}`));
	}

	/**
	 * Embeds the notes whose content changed since they were indexed (or that are new), in
	 * batches; the words of every given note are indexed too. Notes not given are kept: remove
	 * them with `remove`.
	 */
	async update(notes: readonly NoteInput[], options: { batch?: number; onProgress?: (done: number, total: number) => void; signal?: AbortSignal } = {}): Promise<{ embedded: number; unchanged: number }> {
		const changed: NoteInput[] = [];
		const hashes = new Map<string, string>();
		for (const n of notes) {
			const h = await this.hash(n);
			hashes.set(n.id, h);
			if (this.hashes.get(n.id) === h) this.words.set(n.id, n.title, cleanMarkdown(n.text));
			else changed.push(n);
		}
		const batch = Math.max(1, options.batch ?? 4);
		let done = 0;
		for (let i = 0; i < changed.length; i += batch) {
			if (options.signal?.aborted) throw new Error('Indexing cancelled');
			const part = changed.slice(i, i + batch);
			const texts = new Map(part.map((n) => [n.id, n]));
			const records: NoteRecord[] = [];
			await this.embedder.embedNotes(part, (e) => {
				const n = texts.get(e.id);
				if (n) records.push({ id: e.id, hash: hashes.get(e.id)!, title: n.title, vector: e.vector, chunks: e.chunks });
			});
			await this.store.putNotes(records);
			for (const r of records) this.remember(r, texts.get(r.id)!.text);
			done += part.length;
			options.onProgress?.(done, changed.length);
		}
		return { embedded: changed.length, unchanged: notes.length - changed.length };
	}

	async remove(ids: readonly string[]): Promise<void> {
		await this.store.deleteNotes(ids);
		for (const id of ids) this.forget(id);
	}

	private bestPassage(id: string, query: Float32Array): Passage | null {
		let best: ChunkRecord | null = null;
		let bestScore = -Infinity;
		for (const c of this.chunks.get(id) ?? []) {
			let s = 0;
			for (let i = 0; i < query.length; i++) s += query[i]! * c.vector[i]!;
			if (s > bestScore) {
				bestScore = s;
				best = c;
			}
		}
		return best ? { start: best.start, end: best.end, headings: best.headings } : null;
	}

	/** Similarities of random pairs of notes, sorted; drawn again when the index grew or shrank by 10 %. */
	private randomPairs(): Float64Array {
		const n = this.notes.size;
		if (this.baseline && Math.abs(this.baseline.size - n) <= 0.1 * this.baseline.size) return this.baseline.sims;
		const { ids, vectors, dims } = this.noteVectors();
		const count = ids.length < 2 ? 0 : Math.min(CENTILE_PAIRS, (ids.length * (ids.length - 1)) / 2);
		const sims = new Float64Array(count);
		// Deterministic draw (xorshift), so that the centiles do not change from one call to the next.
		let s = 0x9e3779b9;
		const next = (m: number): number => {
			s ^= s << 13;
			s ^= s >>> 17;
			s ^= s << 5;
			return (s >>> 0) % m;
		};
		for (let p = 0; p < count; p++) {
			const a = next(ids.length);
			let b = next(ids.length - 1);
			if (b >= a) b++;
			let dot = 0;
			for (let d = 0; d < dims; d++) dot += vectors[a * dims + d]! * vectors[b * dims + d]!;
			sims[p] = dot;
		}
		sims.sort();
		this.baseline = { sims, size: n };
		return sims;
	}

	/** Centile (0 to 100) of a similarity among random pairs of notes of this index. */
	centileOf(similarity: number): number {
		const sims = this.randomPairs();
		if (sims.length === 0) return Number.NaN;
		let lo = 0;
		let hi = sims.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (sims[mid]! < similarity) lo = mid + 1;
			else hi = mid;
		}
		return (100 * lo) / sims.length;
	}

	/**
	 * Notes closest in meaning to `id`, with the passage that makes them close and their centile
	 * among random pairs; `minCentile` leaves out the pairs below it (e.g. 90).
	 */
	related(id: string, k: number, options: { minCentile?: number } = {}): IndexHit[] {
		const v = this.notes.get(id);
		if (!v) return [];
		const min = options.minCentile ?? 0;
		return this.notes
			.search(v, k, (other) => other !== id)
			.map((h) => ({ id: h.id, score: h.score, passage: this.bestPassage(h.id, v), centile: this.centileOf(h.score) }))
			.filter((h) => !(h.centile < min));
	}

	/** Hybrid search: passages and notes by meaning, words by BM25, merged by rank. */
	async search(query: string, k: number): Promise<IndexHit[]> {
		if (!query.trim()) return [];
		const q = await this.embedder.embedQuery(query);
		const byNote = new Map<string, number>();
		for (const h of this.passages.search(q, 200)) {
			const id = h.id.split(SEP)[0]!;
			if (!byNote.has(id)) byNote.set(id, h.score);
		}
		for (const h of this.notes.search(q, 50)) if (!byNote.has(h.id)) byNote.set(h.id, h.score);
		const semantic = [...byNote.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id).slice(0, 50);
		const words = this.words.search(query, 50).map((h) => h.id).filter((id) => this.notes.has(id));
		return reciprocalRankFusion([semantic, words])
			.slice(0, k)
			.map((h) => ({ id: h.id, score: h.score, passage: this.bestPassage(h.id, q) }));
	}

	/** Vector of a free text (an interest axis). */
	embedText(text: string): Promise<Float32Array> {
		return this.embedder.embedQuery(text);
	}

	/** Ids (sorted) and vectors of the indexed notes, for the analysis. */
	noteVectors(): { ids: string[]; vectors: Float32Array; dims: number } {
		const ids = [...this.chunks.keys()].filter((id) => this.notes.has(id)).sort();
		const dims = this.spec.dims;
		const vectors = new Float32Array(ids.length * dims);
		ids.forEach((id, i) => {
			const v = this.notes.get(id);
			if (v) vectors.set(v, i * dims);
		});
		return { ids, vectors, dims };
	}

	close(): void {
		this.store.close();
	}
}
