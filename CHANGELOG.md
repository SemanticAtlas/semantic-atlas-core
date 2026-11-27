# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Neutral input contract (`NoteInput`, `EdgeInput`) between application adapters and the core.
- Explicit-link layers of the note graph (`buildLinkGraph`): one directed CSR layer per edge kind (link, embed, property), duplicates merged by summing counts, unresolved targets kept apart; `transpose`, `symmetrize`, `totalWeight`, `csrFromTriplets`.
- Seeded random generator `createRng` (xoshiro128** seeded with splitmix32): integers without modulo bias, floats in [0, 1), shuffle, saved state.
- Spike S1 inputs: pinned model manifest, test sentences and a reference embedding script.
