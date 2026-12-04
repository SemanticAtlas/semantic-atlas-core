# Semantic Atlas core

`@semanticatlas/core` is the application-independent core of [Semantic Atlas](https://github.com/SemanticAtlas): it maps a set of linked Markdown notes by meaning.

It has no dependency on any notes application or UI framework. Each application provides an adapter that reads its notes and hands the core plain data (see [the input contract](docs/ARCHITECTURE.md#input-contract)). It is used by:

- [semantic-atlas-obsidian](https://github.com/SemanticAtlas/semantic-atlas-obsidian), the Obsidian plugin;
- [semantic-atlas-pwo](https://github.com/SemanticAtlas/semantic-atlas-pwo), the component for progressive-web-office.

> **Status: early development (0.22.0).** Distributed as a git tag, with no npm package yet: `"@semanticatlas/core": "github:SemanticAtlas/semantic-atlas-core#core-dist-v0.22.0"`. The core includes [indexing and search](docs/INDEXING.md), [analysis](docs/ANALYSIS.md), [projections](docs/PROJECTIONS.md), physics and interactive [2D](docs/EXPLORER.md) and [3D](docs/SPACE.md) views. Computation uses the Rust [semantic-atlas-engine](https://github.com/SemanticAtlas/semantic-atlas-engine) compiled to WebAssembly. Hosts decide which features to expose.

## Principles

- **Local first.** No network access, except the optional download of an embedding model's weights, done by the host application after the user's explicit consent.
- **Runs everywhere a browser runs**: no Node.js built-ins, no `eval` (strict CSP), no regex lookbehind (iOS before 16.4). Heavy work runs in Web Workers.
- **Reproducible.** Every random step takes an explicit seed.
- **Honest measures.** Every measure has an entry in [docs/METRICS.md](docs/METRICS.md) with its validity limits.

An [experimental Clipstral backend](docs/CLIPSTRAL.md) supports local text and image embeddings through a separately started Python process on desktop. It is not part of the browser WASM engine or the existing Obsidian/PWO model selectors.

## Usage

The host application gives the bytes of `engine.wasm` (shipped in `@semanticatlas/engine`); nothing is fetched.

```ts
import { createAtlas } from '@semanticatlas/core';

const atlas = await createAtlas(engineWasmBytes);
const graph = atlas.buildLinkGraph(['a.md', 'b.md'], [{ from: 'a.md', to: 'b.md', kind: 'link', count: 2 }]);
graph.layers.link; // CSR matrix: offsets, targets, weights
```

## Development

Requires Node.js 22.12 or later and [just](https://github.com/casey/just).

```sh
just install
just check   # lint, types, tests, build, llms.txt
just dist    # distribution commit on the dist branch + tag core-dist-v<version> (pushes nothing)
```

The `spikes/` folder holds time-boxed experiments (sources and reports only); it is not part of the package.

## License

[MIT](LICENSE) © Sébastien Celles.
