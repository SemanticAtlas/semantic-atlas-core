# Semantic index (host-independent)

`SemanticIndex` keeps the vectors of a set of notes in an index store (IndexedDB, `openIndexStore`) and answers related notes and hybrid search. The host gives the notes (`NoteInput`) and an embedder: the core's `EmbeddingClient`, talking to the embedding worker, initialised with the model files the host obtained with the user's consent.

```ts
const client = new EmbeddingClient(embedWorker);
await client.init({ embedWasm, weights, tokenizerJson, prefix: spec.prefix, chunk: chunkSettings(settings), titleWeight: settings.titleWeight }, [weights.buffer]);
const index = await SemanticIndex.open({ embedder: client, store: await openIndexStore(folderKey), spec, settings });
await index.update(notes, { onProgress: (done, total) => {} }); // embeds only new or changed notes
await index.remove(deletedIds);
index.related(id, 10, { minCentile: 90 }); // closest notes, their best passage and centile
await index.search('question', 20);    // passages and notes by meaning + words (BM25), rank fusion
index.noteVectors();                    // for analyzeVault and projectVault
```

- **Incremental**: each note's content hash (with the model and passage settings) is stored; `update` embeds only notes whose hash changed, and indexes the words of all given notes.
- **Rebuild**: another model, index format or passage settings empties the store before use; it is never read partially.
- **Per-language centring** (decision D14, default; `centring: 'none'` turns it off): multilingual models put notes of one language closer together whatever their topic. Each note's language is guessed from French and English common words (`detectLanguage`, kept with the record), and vectors are centred on the mean of their language's notes (the mean of all notes when undecided) before related notes, search, analysis and projections; queries and axes are centred the same way. Stored vectors stay raw. On the S2 bench (granite): topic purity of the 10 nearest notes 0.686 → 0.705, translations found unchanged.
- The language heuristic and keyword stop words cover French and English only; another language can be misclassified. Hosts can choose `centring: 'none'` for such corpora. This is not a full multilingual language detector.
- **Settings**: `titleWeight` (0.2), `maxChunkTokens` (256), `overlapTokens` (32), `minTokens` (8), `includeCode` (false).

## How related is "related"?

A raw cosine says little on its own: its scale depends on the model and on the notes. Each related note carries its **centile** among random pairs of notes of the same index (4,000 pairs drawn once, again when the index grows or shrinks by 10 %): 95 means the pair is more similar than 95 % of random pairs. Below about 90, a "related" note is hardly related; this is frequent with very short notes (a title and a sentence give the model little to go on) or a small index, where the closest note may still be off topic. `related(id, k, { minCentile })` leaves those out; `centileOf(similarity)` gives the centile of any similarity. With fewer than two notes, the centile is NaN and nothing is left out.

## Interest axes and free text

- `scoreAxes(axes, { ids? })`: each axis is `{ id, text?, examples? }`, a free text (embedded like a query), example notes (the mean of their vectors), or both (the normalised sum). Returns, for every note, the cosine with each axis (in the order of `axes`), the centile of each score, the nearest axis and its score (`relevance`, `relevanceCentile`), and `countByAxis`. Vectors are centred by language, as for related notes and search. **Centiles are among all the indexed notes**, even when `ids` asks for some of them, so that filtering a table does not change its colours; `countByAxis` counts the notes returned. `missing` lists the `ids` without a vector, `axes[k].missingExamples` the example notes without one. An axis with no text and no indexed example, or an `id` given twice, throws `AxisError` (`name: 'AxisError'`, `axis`).
- `scoreText(text, { ids? })`: the notes ranked by their cosine with a text, with the centile of each score among all the indexed notes, and `missing`.

## Passages

`passageVectors({ notes? })` returns every passage of the indexed notes (or of `notes`), sorted by note then order: `ids` (`passageId(note, k)`, that is `note#k`), `passages` (`{ id, note, index, start, end, headings }`) and `vectors` (centred like the notes, `dims` floats each). They are the vectors computed while indexing: nothing is embedded again. Feed them to `analyzeVault` or `projectVault` for an atlas of passages (clusters, near duplicates, isolated passages, a map) instead of notes; `passageNote(id)` gives back the note. A note too short to have a passage has none.

- **Ranges**: `start` and `end` are characters of the text given to `update`, covering the sections (paragraphs, lists...) the passage's words come from; the overlap repeated from the previous passage of the same section may start inside the previous paragraph. Indexes made before core 0.23.0 keep the range of the whole block under a heading until their notes are embedded again.
- **Boundaries** (setting `passageBoundary`): 'heading' (default) cuts the sections under one heading together, up to `maxChunkTokens` with `overlapTokens` of overlap; 'section' cuts every section on its own, so a passage never goes across a paragraph and a short paragraph is one passage whose range is exactly its own. Changing it rebuilds the index; the default keeps existing indexes.
- **Neighbours**: `relatedPassages(id, k, { otherNotes?, minCentile? })` returns the closest passages (`{ id, score, centile, passage }`), with the centile of each score among random pairs of passages; `otherNotes` keeps only passages of other notes (bridges between documents).
- **Free text**: `scoreText(text, { level: 'passages', ids? })` ranks the passages (passage ids), with centiles among all the passages.
- **Sections**: `sectionVectors({ notes? })` groups the consecutive passages of a note under one heading path (the deepest heading that has passages): ids `note#s<k>`, `sections` (`{ id, note, index, start, end, headings, passages }`), and the normalised mean of their passages' vectors. A level between notes and passages, from the same index.

## Models

`MODELS` lists the models, each pinned by URL, size and SHA-256:

| Id | Model | Vectors | Files | Where |
|---|---|--:|--:|---|
| `granite-r2-q8_0` (default) | granite-embedding-97m-multilingual-r2 (IBM), Q8_0 | 384 | 129 MB | release `granite-r2-q8_0-v1` of SemanticAtlas/semantic-atlas-models (and its Pages site) |
| `qwen3-0.6b-q8_0` | Qwen3-Embedding-0.6B (Qwen), official Q8_0 GGUF | 512 (of 1,024, Matryoshka) | 650 MB | Hugging Face, `Qwen/Qwen3-Embedding-0.6B-GGUF@370f27d7` and `Qwen/Qwen3-Embedding-0.6B@97b0c614`, unchanged |

Qwen3 (decision D14) gives better maps and cross-language search (S2 bench, with per-language centring: topic purity 0.731 against 0.705, title search across languages 0.912 against 0.854, translations alike) but is about 14 times slower (≈ 50 tokens/s in WebAssembly on one core, about 50 minutes for 500 notes) and needs ≈ 660 MB of memory: `desktopOnly`. Queries carry the model's retrieval instruction; documents none. Vectors are cut to their first 512 dimensions and normalised again (`outputDims`, `truncateVector`).
