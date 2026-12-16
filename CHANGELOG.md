# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.27.0] - 2026-12-16

### Added

- Link graph: a `given` layout, `setLayout('given')` with `setGivenPositions(positions)` (and the `<sa-relations>` properties `layout` and `givenPositions`), places the notes at positions chosen by the host, such as by meaning, scaled by `givenTargets`; notes without one stand in a column to the right. Switching between `force` and `given` moves the notes from where they are and keeps the selection. `layoutMode()` and the type `RelationsLayout`.
- Link graph: semantic overlays take a colour of their own, `Theme.semantic`, read from `--sa-semantic` (teal by default), even next to the selection, so they are never taken for links.
- Link graph: `setSemanticForce(strength)` and the `<sa-relations>` property `semanticForce` (0 to 1, 0 by default) let semantic overlays pull their notes together in the layout, weaker than a written link below 1. A change goes on from where the notes are, keeping the camera and the selection. `Atlas.createSimulation` takes the engine's `SimulationOptions`.
- Group palettes: `PALETTES` (`muted`, the default, `vibrant` and `okabe-ito`, all readable with colour-blindness), `PaletteName`, `isPaletteName`, `colourOf(group, palette)`, the `palette` option of `categoricalColours`, and `setPalette(name)` / `palette()` on the link graph with the `<sa-relations>` property `palette`, which recolour the groups without moving the notes.
- Experimental pinned Clipstral text/image embedding adapter for `SemanticIndex` and an opt-in local Python process transport for Node/Electron hosts. The current WASM engine and Obsidian/PWO model selectors do not yet support it.

## [0.26.1] - 2026-12-11

### Fixed

- Link graph, explorer and map: when the view was resized during an animated camera move (opening in a panel, dragging a split), the move put back the earlier size, and the part of the canvas below it kept old frames (nodes drawn twice). A camera target or an animation frame now keeps the current size of the view, and each frame clears the whole canvas. `keepSize` is exported with the camera helpers.

## [0.26.0] - 2026-12-06

### Added

- Configure link graph label visibility, arrowheads and link thickness without restarting its layout.
- Offer a deterministic radial link graph layout grouped by first path segment, without a physics simulation.

## [0.25.0] - 2026-12-05

### Added

- Two-finger pinch in every view: `MapView`, `ExplorerView` and `RelationsView` zoom around the middle of the fingers and pan as it moves; `SpaceView` brings its camera closer or further. A second finger cancels the gesture the first one started (pan, selection, note drag). `installPinch` and `pinchCamera` for a host's own canvas.

## [0.24.0] - 2026-12-05

### Added

- Node scale for the link graph: `RelationsView.setNodeScale(scale)` and `nodeScale()`, the `<sa-relations>` property `nodeScale` (0.25 to 4, 1 by default) and `GraphScene.nodeScale` multiply every node radius without moving the notes; the area that picks a note grows with it. `graphNodeRadius({ degree, size, scale })` gives the radius drawn.

## [0.23.0] - 2026-12-04

### Added

- Setting `passageBoundary`: 'section' cuts every section (paragraph, list...) into its own passages, so a passage never goes across one; the default 'heading' keeps existing indexes.
- `SemanticIndex.relatedPassages(id, k, { otherNotes, minCentile })`: the closest passages, optionally in other notes only, with centiles among random pairs of passages.
- `SemanticIndex.scoreText(text, { level: 'passages' })`: passages ranked against a free text.
- `SemanticIndex.sectionVectors({ notes })`: the passages of a note grouped by heading path (`note#s<k>`), with the normalised mean of their vectors.

### Changed

- A passage's `start` and `end` span the sections its words come from instead of the whole block under its heading (passage texts and vectors are unchanged). Indexes made before keep the block ranges until their notes are embedded again.

## [0.22.0] - 2026-12-04

### Added

- `SemanticIndex.passageVectors({ notes })`: every passage of the index (`note#k` ids, note, order, character range, headings) with its vector centred like the notes', computed while indexing, for an analysis or a map of passages; `passageId` and `passageNote`.

## [0.21.1] - 2026-12-02

### Fixed

