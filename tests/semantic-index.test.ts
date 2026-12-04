import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { SemanticIndex, passageNote, type Embedder } from '../src/semantic/index';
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

	it('centres the vectors by language, so that a translation comes before another topic of the same language', async () => {
		// Topic on axes 0 and 1, language offset on axis 2 (fr +, en −), as multilingual models do.
		const unit = (...x: number[]): Float32Array => Float32Array.from(x, (v) => v / Math.hypot(...x));
		const vectors: Record<string, Float32Array> = {
			'jazz-fr.md': unit(1, 0, 1.5, 0),
			'pain-fr.md': unit(0, 1, 1.5, 0),
			'jazz-en.md': unit(1, 0, -1.5, 0),
			'bread-en.md': unit(0, 1, -1.5, 0),
		};
		const embedder: Embedder = {
			async embedNotes(ns, onNote) {
				for (const n of ns) onNote({ id: n.id, vector: vectors[n.id]!, chunks: [{ start: 0, end: 1, headings: [], tokens: 1, vector: vectors[n.id]! }], truncatedChunks: 0 });
			},
			async embedQuery() {
				return unit(1, 0, 0, 0);
			},
		};
		const texts = [
			note('jazz-fr.md', 'Le jazz', 'Le jazz est une musique qui est née dans le sud des États-Unis.'),
			note('pain-fr.md', 'Le pain', 'Le pain est un aliment qui est fait avec de la farine et de l’eau.'),
			note('jazz-en.md', 'Jazz', 'Jazz is a music that was born in the south of the United States.'),
			note('bread-en.md', 'Bread', 'Bread is a food that is made of flour and water.'),
		];
		const raw = await SemanticIndex.open({ embedder, store: await openIndexStore('t4', new IDBFactory()), spec, centring: 'none' });
		await raw.update(texts);
		expect(raw.related('jazz-fr.md', 1)[0]!.id).toBe('pain-fr.md');
		raw.close();
		const centred = await SemanticIndex.open({ embedder, store: await openIndexStore('t5', new IDBFactory()), spec });
		await centred.update(texts);
		expect(centred.related('jazz-fr.md', 1)[0]!.id).toBe('jazz-en.md');
		centred.close();
	});
});

describe('SemanticIndex axes', () => {
	const open = async (key: string) => {
		const index = await SemanticIndex.open({ embedder: fakeEmbedder(), store: await openIndexStore(key, new IDBFactory()), spec });
		await index.update(notes);
		return index;
	};

	it('scores every note against axes from a text, example notes or both, the nearest axis included', async () => {
		const index = await open('ax1');
		const r = await index.scoreAxes([
			{ id: 'music', text: 'bebop saxophone' },
			{ id: 'food', examples: ['c.md', 'gone.md'] },
			{ id: 'both', text: 'jazz', examples: ['a.md'] },
		]);
		expect([...r.notes.keys()].sort()).toEqual(['a.md', 'b.md', 'c.md']);
		expect(r.notes.get('c.md')!.nearest).toBe('food');
		expect(r.notes.get('a.md')!.scores).toHaveLength(3);
		expect(r.axes).toEqual([
			{ id: 'music', missingExamples: [] },
			{ id: 'food', missingExamples: ['gone.md'] },
			{ id: 'both', missingExamples: [] },
		]);
		expect([...r.countByAxis.values()].reduce((a, b) => a + b, 0)).toBe(3);
		expect(r.missing).toEqual([]);
		index.close();
	});

	it('keeps the centiles of the whole index when only some notes are asked, and lists the missing ones', async () => {
		const index = await open('ax2');
		const axes = [{ id: 'music', text: 'bebop saxophone' }, { id: 'food', text: 'flour oven' }];
		const all = await index.scoreAxes(axes);
		const some = await index.scoreAxes(axes, { ids: ['c.md', 'nowhere.md'] });
		expect([...some.notes.keys()]).toEqual(['c.md']);
		expect(some.notes.get('c.md')).toEqual(all.notes.get('c.md'));
		expect(some.missing).toEqual(['nowhere.md']);
		expect([...some.countByAxis.values()].reduce((a, b) => a + b, 0)).toBe(1);
		index.close();
	});

	it('names the axis that has no vector, and refuses two axes with the same id', async () => {
		const index = await open('ax3');
		await expect(index.scoreAxes([{ id: 'empty', examples: ['gone.md'] }])).rejects.toMatchObject({ name: 'AxisError', axis: 'empty' });
		await expect(index.scoreAxes([{ id: 'x', text: 'a' }, { id: 'x', text: 'b' }])).rejects.toMatchObject({ name: 'AxisError', axis: 'x' });
		index.close();
	});

	it('ranks the notes against a free text', async () => {
		const index = await open('ax4');
		const r = await index.scoreText('flour oven bread', { ids: ['a.md', 'c.md', 'nowhere.md'] });
		expect(r.hits.map((h) => h.id)).toEqual(['c.md', 'a.md']);
		expect(r.hits[0]!.score).toBeGreaterThan(r.hits[1]!.score);
		expect(r.hits[0]!.centile).toBeGreaterThanOrEqual(r.hits[1]!.centile);
		expect(r.missing).toEqual(['nowhere.md']);
		index.close();
	});
});

