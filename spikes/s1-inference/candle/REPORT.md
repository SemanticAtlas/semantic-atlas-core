# Spike S1 / Candle track: multilingual sentence embeddings with Candle in WebAssembly

Date 2026-11-27. Everything below was measured on the development machine. Things not measured are listed under "Open risks".

## Verdict

Candle passes the success criterion for both models.

- **Size**: 274,317 B gzip -9, against a 1.5 MB target.
- **Parity**: min cosine vs fp32 is 0.9999999999996 (e5-small) and 0.9999999999993 (granite-r2).
- **Reproducible**: two clean builds give the same SHA-256.
- **Condition 1**: granite-r2 needs our own ModernBERT code. Stock candle-transformers 0.11.1 gives 0.748, because it ignores the `silu` activation (see the repository's [`upstream-bugs.md`](../../../upstream-bugs.md)).
- **Condition 2**: speed has to be compared with ORT Web on the same machine under similar load. The machine was heavily loaded during these runs.
- **About 100 MB downloads**: our Q8_0 GGUF files are 103.6 MB (granite) and 125.8 MB (e5). They reach cosine ≥ 0.99967 vs fp32, much better than the ONNX int8 exports (0.9277 / 0.9936).

## Versions

- candle-core, candle-nn, candle-transformers 0.11.1 (no default features; candle-transformers only with the `upstream` feature)
- gemm 0.19.0, safetensors 0.8.0, half 2.7.1, rayon 1.12.0
- rustc and cargo 1.98.1, wasm-bindgen 0.2.130 (crate and CLI), binaryen version_133 (SHA-256 checked)
- Node v24.7.0, npm 11.5.1, @huggingface/tokenizers 0.2.0
- Reference: Python tokenizers 0.23.3, onnxruntime 1.32.0
- Wasm features: bulk-memory, multivalue, mutable-globals, nontrapping-fptoint, reference-types, sign-ext, simd128. No threads, no relaxed-simd.
- The module imports 3 functions from its JS glue. The getrandom code is removed by LTO.

## 1. Architecture support in candle-transformers 0.11.1

**BERT** (`bert.rs`) is complete for e5-small. Measured cosine 1.000000.

**XLM-RoBERTa** (`xlm_roberta.rs`) is present but not needed, because e5-small is `model_type: "bert"`.

**ModernBERT** (`modernbert.rs`) has these parts:
- rotary embeddings with separate global and local theta;
- the gated MLP;
- alternating global and sliding-window (±local_attention/2) attention;
- layer norms without bias, and no attention norm on layer 0.

What is missing or wrong:
- **(a) `hidden_activation` is ignored**: GELU is hard-coded at line 172, while granite-r2 uses SiLU (SwiGLU). Measured min 0.748, mean 0.828. Forcing our code to GELU reproduces candle's output (cosine 0.9999998), so the activation is the only cause.
- **(b) Tensor names**: candle expects a `model.` prefix that this checkpoint does not have.
- **(c) Bias flags**: `norm_bias`, `attention_bias` and `mlp_bias` are never read (they are false here, so no effect).
- **(d) No unpadding**: irrelevant for batch 1. Rope tables are precomputed for 32,768 positions.

Our own encoders (`src/models.rs`, about 400 lines on candle-core and candle-nn) send every linear layer through `QMatMul`, so the same code runs in f32 or Q8_0.

## 2. Crate

- **API**: `new Embedder(weightsBytes, configJson, optionsJson)`, then `embed(Uint32Array)` returns the pooled, L2-normalised vector. Also `maxTokens()` and `memoryBytes()`.
- **Options**: `pooling` (cls or mean), `format` (safetensors or gguf), `quantize` (Q8_0 at load), `f32_linear` (Q8_0 linear weights converted to f32 at load, embedding table kept in Q8_0), `engine` (own or upstream).
- **Native tools**: `convert` turns safetensors into GGUF (Q8_0 for linear weights and the word-embedding table, f32 for the rest; deterministic). `native_embed` runs the same engine without WASM.
- **Tokenizer**: JS `@huggingface/tokenizers` with `new Tokenizer(json, {})`. Ids match Python on 30 of 30 items for both models.
- **Profiles**: z, s and 3, each with `lto`, `codegen-units=1`, `panic=abort`, then wasm-opt -Oz / -Os / -O3.
- **Stripping**: cargo uses `strip = false`, because otherwise wasm-bindgen cannot detect the wasm features. wasm-opt strips instead, and the result is the same size.

## 3. Sizes, build time, reproducibility, weights

| build | opt | raw .wasm | gzip -9 | brotli 11 | base64(gzip) | glue (gzip) | cargo s | bindgen+opt s |
|---|---|--:|--:|--:|--:|--:|--:|--:|
| release | z | 1,015,295 | 274,317 | 204,378 | 365,756 | 10,712 (2,808) | 112–186 | 9–12 |
| release-s | s | 1,339,950 | 321,722 | 229,012 | 428,964 | 10,712 | 286 | 29 |
| release-o3 | 3 | 1,823,053 | 456,328 | 305,201 | 608,440 | 10,712 | 564 | 43 |
| z + upstream models | z | 1,170,043 | 313,461 | 232,837 | 417,948 | 10,712 | 341 | 19 |

- **main.js budget**: base64(gzip) 366 KB, plus 11 KB of glue, plus 37 KB of tokenizer JS. That is about 0.41 MB of the 3 MB budget.
- **Build times**: inflated, because the load average was 20–38.
- **Reproducibility**: `CLEAN=1` builds in two different target directories produced the same `.wasm` (SHA-256 `2197122fd9cb37bee9584013927e9c0130bdf50ccbc8d712616f41426803d774`) and the same JS glue (`dc20364209c4…`).
  - `build.sh` makes this possible with `--locked`, `--remap-path-prefix`, and pinned wasm-bindgen and binaryen.
  - Checked on this machine only.
  - `Cargo.lock` is not covered by the repository's gitallow rules yet.

Weights:
- **e5-small**: 470,641,600 B, F32 (277 MB with gzip -6). 82 % of the parameters are the 250,037 × 384 embedding table.
- **granite-r2**: 194,889,568 B, BF16 (154 MB with gzip -6). 71 % of the parameters are the embedding table.
- **Our GGUF Q8_0 files**: e5 125,781,440 B (SHA-256 f9158c1c…), granite 103,564,032 B (SHA-256 13c5ae41…).
- **Quantized paths in wasm32**: candle's GGUF reader, the Q8_0 matmul (simd128) and the Q8_0 embedding lookup all work. Quantizing at load gives the same values as the GGUF file.
- **Q4 and K-quant formats**: candle has them, but they were not tried.

## 4. Node 24 results

**Method**:
- Each configuration runs in its own Node process.
- Tokenization is done in JS and checked against the Python ids.
- WASM bytes and weights are passed directly, with no network, and there is one warm-up call.
- Each item is run 3 times (1 time for full Q8_0 and upstream), and the median per item is kept.
- Median and p95 are over the 29 items other than "long". The median length is 26 tokens for e5 and 20 for granite.
- Tokens per second is the total kept tokens (e5 1,204; granite 1,065) divided by one pass.
- CPU time is shown in brackets.
- **Load warning**: load average was 10–21, which means about ±40 % noise. Parity and memory are not affected.

| build | model | weights | download MiB | cos fp32 min / mean | cos vs q8-ref min | median ms (cpu) | p95 | 512-tok ms (cpu) | tok/s | load ms | wasm MiB | maxRSS MiB |
|---|---|---|--:|---|--:|--:|--:|--:|--:|--:|--:|--:|
| z | e5 | f32 | 449 | 1.000000 / 1.000000 | 0.9936 | 70 (70) | 103 | 2058 (2054) | 300 | 380 | 900 | 1654 |
| z | e5 | q8-emb+f32-lin | 120 | 0.999930 / 0.999950 | 0.9937 | 111 (106) | 157 | 2841 (2690) | 201 | 147 | 316 | 806 |
| z | e5 | q8_0 | 120 | 0.999830 / 0.999870 | 0.9935 | 181 (175) | 254 | 3732 (3656) | 139 | 169 | 316 | 789 |
| z | granite | f32 | 186 | 1.000000 / 1.000000 | 0.9277 | 133 (124) | 177 | 3846 (3030) | 141 | 670 | 637 | 1072 |
| z | granite | q8-emb+f32-lin | 99 | 0.999870 / 0.999934 | 0.9271 | 79 (80) | 129 | 2555 (2540) | 222 | 187 | 270 | 627 |
| z | granite | q8_0 | 99 | 0.999667 / 0.999818 | 0.9279 | 150 (148) | 266 | 5340 (5065) | 107 | 97 | 242 | 567 |
| O3 | e5 | f32 | 449 | 1.000000 / 1.000000 | 0.9936 | 86 (91) | 157 | 2500 (2468) | 223 | 377 | 899 | 1668 |
| O3 | e5 | q8-emb+f32-lin | 120 | 0.999930 / 0.999950 | 0.9937 | 107 (117) | 162 | 2876 (2656) | 217 | 133 | 333 | 817 |
| O3 | e5 | q8_0 | 120 | 0.999830 / 0.999870 | 0.9935 | 192 (194) | 267 | 4473 (4321) | 124 | 145 | 333 | 777 |
| O3 | granite | f32 | 186 | 1.000000 / 1.000000 | 0.9277 | 94 (98) | 137 | 2948 (2840) | 185 | 363 | 637 | 1065 |
| O3 | granite | q8-emb+f32-lin | 99 | 0.999870 / 0.999934 | 0.9271 | 130 (108) | 170 | 3926 (3450) | 144 | 212 | 266 | 626 |
| O3 | granite | q8_0 | 99 | 0.999667 / 0.999818 | 0.9279 | 175 (166) | 256 | 5557 (5390) | 104 | 95 | 247 | 582 |
| s | e5 | f32 | 449 | 1.000000 / 1.000000 | 0.9936 | 123 (119) | 177 | 2522 (2498) | 201 | 322 | 899 | 1659 |
| s | granite | f32 | 186 | 1.000000 / 1.000000 | 0.9277 | 77 (82) | 123 | 2943 (2814) | 202 | 407 | 637 | 1077 |
| z+upstream | e5 | upstream f32 | 449 | 1.000000 / 1.000000 | 0.9936 | 138 (111) | 277 | 3923 (2687) | 149 | 731 | 899 | 1722 |
| z+upstream | granite | upstream f32 | 186 | **0.748213 / 0.827823** | 0.7529 | 100 (99) | 162 | 3454 (3466) | 165 | 580 | 583 | 998 |

Best of 3 interleaved runs (`--repeat 3`, load average 12–38): O3 is not consistently faster than z.

| model | weights | z best median / 512-tok / tok/s | O3 best median / 512-tok / tok/s |
|---|---|---|---|
| e5 | f32 | 109 ms / 2557 ms / 216 | 77 ms / 2430 ms / 241 |
| e5 | q8-emb+f32-lin | 77 ms / 2183 ms / 268 | 99 ms / 3395 ms / 192 |
| granite | f32 | 80 ms / 2776 ms / 207 | 229 ms / 5803 ms / 85 |
| granite | q8-emb+f32-lin | 87 ms / 2575 ms / 219 | 126 ms / 5135 ms / 113 |

**Other measurements**:
- **Parity across profiles**: min cosines are identical to 16 digits for z, s and 3.
- **Q8_0, WASM vs native**: WASM 0.99983 against native 0.99968 (different SIMD kernels).
- **Memory**: WASM memory equals the peak during load and never shrinks. f32 needs the file plus the tensors (e5 900 MiB). Inference adds no growth.
- **Memory limit**: the module declares 17 pages with no maximum. Node 24 grows to 65,536 pages (4 GiB), checked.
- **Startup**: `initSync` takes 5–25 ms.
- **Profile**: 79 % gemm simd128 kernel, 7.5 % `expf` (scalar), about 3 % `erf`. That is about 13–16 GFLOP/s in the quietest runs. Wasm SIMD has no fused multiply-add, so the work is compute-bound.

## 5. Reproduce

```sh
cd spikes/s1-inference/candle
./build.sh tools && ./build.sh models && ./build.sh
PROFILE=release-o3 ./build.sh
PROFILE=release-s ./build.sh
FEATURES=upstream ./build.sh
CLEAN=1 TARGET_DIR=$PWD/target/repro-a OUT=$PWD/out/repro-a ./build.sh   # then the same with repro-b
npm ci
node bench.mjs --tokenizer-only
node --expose-gc bench.mjs
node --expose-gc bench.mjs --repeat 3 '^(release|release-o3) .* (f32|q8-emb\+f32-linear)$'
python3 tables.py
```

## Problems met

1. The candle ModernBERT activation bug (see the repository's [`upstream-bugs.md`](../../../upstream-bugs.md)).
2. Tensor names have no `model.` prefix.
3. `getrandom` needs a backend on wasm32-unknown-unknown (0.3 needs a `--cfg` flag and the `wasm_js` feature; 0.4 needs the feature). LTO removes it in the end.
4. wasm-bindgen warns about features when cargo strips the binary, so stripping moved to wasm-opt.
5. `/tmp` (a tmpfs) was full, so the first `cargo install` failed. `build.sh` now uses `TMPDIR=out/tmp`.
6. `bc` is not installed, so `build.sh` uses awk.
7. Machine load made timings noisy. CPU time, the load average and interleaved repeats were added.

## Open risks / not measured

- **iOS and WebKit**: not tested. SIMD needs iOS 16.4 or later. Phone memory limits rule out the f32 path (900 MiB). The GGUF paths (242–333 MiB) are the candidates. Loading tensor by tensor, or terminating the worker after loading, would cut the peak.
- **Blob workers and CSP**: not tested. `initSync({ module: bytes })` needs no fetch. Embedding is synchronous, 2–4 s for 512 tokens, so it needs a Worker. A strict CSP must allow wasm compilation.
- **Speed vs ORT Web**: not measured here.
- **Not tested**: reproducibility across machines, batching or padding, and Q4 quality.
- **Hosting**: our GGUF files would need hosting with a pinned SHA-256.
- **Candle**: the 0.x API may change.
