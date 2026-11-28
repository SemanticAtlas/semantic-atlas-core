# Semantic index (host-independent)

`SemanticIndex` keeps the vectors of a set of notes in an index store (IndexedDB, `openIndexStore`) and answers related notes and hybrid search. The host gives the notes (`NoteInput`) and an embedder: the core's `EmbeddingClient`, talking to the embedding worker, initialised with the model files the host obtained with the user's consent.

```ts
const client = new EmbeddingClient(embedWorker);
await client.init({ embedWasm, weights, tokenizerJson, prefix: spec.prefix, chunk: chunkSettings(settings), titleWeight: settings.titleWeight }, [weights.buffer]);
const index = await SemanticIndex.open({ embedder: client, store: await openIndexStore(folderKey), spec, settings });
await index.update(notes, { onProgress: (done, total) => {} }); // embeds only new or changed notes
await index.remove(deletedIds);
index.related(id, 10);                  // closest notes, with their best passage
await index.search('question', 20);    // passages and notes by meaning + words (BM25), rank fusion
index.noteVectors();                    // for analyzeVault and projectVault
```

- **Incremental**: each note's content hash (with the model and passage settings) is stored; `update` embeds only notes whose hash changed, and indexes the words of all given notes.
- **Rebuild**: another model, index format or passage settings empties the store before use; it is never read partially.
- **Settings**: `titleWeight` (0.2), `maxChunkTokens` (256), `overlapTokens` (32), `minTokens` (8), `includeCode` (false).
