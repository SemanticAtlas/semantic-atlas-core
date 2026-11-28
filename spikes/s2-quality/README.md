# Spike S2: quality of the embedding models (decision D5)

Date 2026-11-28. Every number below was measured, with the engine that ships (`embed.wasm` of semantic-atlas-engine 0.2.0, Q8 kernel, our Q8_0 GGUF files).

## Verdict

**granite-embedding-97m-multilingual-r2 becomes the default model.** It is better on every measure that matters for a vault mixing French and English, and clearly so on the ones that decide maps and clusters:

| | e5-small | granite-r2 | granite − e5 (paired, 95 % interval) |
|---|---|---|---|
| Topic purity of the 10 nearest notes | 0.615 | **0.686** | +0.071 [0.056, 0.082] |
| Share of neighbours in the other language (0.5 = blind to language) | **0.071** | 0.488 | — |
| Translation found (MRR) | 0.663 | **0.975** | +0.312 [0.258, 0.380] |
| Title search, other language (MRR) | 0.758 | **0.849** | +0.091 [0.063, 0.121] |
| Title search, same language (MRR) | 0.989 | 0.991 | +0.002 [−0.010, 0.019] |
| Speed, one core (this run, machine shared) | 635 tok/s | 513 tok/s | — |
| Download (our Q8_0 GGUF + tokenizer) | 126 + 17 MB | 104 + 25 MB | — |

**The decisive finding:** with e5-small, 93 % of a note's nearest neighbours are in the same language. In a mixed vault, its maps and clusters would split by language first, not by meaning. granite-r2 is close to blind to language (49 %), so a French note and an English note on the same subject are neighbours.

**Centring the vectors does not fix this** (`CENTER=1`, spec 6.12). e5 stays at 6.6 % of neighbours in the other language. Centring gains about +0.015 of purity for both models, within the noise, so it is not decisive here; the real vault benchmark will settle it.

The cost: granite is about 20 % slower than e5 in this run, and 9 % below the 700 tok/s target in the engine's own benchmark (640 tok/s).

## Data

`dataset.json`, built by `build_dataset.py` (seed 7):
- 8 topics from the English Wikipedia "Vital articles, level 4" lists: Arts, Biology and health sciences, Everyday life, History, Mathematics, Philosophy and religion, Physical sciences, Technology.
- 50 articles per topic that exist in English and French. Of these, 10 are kept in both languages (translation pairs), 20 in English only and 20 in French only.
- That gives 480 documents (240 EN, 240 FR): article introductions in plain text, cut to 250 words (185 on average).
- 720 title queries:
  - same language (320);
  - other language (320), for example the French title "Presse typographique" must find the English-only document;
  - pairs (80).

Texts are from Wikipedia, under **CC BY-SA 4.0**. Each document records its source URL. The data is used for tests only and is never distributed with the plugin.

## Measures

- **Topic purity@10**: share of the 10 nearest documents (cosine) that share the document's topic.
- **Other-language share**: share of those 10 neighbours that are in the other language.
- **Translation MRR**: for each document with a translation in the set, the reciprocal rank of its translation among all the other documents.
- **Title queries**: recall@10 (a relevant document in the top 10) and MRR (first relevant).
- **Intervals**: bootstrap 95 % intervals (2,000 resamples, fixed seed). Model differences are paired on the same items.
- **Embedded text**: `title + "\n" + text`, with e5's `passage: ` / `query: ` prefixes. Two e5 documents were truncated at 512 tokens, and none for granite.

## Limits

- **Notes vs articles**: Wikipedia introductions are clean, encyclopaedic prose. Real notes are shorter, messier and use more jargon. The topic labels are coarse (8 broad topics), so purity is underestimated where topics overlap, for example History and Arts.
- **Search tested**: only title queries. Free-text questions are not tested here; they come with the reference vault of the specification (section 8).
- **Machine**: speeds were measured on a shared machine (load 3 to 8). Quality figures do not depend on it.

## Reproduce

```sh
python3 build_dataset.py                 # uses the network once; cached in ~/.cache/semantic-atlas-spikes/wikipedia
ENGINE_DIR=../../../semantic-atlas-engine node eval.mjs
CENTER=1 ENGINE_DIR=../../../semantic-atlas-engine node eval.mjs
```

The engine checkout must be built (`just test-js`) and its models prepared (`node scripts/prepare-models.mjs`). Results: `results.json`, `results-centred.json`.
