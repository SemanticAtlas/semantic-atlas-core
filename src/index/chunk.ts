/**
 * Text preparation for embeddings: Markdown cleaning and chunking of a note into passages that
 * fit the model's token budget.
 *
 * The note structure comes from the adapter (`NoteInput.sections`, `linkSpans`): no Markdown
 * parser here, only the removal of inline syntax. A chunk never crosses a heading, carries its
 * heading path as context, and overlaps the previous chunk of the same section.
 */
import type { NoteInput, SectionKind } from '../model/contract.js';

export interface ChunkOptions {
	/** Number of tokens of a text, with the model's tokenizer (or an approximation). */
	countTokens: (text: string) => number;
	/** Largest chunk, context line included. */
	maxTokens: number;
	/** Tokens of the end of a chunk repeated at the start of the next one in the same section. */
	overlapTokens: number;
	/** Notes with fewer tokens than this (after cleaning) get no chunk. */
	minTokens: number;
	/** Section kinds left out; code blocks and embedded queries by default. */
	excludeKinds?: readonly SectionKind[];
}

export interface Chunk {
	/** Text to embed: the heading path, a newline, then the passage. */
	text: string;
	/** Heading path, outermost first. */
	headings: string[];
	/** Character range in `NoteInput.text` covered by the section the chunk comes from. */
	start: number;
	end: number;
}

export const DEFAULT_EXCLUDED_KINDS: readonly SectionKind[] = ['code', 'query'];

/** Removes Markdown inline syntax, keeping the words a reader sees. */
export function cleanMarkdown(markdown: string): string {
	let t = markdown;
	t = t.replace(/<!--[\s\S]*?-->/g, ' ');
	t = t.replace(/%%[\s\S]*?%%/g, ' ');
	t = t.replace(/!\[\[[^\]]*\]\]/g, ' ');
	t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
	t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
	t = t.replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2');
	t = t.replace(/\[\[([^\]]*)\]\]/g, '$1');
	t = t.replace(/<\/?[a-zA-Z][^>]*>/g, ' ');
	t = t.replace(/\[\^[^\]]*\]/g, '');
	t = t.replace(/[ \t]+\^[A-Za-z0-9-]+[ \t]*$/gm, '');
	const lines = t.split('\n').map((line) => {
		let l = line;
		l = l.replace(/^\s*(?:>\s*)+/, '');
		l = l.replace(/^\[![^\]]*\][+-]?\s*/, '');
		l = l.replace(/^#{1,6}\s+/, '');
		l = l.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '');
		l = l.replace(/\*\*|__|~~|==|`/g, '');
		// Single * or _ around words (not inside snake_case words).
		l = l.replace(/(^|[^\w*])[*_](\S(?:[^*_]*\S)?)[*_](?=[^\w*]|$)/g, '$1$2');
		return l.replace(/\s+/g, ' ').trim();
	});
	return lines
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

interface Block {
	headings: string[];
	parts: string[];
	start: number;
	end: number;
}

/** Replaces the link spans of `[start, end)` by their displayed text, then cleans the Markdown. */
function sectionText(note: NoteInput, start: number, end: number): string {
	const spans = note.linkSpans.filter((s) => s.start >= start && s.end <= end).sort((a, b) => a.start - b.start);
	let out = '';
	let at = start;
	for (const s of spans) {
		if (s.start < at) continue;
		out += note.text.slice(at, s.start) + s.display;
		at = s.end;
	}
	out += note.text.slice(at, end);
	return cleanMarkdown(out);
}

function blocks(note: NoteInput, exclude: ReadonlySet<SectionKind>): Block[] {
	const sections = note.sections.length > 0 ? [...note.sections].sort((a, b) => a.start - b.start) : [{ kind: 'paragraph' as const, start: 0, end: note.text.length }];
	const stack: { level: number; text: string }[] = [];
	const out: Block[] = [];
	let current: Block | null = null;
	for (const s of sections) {
		if (s.kind === 'heading') {
			const level = s.level ?? 1;
			while (stack.length > 0 && stack[stack.length - 1]!.level >= level) stack.pop();
			stack.push({ level, text: cleanMarkdown(s.heading ?? note.text.slice(s.start, s.end)) });
			current = null;
			continue;
		}
		if (exclude.has(s.kind)) continue;
		const text = sectionText(note, s.start, s.end);
		if (!text) continue;
		if (!current) {
			current = { headings: stack.map((h) => h.text), parts: [], start: s.start, end: s.end };
			out.push(current);
		}
		current.parts.push(text);
		current.start = Math.min(current.start, s.start);
		current.end = Math.max(current.end, s.end);
	}
	return out;
}

/** Sentences of a text (ending with . ! ? or the end of a paragraph). */
function sentences(text: string): string[] {
	const out: string[] = [];
	for (const paragraph of text.split(/\n+/)) {
		const found = paragraph.match(/[^.!?]+[.!?]+["')\]»]*|[^.!?]+$/g) ?? [];
		for (const s of found) {
			const t = s.trim();
			if (t) out.push(t);
		}
	}
	return out;
}

export function chunkNote(note: NoteInput, options: ChunkOptions): Chunk[] {
	const { countTokens, maxTokens, overlapTokens, minTokens } = options;
	const exclude = new Set(options.excludeKinds ?? DEFAULT_EXCLUDED_KINDS);
	const all = blocks(note, exclude);
	const total = all.reduce((n, b) => n + countTokens(b.parts.join('\n')), 0);
	if (total < minTokens) return [];

	const chunks: Chunk[] = [];
	for (const block of all) {
		const context = block.headings.join(' > ');
		const withContext = (body: string): string => (context ? `${context}\n${body}` : body);
		const fits = (body: string): boolean => countTokens(withContext(body)) <= maxTokens;
		const emit = (body: string): void => {
			chunks.push({ text: withContext(body), headings: block.headings, start: block.start, end: block.end });
		};
		const tail = (body: string): string => {
			if (overlapTokens <= 0) return '';
			const ws = body.split(' ');
			let k = ws.length;
			while (k > 0 && countTokens(ws.slice(k - 1).join(' ')) <= overlapTokens) k--;
			return ws.slice(k).join(' ');
		};

		let body = '';
		let fresh = true; // true while `body` holds only the overlap carried from the previous chunk
		const flush = (): void => {
			if (body && !fresh) {
				emit(body);
				body = tail(body);
				fresh = true;
			}
		};
		for (const sentence of sentences(block.parts.join('\n'))) {
			const candidate = body ? `${body} ${sentence}` : sentence;
			if (fits(candidate)) {
				body = candidate;
				fresh = false;
				continue;
			}
			flush();
			const afterOverlap = body ? `${body} ${sentence}` : sentence;
			if (fits(afterOverlap)) {
				body = afterOverlap;
				fresh = false;
				continue;
			}
			// The sentence does not fit even after the overlap: cut it word by word.
			body = '';
			for (const word of sentence.split(' ')) {
				const next = body ? `${body} ${word}` : word;
				if (fits(next)) {
					body = next;
					fresh = false;
				} else {
					flush();
					body = body ? `${body} ${word}` : word;
					if (!fits(body)) body = word;
					fresh = false;
				}
			}
		}
		if (body && !fresh) emit(body);
	}
	return chunks;
}
