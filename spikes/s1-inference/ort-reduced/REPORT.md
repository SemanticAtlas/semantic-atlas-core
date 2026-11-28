# Spike S1, track "ORT reduced": reduced-operator ONNX Runtime Web inside an Obsidian `main.js`

Status: done, 2026-11-28. Every number below was measured on the build machine; nothing is estimated unless the text says so.

## Verdict

**The success criterion is met by a minimal build, and missed by the plain reduced-operator build.**

| criterion | A: reduced ops, ONNX models, MinSizeRel | **M-rel: minimal build, ORT-format models, Release** |
|---|---|---|
| WASM gzip ≤ 1.5 MB | **no**: 1,640,395 B | **yes**: 850,436 B |
| `main.js` ≤ 3 MB (ORT JS + base64(gzip(wasm)), measured) | yes: 2,257,726 B | **yes: 1,203,841 B** |
| embeddings equal to stock onnxruntime-web 1.31.1 | yes, identical at 7 decimals on all 30 texts × 2 models | yes, identical at 7 decimals on all 30 texts × 2 models |
| cosine ≥ 0.999 vs the Python q8 reference | **no** (e5 min 0.9966, granite min 0.9831) | **no** (same numbers) |
| speed vs stock | about 3× slower (`-Os`) | about the same as stock |
| reproducible (two clean builds, two different directories) | not tested at the final flags | **yes, byte-identical** |

- **Recommended build: M-rel.**
  - Flags: `--minimal_build extended`, `--include_ops_by_config ops-minimal.config --enable_reduced_operator_type_support`, `--config Release`, SIMD, no threads, API-level exception catching.
  - WASM: 2,700,609 B raw, 850,436 B gzip, 593,061 B brotli, 1,133,916 B as base64(gzip).
  - A complete `main.js` (ORT JS, inlined emscripten glue, embedded WASM) is 1,203,841 B. It was loaded with `require()` and produced embeddings without any network access.
  - Still to add: the plugin code and the 35,760 B tokenizer.
- **The trade-off**: the models must ship as `.ort` files (ORT flatbuffer format). They are converted offline from the pinned ONNX files with ORT's own `convert_onnx_models_to_ort.py`. Model files are data, so this fits the rule that weights may be downloaded. A minimal build cannot load `.onnx` files.
- **No WebAssembly ORT can meet the 0.999-vs-Python-q8 criterion, stock included.**
  - The WASM engine reproduces Python's **fp32** results to cos ≥ 0.9999999999996.
  - With the int8 models, two correct int8 implementations disagree, and so do two optimisation levels inside Python ORT itself (e5: min 0.9962).
  - Judge q8 parity in two ways instead. First, identical to stock onnxruntime-web, which holds. Second, cosine vs fp32 equal to what Python q8 gets, which also holds: e5 0.9936/0.9963 and granite 0.9277/0.9627, for both Python and WASM. See §5.
- **Do not use MinSizeRel for shipping.** `-Os` turns off clang's loop vectoriser, and inference becomes about 3× slower (e5: 197 vs 688 tok/s, median of 4 interleaved runs). The Release build costs about +227 KB of gzip and is still far below the limit.

## 1. Versions and provenance

| item | value |
|---|---|
| ONNX Runtime | tag `v1.31.1` = branch `rel-1.31.1`, commit `6af1a932e2286d5c58166085d24c68783033edee` (2026-10-23, "1.31.1 version bump and cherry pick"), `VERSION_NUMBER` 1.31.1 |
| source location | `github.com/microsoft/onnxruntime` returned HTTP 404 (web and API) on 2026-11-27. So did `microsoft/onnxruntime-genai`; other `microsoft/*` repos worked. The source was cloned from `github.com/ROCm/onnxruntime` (branch `rel-1.31.1`), and the commit hash was checked to be the same in 5 independent forks: ROCm, duaneking, juanecito, CSkmd and varyagnord. As a further check, the `ort.wasm.min.mjs` built from this tree is byte-identical to npm `onnxruntime-web@1.31.1` (sha256 `c21d9c32…6098234`). |
| submodules | `cmake/external/onnx` 2bb50465, `cmake/external/emsdk` c0bb220c |
| emsdk / emcc | 4.0.23 (`emcc 4.0.23 (7a5d93b5…)`, clang 22.0.0git 5243501c), the default in `build_args.py` at that commit |
| cmake | 3.31.6 from pip in `build/venv` (ORT 1.31 needs ≥ 3.28; the system cmake is 3.25) |
| Python, build venv | 3.12; onnxruntime 1.31.1 (only for the config and `.ort` tools), onnx 1.23.2, flatbuffers 25.12.19 |
| Python, reference | `../.venv`: onnxruntime 1.32.0, tokenizers 0.23.3 |
| Node / npm | v24.7.0 / 11.5.1 |
| JS dependencies | onnxruntime-web 1.31.1 (stock baseline), @huggingface/tokenizers 0.2.0 |
| machine | Intel Pentium Gold 8505 (6 threads, AVX2 + AVX-VNNI), 31 GB RAM. Shared with other jobs: load average 4–47 during builds and about 4–9 during benchmarks. |

