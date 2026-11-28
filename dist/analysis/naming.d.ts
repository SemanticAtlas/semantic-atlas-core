export interface ClusterDocs {
    id: number;
    docs: {
        title: string;
        headings: string[];
        tags: string[]; /** Body text (cleaned), optional, weighted low. */
        text?: string;
    }[];
}
export interface KeywordLabel {
    /** Most distinctive terms, best first, in their usual spelling (lower case). */
    terms: string[];
    /** Short name built from the first terms, e.g. "Jazz, bebop". */
    name: string;
}
export interface NamingOptions {
    terms: number;
    weights?: {
        title: number;
        heading: number;
        tag: number;
        text: number;
    };
}
export declare function keywordLabels(clusters: readonly ClusterDocs[], options: NamingOptions): Map<number, KeywordLabel>;
//# sourceMappingURL=naming.d.ts.map