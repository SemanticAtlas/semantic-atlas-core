# Spike S5: Qwen3-Embedding-0.6B from Hugging Face (decision D14)

Date 2026-11-28. Can the engine run **Qwen3-Embedding-0.6B** straight from Qwen's official GGUF on Hugging Face, without republishing anything, and is it worth it compared with granite-r2? Every number below was measured with the engine of branch `spike/s5-qwen3` of semantic-atlas-engine (`embed.wasm`, Q8 kernel, JS tokenizer), on the S2 set (480 Wikipedia introductions, FR + EN, 720 title queries).

## Verdict

**Feasible; not worth it as is, but see the follow-up below: with per-language centring, Qwen3 does beat granite.** The engine runs the official file as it is, and its vectors match the reference. But on our set, Qwen3 is **worse on the measures that drive maps and clusters**, no better on search, **13.6 times slower**, and **6 times heavier** to download and keep in memory.

| | granite-r2 (384 d) | Qwen3-0.6B (1024 d) | Qwen3 − granite (paired, 95 % interval) |
|---|--:|--:|--:|
| Topic purity of the 10 nearest notes | **0.686** | 0.662 | −0.024 [−0.038, −0.007] |
| Neighbours in the other language (0.5 = blind to language) | **0.488** | 0.289 | — |
| Translation found (MRR) | **0.975** | 0.884 | −0.091 [−0.124, −0.049] |
| Title search, same language (MRR) | 0.991 | 1.000 | +0.009 [0.000, 0.019] |
| Title search, other language (MRR) | 0.849 | 0.872 | +0.023 [−0.012, 0.055] (not significant) |
| Title search, other language (recall@10) | 0.909 | 0.953 | — |
| Speed, `embed.wasm`, one thread, 256-token passages | **639 tok/s** | 47 tok/s | ×0.074 |
| Memory of the wasm module after loading | **105 MB** | 660 MB | ×6.3 |
| Loading time (Node) | 0.20 s | 0.56 s | — |
| Download (weights + tokenizer) | **104 + 25 MB** | 639 + 11 MB | ×5 |
| Indexing 500 notes of ~300 tokens, one thread (estimate) | **~4 min** | ~53 min | — |
| Indexing 5,000 notes (estimate) | **~40 min** | ~9 h | — |

Truncating Qwen3 to 512 or 256 dimensions (Matryoshka) does not help: purity −0.023 and −0.030, translations −0.121 and −0.126 against granite.

**Why:** Qwen3 groups notes **by language** much more than granite (29 % of neighbours in the other language, against 49 %). In a mixed FR/EN vault, maps and clusters would start to split by language, the flaw that ruled out e5 in spike S2 (7 %), to a lesser degree. Its gains are on search, and they are small and uncertain on title queries.

**What is not tested** and could change the picture: free-text questions (Qwen3 is trained with instructions for retrieval, which title queries hardly use), long notes (it reads up to 32k tokens; we cut at 512), and other languages. If search by question became a priority, the right next step is a question benchmark on the reference vault (spec, section 8), with Qwen3 used **for queries and passages of the search only**, not for maps; its cost would remain.

## Follow-up: can Qwen3 be made to work?

Date 2026-11-28, same set and shipped path (`embed.wasm`, Q8 kernel, JS tokenizer). Queries always keep their retrieval instruction; every post-processing is applied to the documents and the queries alike, **for both models**, then the vectors are re-normalised. Scripts: `tokenize.mjs`, `run-ids.mjs` (documents with an instruction), `eval2.mjs` (all variants, `results-followup.json`).

### Verdict

**Yes, with one cheap correction.** **Qwen3 without instruction, truncated to 512 dimensions, with per-language centring** (language guessed from French and English stop words, no labels) beats granite with its own best correction (the same centring):