## 2. Operators (`make_ops_config.py`)

The ops come from ORT's own tools:
- `create_reduced_build_config.py` reads the ONNX graph.
- `convert_onnx_models_to_ort.py --enable_type_reduction` reads the same graph after ORT's `all`-level optimisations. This step matters because the session applies those fusions at load time.

| model (q8) | ops in the ONNX graph | ops after ORT optimisation | union |
|---|---|---|---|
| e5-small (opset 11) | 22: Add, Cast, Concat, Constant, DequantizeLinear, Div, DynamicQuantizeLinear, Erf, Gather, MatMul, MatMulInteger, Mul, Pow, ReduceMean, Reshape, Shape, Slice, Softmax, Sqrt, Sub, Transpose, Unsqueeze | 19: Add, Cast, DequantizeLinear, DynamicQuantizeLinear, Gather, LayerNormalization, MatMul, Mul, Reshape, Shape, Slice, Softmax, Sub, Transpose, Unsqueeze; com.microsoft: DynamicQuantizeMatMul, FusedMatMul, Gelu, MatMulIntegerToFloat | 27 |
| granite-r2 (opset 18) | 34: Abs, Add, Cast, Concat, Constant, ConstantOfShape, Cos, DequantizeLinear, Div, DynamicQuantizeLinear, Equal, Expand, Gather, LayerNormalization, LessOrEqual, MatMul, MatMulInteger, Mul, Neg, Not, Range, Reshape, Shape, Sigmoid, Sin, Slice, Softmax, Split, Sqrt, Squeeze, Sub, Transpose, Unsqueeze, Where | 30: the same list minus Constant, ConstantOfShape, DynamicQuantizeLinear, MatMulInteger, Not and Sigmoid, plus com.microsoft: DynamicQuantizeMatMul, QuickGelu | 36 |
| both models | | | 42 (domain:op pairs) |

Config files (all regenerated byte-identically by `./build.sh config`):
- `ops.config`: union of both models, no per-op types, plus `!globally_allowed_types;bool,float,int8_t,uint8_t,int32_t,int64_t`. Used by variants A and X.
- `ops-e5.config` and `ops-granite.config`: the same scheme for one model. Used by variants E and G.
- `ops-typed.config`: per-op types from the optimised graphs, plus the raw-graph ops without types. Used by variant T.
- `ops-minimal.config`: the typed ops of the two converted `.ort` models. Used by variant M.
- `ops-noreduce.config`: the op union with no type reduction. Not built.
- `ops-per-model.json`: the op lists above.

## 3. Build

`build.sh` holds the exact steps. `./build.sh recommended` builds the shipping variant; `./build.sh all` builds everything below. The core command is:

```
python tools/ci_build/build.py --build_dir build/wasm-<v> --config MinSizeRel|Release \
  --build_wasm --enable_wasm_simd \
  --enable_wasm_api_exception_catching \
  [--minimal_build extended] \
  --disable_ml_ops --disable_generation_ops \
  --disable_types string float4 float8 optional sparsetensor \
  --include_ops_by_config <ops*.config> --enable_reduced_operator_type_support \
  --compile_no_warning_as_error \
  --cmake_extra_defines "CMAKE_C_FLAGS=-ffile-prefix-map=<src>=/ort -ffile-prefix-map=<bdir>=/build" "CMAKE_CXX_FLAGS=<same>" \
  --skip_submodule_sync --skip_tests --parallel 4 --target onnxruntime_webassembly
```

