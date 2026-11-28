#!/usr/bin/env bash
# Spike S1, track "ORT reduced": reproducible build of a reduced-operator, single-thread SIMD
# ONNX Runtime WebAssembly + matching onnxruntime-web JS, then size measurements.
#
# Usage (from anywhere):
#   ./build.sh setup              # clone ORT 1.31.1 + submodules, venv, emsdk  (idempotent)
#   ./build.sh config             # regenerate ops*.config from the q8 models
#   ./build.sh wasm  <variant> [incremental]  # build .wasm/.mjs (clean dir, or shared incremental tree)
#   ./build.sh js    <variant>    # build js/web against that variant's artifacts -> out/<variant>/pkg
#   ./build.sh measure <variant>  # sizes -> out/<variant>/sizes.json
#   ./build.sh repro <variant>    # 2nd clean build in another dir, compare SHA-256 -> out/<v>/repro.txt
#   ./build.sh recommended        # setup, config, M in Release (-> out/M-rel), js, sizes, repro check
#   ./build.sh all                # every variant of REPORT.md
# Env: CONFIG=MinSizeRel|Release, JOBS=4, OUT_TAG (out/<v><tag>), BDIR_SUFFIX (build/wasm-<v><suffix>),
#      PREFIX_MAP=1|0, EXTRA_BUILD_ARGS (e.g. --enable_wasm_profiling for a name section).
#
# Variants: A (both models), E (e5-small only), G (granite only), T (both, per-op typed),
#           N (both, no type reduction), X (A without any exception catching),
#           M (--minimal_build extended: ORT-format models only, typed ops of the converted .ort files)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUILD="$HERE/build"
OUT="$HERE/out"
SRC="$BUILD/onnxruntime"
VENV="$BUILD/venv"
# microsoft/onnxruntime answered HTTP 404 on 2026-11-27 (repo unavailable on GitHub). The commit of
# tag v1.31.1 / branch rel-1.31.1 is 6af1a932e2286d5c58166085d24c68783033edee in every fork we checked
# (ROCm, duaneking, juanecito, CSkmd, varyagnord); we clone it from the ROCm fork and verify the hash.
ORT_REMOTE="${ORT_REMOTE:-https://github.com/ROCm/onnxruntime.git}"
ORT_BRANCH="rel-1.31.1"
ORT_COMMIT="6af1a932e2286d5c58166085d24c68783033edee"
EMSDK_VERSION="4.0.23"   # default of tools/ci_build/build_args.py at this commit
JOBS="${JOBS:-4}"
# MinSizeRel (-Os) is what the spike asked for; CONFIG=Release (-O3, what the npm package uses) is the
# speed variant: -Os disables clang's loop vectoriser, which costs ~3x in inference speed here.
CONFIG="${CONFIG:-MinSizeRel}"

export PATH="$VENV/bin:$PATH"
# /tmp is a small shared tmpfs on the build machine: keep emcc/npm temporaries in our build dir
export TMPDIR="$BUILD/tmp"; mkdir -p "$TMPDIR"
# Determinism helpers (no effect on correctness)
export SOURCE_DATE_EPOCH=1761221425   # commit date of $ORT_COMMIT
export ZERO_AR_DATE=1

variant_config() {
  case "$1" in
    A|X) echo "$HERE/ops.config" ;;
    E) echo "$HERE/ops-e5.config" ;;
    G) echo "$HERE/ops-granite.config" ;;
    T) echo "$HERE/ops-typed.config" ;;
    N) echo "$HERE/ops-noreduce.config" ;;
    M) echo "$HERE/ops-minimal.config" ;;
    *) echo "unknown variant $1" >&2; exit 2 ;;
  esac
}

variant_exc_flag() {
  case "$1" in
    X) echo "--disable_wasm_exception_catching" ;;
    M) echo "--enable_wasm_api_exception_catching --minimal_build extended" ;;
    *) echo "--enable_wasm_api_exception_catching" ;;  # what the official Release web build uses
  esac
}

# __FILE__ (ORT_WHERE in every ORT_ENFORCE/ORT_THROW) embeds absolute source/build paths in the .wasm:
# that leaks the builder's home directory and makes the binary depend on the checkout location.
# Map them to fixed prefixes (array PM, set in cmd_wasm). PREFIX_MAP=0 reproduces the first builds
# (A E G T X) that were made without it.

