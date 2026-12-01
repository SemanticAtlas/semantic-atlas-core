# Architecture

## Modules (current)

| Path | Role |
|---|---|
| `src/model/contract.ts` | Input contract between application adapters and the core |
| `src/model/graph.ts` | Explicit-link layers in compressed sparse row (CSR) form |
| `src/atlas.ts` | `createAtlas`: loads the Rust engine (WebAssembly) and exposes the operations of the atlas |
| `src/relations/neighbourhood.ts` | Local graph (notes within N links, both directions), induced edges |
| `src/relations/view.ts` | `RelationsView` and `<sa-relations>`: see [RELATIONS.md](RELATIONS.md) |
| `src/render/camera.ts`, `hit.ts` | Camera (pan, zoom at the pointer, fit) and picking a node under the pointer |
| `src/render/canvas2d.ts`, `theme.ts` | Canvas 2D drawing of a graph; colours from CSS custom properties |
| `src/index/chunk.ts` | Markdown cleaning and chunking for embeddings |
| `src/models/download.ts` | Pinned model registry, resumable verified download |
| `src/store/idb.ts` | IndexedDB storage of models and of each vault's index |
| `src/embed/` | Embedding session (worker side), protocol and main-thread client |
| `src/workers/embed-worker.ts` | Embedding worker entry (`@semanticatlas/core/embed-worker`) |
| `src/search/` | Vector index, BM25 text index, rank fusion |
| `src/map/view.ts` | `MapView`: map of notes by cluster, see [MAP.md](MAP.md) |
| `src/analysis/` | Vault analysis pipeline, cluster names and matching, axes, time signals, analysis worker client |
| `src/workers/analysis-worker.ts` | Analysis worker entry (`@semanticatlas/core/analysis-worker`) |

See [ANALYSIS.md](ANALYSIS.md).

See [INDEXING.md](INDEXING.md).

The target layout (`index`, `embed`, `search`, `analysis`, `layout`, `physics`, `render`, `store`, `workers`) is in [the specification, section 4.2](https://github.com/SemanticAtlas/semantic-atlas-obsidian/blob/main/docs/SPEC.md#42-modules).

## Input contract

An application adapter reads the notes with its own tools and gives the core:

- `NoteInput`: id (normalised path), title, aliases, folder, tags, dates (absent when unknown, never 0) with their source, optional front-matter id, properties, raw text without front matter, sections (with headings, block ids) and link spans (to replace link syntax by the displayed text).
- `EdgeInput`: from, to, kind (`link`, `embed`, `property`, `unresolved`), syntax (`wiki` or `markdown`), target type, anchor (heading or block), occurrence count (≥ 1), and optional contexts.

Resolving link targets (aliases, ambiguous names, nearest folder) is the adapter's job. The core only receives resolved edges, plus the targets that could not be resolved.

## Link graph

`atlas.buildLinkGraph(nodeIds, edges)` returns:

- `nodeIds` and `indexOf(id)`: node indices follow the given order;
- `layers.link`, `layers.embed`, `layers.property`: directed CSR matrices. In row `i`, targets are sorted increasingly with no duplicates, and weights are summed occurrence counts;
- `unresolved`: targets outside the node set (including every `unresolved` edge), summed per (source, target);
- `ignoredEdges`: edges whose source is not a node.

It throws on duplicate node ids and on counts that are not positive integers.

A `CsrMatrix` is `{ n, offsets: Uint32Array(n + 1), targets: Uint32Array, weights: Float32Array }`. `symmetrize` gives the undirected matrix w(i, j) = w_ij + w_ji without self-loops. Building costs O(m log m) for m edges.

## Engine

All numerical work is done by the Rust engine [semantic-atlas-engine](https://github.com/SemanticAtlas/semantic-atlas-engine), loaded by `createAtlas(engineWasm)` from bytes the host provides. The core maps note ids to indices and passes typed arrays to the engine. The engine's seeded generator (xoshiro128**) is reachable through `atlas.randomSequence(seed, length)`.
