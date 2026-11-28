/**
 * Cluster names from a language model (optional, off by default). One request for all the
 * clusters, with only the titles of the 25 most central notes of each, the interest axes and the
 * names already taken; the answer must be JSON, each name 2 to 5 words with one sentence. Any
 * entry that does not follow the format is rejected, and the keyword names stay. The host sends
 * the request (with the user's consent) and shows the proposals before applying any.
 */
export interface NamingCluster {
    id: number;
    /** Titles of the most central notes first. */
    titles: readonly string[];
}
export interface NamingPrompt {
    system: string;
    user: string;
    /** Number of titles sent (to tell the user). */
    sentTitles: number;
}
export declare const MAX_TITLES = 25;
export declare function namingPrompt(clusters: readonly NamingCluster[], context?: {
    axes?: readonly string[];
    taken?: readonly string[];
    language?: string;
}): NamingPrompt;
export interface ParsedNaming {
    names: Map<number, {
        name: string;
        summary: string;
    }>;
    /** Entries refused, with the reason (for the debug log). */
    rejected: {
        entry: unknown;
        reason: string;
    }[];
    /** The answer could not be read at all. */
    error?: string;
}
export declare function parseNaming(text: string, ids: readonly number[]): ParsedNaming;
//# sourceMappingURL=llm-naming.d.ts.map