Notes on the flags:
- There is no `--enable_wasm_threads` and no JSEP/WebGPU.
- `--enable_wasm_api_exception_catching` is what the official web Release build uses. Variant X uses `--disable_wasm_exception_catching` instead.
- `--minimal_build extended` is used by variant M only.

The matching JS is built from `js/web` in the same tree:
1. Our `ort-wasm-simd.{wasm,mjs}` are copied into `js/web/dist` under the name `ort-wasm-simd-threaded.*`, because that is the name `js/web` imports.
2. `npm run build` is run.
3. We use `dist/ort.wasm.bundle.min.mjs`, which is the ORT JS API with the emscripten glue inlined.

Variants:
- A: both models, `ops.config`.
- E: e5-small only.
- G: granite only.
- T: both models, per-op types.
- X: A without any exception catching.
- M: minimal build with `.ort` models, built as M-pm (MinSizeRel) and M-rel (Release).

## 4. Results

### 4.1 Sizes

Bytes. gzip = zlib level 9, brotli = quality 11. "JS bundle" is `ort.wasm.bundle.min.mjs` (ORT JS + glue). "glue" is the emscripten `.mjs` alone.

| variant | config | wasm raw | gzip -9 | brotli | base64(gzip) | JS bundle raw / gzip | glue | main.js (measured) |
|---|---|---|---|---|---|---|---|---|
| stock npm 1.31.1 (threaded) | Release | 14,848,852 | 3,792,479 | 2,449,236 | 5,056,640 | 77,024 / 25,667 | 24,738 | 5,134,183 |
| A: both models | MinSizeRel | 5,115,927 | 1,640,395 | 1,162,488 | 2,187,196 | 70,084 / 22,737 | 17,100 | 2,257,726 |
| E: e5 only | MinSizeRel | 5,016,602 | 1,619,354 | 1,148,372 | 2,159,140 | 70,084 / 22,738 | 17,100 | not measured |
| G: granite only | MinSizeRel | 5,035,703 | 1,617,577 | 1,145,947 | 2,156,772 | 70,084 / 22,736 | 17,100 | not measured |
| T: both, per-op types | MinSizeRel | 5,098,227 | 1,637,800 | 1,162,345 | 2,183,736 | 70,084 / 22,737 | 17,100 | not measured |
| X: A without exception catching | MinSizeRel | 4,953,109 | 1,607,990 | 1,142,808 | 2,143,988 | 65,470 / 21,801 | 12,395 | not measured |
| M-pm: minimal | MinSizeRel | 1,835,571 | 623,035 | 465,282 | 830,716 | 69,428 / 22,663 | 16,401 | 900,588 |
| **M-rel: minimal** | **Release** | **2,700,609** | **850,436** | **593,061** | **1,133,916** | 69,479 / 22,675 | 16,461 | **1,203,841** |

How the main.js column was measured (`make_mainjs.mjs`):
- esbuild bundles the variant's `ort.wasm.bundle.min.mjs` with the WASM as a base64(gzip) string.
- At runtime the WASM is inflated with `DecompressionStream('gzip')` and passed as `env.wasm.wasmBinary`.
- The output is minified CommonJS, like an Obsidian `main.js`.
- A, M-pm and M-rel were loaded with `require()` and run in Node with `fetch` disabled.
- The tokenizer is not included; the minified `@huggingface/tokenizers` bundle is 35,760 B.

A, E, G, T and X were built before the `-ffile-prefix-map` fix (§6.6). They contain 319 absolute path strings, about 52 KB raw. M-pm and M-rel contain none.

**Build times.** Wall clock on the shared machine, so only indicative.

| build | jobs | time |
|---|---|---|
| A, clean | 4 | 3,367 s until the post-build step failed (§6.4), then 202 s to re-link |
| E, G, T, X, incremental in A's build tree | 4 | 541 s, 715 s, 1,046 s, 470 s |
| M-pm, two clean builds run in parallel | 3 each | 3,099 s and 3,100 s |
| M-rel, two clean builds | 5 | 1,279 s and 1,196 s |
| js/web build | | about 10 s |

**Where the size goes in A.** Measured with `wasm_sizes.py` on a re-link with `--enable_wasm_profiling`. The binary holds 4.13 MB of code and 0.95 MB of data. Code by component:

