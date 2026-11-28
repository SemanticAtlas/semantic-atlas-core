# Suggested links

`suggestLinks(input, options)` proposes links between notes that are close in meaning but not linked. `evaluateLinkScores(input, options)` checks, on the vault's own links, whether a combined score does better than the similarity alone. Both are pure TypeScript, deterministic for a seed, and run in a worker with the analysis.

## Input

```ts
interface LinkInput {
	ids: readonly string[];
	vectors: Float32Array;          // n x dims, L2-normalised
	dims: number;
	knn: { k: number; neighbours: Uint32Array; similarities: Float32Array }; // engine.knnGraph
	links: readonly EdgeInput[];    // explicit links; direction ignored, unresolved skipped
	tags: readonly (readonly string[])[];
}
```

## Suggestions

Candidates are the pairs of nearest neighbours that are not linked (in either direction), minus near duplicates (`options.duplicates`) and pairs the user judged (`options.exclude`, keys from `pairKey(a, b)`). Each suggestion carries:

- `score`, `cosine`;
- `adamicAdar` and `commonNeighbours`: notes linked to both;
- `tagJaccard` and `sharedTags`;
- `twoHop`: the notes are already two links apart (flagged, not hidden).

The score is `cosine + w_AA × AA / (1 + AA) + w_tags × J`. With the default weights (zero), it is the cosine alone.

## Evaluation

`evaluateLinkScores` masks 20 % of the links (seeded), tunes the two weights on half of the masked links, and measures on the other half:

- **AUC**: probability that a masked link scores higher than a random unlinked pair;
- **precision at 50**: share of masked links among the 50 best candidates.

It returns `{ status: 'ok', cosine, combined, tuned, kept, weights }`, or `{ status: 'insufficient' }` with fewer than 15 masked links in the test half. `weights` are the tuned weights when the combination beats the cosine alone by at least 0.02 of AUC without losing precision, and zero otherwise: pass them to `suggestLinks`.

On real Wikipedia links (spike S4), the cosine alone reaches an AUC of 0.865 and the combination with Adamic-Adar 0.886 to 0.894, so the combination is kept for some masks and not others. See `spikes/s4-links/README.md` and the definitions in [METRICS.md](METRICS.md).
