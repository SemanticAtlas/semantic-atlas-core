# Semantic index

The building blocks a host application assembles to index notes by meaning and search them. The core does no network and no file access itself: the host provides the transport, the storage factory and the worker.

## Pipeline

```
NoteInput ─► chunkNote ─► embed (worker, embed.wasm + tokenizer + model) ─► note vector ─► IndexStore (IndexedDB)
                                                                                     └─► VectorIndex + TextIndex ─► search
```

## Chunking (`chunkNote`, `cleanMarkdown`)

- **Sections** come from the adapter (`NoteInput.sections`). Code blocks and embedded queries are left out by default (`excludeKinds`).
- **Link spans** are replaced by their displayed text. Inline Markdown is removed: emphasis, links, images, HTML, comments, block ids and footnote markers.
- **No chunk crosses a heading.** Each chunk starts with its heading path (`Intro > Details`), followed by sentences up to `maxTokens`, counted with the model's own tokenizer. A sentence longer than the budget is cut word by word.
- **Overlap**: consecutive chunks of a section overlap by `overlapTokens`.
- **Short notes** below `minTokens` get no chunk; they keep their title vector.
- **Offsets**: each chunk records the character range of its section in the note, so passages can be shown and linked.

## Note vector

`normalise(titleWeight × v(title and aliases) + (1 − titleWeight) × token-weighted mean of the chunk vectors)`.

## Models (`MODELS`, `downloadAsset`)

- **Default model** (decision D5, spike S2): `granite-r2-q8_0`, release `granite-r2-q8_0-v1` of [semantic-atlas-models](https://github.com/SemanticAtlas/semantic-atlas-models). Three files, 128.9 MB in total, each pinned by size and SHA-256.
- **Download**: `downloadAsset(asset, transport, { store, chunkBytes, onProgress, signal })` fetches 8 MB HTTP ranges through the host's transport. It keeps each range in the store, so an interrupted download resumes, and checks the SHA-256 with SubtleCrypto. A mismatch discards every range. A server that ignores `Range` is accepted (whole file in one answer). Download only after the user agreed: the core never starts one by itself.

## Storage (`openModelStore`, `openIndexStore`, `deleteAllData`)

| Store | Content |
|---|---|
| IndexedDB `semantic-atlas/models` (shared by the vaults) | Download ranges, then complete files, keyed by SHA-256 |
| IndexedDB `semantic-atlas/<vault key>/index` | One record per note: content hash, title, note vector, chunks (range, headings, tokens, vector). `meta` records the format (`INDEX_FORMAT_VERSION`), the model and a settings hash; if any of them differs, the index is rebuilt. |

Everything is a cache, local to the device: mobile systems may evict it, and it is not synced.

## Embedding worker (`@semanticatlas/core/embed-worker`, `EmbeddingClient`)

- **Worker** (`embed-worker`): build it as its own bundle. It imports the engine's `embed.wasm` loader and the tokenizer, and runs `createEmbeddingSession`.
- **Client** (`EmbeddingClient`, main thread): sends `init` (the bytes of `embed.wasm`, the weights, the tokenizer JSON, prefixes, chunk options, title weight), then `embedNotes`, which streams results back note by note (errors are per note), and `embedQuery`.
- **External compatible weights**: `SessionConfig.modelConfigJson` supplies `config.json` for supported safetensors models, and `pooling` optionally overrides the pooling method (`cls`, `mean`, `last`). GGUF with embedded metadata remains supported without either option. The host must provide matching, trusted weights, tokenizer, config, prefixes and dimensions; model architecture and quantization support are limited by the engine, not all Hugging Face models are compatible. E5-small safetensors have been exercised with the engine; its 470 MB weights and 17 MB tokenizer make it unsuitable as an automatic mobile download. Peak loading memory can exceed the file sizes. Hosts are responsible for consent, integrity checks and memory limits.
- **Crash**: if the worker crashes (for example a WebAssembly trap or lack of memory), pending and later requests are rejected. Create a new worker.

### Kernel threads

With `@semanticatlas/engine`'s `embed-mt.wasm` as `embedWasm` and `threads: { helpers, workerType? }` in the configuration, the embedding worker starts `helpers` kernel threads, each in a copy of itself (`new Worker(location.href, { type: workerType })`, 'classic' by default), which receives `{ type: 'thread' }` and runs until the session is disposed or replaced. The vectors are the same bits as with one thread; Qwen3-Embedding-0.6B runs about 3.3 times faster with 4 threads. It needs `SharedArrayBuffer` and workers that can start workers; the worker's script URL must stay valid (do not revoke a blob URL). `init` resolves with `threads`, the number started.

## Search (`VectorIndex`, `TextIndex`, `reciprocalRankFusion`)

- **`VectorIndex`**: exact cosine search over normalised vectors in a flat `Float32Array`. It costs n × 384 multiply-adds per query, about 15 ms for 40,000 passages.
- **`TextIndex`**: BM25 (MiniSearch). Words come from `Intl.Segmenter`, accents are folded, and French and English stop words are dropped; the title counts 3 times. There is no stemming yet.
- **Hybrid search**: rank fusion of both lists (RRF, k = 60).