| component | share of code |
|---|---|
| ORT framework, session and graph | 27.5 % |
| CPU kernels | 13.8 % |
| ONNX op schemas | 13.8 % (one 278 KB function registers every ONNX and contrib schema in `Environment::Initialize`) |
| graph optimisers | 10.2 % |
| libc / libc++ | 9.5 % |
| other ONNX code (shape inference, function bodies) | 7.4 % |
| abseil | 4.6 % |
| protobuf | 2.1 % |
| MLAS | 0.7 % |

Once the op list is reduced, the kernels are no longer what costs bytes: E, G and T each save 100 KB raw or less. The cost is the ONNX-format machinery (schemas, shape inference, protobuf, optimisers), and only `--minimal_build` removes it.

### 4.2 Parity

Both q8 models, 30 items: 26 texts (including the "long" item of 2,106 granite / 2,429 e5 tokens) and 4 queries. Every engine gives the same figures: stock, A, E, G, T, X, M-pm and M-rel, in every run.

| model | token ids equal Python `tokenizers` | truncation flag and token count equal reference | cos vs Python q8 ref, min / mean | cos vs Python fp32 ref, min / mean | vs stock onnxruntime-web |
|---|---|---|---|---|---|
| e5-small | 30/30 | 30/30 (long item: 2,429 tokens, truncated) | 0.996605 / 0.999207 | 0.993581 / 0.996345 | all 30 embeddings identical at 7 decimals |
| granite-r2 | 30/30 | 30/30 (long item: 2,106 tokens, truncated) | 0.983122 / 0.997506 | 0.927680 / 0.962664 | all 30 embeddings identical at 7 decimals |

Context measurements:

| comparison | result |
|---|---|
| stock web, fp32 models vs the Python fp32 reference | e5 min 0.9999999999997, granite min 0.9999999999996: the WASM engine itself is exact |
| Python ORT 1.32 q8 with `ORT_DISABLE_ALL` or `BASIC` vs the reference (computed with `ENABLE_ALL`) | e5 min 0.99619, mean 0.99967 (granite: 0.9999997). Python against itself already breaks the 0.999 bar for e5. |
| stock web q8 with `graphOptimizationLevel: 'disabled'` | e5 min 0.99608, mean 0.99906 |
| Python q8 vs Python fp32 | e5 0.9936 / 0.9964, granite 0.9277 / 0.9625; WASM q8 vs fp32 gives the same values |

The per-text cosines are discrete: many texts give exactly 1.0000 and a few drop to 0.98–0.99. In those texts, tiny float differences change the rounding of a dynamically quantised activation; the exp/erf/softmax code differs between x86 MLAS and wasm MLAS. The granite int8 export is very lossy (0.93 vs fp32), so it amplifies these flips. This is int8 noise, not a build defect: the reduced and minimal builds are bit-for-bit equal to stock.

### 4.3 Speed and memory

Setup: Node 24, one thread, `wasmBinary` passed as an ArrayBuffer, `fetch` disabled.
- Runs were interleaved (stock, M-rel and M-pm alternated): 3 rounds of 3 repetitions, plus 1 final round of 5 repetitions.
- Per-text time is the median of the repetitions. Each cell shows the median of the 4 runs, with the range in brackets.
- Latency = tensor creation + `session.run` + pooling; tokenisation is excluded.
- Throughput = sum of used tokens / sum of per-text medians.

| engine | model | tok/s | latency median (ms) | p95 (ms) | 512-token item (ms) | 1st session create, incl. WASM compile (ms) | 2nd session create (ms) | peak RSS (MB) |
|---|---|---|---|---|---|---|---|---|
| stock | e5-small | 808 [467–827] | 47 [28–50] | 74 [43–75] | 1,234 [719–1,240] | 909 [722–1,990] | 261 | 1,145 |
| **M-rel** | e5-small | 688 [528–775] | 32 [29–33] | 71 [58–74] | 1,221 [738–1,250] | 440 [354–498] | 133 | 826 |
| M-pm | e5-small | 197 [191–334] | 123 [72–127] | 199 [115–201] | 2,864 [1,673–2,914] | 523 [337–583] | 150 | 801 |
| stock | granite-r2 | 658 [369–670] | 32 [28–51] | 70 [50–85] | 1,120 [837–1,473] | 1,278 [766–1,413] | 612 | 1,011 |
| **M-rel** | granite-r2 | 647 [389–673] | 43 [27–46] | 73 [45–80] | 1,064 [829–1,421] | 519 [429–847] | 205 | 666 |
| M-pm | granite-r2 | 196 [153–233] | 95 [81–113] | 229 [173–231] | 3,433 [2,376–3,471] | 543 [446–595] | 348 | 636 |

