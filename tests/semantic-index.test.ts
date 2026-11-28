import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { SemanticIndex, type Embedder } from '../src/semantic/index';
import { openIndexStore } from '../src/store/idb';
import { MODELS } from '../src/models/download';
import type { NoteInput } from '../src/model/contract';

const spec = { ...MODELS['granite-r2-q8_0'], dims: 4 };

/** Deterministic fake: vector from the letters of the text; counts the notes embedded. */
function fakeEmbedder(): Embedder & { embedded: string[] } {
	const vec = (text: string): Float32Array => {
		const v = new Float32Array(4);
		for (const ch of text.toLowerCase()) v[ch.charCodeAt(0) % 4]! += 1;
		const n = Math.hypot(...v) || 1;
		return v.map((x) => x / n);
	};
	const embedded: string[] = [];
	return {
		embedded,
		async embedNotes(notes, onNote) {
			for (const n of notes) {
				embedded.push(n.id);
				onNote({ id: n.id, vector: vec(`${n.title} ${n.text}`), chunks: [{ start: 0, end: n.text.length, headings: [], tokens: 3, vector: vec(n.text) }], truncatedChunks: 0 });
			}
		},
		async embedQuery(text) {
			return vec(text);
		},
	};
}

const note = (id: string, title: string, text: string): NoteInput => ({
	id,
	title,
	aliases: [],
	folder: '',
	tags: [],
	dates: {},
	properties: {},
	text,
	sections: [{ kind: 'paragraph', start: 0, end: text.length }],
	linkSpans: [],
});

const notes = [note('a.md', 'Jazz', 'bebop swing saxophone'), note('b.md', 'Bebop', 'jazz bebop saxophone'), note('c.md', 'Bread', 'flour oven bread')];

describe('SemanticIndex', () => {
	it('embeds the notes once, then only the changed ones', async () => {
		const factory = new IDBFactory();
		const embedder = fakeEmbedder();
		const index = await SemanticIndex.open({ embedder, store: await openIndexStore('t1', factory), spec });
		expect(await index.update(notes)).toEqual({ embedded: 3, unchanged: 0 });
		expect(index.size).toBe(3);
		expect(await index.update([notes[0]!, note('b.md', 'Bebop', 'changed text'), notes[2]!])).toEqual({ embedded: 1, unchanged: 2 });
		expect(embedder.embedded).toEqual(['a.md', 'b.md', 'c.md', 'b.md']);
		index.close();
		// Reopened: the vectors are read back, nothing is embedded again.
		const again = await SemanticIndex.open({ embedder, store: await openIndexStore('t1', factory), spec });
		expect(again.size).toBe(3);
		expect(await again.update([notes[0]!, note('b.md', 'Bebop', 'changed text'), notes[2]!])).toEqual({ embedded: 0, unchanged: 3 });
		again.close();
	});

	it('rebuilds when the model or the passage settings change', async () => {
		const factory = new IDBFactory();
		const embedder = fakeEmbedder();
		const first = await SemanticIndex.open({ embedder, store: await openIndexStore('t2', factory), spec });
		await first.update(notes);
		first.close();
		const other = await SemanticIndex.open({ embedder, store: await openIndexStore('t2', factory), spec, settings: { maxChunkTokens: 128 } });
		expect(other.size).toBe(0);
		other.close();
	});

	it('finds related notes and searches by meaning and words', async () => {
		const index = await SemanticIndex.open({ embedder: fakeEmbedder(), store: await openIndexStore('t3', new IDBFactory()), spec });
		await index.update(notes);
		const related = index.related('a.md', 2).map((h) => h.id);
		expect(related[0]).toBe('b.md');
		expect(related).not.toContain('a.md');
		const hits = await index.search('bread oven', 3);
		expect(hits[0]!.id).toBe('c.md');
		expect(hits[0]!.passage).not.toBeNull();
		// Each hit says how it compares with random pairs of the same notes.
		for (const h of index.related('a.md', 2)) expect(h.centile).toBeGreaterThanOrEqual(0);
		expect(index.related('a.md', 2)[0]!.centile).toBeGreaterThan(index.related('a.md', 2)[1]!.centile!);
		expect(index.related('a.md', 2, { minCentile: 101 })).toEqual([]);
		await index.remove(['c.md']);
		expect(index.has('c.md')).toBe(false);
		expect((await index.search('bread oven', 3)).map((h) => h.id)).not.toContain('c.md');
		const v = index.noteVectors();
		expect(v.ids).toEqual(['a.md', 'b.md']);
		expect(v.vectors.length).toBe(8);
		index.close();
	});
});
