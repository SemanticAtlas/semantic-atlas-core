# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Neutral input contract (`NoteInput`, `EdgeInput`) between application adapters and the core.
- `createAtlas(engineWasm)`: loads the Rust engine `@semanticatlas/engine` (WebAssembly) from bytes given by the host, without network access.
- Explicit-link layers of the note graph (`atlas.buildLinkGraph`): one directed CSR layer per edge kind (link, embed, property), duplicates merged by summing counts, unresolved targets kept apart; `atlas.transpose`, `atlas.symmetrize`, `totalWeight`. The matrices are built by the engine.
- `atlas.randomSequence`: outputs of the engine's seeded generator (xoshiro128**).
- Spike S1 (inference engines in WebAssembly): inputs, reference embeddings, Candle and reduced ONNX Runtime tracks with their reports.
- `upstream-bugs.md`: bugs found in third-party projects.
