# Projections

`projectVault(engine, input, options)` draws a map of the notes by meaning with **t-SNE**, **UMAP** or **PaCMAP** (engine 0.4.0, see its `docs/PROJECTIONS.md`), and measures how faithful the map is. It runs in the analysis worker: `AnalysisClient.project(input, options)`.

```ts
const { projection, ms } = await client.project(
	{ ids, vectors, dims },
	{ method: 'tsne', seed: 1, previous },   // previous: Map<id, [x, y]> of the last map, optional
);
projection.x; projection.y;                  // one position per note, in the order of ids
projection.quality;                          // { trustworthiness, continuity, knnPreservation, evaluated, k }
projection.warm;                             // started from the previous map
projection.sampled;                          // sample size, or null
```

## How

1. **Start**: principal components, or, when the previous map covers at least half of the notes, the previous positions (new notes placed among their neighbours) with a shorter, gentler run.
2. **Method**: t-SNE and UMAP work on the kNN graph (k = max(15, the engine's default for n)); PaCMAP on the vectors (its own exact neighbours).
3. **Alignment**: a warm-started map is rotated, scaled and shifted onto the previous one (Procrustes, on the notes it had), so that the map changes little when a few notes change.
4. **Large vaults**: above `sampleAbove` notes (default 5,000), a seeded sample is projected and the other notes are placed at the similarity-weighted mean of their placed neighbours.
5. **Quality**: trustworthiness, continuity and k-NN preservation on up to 2,000 query points (`qualitySample`). The neighbourhood is `k = min(10, floor((2n − 2) / 3))`, which satisfies the quality formula for small vaults. Sampling selects query points only; neighbours and ranks use all `n` notes. The actual `k` and evaluated count are returned. See [METRICS.md](METRICS.md).

Fewer than 8 notes: no projection (`skipped`).

## Measured (engine 0.4.0, WebAssembly, one core, 480 Wikipedia introductions)

| Method | Time | Trustworthiness | Continuity | 10 neighbours kept | Old notes moved after +5 % notes |
|---|--:|--:|--:|--:|--:|
| t-SNE | 1.16 s | 0.924 | 0.904 | 0.476 | 2.2 % of the map |
| UMAP | 0.64 s | 0.930 | 0.915 | 0.492 | 4.3 % |
| PaCMAP | 0.33 s | 0.915 | 0.909 | 0.445 | 4.3 % |

## Reading a map

On a t-SNE or UMAP map, **close notes are close in meaning**, but the distance between far groups and the size of a group mean little. PaCMAP keeps more of the global layout. Show this warning next to the map.
