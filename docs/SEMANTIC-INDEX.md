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
- **Settings**: `titleWeight` (0.2), `maxChunkTokens` (256), `overlapTokens` (32), `minTokens` (8), `includeCode` (false).

## How related is "related"?

A raw cosine says little on its own: its scale depends on the model and on the notes. Each related note carries its **centile** among random pairs of notes of the same index (4,000 pairs drawn once, again when the index grows or shrinks by 10 %): 95 means the pair is more similar than 95 % of random pairs. Below about 90, a "related" note is hardly related; this is frequent with very short notes (a title and a sentence give the model little to go on) or a small index, where the closest note may still be off topic. `related(id, k, { minCentile })` leaves those out; `centileOf(similarity)` gives the centile of any similarity. With fewer than two notes, the centile is NaN and nothing is left out.