- Projection quality chooses a valid neighbour count for small vaults, including when quality evaluation samples a few query points.

## [0.21.0] - 2026-12-01

### Added

- Space view: notes cast softened shadows on the ground and other notes, following the selected light. Shadows can be disabled through `SpaceDisplay.shadows`.

## [0.20.1] - 2026-12-01

### Fixed

- Replace the finite, transparent 3D grid with an opaque ground plane extending to the horizon. Hidden notes, labels and stars are occluded in perspective and orthographic projections.

## [0.20.0] - 2026-12-01

### Added

- Embedding sessions accept a model `config.json` and an explicit pooling method, enabling supported safetensors models supplied by the host.
- Explorer and space views: `onHover` reports the note under a mouse or pen without changing the selection, and clears on leave, filtering or data replacement.
- Space view: optional depth-tested ground grid and camera-oriented star field, configurable with `setEnvironment`; both are off by default.
- Space view: configurable perspective or orthographic projection, three node-lighting presets, automatic/dark/light appearance and exposure via `setDisplay`.

## [0.19.0] - 2026-12-01

### Added

- Relations view: per-note colours and relative sizes, accessible colour and size values, and `setNodeStyles` to change them without restarting the layout.

## [0.18.0] - 2026-12-01

### Added

- Relations view: optional undirected semantic-neighbour and suggested-link overlays, drawn with distinct patterns and listed in accessible table columns without changing the explicit link graph or its layout.

## [0.17.0] - 2026-11-28

### Added

- View state for `RelationsView`, `MapView`, `ExplorerView` and `SpaceView` (see `docs/VIEW-STATE.md`): `getViewState`, `setViewState` (filters, then selection, then the camera as given; `ViewStateError` for another kind or version), `centerOn(id, { animate, zoom })` (false for a note not shown), `onViewChange` about 300 ms after a gesture; `<sa-relations>` gets the same methods and the `sa-viewchange` event. Cameras are in data coordinates and keep the same area visible in a view of another size. Moves are animated except with reduced motion; `MapView`, `ExplorerView` and `SpaceView` get a `reducedMotion` option.
- Groups in `<sa-relations>`: `nodes[i].group` and `groups` colour the notes with `colourOf(group)`, as `<sa-map>` does, add a Group column to the table and the group to the tooltip; `groupColour(group)` for a legend.
- `SemanticIndex.scoreAxes(axes, { ids })` (axes from a text, example notes or both; scores, centiles among all the indexed notes, nearest axis, missing notes and examples; `AxisError`) and `SemanticIndex.scoreText(text, { ids })`.
- Kernel threads: `SessionConfig.threads` (`helpers`, `workerType`) with engine's `embed-mt.wasm`; the embedding worker starts its threads in copies of itself and stops them with the session. `init` resolves with `threads`. Same vectors, bit for bit.

### Changed

- `@semanticatlas/engine` 0.8.0.

## [0.16.0] - 2026-11-28

### Added

- Model `qwen3-0.6b-q8_0` (decision D14): Qwen3-Embedding-0.6B from Qwen's official GGUF on Hugging Face, pinned by commit and SHA-256, 512 dimensions (`outputDims`), retrieval instruction on queries, `desktopOnly`. `ModelSpec` accepts `modelType: 'qwen3'`, `pooling: 'last'`, `outputDims` and `desktopOnly`; `SessionConfig.outputDims` and `truncateVector` cut vectors to their first dimensions and normalise them again.

### Changed

- `@semanticatlas/engine` 0.7.0 (Qwen3 encoders).

## [0.15.0] - 2026-11-28

### Added

- Per-language centring (decision D14): `detectLanguage` (French and English common words) and `LanguageCentring` (running means per language). `SemanticIndex` centres note, passage, query and axis vectors by language by default (`centring: 'none'` to turn it off); stored vectors stay raw and records keep their language (`NoteRecord.lang`). On the S2 bench, topic purity 0.686 → 0.705 for granite.

## [0.14.0] - 2026-11-28

### Added