| | granite-r2 + lang-detect (384 d) | **Qwen3 512 d + lang-detect** | Qwen3 − granite (paired, 95 % interval) |
|---|--:|--:|--:|
| Topic purity@10 | 0.705 | **0.731** | **+0.027 [0.019, 0.041]** |
| Neighbours in the other language | 0.514 | 0.489 | — |
| Translation found (MRR) | 0.976 | **0.986** | +0.010 [−0.004, 0.024] (tie) |
| Title search, same language (MRR) | 0.989 | **1.000** | +0.011 [0.002, 0.021] |
| Title search, other language (MRR) | 0.854 | **0.912** | **+0.057 [0.028, 0.084]** |

It wins clearly on purity and on cross-language search, ties on translations, and loses nothing. The cost is unchanged: 13.6 times slower than granite on one thread, 660 MB of memory, 650 MB to download.

### 1. Instructions on the documents

| Qwen3 documents embedded with | dims | correction | purity@10 | other language | translation MRR | search MRR same / other |
|---|--:|---|--:|--:|--:|--:|
| no instruction | 1024 | none | 0.662 | 0.289 | 0.884 | 1.000 / 0.872 |
| "Identify the topic or theme of the given text" | 1024 | none | 0.788 | 0.095 | 0.230 | 0.906 / 0.675 |
| "Identify the main topic of the note, whatever its language" | 1024 | none | 0.789 | 0.115 | 0.313 | 0.913 / 0.697 |
| "Given a note, retrieve notes about the same topic" | 1024 | none | 0.676 | 0.261 | 0.947 | 1.000 / 0.886 |
| "Identify the main topic …, whatever its language" | 512 | lang-detect | **0.829** | 0.418 | 0.822 | 0.893 / 0.788 |
| "Given a note, retrieve notes about the same topic" | 512 | lang-detect | 0.728 | 0.494 | 0.988 | 1.000 / 0.916 |

- **Instructions are not the cause of the language grouping, they make it worse**: the topic instructions (MTEB clustering style) raise purity to 0.79 but group by language even more (10 % of neighbours in the other language), find translations badly (MRR 0.23 to 0.31) and hurt search, because instructed documents no longer match the retrieval queries. Saying "whatever its language" barely helps.
- Corrected for language, the topic instructions give the **best maps by far** (purity 0.83, against 0.73) but still lose translations (0.82) and search (0.79 across languages). They would only make sense as a **second vector for maps and clusters**, the uninstructed one serving search and related notes: twice the embedding cost.
- The symmetric retrieval instruction ("retrieve notes about the same topic") is equivalent to no instruction once corrected.

### 2. Language corrections (both models)

| model | dims | correction | purity@10 | other language | translation MRR | search MRR same / other | usable in the plugin |
|---|--:|---|--:|--:|--:|--:|---|
| granite | 384 | none | 0.686 | 0.488 | 0.975 | 0.991 / 0.849 | — |
| granite | 384 | lang-true | 0.705 | 0.514 | 0.976 | 0.990 / 0.854 | no (labels) |
| granite | 384 | **lang-detect** | **0.705** | 0.514 | 0.976 | 0.989 / 0.854 | yes |
| granite | 384 | mean | 0.703 | 0.490 | 0.972 | 0.990 / 0.850 | yes |
| granite | 384 | abtt-1 / abtt-2 | 0.659 / 0.614 | 0.488 / 0.494 | 0.976 / 0.973 | 0.990 / 0.850 | yes (worse) |
| Qwen3 | 1024 | lang-true | 0.726 | 0.474 | 0.989 | 1.000 / 0.912 | no (labels) |
| Qwen3 | 1024 | lang-detect | 0.726 | 0.474 | 0.989 | 1.000 / 0.909 | yes |
| Qwen3 | 1024 | mean | 0.685 | 0.184 | 0.917 | 1.000 / 0.892 | yes (worse) |
| Qwen3 | 1024 | abtt-1 | 0.720 | 0.458 | 0.986 | 1.000 / 0.910 | yes |
| Qwen3 | 1024 | abtt-2 | 0.695 | 0.479 | 0.989 | 1.000 / 0.911 | yes |
| Qwen3 | **512** | **lang-detect** | **0.731** | 0.489 | 0.986 | 1.000 / 0.912 | **yes** |
| Qwen3 | 256 | lang-detect | 0.713 | 0.497 | 0.985 | 1.000 / 0.899 | yes |