describe('SemanticIndex passages', () => {
	/** One passage per '|'-separated part of the text, headed by the note title. */
	function passageEmbedder(): Embedder {
		const base = fakeEmbedder();
		return {
			async embedNotes(ns, onNote) {
				for (const n of ns) {
					let start = 0;
					const chunks = n.text.split('|').map((part, k) => {
						const c: { start: number; end: number; headings: string[]; tokens: number; vector: Float32Array } = { start, end: start + part.length, headings: [n.title, `part ${k}`], tokens: 3, vector: new Float32Array(4) };
						start += part.length + 1;
						return c;
					});
					for (const c of chunks) c.vector = await base.embedQuery(n.text.slice(c.start, c.end));
					onNote({ id: n.id, vector: await base.embedQuery(n.text), chunks, truncatedChunks: 0 });
				}
			},
			embedQuery: (text) => base.embedQuery(text),
		};
	}

	it('gives every passage with its note, place, headings and centred vector, without embedding again', async () => {
		const embedder = passageEmbedder();
		const index = await SemanticIndex.open({ embedder, store: await openIndexStore('p1', new IDBFactory()), spec });
		await index.update([note('a.md', 'Jazz', 'bebop swing|saxophone solo'), note('b.md', 'Bread', 'flour oven bread')]);
		const p = index.passageVectors();
		expect(p.ids).toEqual(['a.md#0', 'a.md#1', 'b.md#0']);
		expect(p.passages[1]).toEqual({ id: 'a.md#1', note: 'a.md', index: 1, start: 12, end: 26, headings: ['Jazz', 'part 1'] });
		expect(p.dims).toBe(4);
		expect(p.vectors.length).toBe(3 * 4);
		// The vectors are those the search uses (centred like the notes).
		expect(Array.from(p.vectors.subarray(8, 12))).not.toEqual([0, 0, 0, 0]);
		expect(index.passageVectors({ notes: ['b.md', 'gone.md'] }).ids).toEqual(['b.md#0']);
		expect(passageNote('a.md#1')).toBe('a.md');
		expect(passageNote('dir/x#y.md#3')).toBe('dir/x#y.md');
		index.close();
	});
});

describe('SemanticIndex passages and sections: neighbours, text, aggregates', () => {
	/** One passage per '|' part; "Heading: words" puts the part under that heading. */
	function headedEmbedder(): Embedder {
		const base = fakeEmbedder();
		return {
			async embedNotes(ns, onNote) {
				for (const n of ns) {
					let start = 0;
					const chunks = [];
					for (const part of n.text.split('|')) {
						const [h, words] = part.includes(':') ? part.split(':') as [string, string] : ['', part];
						chunks.push({ start, end: start + part.length, headings: h ? [n.title, h] : [n.title], tokens: 3, vector: await base.embedQuery(words) });
						start += part.length + 1;
					}
					onNote({ id: n.id, vector: await base.embedQuery(n.text), chunks, truncatedChunks: 0 });
				}
			},
			embedQuery: (text) => base.embedQuery(text),
		};
	}
	const docs = [
		note('a.md', 'Music', 'Jazz:bebop swing|Jazz:saxophone solo|Bread:flour oven'),
		note('b.md', 'Kitchen', 'Bread:flour oven bread|Jazz:bebop swing'),
	];
	const open = async (key: string) => {
		const index = await SemanticIndex.open({ embedder: headedEmbedder(), store: await openIndexStore(key, new IDBFactory()), spec });
		await index.update(docs);
		return index;
	};

	it('finds the closest passages, optionally only in other notes, with centiles', async () => {
		const index = await open('ps1');
		const near = index.relatedPassages('a.md#0', 4);
		expect(near.map((h) => h.id)).not.toContain('a.md#0');
		expect(near[0]!.id).toBe('b.md#1');
		expect(near[0]!.passage).toMatchObject({ note: 'b.md', index: 1, headings: ['Kitchen', 'Jazz'] });
		expect(near[0]!.centile).toBeGreaterThanOrEqual(0);
		const others = index.relatedPassages('a.md#0', 4, { otherNotes: true });
		expect(others.every((h) => h.passage.note === 'b.md')).toBe(true);
		expect(index.relatedPassages('nowhere.md#0', 3)).toEqual([]);
		index.close();
	});

	it('ranks the passages against a free text', async () => {
		const index = await open('ps2');
		const r = await index.scoreText('flour oven bread', { level: 'passages' });
		expect(r.hits).toHaveLength(5);
		expect(r.hits[0]!.id).toBe('b.md#0');
		const some = await index.scoreText('flour oven bread', { level: 'passages', ids: ['a.md#2', 'gone.md#0'] });
		expect(some.hits.map((h) => h.id)).toEqual(['a.md#2']);
		expect(some.hits[0]!.centile).toBe(r.hits.find((h) => h.id === 'a.md#2')!.centile);
		expect(some.missing).toEqual(['gone.md#0']);
		index.close();
	});

	it('aggregates the passages under one heading path into sections', async () => {
		const index = await open('ps3');
		const s = index.sectionVectors();
		expect(s.ids).toEqual(['a.md#s0', 'a.md#s1', 'b.md#s0', 'b.md#s1']);
		expect(s.sections[0]).toMatchObject({ note: 'a.md', index: 0, headings: ['Music', 'Jazz'], passages: ['a.md#0', 'a.md#1'], start: 0 });
		expect(s.sections[0]!.end).toBe(s.sections[1]!.start - 1);
		const v = s.vectors.subarray(0, 4);
		expect(Math.hypot(...v)).toBeCloseTo(1, 5);
		expect(index.sectionVectors({ notes: ['b.md'] }).ids).toEqual(['b.md#s0', 'b.md#s1']);
		expect(passageNote('a.md#s1')).toBe('a.md');
		index.close();
	});
});