- `SemanticIndex.related(id, k, { minCentile })`: each related note carries its centile among random pairs of notes of the index (`IndexHit.centile`), and the pairs below `minCentile` can be left out; `centileOf(similarity)`. With very short notes or a small index the closest note may be off topic: the centile tells it.

## [0.13.1] - 2026-11-28

### Fixed

- The worker modules (`@semanticatlas/core/embed-worker`, `analysis-worker`, `physics-worker`) are declared with side effects: a bundler no longer drops them when a module worker entry imports them for their effect (they bundled to nothing).

## [0.13.0] - 2026-11-28

### Added

- `analyzeLinks` (and `AnalysisClient.analyzeLinks`): analysis without vectors, from the explicit links: Leiden communities by consensus, notes without links in a cluster of their own, keyword names, roles, centralities and map, stable identifiers and names; `mode: 'links'`. `AnalysisResult.mode` tells which analysis made a result.
- `SemanticIndex` (see `docs/SEMANTIC-INDEX.md`): host-independent semantic index over an embedder and an index store: incremental update by content hash, removal, related notes, hybrid search, note vectors; `chunkSettings`, `DEFAULT_SEMANTIC_SETTINGS`.

## [0.12.0] - 2026-11-28

### Added

- Free physics in 3D: `PhysicsSetup.dims`, 3D anchors, positions, pins and frames (engine 0.6.0).
- `components` and `packComponents` (`render/pack`): connected components and their packing in rows for a view's aspect ratio.

### Fixed

- `RelationsView`: disconnected groups and isolated notes no longer leave empty space in the fitted view: the components are packed when that shows the notes clearly larger (option `pack`, on by default).

### Changed

- `@semanticatlas/engine` 0.6.0.

## [0.11.1] - 2026-11-28

### Fixed

- `SpaceView`: points were drawn 1 to 2 pixels wide; they are now 4 to 10 pixels at the target's distance.

## [0.11.0] - 2026-11-28

### Added

- `SpaceView` (see `docs/SPACE.md`): the notes in 3D with WebGL 2, orbit camera, keyboard flight, cluster names facing the camera and fading with distance, picking, live positions, handling of the loss of the WebGL context, a message when WebGL 2 is missing. Camera math `orbitEye`, `viewProjection`, `project`, `fitOrbit`, `cameraAxes`.
- `projectVault(..., { dims: 3 })`: t-SNE, UMAP and PaCMAP maps in 3D (warm start and quality too); results carry `z` and `dims`.

## [0.10.0] - 2026-11-28

### Added

- Optional names from a language model: `namingPrompt` (titles of the 25 most central notes per cluster, axes, names taken; JSON answer required) and `parseNaming` (strict validation: known id once, 2 to 5 words, one sentence; other entries rejected). The core sends nothing (see `docs/ANALYSIS.md`).

## [0.9.0] - 2026-11-28

### Added

- `compareStructure` (see `docs/STRUCTURE.md`): agreement (AMI, ARI) between semantic clusters, link communities, folders and main tags; modularity of the links under the semantic clusters against degree-preserving random graphs (z-score); clusters without internal links, scattered folders and misplaced notes. `rewire` (double edge swaps). `AnalysisClient.structure` runs it in the analysis worker.

## [0.8.0] - 2026-11-28

### Added

- Free physics (see `docs/PHYSICS.md`): physics worker (`@semanticatlas/core/physics-worker`) and `PhysicsClient`, running the engine's force simulation off the main thread, sending positions in transferred buffers while it moves and stopping at rest; only the stable state with reduced motion. `physicsEdges` and `similarityAtCentile`: explicit links and semantic edges, each kind with its stiffness.
- `ExplorerView`: dragging notes (`onNodeDrag`; Shift or a long press pins), `setLivePositions` (drawn at the next animation frame, cluster names following with smoothing), halos (`setHalo`, `areas[i].colour`), neighbour highlight on selection, cluster names that highlight on hover, centre on click and open on double-click (`onAreaOpen`).

### Changed

- `@semanticatlas/engine` 0.5.0 (cohesion, anchoring, collision, weighted links).

## [0.7.0] - 2026-11-28

### Added

