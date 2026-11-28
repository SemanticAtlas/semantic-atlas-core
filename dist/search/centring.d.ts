/**
 * Per-language centring of note vectors (decision D14, spike S5). Multilingual models put notes
 * of one language closer together whatever their topic; subtracting the mean vector of the
 * notes of each language (the mean of all notes when the language is not known) removes much of
 * that, so that clusters and neighbours follow topics across languages. On the S2 bench it
 * raised the topic purity of granite from 0.686 to 0.705, translation retrieval unchanged.
 * The language is guessed from French and English common words; no label is needed.
 */
export type Lang = 'fr' | 'en';
/** 'fr', 'en', or null when the text has no common word of either or as many of both. */
export declare function detectLanguage(text: string): Lang | null;
/** Running means of note vectors, per language and overall; centres vectors on them. */
export declare class LanguageCentring {
    readonly dims: number;
    private readonly sums;
    private readonly counts;
    private readonly members;
    /** Increases whenever the means change: centred vectors computed before are stale. */
    version: number;
    constructor(dims: number);
    get size(): number;
    private bump;
    /** Adds (or replaces) the raw vector of a note and its language. */
    add(id: string, vector: Float32Array, lang: Lang | null): void;
    remove(id: string): void;
    /** Language recorded for a note. */
    langOf(id: string): Lang | null;
    /** The vector minus the mean of its language (or of all notes), normalised to unit length. */
    centre(vector: Float32Array, lang: Lang | null): Float32Array;
}
//# sourceMappingURL=centring.d.ts.map