# Spike S5: Qwen3-Embedding-0.6B from Hugging Face (decision D14)

Date 2026-11-28. Can the engine run **Qwen3-Embedding-0.6B** straight from Qwen's official GGUF on Hugging Face, without republishing anything, and is it worth it compared with granite-r2? Every number below was measured with the engine of branch `spike/s5-qwen3` of semantic-atlas-engine (`embed.wasm`, Q8 kernel, JS tokenizer), on the S2 set (480 Wikipedia introductions, FR + EN, 720 title queries).

## Verdict

**Feasible, but not worth it: D14 is not recommended.** The engine runs the official file as it is, and its vectors match the reference. But on our set, Qwen3 is **worse on the measures that drive maps and clusters**, no better on search, **13.6 times slower**, and **6 times heavier** to download and keep in memory.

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
```

`vectors/` (16 MB) is not versioned. The speeds of `bench.json` were measured on a shared machine (load average 2.7 to 4.0); the S2 embedding runs (4 processes in parallel, load 5 to 9) are not used for speed.
