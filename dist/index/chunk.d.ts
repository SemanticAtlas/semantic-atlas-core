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
    /**
     * Where a chunk may not go across: 'heading' (default: the sections under one heading are
     * chunked together) or 'section' (every section, e.g. each paragraph, is chunked on its own).
     */
    boundary?: 'heading' | 'section';
}
export interface Chunk {
    /** Text to embed: the heading path, a newline, then the passage. */
    text: string;
    /** Heading path, outermost first. */
    headings: string[];
    /**
     * Character range in `NoteInput.text` of the sections the chunk's text comes from (the
     * overlap repeated from the previous chunk included).
     */
    start: number;
    end: number;
}
export declare const DEFAULT_EXCLUDED_KINDS: readonly SectionKind[];
/** Removes Markdown inline syntax, keeping the words a reader sees. */
export declare function cleanMarkdown(markdown: string): string;
export declare function chunkNote(note: NoteInput, options: ChunkOptions): Chunk[];
//# sourceMappingURL=chunk.d.ts.map