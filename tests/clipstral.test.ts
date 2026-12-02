import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { ClipstralEmbedder, clipstralTokenizer, type ClipstralTransport } from '../src/embed/clipstral';
import { CLIPSTRAL_MODEL } from '../src/models/download';
import type { NoteInput } from '../src/model/contract';
import { SemanticIndex } from '../src/semantic/index';
import { openIndexStore } from '../src/store/idb';

const note = (id: string, title: string, text: string): NoteInput => ({
	id, title, aliases: [], folder: '', tags: [], dates: {}, properties: {}, text,
	sections: [{ kind: 'paragraph', start: 0, end: text.length }], linkSpans: [],
});

function fakeTransport(): ClipstralTransport & { calls: { text: string; maxTokens: number }[] } {
	const calls: { text: string; maxTokens: number }[] = [];
	const vector = (text: string): Float32Array => {
		const v = new Float32Array(1024);
		v[text.toLowerCase().includes('jazz') ? 0 : 1] = 2;
		return v;
	};
	return {
		calls,
		async embedText(text, maxTokens) {
			calls.push({ text, maxTokens });
			return vector(text);
		},
		async embedImage() {
			return vector('jazz');
		},
	};
}

function setup(transport = fakeTransport()): ClipstralEmbedder {
	return new ClipstralEmbedder({
		transport,
		countTokens: (text) => text.split(/\s+/).length + 2,
		chunk: { maxTokens: 8, overlapTokens: 0, minTokens: 1 },
		titleWeight: 0.2,
	});
}

describe('Clipstral adapter', () => {
	it('indexes chunks and queries through the shared SemanticIndex and reuses stored vectors', async () => {
		const transport = fakeTransport();
		const embedder = setup(transport);
		const store = await openIndexStore('clipstral', new IDBFactory());
		const index = await SemanticIndex.open({
			embedder, store, spec: CLIPSTRAL_MODEL, centring: 'none',
			settings: { titleWeight: 0.2, maxChunkTokens: 8, overlapTokens: 0, minTokens: 1 },
		});
		const notes = [note('jazz.md', 'Jazz', 'Jazz music plays.'), note('bread.md', 'Bread', 'Bread baking.')];
		expect(await index.update(notes)).toEqual({ embedded: 2, unchanged: 0 });
		expect(index.related('jazz.md', 1)[0]?.id).toBe('bread.md');
		expect((await index.search('jazz', 2))[0]?.id).toBe('jazz.md');
		const calls = transport.calls.length;
		expect(await index.update(notes)).toEqual({ embedded: 0, unchanged: 2 });
		expect(transport.calls.length).toBe(calls);
		expect(transport.calls.every((call) => call.maxTokens === 8)).toBe(true);
		expect((await embedder.embedImage(new Uint8Array([1])))[0]).toBe(1);
		index.close();
	});

	it('reports overlong single-word chunks and preserves their ranges', async () => {
		const transport = fakeTransport();
		const embedder = new ClipstralEmbedder({
			transport,
			countTokens: (text) => text.length + 2,
			chunk: { maxTokens: 5, overlapTokens: 0, minTokens: 1 },
			titleWeight: 0.2,
		});
		const found: { truncated: number; tokens: number; start: number; end: number }[] = [];
		await embedder.embedNotes([note('a', 'Jazz', 'toolong')], (result) => {
			const chunk = result.chunks[0]!;
			found.push({ truncated: result.truncatedChunks, tokens: chunk.tokens, start: chunk.start, end: chunk.end });
		});
		expect(found).toEqual([{ truncated: 1, tokens: 5, start: 0, end: 7 }]);
	});

	it('rejects invalid vectors, tokenizer files and failures rather than indexing them', async () => {
		const transport = fakeTransport();
		transport.embedText = async () => new Float32Array(1024);
		await expect(setup(transport).embedQuery('jazz')).rejects.toThrow('Invalid Clipstral vector');
		transport.embedText = async () => [1, 2];
		await expect(setup(transport).embedQuery('jazz')).rejects.toThrow('1024 dimensions');
		await expect(clipstralTokenizer(new TextEncoder().encode('{}'))).rejects.toThrow('SHA-256 mismatch');
		await expect(setup().embedImage(new Uint8Array())).rejects.toThrow('Image is empty');
		const errors: string[] = [];
		await setup(transport).embedNotes([note('a', 'Jazz', 'jazz')], () => { throw new Error('unexpected'); }, (id) => errors.push(id));
		expect(errors).toEqual(['a']);
		await expect(setup(transport).embedNotes([note('a', 'Jazz', 'jazz')], () => {})).rejects.toThrow('1024 dimensions');
	});
});