- `projectVault` (see `docs/PROJECTIONS.md`): t-SNE, UMAP or PaCMAP map of the notes, from principal components or warm-started from the previous map and aligned on it (Procrustes), sampling above 5,000 notes with the others placed among their neighbours, and its quality (trustworthiness, continuity, k-NN preservation). `AnalysisClient.project` runs it in the analysis worker.

### Changed

- `@semanticatlas/engine` 0.4.0 (projections).

## [0.6.0] - 2026-11-28

### Added

- `analyzeVault` returns the nearest neighbours of each note (`knn`, for the drift) and suggested links (`suggestions`: items, evaluation and the weights kept), from `input.tags` and `options.suggestions.exclude` (pairs judged by the user); near duplicates are left out.

- Suggested links (`suggestLinks`, see `docs/LINKS.md`): unlinked kNN pairs ranked by cosine, optionally combined with Adamic-Adar on the explicit links and shared tags, each with its reasons (common neighbours, shared tags, two links apart); near duplicates and pairs judged by the user are left out.
- `evaluateLinkScores`: masks 20 % of the links, tunes the weights on half of them and measures on the other half (AUC against random pairs, precision at 50); the combination is kept only if it beats the cosine alone by 0.02 of AUC without losing precision. `auc` (Mann-Whitney).
- Spike S4 (`spikes/s4-links`): real Wikipedia links between the S2 documents; cosine AUC 0.865, combined 0.886 to 0.894.
- `ExplorerView` (see `docs/EXPLORER.md`): notes placed by meaning with host-chosen colours and sizes, links by kind and suggested links (dashed), interactive legend (hover highlights, press isolates) or colour scale, cluster names, drift path and camera follow, animated change of layout (not with reduced motion), filter by title, keyboard navigation, selection callback.
- Explorer encodings: `categoricalColours`, `numericColours` (viridis by rank, missing values grey), `sizes`; `driftStep` (walk to the most similar note not visited yet).

## [0.5.1] - 2026-11-28

### Fixed

- Cluster names: a word found in a quarter of the notes and in three clusters out of four or more (a title suffix such as "(fr)", a template heading, a tag put everywhere) no longer names clusters; phrases containing it are dropped too.

## [0.5.0] - 2026-11-28

### Added

- `MapView` (see `docs/MAP.md`): map of notes coloured by cluster (colour-blind-safe palette by stable identifier), cluster names at their centres, interactive legend, filter by title words, isolation of a cluster, zoom and keyboard navigation, table of clusters and notes.
- `analyzeVault` lays the notes out (`x`, `y`) with the force simulation of the semantic graph, started from previous positions (`previous.positions`): after adding 5 % of notes, existing notes move less than half as much as without it.
- Index store version 2 with the last analysis (`analysis()`, `setAnalysis()`); databases of version 1 are upgraded.

## [0.4.0] - 2026-11-28

### Added

- `analyzeVault` (see `docs/ANALYSIS.md`): semantic kNN graph with hub correction, near duplicates, isolation, Leiden clusters (consensus, stability, small clusters merged), stable identifiers and names, modularity, silhouette, conductance, roles, and PageRank, betweenness, k-core and articulation points on the explicit links. Runs in the analysis worker (`@semanticatlas/core/analysis-worker`, `AnalysisClient`).
- Cluster names by c-TF-IDF (`keywordLabels`), stable identifiers (`matchClusters`) and names (`carryNames`).
- Interest axes (`scoreAxes`, `axisFromExamples`) and time signals (`recentActivity`, `precursor`, `clusterGrowth`).
- Spike S3: modularity rather than CPM (decision D9), with local-scaling hub correction.

### Changed

- Depends on `@semanticatlas/engine` 0.3.0.
- Larger French and English stop lists (BM25 and names).

### Added

- Weekly Dependabot updates for npm dependencies and GitHub Actions.

## [0.3.0] - 2026-11-28

### Added