cmd_setup() {
  mkdir -p "$BUILD" "$OUT"
  if [ ! -d "$SRC/.git" ]; then
    git clone --depth 1 --branch "$ORT_BRANCH" "$ORT_REMOTE" "$SRC"
  fi
  test "$(git -C "$SRC" rev-parse HEAD)" = "$ORT_COMMIT" || { echo "ORT commit mismatch" >&2; exit 1; }
  git -C "$SRC" submodule update --init --depth 1 cmake/external/onnx cmake/external/emsdk
  if [ ! -x "$VENV/bin/python" ]; then
    python3.12 -m venv "$VENV"
    # cmake>=3.28 is required by ORT 1.31 (system has 3.25); onnxruntime 1.31.1 only for the config tools
    "$VENV/bin/pip" install -q "cmake==3.31.6" "flatbuffers==25.12.19" "onnx==1.23.2" "numpy==2.5.5" "packaging==26.4" "onnxruntime==1.31.1"
  fi
  (cd "$SRC/cmake/external/emsdk" && ./emsdk install "$EMSDK_VERSION" && ./emsdk activate "$EMSDK_VERSION")
}

cmd_config() {
  "$VENV/bin/python" "$HERE/make_ops_config.py" --ort-src "$SRC" --work "$BUILD/cfg" --out "$HERE"
}

# cmd_wasm <variant> [incremental]: clean build in build/wasm-<variant>; with "incremental", rebuild
# in place in build/wasm-A (after variant A; build/wasm-M for M) so only the op-kernel registrations
# recompile. NB: never edit this file in place while it runs (bash reads scripts lazily).
cmd_wasm() {
  local v="$1" mode="${2:-clean}" cfg bdir t0 t1 od
  cfg="$(variant_config "$v")"
  od="$OUT/$v${OUT_TAG:-}"   # OUT_TAG/EXTRA_BUILD_ARGS: e.g. OUT_TAG=-names EXTRA_BUILD_ARGS=--enable_wasm_profiling
  if [ "$mode" = incremental ]; then
    if [ "$v" = M ]; then bdir="$BUILD/wasm-M"; else bdir="$BUILD/wasm-A"; fi
  else
    bdir="$BUILD/wasm-$v${BDIR_SUFFIX:-}"   # BDIR_SUFFIX: build the same variant at another path
    rm -rf "$bdir"
  fi
  mkdir -p "$od"
  PM=()
  if [ "${PREFIX_MAP:-1}" = 1 ]; then
    local f="-ffile-prefix-map=$SRC=/ort -ffile-prefix-map=$bdir=/build"
    PM=(--cmake_extra_defines "CMAKE_C_FLAGS=$f" "CMAKE_CXX_FLAGS=$f")
  fi
  t0=$(date +%s)
  # --compile_no_warning_as_error: at -Os (MinSizeRel) clang cannot honour the
  # "#pragma clang loop vectorize(enable)" of core/providers/cpu/nn/deform_conv.cc and emits
  # -Wpass-failed, which -Werror turns into a hard error (ORT 1.31.1 + emsdk 4.0.23).
  (cd "$SRC" && python tools/ci_build/build.py \
      --build_dir "$bdir" --config "$CONFIG" \
      --build_wasm --enable_wasm_simd \
      $(variant_exc_flag "$v") \
      --disable_ml_ops --disable_generation_ops \
      --disable_types string float4 float8 optional sparsetensor \
      --include_ops_by_config "$cfg" --enable_reduced_operator_type_support \
      --compile_no_warning_as_error \
      "${PM[@]}" \
      --skip_submodule_sync --skip_tests --parallel "$JOBS" \
      --target onnxruntime_webassembly ${EXTRA_BUILD_ARGS:-}) > "$od/build.log" 2>&1
  t1=$(date +%s)
  echo "$((t1 - t0))" > "$od/build_seconds.txt"
  cp "$bdir/$CONFIG/ort-wasm-simd.wasm" "$bdir/$CONFIG/ort-wasm-simd.mjs" "$od/"
  echo "variant $v built in $((t1 - t0)) s"
}

