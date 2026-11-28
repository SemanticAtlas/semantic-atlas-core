# Upstream bugs

Bugs found in third-party projects while building Semantic Atlas, with our workaround and their reporting status.

## candle-transformers 0.11.1: ModernBERT ignores `hidden_activation`

- **Where**: `src/models/modernbert.rs`. `Config` has no `hidden_activation` field, and the MLP hard-codes GELU (`gelu_erf`, line 172; the MLM head at line 253 too).
- **Effect**: `ibm-granite/granite-embedding-97m-multilingual-r2` (revision `835ad140…`) sets `"hidden_activation": "silu"` (SwiGLU). With the upstream code, cosine vs the fp32 reference is min 0.748, mean 0.828. With SiLU it is 1.000000. Forcing GELU in our implementation reproduces the upstream output, so the activation is the only cause.
- **Related gaps**: tensor names are expected with a `model.` prefix; `norm_bias`, `attention_bias` and `mlp_bias` are not read from the config; rope tables are precomputed for `max_position_embeddings`.
- **Workaround**: our own ModernBERT encoder (spike S1, `spikes/s1-inference/candle/src/models.rs`).
- **Status**: not reported yet (github.com/huggingface/candle).

## onnxruntime 1.31.1: MinSizeRel WebAssembly build fails with `-Wpass-failed`

- **Where**: `core/providers/cpu/nn/deform_conv.cc`, `ORT_CPU_SIMD_INNER_LOOP` (`#pragma clang loop vectorize(enable)`). At `-Os`, clang cannot honour the pragma, and `-Werror` turns the warning into 8 errors, even when DeformConv is excluded from the operator list.
- **Workaround**: `build.py --compile_no_warning_as_error`.
- **Status**: not reported.

## onnxruntime 1.31.1: `js/web` cannot bundle a non-threaded WebAssembly build

- **Where**: `js/web/script/build.ts` requires exactly one `new Worker(new URL(import.meta.url),` in the emscripten glue, which a single-threaded build does not contain.
- **Workaround**: patch the check (one `sed` line in the spike's `build.sh`).
- **Status**: not reported.

## onnxruntime: reduced-build config parser overwrites per-op types

- **Where**: `reduced_build_config_parser`. Op names are merged across lines, but per-operator type information given on several lines is overwritten (the last line wins).
- **Effect**: concatenating two models' typed configs dropped granite's `Cast float→bool`, so the session could not be created.
- **Workaround**: convert all models in one `convert_onnx_models_to_ort.py` run.
- **Status**: not reported.

## onnxruntime: `.ort` conversion is not deterministic

- **Where**: `convert_onnx_models_to_ort.py`. About 1.5 KB at the start of the file (the kernel-type-string table) is written in hash-map order. Weights and graph are identical.
- **Workaround**: pin the shipped `.ort` files by SHA-256.
- **Status**: not reported.

## onnxruntime: absolute `__FILE__` paths in release WebAssembly binaries

- **Where**: `ORT_WHERE` uses `__FILE__`. A release build embeds a few hundred absolute paths, including the builder's home directory and user name, which also breaks reproducibility across machines.
- **Workaround**: `-ffile-prefix-map` through `--cmake_extra_defines`.
- **Status**: not reported.

## onnx-community/granite-embedding-97m-multilingual-r2-ONNX: `model_fp16.onnx` cannot be loaded

- **Where**: revision `536a9f24…`, `onnx/model_fp16.onnx` (sha256 `15a914a2…`). Node `/layers.0/attn/rotary_emb/Cast_1` has `to=1` (float), but the fp16 conversion rewrote its value_info to float16.
- **Effect**: Python ORT 1.31.1 and 1.32.0 and onnxruntime-web refuse the model.
- **Workaround**: none needed; we convert from the original safetensors instead.
- **Status**: not reported.

## onnx-community and Xenova int8 exports: large loss of accuracy for granite-r2

- **Where**: `onnx/model_quantized.onnx` of granite-r2 (dynamic int8 quantisation).
- **Effect**: cosine vs fp32 is min 0.928, mean 0.963 (e5-small's int8 export: min 0.994). Not a bug in a strict sense, but the published int8 file is not usable for retrieval quality.
- **Workaround**: our own Q8_0 conversion (cosine ≥ 0.9997 vs fp32).
- **Status**: not reported.

## github.com/microsoft/onnxruntime unreachable

- On 2026-11-27 the repository returned HTTP 404 (web and API). The source was taken from a fork, verified by commit hash in five independent forks. Not a code bug, but a supply risk if this engine were chosen.

## npm 11: optional native binding dropped from the lockfile

- **Where**: npm 11.5.1 ([npm/cli#4828](https://github.com/npm/cli/issues/4828)). Adding a dependency (here a `file:` link to `@semanticatlas/engine`, then `happy-dom`, then `esbuild`) rewrites `package-lock.json` without rolldown's platform binding (`@rolldown/binding-linux-x64-gnu`), and Vitest no longer starts ("Cannot find native binding").
- **Workaround**: delete `node_modules` and `package-lock.json`, then run `npm install` again.
- **Status**: known upstream issue.
