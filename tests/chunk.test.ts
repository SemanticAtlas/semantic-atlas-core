import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { cleanMarkdown, chunkNote, type ChunkOptions } from '../src/index/chunk';
import type { NoteInput } from '../src/model/contract';

// Words as tokens: enough to test the budget logic without a real tokenizer.
const words = (t: string): number => t.split(/\s+/).filter(Boolean).length;
const options = (o: Partial<ChunkOptions> = {}): ChunkOptions => ({ countTokens: words, maxTokens: 20, overlapTokens: 4, minTokens: 3, ...o });

const note = (text: string, sections: NoteInput['sections'], extra: Partial<NoteInput> = {}): NoteInput => ({
	id: 'n.md',
	title: 'Note',
	aliases: [],
	folder: '',
	tags: [],
	dates: {},
	properties: {},
	text,
	sections,
	linkSpans: [],
	...extra,
});

describe('cleanMarkdown', () => {
	it('keeps the words and drops the Markdown syntax', () => {
		expect(cleanMarkdown('## Title\n\n- **bold** and _it_ ~~gone~~ `code`\n> [!note] Callout\n> quoted')).toBe(
			'Title\n\nbold and it gone code\nCallout\nquoted',
		);
	});

	it('keeps the text of Markdown links and drops images, HTML tags and comments', () => {
		expect(cleanMarkdown('See [the docs](https://x.y) ![alt](a.png) <span>tag</span> %% hidden %% <!-- c -->end')).toBe('See the docs tag end');
	});

	it('removes block ids and footnote markers', () => {
		expect(cleanMarkdown('A sentence. ^block-1\nText[^1] here.')).toBe('A sentence.\nText here.');
	});
});

describe('chunkNote', () => {
	const text = '# Intro\nFirst paragraph about stars.\n\n```js\nconst x = 1;\n```\n\n## Details\nSee [[Other note|the other]] for more.';
	const sections: NoteInput['sections'] = [
		{ kind: 'heading', start: 0, end: 7, heading: 'Intro', level: 1 },
		{ kind: 'paragraph', start: 8, end: 36 },
		{ kind: 'code', start: 38, end: 58 },
		{ kind: 'heading', start: 60, end: 70, heading: 'Details', level: 2 },
		{ kind: 'paragraph', start: 71, end: text.length },
	];
	const n = note(text, sections, { linkSpans: [{ start: text.indexOf('[['), end: text.indexOf(']]') + 2, display: 'the other' }] });

	it('excludes code blocks by default and replaces links by their displayed text', () => {
		const chunks = chunkNote(n, options({ maxTokens: 100 }));
		const all = chunks.map((c) => c.text).join('\n');
		expect(all).not.toContain('const x');
		expect(all).toContain('See the other for more.');
		expect(all).not.toContain('[[');
	});

	it('can keep code blocks when asked', () => {
		const all = chunkNote(n, options({ maxTokens: 100, excludeKinds: [] })).map((c) => c.text).join('\n');
		expect(all).toContain('const x = 1;');
	});

	it('starts a chunk at each heading and gives it its heading path as context', () => {
		const chunks = chunkNote(n, options({ maxTokens: 100 }));
		expect(chunks.map((c) => c.headings)).toEqual([['Intro'], ['Intro', 'Details']]);
		expect(chunks[1]!.text.startsWith('Intro > Details\n')).toBe(true);
	});

	it('keeps character offsets into the original text, to show and link passages', () => {
		const chunks = chunkNote(n, options({ maxTokens: 100 }));
		expect(text.slice(chunks[1]!.start, chunks[1]!.end)).toContain('See [[Other note|the other]]');
	});

	it('gives no chunk for a note that is too short', () => {
		expect(chunkNote(note('Hi there.', [{ kind: 'paragraph', start: 0, end: 9 }]), options({ minTokens: 5 }))).toEqual([]);
	});

	it('never exceeds the token budget and overlaps consecutive chunks of a long section', () => {
		const long = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
		const chunks = chunkNote(note(long, [{ kind: 'paragraph', start: 0, end: long.length }]), options());
		expect(chunks.length).toBeGreaterThan(5);
		for (const c of chunks) expect(words(c.text)).toBeLessThanOrEqual(20);
		const firstWords = chunks[1]!.text.split(' ').slice(0, 3).join(' ');
		expect(chunks[0]!.text).toContain(firstWords);
	});

	it('cuts inside a sentence longer than the budget, word by word', () => {
		const huge = Array.from({ length: 50 }, (_, i) => `w${i}`).join(' ');
		const chunks = chunkNote(note(huge, [{ kind: 'paragraph', start: 0, end: huge.length }]), options());
		for (const c of chunks) expect(words(c.text)).toBeLessThanOrEqual(20);
		expect(chunks.map((c) => c.text).join(' ')).toContain('w49');
	});

	it('respects the budget for any text', () => {
		fc.assert(
			fc.property(fc.array(fc.stringMatching(/^[a-z]{1,8}[.!?]?$/), { minLength: 1, maxLength: 200 }), (ws) => {
				const t = ws.join(' ');
				const chunks = chunkNote(note(t, [{ kind: 'paragraph', start: 0, end: t.length }]), options({ minTokens: 1 }));
				for (const c of chunks) expect(words(c.text)).toBeLessThanOrEqual(20);
				if (ws.length > 0) expect(chunks.length).toBeGreaterThan(0);
			}),
		);
	});
});
