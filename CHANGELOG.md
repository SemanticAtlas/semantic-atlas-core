# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.2.2...HEAD
[0.2.2]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/SemanticAtlas/semantic-atlas-core/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/SemanticAtlas/semantic-atlas-core/releases/tag/v0.1.0