- Semantic index building blocks (see `docs/INDEXING.md`):
  - `chunkNote` and `cleanMarkdown`: passages within the model's token budget, never across a heading, with the heading path and an overlap; link spans replaced by their displayed text; code blocks and queries left out by default.
  - `MODELS` (default `granite-r2-q8_0`, pinned release of semantic-atlas-models) and `downloadAsset`: resumable HTTP-range download through an injected transport, with the SHA-256 checked.
  - IndexedDB storage: `openModelStore` (download ranges, model files), `openIndexStore` (per-vault note records with their format, model and settings), `deleteAllData`.
  - Embedding worker (`@semanticatlas/core/embed-worker`) and its main-thread `EmbeddingClient`: notes streamed back one by one, queries, crash handling.
  - Search: `VectorIndex` (exact cosine), `combineNoteVector`, `TextIndex` (BM25 for French and English), `reciprocalRankFusion`.
- Spike S2 (quality of the embedding models, `spikes/s2-quality`): granite-r2 is chosen.

### Changed

- Depends on `@semanticatlas/engine` 0.2.0 (`embed.wasm`) and `@huggingface/tokenizers` 0.2.0 (used by the embedding worker only).

## [0.2.2] - 2026-11-28

### Fixed

- Relations view: the colours are read again when the canvas is attached and sized. A view built before being attached (for example a tab restored by the host application) kept the default colours instead of the theme's (seen in Obsidian's dark theme).

### Added

- `RelationsView.currentTheme()` and `RelationsView.notifyResize()`.

## [0.2.1] - 2026-11-28

### Fixed

- Relations view: the automatic framing keeps room on the right for the labels, which were cut off at the edge of the canvas (seen in Obsidian). `fitCamera` accepts one margin per side.
- The lockfile again contains the native binding of the test tool (npm bug, see `upstream-bugs.md`).

## [0.2.0] - 2026-11-28

### Added

- Relations view: ghost notes for links to notes that do not exist yet (`showUnresolved` option and element property, off by default). There is one hollow, faded node per missing target, with dash-dotted edges, listed in the table with `labels.unresolvedNote`. `onOpen(id, { unresolved: true })` and `sa-open` with `detail.unresolved` let the host offer to create the note.

## [0.1.0] - 2026-11-28

### Added

- Neutral input contract (`NoteInput`, `EdgeInput`) between application adapters and the core.
- `createAtlas(engineWasm)`: loads the Rust engine `@semanticatlas/engine` (WebAssembly) from bytes given by the host, without network access.
- Explicit-link layers of the note graph (`atlas.buildLinkGraph`): one directed CSR layer per edge kind (link, embed, property), duplicates merged by summing counts, unresolved targets kept apart; `atlas.transpose`, `atlas.symmetrize`, `totalWeight`. The matrices are built by the engine.
- `atlas.randomSequence`: outputs of the engine's seeded generator (xoshiro128**); `atlas.csrFromTriplets` and `atlas.createSimulation` (force simulation of the engine).
- Relations view (`RelationsView`, `<sa-relations>` defined on demand by `defineRelationsElement`): graph of explicit links laid out by the engine's force simulation and drawn with Canvas 2D; local graph around a note; edge kinds told apart by line style; selection, neighbours, dragging, panning, zooming with mouse, touch and keyboard; accessible table of links and status line; colours from CSS custom properties; reduced-motion mode; `sa-open` event; see `docs/RELATIONS.md`.
- Demo page (`docs/demo/`, `node scripts/build-demo.mjs`).
- Spike S1 (inference engines in WebAssembly): inputs, reference embeddings, Candle and reduced ONNX Runtime tracks with their reports.
- `upstream-bugs.md`: bugs found in third-party projects.

[Unreleased]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.27.0...HEAD
[0.27.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.26.1...v0.27.0
[0.26.1]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.26.0...v0.26.1
[0.26.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.25.0...v0.26.0
[0.25.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.24.0...v0.25.0
[0.24.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.22.0...v0.23.0
[0.22.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.21.1...v0.22.0
[0.21.1]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.21.0...v0.21.1
[0.21.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.20.1...v0.21.0
[0.20.1]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.20.0...v0.20.1
[0.20.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.13.1...v0.14.0
[0.13.1]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.11.1...v0.12.0
[0.11.1]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/SemanticAtlas/semantic-atlas-core/releases/tag/v0.1.0