Best-of-4 times for the 512-token item:

| engine | e5-small | granite-r2 |
|---|---|---|
| stock | 719 ms | 837 ms |
| M-rel | 738 ms | 829 ms |
| M-pm | 1,673 ms | 2,376 ms |

M-rel is within noise of stock. It also creates sessions faster and peaks about 320–350 MB lower in RSS. Likely reasons are the smaller binary, no ONNX/protobuf parsing and the stock threaded build's shared memory, but this was not isolated. RSS covers the whole Node process: the model buffer (98–118 MB), the tokenizer JSON (17–25 MB) and the WASM heap.

Latency by token count, from the first run (`out/bench-results-run1.json`; the machine was busier):

| engine | model | ≤10 tokens | 11–20 | 21–30 | 31–60 | 512 |
|---|---|---|---|---|---|---|
| stock | e5-small | 11 ms | 19 ms | 30 ms | 35 ms | 731 ms |
| A | e5-small | 45 ms | 76 ms | 130 ms | 170 ms | 2,791 ms |
| M-pm | e5-small | 33 ms | 62 ms | 79 ms | 101 ms | 1,871 ms |
| stock | granite-r2 | 23 ms | 43 ms | 57 ms | 81 ms | 1,522 ms |
| A | granite-r2 | 44 ms | 115 ms | 158 ms | 233 ms | 3,760 ms |

All the MinSizeRel builds (A, E, G, T, X, M-pm) are 2.5–4× slower than stock. Tokenising all 30 texts with `@huggingface/tokenizers` takes 35–69 ms in total.

### 4.4 Reproducibility

| build | result |
|---|---|
| M-rel (Release, final flags): clean builds in two different directories | byte-identical; wasm sha256 `2e1c45e05cfd30b93cdb3d7fc7b8f795be2e8d1605a9a72790298f4347051c14`, glue `.mjs` sha256 `5a7cc75d…1f97` |
| M-pm (MinSizeRel, final flags): clean builds in two different directories | byte-identical; wasm sha256 `664392a2…cfc3f12` |
| M before the path fix: incremental build vs clean build at the same path | byte-identical (`3722cbe2…7540`), but the binary still contained absolute paths |
| js/web bundle, built twice | byte-identical |
| ops config generation, run twice | all 7 files byte-identical |
| `.ort` model conversion, run twice | not byte-identical: 1,533 bytes differ, all in the first 2.4 KB (the kernel-type-string table, written in hash-map order). Weights and graph are identical, and both files give the same embeddings. Pin the `.ort` files by SHA-256. |

A, E, G, T and X were not rebuilt with the final flags. Their only path-dependent content is the `__FILE__` strings that the prefix map removes.

## 5. Reading the parity criterion

The criterion "cos ≥ 0.999 vs the Python ORT embeddings of the same q8 model" assumes that int8 inference is deterministic across implementations. It is not.
- Python ORT on x86 and ORT WebAssembly produce different low-order float bits.
- `DynamicQuantizeLinear` then rounds some activations differently, and those flips propagate through the network.

The evidence:
- In fp32 the WASM engine matches Python to 1e-12.
- In q8, Python against itself at another optimisation level already drops to 0.9962.
- Stock onnxruntime-web and every one of our builds give exactly the same q8 embeddings.

Proposed replacement criterion for q8:
1. The build's embeddings equal stock onnxruntime-web of the same version. Measured: identical.
2. The cosine vs fp32 is no worse than Python q8 vs fp32. Measured: equal to 4 decimals.
3. Optional: a retrieval-level check, such as rank agreement on the cross-lingual pairs. Not done here.

## 6. Problems met and how they were solved

