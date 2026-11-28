export declare const STOP_WORDS: Set<string>;
/** Words of a text, folded, without stop words. */
export declare function tokenize(text: string): string[];
export declare class TextIndex {
    private readonly index;
    set(id: string, title: string, text: string): void;
    delete(id: string): void;
    get size(): number;
    search(query: string, limit?: number): {
        id: string;
        score: number;
    }[];
}
//# sourceMappingURL=bm25.d.ts.map