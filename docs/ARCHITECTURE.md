# Architecture

## Modules (current)

| Path | Role |
|---|---|
| `src/model/contract.ts` | Input contract between application adapters and the core |
| `src/model/graph.ts` | Explicit-link layers in compressed sparse row (CSR) form |
| `src/rng/xoshiro.ts` | Seeded pseudo-random numbers |

The target layout (`index`, `embed`, `search`, `analysis`, `layout`, `physics`, `render`, `store`, `workers`) is in [the specification, section 4.2](https://github.com/SemanticAtlas/semantic-atlas/blob/main/docs/SPEC.md#42-modules).

## Input contract

An application adapter reads the notes with its own tools and gives the core:

- `NoteInput`: id (normalised path), title, aliases, folder, tags, dates (absent when unknown, never 0) with their source, optional front-matter id, properties, raw text without front matter, sections (with headings, block ids) and link spans (to replace link syntax by the displayed text).
- `EdgeInput`: from, to, kind (`link`, `embed`, `property`, `unresolved`), syntax (`wiki` or `markdown`), target type, anchor (heading or block), occurrence count (≥ 1), and optional contexts.

Resolving link targets (aliases, ambiguous names, nearest folder) is the adapter's job. The core only receives resolved edges, plus the targets that could not be resolved.

## Link graph

`buildLinkGraph(nodeIds, edges)` returns:

- `nodeIds` and `indexOf(id)`: node indices follow the given order;
- `layers.link`, `layers.embed`, `layers.property`: directed CSR matrices. In row `i`, targets are sorted increasingly with no duplicates, and weights are summed occurrence counts;
- `unresolved`: targets outside the node set (including every `unresolved` edge), summed per (source, target);
- `ignoredEdges`: edges whose source is not a node.

It throws on duplicate node ids and on counts that are not positive integers.

A `CsrMatrix` is `{ n, offsets: Uint32Array(n + 1), targets: Uint32Array, weights: Float32Array }`. `symmetrize` gives the undirected matrix w(i, j) = w_ij + w_ji without self-loops. Building costs O(m log m) for m edges.

## Random numbers

`createRng(seed)` seeds xoshiro128** 1.1 (Blackman and Vigna) with splitmix32. `int(n)` uses rejection sampling, so it has no modulo bias. `state()` and `rngFromState()` resume a sequence exactly. The output matches the reference C implementation (tested).
