# Semantic Atlas core

`@semanticatlas/core` is the application-independent core of [Semantic Atlas](https://github.com/SemanticAtlas): it maps a set of linked Markdown notes by meaning.

It has no dependency on any notes application or UI framework. Each application provides an adapter that reads its notes and hands the core plain data (see [the input contract](docs/ARCHITECTURE.md#input-contract)). It is used by:

- [semantic-atlas](https://github.com/SemanticAtlas/semantic-atlas), the Obsidian plugin;
- [semantic-atlas-pwo](https://github.com/SemanticAtlas/semantic-atlas-pwo), the component for progressive-web-office.

> **Status: early development, not published on npm yet.** Available today: the input contract, the explicit-link layers of the note graph in CSR form, and a seeded random generator. Planned modules (search, embeddings, clustering, projections, physics, rendering) are described in the [specification](https://github.com/SemanticAtlas/semantic-atlas/blob/main/docs/SPEC.md).

## Principles

- **Local first.** No network access, except the optional download of an embedding model's weights, done by the host application after the user's explicit consent.
- **Runs everywhere a browser runs**: no Node.js built-ins, no `eval` (strict CSP), no regex lookbehind (iOS before 16.4). Heavy work runs in Web Workers.
- **Reproducible.** Every random step takes an explicit seed.
- **Honest measures.** Every measure has an entry in [docs/METRICS.md](docs/METRICS.md) with its validity limits.

## Usage

```ts
import { buildLinkGraph, createRng } from '@semanticatlas/core';

const graph = buildLinkGraph(['a.md', 'b.md'], [{ from: 'a.md', to: 'b.md', kind: 'link', count: 2 }]);
graph.layers.link; // CSR matrix: offsets, targets, weights
```

## Development

Requires Node.js 22.12 or later and [just](https://github.com/casey/just).

```sh
just install
just check   # lint, types, tests, build, llms.txt
```

The `spikes/` folder holds time-boxed experiments (sources and reports only); it is not part of the package.

## License

[MIT](LICENSE) © Sébastien Celles.