- **lang-true / lang-detect**: each vector minus the mean document vector of its language. The detector (French and English stop-word counts on the note's text) is right on 100 % of the documents; on the queries (short titles) it is undecided 90 % of the time, and those take the vault's mean. It reaches the upper bound of the true labels.
- **mean**: the vault's mean alone. It helps granite but **makes Qwen3 group by language more** (18 % in the other language): the mean of a bilingual vault is not the language direction.
- **abtt-D** (all-but-the-top, Mu and Viswanath 2018: mean and top D principal components removed): D = 1 nearly matches lang-detect for Qwen3 (the top component is the language) without any language list, but it **destroys topic structure for granite** (purity 0.66 at D = 1, 0.48 at D = 5), so it is not safe in general: in a single-language vault, the top component is a topic. D = 3 to 5 is worse for both.
- Truncation: 512 dimensions are as good as 1024 once corrected (purity 0.731 against 0.726), 256 lose a little (0.713).

For the plugin, **lang-detect** is the safe recipe: it needs a few dozen stop words per language, falls back to the vault's mean for undecided notes and queries, and in a vault with one language it is plain mean centring. The means are recomputed from the stored raw vectors at each analysis, so nothing is re-embedded when the vault changes.

### 3. Speed

| | one thread | six processes (machine shared, load 7 to 11) |
|---|--:|--:|
| granite, `embed.wasm` (Node) | 639 tok/s | — |
| granite, native (`--profile release-embed`, `target-cpu=native`) | 668 tok/s | 1,379 tok/s |
| Qwen3, `embed.wasm` (Node) | 47 tok/s | ~20 tok/s per process when 5 run alongside other loads |
| Qwen3, native, SSE2 path (opt-level 3) | 27.5 tok/s | — |
| Qwen3, native, `target-cpu=native` (AVX2) | 34 tok/s | 129 tok/s |

- Native gives nothing over wasm here: our x86 kernel is SSE2 (128-bit, like `simd128`), and for Qwen3's larger matrices the wasm path is faster (47 against 34 tok/s). An AVX2 or AVX-512 VNNI kernel could change that, but a community plugin cannot ship native binaries anyway.
- **wasm threads are feasible on desktop**: in Obsidian 1.15.1 (Electron 43, Chromium 150), `SharedArrayBuffer` and a shared `WebAssembly.Memory` are available in the window and in a blob Web Worker **although `crossOriginIsolated` is false** (checked in the running app); `hardwareConcurrency` is 6 here. Constraints: build `embed.wasm` with `+atomics,+bulk-memory` and a shared memory (nightly `-Z build-std` for `wasm32-unknown-unknown`, which threatens the reproducible build of decision D12, or another target); our own small thread pool (N workers instantiating the module on the same memory, rows of each matrix product split between them, `Atomics.wait` / `notify`), keeping **one 660 MB copy** of the model; a runtime check with a single-thread fallback, since Electron may restrict `SharedArrayBuffer` later and mobile WebViews require cross-origin isolation (so no threads, and no Qwen3, on mobile). Expected gain: 3 to 5 times on 6 cores (native processes scale 3.7 times here under load).

### 4. Indexing time with the recipe (Qwen3 512 d + lang-detect)

Notes of about 300 tokens (the S2 documents average about 290 Qwen3 tokens):

| | 500 notes | 5,000 notes |
|---|--:|--:|
| granite, one thread (today) | ~4 min | ~40 min |
| Qwen3, one thread | ~53 min | ~9 h |
| Qwen3, wasm threads on 6 cores (estimate, 3.5 to 5 times) | ~11 to 15 min | ~1.8 to 2.5 h |

Recommendation: **keep granite as the default and add per-language centring (lang-detect) to it now** (+0.019 purity, nothing lost, no cost). Offer Qwen3 512 d + lang-detect only as an opt-in "higher quality, slow" model on desktop, ideally once wasm threads exist; the second, instructed vector for maps (purity 0.83) doubles that cost and is not worth it before threads.

## What works (kept on the branch)

- **No republication**: the engine reads `Qwen/Qwen3-Embedding-0.6B-GGUF` @ `370f27d7550e0def9b39c1f16d3fbaa13aa67728`, `Qwen3-Embedding-0.6B-Q8_0.gguf` (639,150,592 B, SHA-256 `06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439`, Apache-2.0) **as it is**: llama.cpp tensor names, configuration from the `qwen3.*` metadata. The tokenizer is `tokenizer.json` of `Qwen/Qwen3-Embedding-0.6B` @ `97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3` (11,423,705 B, SHA-256 `def76fb086971c7867b829c23a26261e38d9d74e02139253b38aeb9df8b4b50a`); it appends `<|endoftext|>` itself, and `@huggingface/tokenizers` gives the same ids as Python on the 12 test inputs.
- **Download**: `https://huggingface.co/<repo>/resolve/<commit>/<file>` redirects to the Hugging Face CDN (`us.aws.cdn.hf.co`, `cas-bridge.xethub.hf.co` depending on the file and region), which answers `Range` requests with 206: the plugin's resumable, SHA-checked download works as with GitHub releases.
- **Parity**: against `transformers` float32 on the official safetensors (12 FR/EN inputs from 5 to 457 tokens, a query with its instruction), cosine ≥ 0.9989 with the Q8 kernel (native and wasm) and ≥ 0.9994 with `linear: 'f32'`.
- **Engine**: Qwen3 decoder (causal attention with grouped key heads, rotary positions, RMS normalisation of queries and keys, SwiGLU, last-token pooling), about 200 lines; `embed.wasm` grows from 783 to 826 KB. Commit `c4961d1` on `spike/s5-qwen3` of semantic-atlas-engine.

## What the plugin would need (if D14 were taken)

- A registry entry pinned by commit and SHA-256 (the values above), with `modelType: 'qwen3'`, `dims: 1024`, `pooling: 'last'`, query prefix `Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:` and no passage prefix.
- The network declaration: `huggingface.co` and its CDN hosts, shown in the download dialog.
- Desktop only (660 MB of memory per worker); a warning about indexing time (about an hour for 500 notes on one thread); the index is rebuilt (1024-d vectors, 2.7 times the storage of granite's).

## Reproduce

```sh
# Files (development only), in ~/.cache/semantic-atlas-spikes/hf/qwen3-embedding-0.6b:
#   the GGUF and tokenizer.json at the commits above; for the reference, also the official
#   model.safetensors and config files of Qwen/Qwen3-Embedding-0.6B @ 97b0c614.
cd ../semantic-atlas-engine-s5            # branch spike/s5-qwen3, built: ./scripts/build-wasm.sh, cd npm && npm run build
python3 scripts/make-qwen3-reference.py <dir> crates/embed/tests/fixtures/qwen3/reference.json
cargo test --release --test qwen3         # native parity
cd npm && npx vitest run tests/qwen3.test.ts   # wasm parity and tokenizer
# Back here:
node bench.mjs                                      # speed, memory (bench.json)
for s in 0 1 2 3; do node embed.mjs qwen3 $s 4 & done; node embed.mjs granite-r2 0 1; wait
node eval.mjs                                       # quality (results.json)
# Follow-up: documents with an instruction, then every correction for both models
node tokenize.mjs qwen3 i1 5 $'Instruct: Identify the topic or theme of the given text\nQuery: '   # same for i2, i3
for s in 0 1 2 3 4; do node run-ids.mjs qwen3 i1-$s & done; wait
node eval2.mjs                                      # results-followup.json
# Native speed: cargo build --profile release-embed -p semantic-atlas-embed --example embed_jsonl (engine branch)
```

`vectors/` (16 MB) is not versioned. The speeds of `bench.json` were measured on a shared machine (load average 2.7 to 4.0); the S2 embedding runs (4 processes in parallel, load 5 to 9) are not used for speed.