cmd_js() {
  local v="$1"
  # js/web always imports dist/ort-wasm-simd-threaded.mjs; our single-thread glue takes that name.
  (cd "$SRC/js" && [ -d node_modules ] || npm ci --no-audit --no-fund)
  (cd "$SRC/js/common" && [ -d node_modules ] || npm ci --no-audit --no-fund)
  (cd "$SRC/js/web" && [ -d node_modules ] || npm ci --no-audit --no-fund)
  # js/web assumes the threaded glue: build.ts requires exactly one "new Worker(new URL(import.meta.url),"
  # (the pthread worker) in the emscripten .mjs. A single-thread build has none -> accept 0 matches.
  sed -i 's/if (matches.length !== 1) {/if (matches.length > 1) { \/\/ s1-spike: single-thread glue has 0/' \
    "$SRC/js/web/script/build.ts"
  grep -q "s1-spike: single-thread glue" "$SRC/js/web/script/build.ts"
  (cd "$SRC/js/web" && npx tsc --build ./script)   # script/build.js is compiled from build.ts by "prepare"
  rm -rf "$SRC/js/web/dist"; mkdir -p "$SRC/js/web/dist"
  cp "$OUT/$v/ort-wasm-simd.wasm" "$SRC/js/web/dist/ort-wasm-simd-threaded.wasm"
  cp "$OUT/$v/ort-wasm-simd.mjs" "$SRC/js/web/dist/ort-wasm-simd-threaded.mjs"
  # "npm run build" (prod) also emits the all/webgpu/jspi bundles, which import the JSEP/asyncify/JSPI
  # glue. We do not build those; the stock 1.31.1 files are dropped in only so esbuild can resolve them.
  # They are never part of ort.wasm*.mjs (checked by measure.mjs: no "jsep" glue in the wasm bundle).
  for f in ort-wasm-simd-threaded.jsep.mjs ort-wasm-simd-threaded.asyncify.mjs ort-wasm-simd-threaded.jspi.mjs; do
    cp "$HERE/node_modules/onnxruntime-web/dist/$f" "$SRC/js/web/dist/$f"
  done
  (cd "$SRC/js/web" && npm run build) > "$OUT/$v/js-build.log" 2>&1
  rm -rf "$OUT/$v/pkg"; mkdir -p "$OUT/$v/pkg"
  cp "$SRC/js/web/dist/ort.wasm.bundle.min.mjs" "$SRC/js/web/dist/ort.wasm.min.mjs" \
     "$SRC/js/web/dist/ort-wasm-simd-threaded.wasm" "$SRC/js/web/dist/ort-wasm-simd-threaded.mjs" "$OUT/$v/pkg/"
}

cmd_measure() {
  local v="$1" d="$OUT/$1"
  node "$HERE/measure.mjs" "$d" > "$d/sizes.json"
  cat "$d/sizes.json"
}

# Second clean build of the same variant in ANOTHER directory (build/wasm-<v>...-repro), compared with
# the first one (out/<v>$OUT_TAG): byte equality proves both determinism and path independence.
cmd_repro() {
  local v="$1" first="$OUT/$1${OUT_TAG:-}" second="$OUT/$1${OUT_TAG:-}-repro"
  [ -f "$first/ort-wasm-simd.wasm" ] || cmd_wasm "$v"
  OUT_TAG="${OUT_TAG:-}-repro" BDIR_SUFFIX="${BDIR_SUFFIX:-}-repro" cmd_wasm "$v"
  sha256sum "$first"/ort-wasm-simd.{wasm,mjs} "$second"/ort-wasm-simd.{wasm,mjs} | sed "s#$OUT/##" | tee "$first/repro.txt"
  [ "$(sha256sum < "$first/ort-wasm-simd.wasm")" = "$(sha256sum < "$second/ort-wasm-simd.wasm")" ]
}

case "${1:-}" in
  setup) cmd_setup ;;
  config) cmd_config ;;
  wasm) cmd_wasm "$2" "${3:-clean}" ;;
  js) cmd_js "$2" ;;
  measure) cmd_measure "$2" ;;
  repro) cmd_repro "$2" ;;
  # The recommended build: minimal build (ORT-format models), Release (-O3), both models.
  recommended)
       cmd_setup; cmd_config
       CONFIG=Release OUT_TAG=-rel BDIR_SUFFIX=-rel cmd_wasm M
       cmd_js M-rel; cmd_measure M-rel
       CONFIG=Release OUT_TAG=-rel BDIR_SUFFIX=-rel cmd_repro M ;;
  # Everything measured in REPORT.md (A E G T X were built with PREFIX_MAP=0 there, see REPORT.md).
  all) cmd_setup; cmd_config; cmd_wasm A; cmd_js A; cmd_measure A
       for v in E G T X; do cmd_wasm "$v" incremental; cmd_js "$v"; cmd_measure "$v"; done
       OUT_TAG=-pm BDIR_SUFFIX=-pm cmd_wasm M; cmd_js M-pm; cmd_measure M-pm
       OUT_TAG=-pm BDIR_SUFFIX=-pm cmd_repro M
       CONFIG=Release OUT_TAG=-rel BDIR_SUFFIX=-rel cmd_wasm M; cmd_js M-rel; cmd_measure M-rel
       CONFIG=Release OUT_TAG=-rel BDIR_SUFFIX=-rel cmd_repro M ;;
  *) sed -n 2,20p "$0"; exit 1 ;;
esac
