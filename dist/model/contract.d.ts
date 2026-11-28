/**
 * Neutral input contract between an application adapter and the core.
 *
 * The adapter reads the notes with its own tools (its link parser, its metadata
 * cache, its storage) and hands the core plain data. Resolution of link targets
 * (aliases, ambiguous names, nearest folder) is the adapter's job: the core only
 * receives resolved edges, plus the targets it could not resolve.
 */
export type SectionKind = 'heading' | 'paragraph' | 'code' | 'query' | 'callout' | 'list' | 'table' | 'math' | 'block' | 'other';
export interface SectionInput {
    kind: SectionKind;
    /** Character offsets in `NoteInput.text`, end exclusive. */
    start: number;
    end: number;
    heading?: string;
    level?: number;
    /** Block identifier (`^id`), for `kind: 'block'`. */
    id?: string;
}
export interface LinkSpanInput {
    start: number;
    end: number;
    /** Text shown instead of the link syntax when the text is encoded. */
    display: string;
}
export type DateSource = 'property' | 'filename' | 'filesystem';
export interface NoteDates {
    created?: number;
    modified?: number;
    property?: number;
}
export interface NoteInput {
    /** Normalised path, stable across sessions. */
    id: string;
    title: string;
    aliases: string[];
    folder: string;
    /** Tags without '#', hierarchy kept as 'a/b'. */
    tags: string[];
    /** Milliseconds since the epoch. A missing date is absent, never 0. */
    dates: NoteDates;
    dateSources?: {
        [K in keyof NoteDates]?: DateSource;
    };
    frontmatterId?: string;
    properties: Record<string, unknown>;
    /** Raw content without front matter. */
    text: string;
    sections: SectionInput[];
    linkSpans: LinkSpanInput[];
}
export type EdgeKind = 'link' | 'embed' | 'property' | 'unresolved';
export type TargetKind = 'note' | 'image' | 'pdf' | 'canvas' | 'base' | 'other';
export interface EdgeInput {
    from: string;
    /** Resolved note id, or the raw target when it could not be resolved. */
    to: string;
    kind: EdgeKind;
    /** Wiki link `[[x]]` or Markdown link `[x](a/b.md)`. */
    syntax?: 'wiki' | 'markdown';
    target?: TargetKind;
    anchor?: {
        kind: 'heading' | 'block';
        value: string;
    };
    /** Number of occurrences, at least 1. */
    count: number;
    /** Words around each occurrence (backlinks, explanations of suggestions). */
    contexts?: string[];
}
//# sourceMappingURL=contract.d.ts.map