1. **The Microsoft ORT repository returned 404.** A fork verified by commit hash was used (§1). `ORT_REMOTE` in `build.sh` can point back to Microsoft.
2. **cmake 3.25 is too old.** ORT 1.31 needs 3.28 or later; cmake 3.31.6 from pip in the build venv was used.
3. **The MinSizeRel build fails with `-Werror`.**
   - At `-Os`, clang cannot honour `#pragma clang loop vectorize(enable)` in `core/providers/cpu/nn/deform_conv.cc`. It emits `-Wpass-failed`, and `-Werror` turns that into 8 errors.
   - DeformConv is not in the op list, but the file is still compiled.
   - Fix: the official `build.py` flag `--compile_no_warning_as_error`.
4. **`wasm_post_build.js` crashed** with "require is not defined in ES module scope". Node picked up `"type": "module"` from the benchmark `package.json`. That field was removed; all scripts are `.mjs` anyway.
5. **`js/web` assumes the threaded glue.**
   - `script/build.ts` requires exactly one `new Worker(new URL(import.meta.url),` in the emscripten `.mjs`, and a single-thread build has none. `build.sh` patches this check (one `sed` line) and recompiles `script/build.js`.
   - The production build also bundles the JSEP, asyncify and JSPI glue for the `ort.all`, webgpu and jspi bundles. The stock 1.31.1 files are copied into `dist/` only so esbuild can resolve them; they do not end up in `ort.wasm*.mjs`.
   - The non-threaded artifacts are copied under the threaded file name, because that is what `js/web` imports.
6. **Absolute paths in the binary.**
   - `ORT_WHERE` uses `__FILE__`. The first builds contained 319 path strings (A) and 160 (M), of the form `/home/<user>/.../onnxruntime/core/...`.
   - This leaks the builder's username and home directory into the shipped plugin, and makes the binary depend on where it was built.
   - Fix: `-ffile-prefix-map` passed through `--cmake_extra_defines`. The M builds now contain no such path and reproduce across directories.
7. **Typed op configs merge badly (upstream limitation).**
   - ORT's config parser merges op names across lines, but per-op type info on several lines is overwritten: the last line wins.
   - Concatenating the two models' typed configs therefore dropped granite's `Cast float→bool`. Session creation then failed with "Could not find an implementation for Cast(13) node '/Cast_2'".
   - Fix: run the converter once over both models, which produces one merged config.
   - The first M build with the bad config (1,852,071 B raw, 623,429 B gzip; e5 worked, granite failed) is kept in `out/M-v1-badconfig/`.
8. **Typed config with ONNX-format models (variant T).**
   - Kernels are assigned before the fusions run, so every op of the raw graph must exist at the raw graph's opset.
   - e5 (opset 11) needs the `Sqrt(6-12)` kernel, while the optimised graphs only list Sqrt at opset 13. Session creation failed with "Could not find an implementation for Sqrt(6) node '/embeddings/LayerNorm/Sqrt'".
   - Fixed by keying the untyped extra ops on (domain, opset, op).
   - Per-op type reduction also cannot see the types of nodes that are later fused. T is therefore fragile with ONNX models, and it saves only 18 KB.
9. **The shared `/tmp` (16 GB tmpfs, full) caused ENOSPC in `npm ci`.** `TMPDIR` now points to `build/tmp`.
10. **Running cmake directly to re-link** dropped `--compile-no-warning-as-error`, which is a command-line-only flag. That triggered a full recompile under `-Werror`. Always go through `build.py` / `build.sh`.
11. **granite `onnx/model_fp16.onnx` cannot be loaded by any ORT.**
    - File: pinned revision, sha256 `15a914a2ff40bd45bb3348f35e51359f83b00a3e39d4e20c4bdeabab567dd7dc`, verified.
    - It fails in Python ORT 1.31.1 and 1.32.0 (even with optimisations disabled) and in stock onnxruntime-web.
    - Error: "Type (tensor(float16)) of output arg (/layers.0/attn/rotary_emb/Cast_1_output_0) ... does not match expected type (tensor(float))".
    - Cause: node `Cast_1` has `to=1` (float), but the fp16 conversion rewrote its value_info to float16.
    - This is a bug in the exported file. fp16 was not tested and is in no ops config.

The upstream bugs found here are recorded in the repository's `upstream-bugs.md`.

## 7. What `--minimal_build` implies

