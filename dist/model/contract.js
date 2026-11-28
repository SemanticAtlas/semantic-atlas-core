/**
 * Neutral input contract between an application adapter and the core.
 *
 * The adapter reads the notes with its own tools (its link parser, its metadata
 * cache, its storage) and hands the core plain data. Resolution of link targets
 * (aliases, ambiguous names, nearest folder) is the adapter's job: the core only
 * receives resolved edges, plus the targets it could not resolve.
 */
export {};
//# sourceMappingURL=contract.js.map