- **Models must be `.ort` files.**
  - They are converted offline, once per model and ORT version, with `convert_onnx_models_to_ort.py --optimization_style Fixed` from the pinned ONNX file.
  - They are about the same size as the ONNX files (q8: e5 118.3 MB, granite 98.0 MB) and are downloaded as data.
- **The conversion bakes in the converting machine's `all`-level fusions.**
  - They were converted with Python ORT 1.31.1 on x86-64, and the result is bit-identical to stock web running the ONNX file.
  - A different converter version could produce a graph that needs other kernels.
  - Always regenerate `ops-minimal.config` from the exact `.ort` files that are shipped, in a single converter run.
- **The `.ort` format is versioned.** Newer runtimes read older `.ort` files, not the reverse, so the WASM and the models must be rebuilt together.
- **Little graph optimisation happens at load time**, so sessions are created faster: second creation 133 ms vs 261 ms for stock with e5.
- **Each new model means** rerunning `./build.sh config` and rebuilding the WASM: about 20 minutes for Release with 5 jobs.

## 8. Open risks (not measured)

- **iOS / Obsidian mobile (WKWebView).**
  - Requirements: WebAssembly SIMD128 (Safari 16.4 or later), WASM BigInt integration (`WASM_BIGINT=1`, Safari 15 or later), and `DecompressionStream('gzip')` for the embedded WASM (Safari 16.4 or later).
  - No threads, so no SharedArrayBuffer, COOP/COEP or relaxed SIMD are needed.
  - Nothing was run on Safari or iOS.
  - Memory limits are untested. The WASM heap may grow up to 4 GB, iOS WebViews are killed much earlier, and Node peaked at 0.67–0.83 GB for the whole process.
- **The main thread is blocked during inference.**
  - With one thread and no proxy, M-rel takes 0.7–1.2 s per 512-token chunk, so Obsidian needs a Worker.
  - ORT's own proxy worker uses `new Worker(new URL(import.meta.url))`, which does not exist in a CommonJS `main.js`.
  - esbuild reports 18 `import.meta` uses that become empty. They are harmless only because `wasmBinary` is provided and the proxy is off.
  - A blob-URL worker with its own copy of the bundle would be needed. That doubles the parse cost but not the file size. Untested, as is Obsidian's CSP.
- **No exception catching (X)** saves only 32 KB of gzip, and any C++ exception then kills the WASM instance. Not worth it.
- **Release is about 1.47× the size of MinSizeRel.** If the target tightens, the next lever is a mixed build: `-O3` for MLAS and the kernels, `-Os` for the rest. Not tried.
- **Speed figures come from a shared, loaded machine.** Treat the ranges as the uncertainty. Comparisons were interleaved to limit bias.
- **Upstream availability.** The release build should re-fetch the source from Microsoft or a pinned archive and check commit `6af1a932…`.

## 9. Files

| file | content |
|---|---|
| `build.sh` | all build steps: `setup`, `config`, `wasm <v> [incremental]`, `js <v>`, `measure <v>`, `repro <v>`, `recommended`, `all` |
| `make_ops_config.py` | generates the `ops*.config` files, `ops-per-model.json` and the `.ort` models (in `build/cfg/`) |
| `bench.mjs`, `package.json`, `package-lock.json` | Node benchmark (`node --expose-gc bench.mjs`, or `bench.mjs one <engine> <model>`); env `REPS`, `ENGINES`, `OPT_LEVEL` |
| `measure.mjs` | size measurements, written to `out/<v>/sizes.json` |
| `make_mainjs.mjs` | builds and tests the single-file CommonJS main.js (`node make_mainjs.mjs M-rel --test`) |
| `dump_token_ids.py` | Python tokenizer ids, written to `out/token_ids.json` (run with `../.venv/bin/python`) |
| `diag_python_q8.py` | Python q8 stability across optimisation levels |
| `wasm_sizes.py` | code-size breakdown of a WASM that has a name section |
| `ops*.config` | the reduced-operator configs |
| `out/` (ignored) | artifacts, logs, sizes, benchmark results, reproducibility hashes |

Recommended artifacts:
- `out/M-rel/ort-wasm-simd.wasm` (sha256 `2e1c45e0…4c14`)
- `out/M-rel/pkg/ort.wasm.bundle.min.mjs`
- the `.ort` models in `build/cfg/{e5-small,granite-r2}.ort/model.ort`
