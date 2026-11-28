#!/usr/bin/env bash
# Spike S1 / Candle: reproducible WASM build + size measurements.
#
#   ./build.sh                       # profile "release" (opt-level z), own engine only
#   PROFILE=release-o3 ./build.sh    # opt-level 3 (speed comparison)
#   PROFILE=release-s ./build.sh     # opt-level s
#   FEATURES=upstream ./build.sh     # also link stock candle-transformers Bert/ModernBert
#   CLEAN=1 ./build.sh               # clean target dir first (build-time / reproducibility runs)
#   TARGET_DIR=/tmp/x ./build.sh     # alternative cargo target dir (reproducibility check)
#   ./build.sh tools                 # only fetch binaryen + install wasm-bindgen-cli
#   ./build.sh models                # fetch safetensors (SHA-256 checked), dump ids, build GGUF Q8_0
#
# Output: out/<profile>[-<features>]/{sa_candle_embed_bg.wasm, sa_candle_embed.js, sizes.json}
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
cd "$HERE"
mkdir -p "$HERE/out/tmp"; export TMPDIR="$HERE/out/tmp"   # keep scratch files out of /tmp

RUST_TOOLCHAIN_BIN=${RUST_TOOLCHAIN_BIN:-$HOME/.cargo/bin}
export PATH="$RUST_TOOLCHAIN_BIN:$PATH"
WASM_BINDGEN_VERSION=0.2.130   # must equal the wasm-bindgen crate pinned in Cargo.toml / Cargo.lock
BINARYEN_VERSION=133
BINARYEN_SHA256=2dc9c7813f5375db93d96ead4b78222fcc3e2677bbb832297af4797782a37489
WASM_OPT=${WASM_OPT:-$HERE/out/tools/binaryen/bin/wasm-opt}
WASM_BINDGEN=${WASM_BINDGEN:-$RUST_TOOLCHAIN_BIN/wasm-bindgen}
PY=${PY:-$HERE/../.venv/bin/python}
MODELS_CACHE=${MODELS_CACHE:-$HOME/.cache/semantic-atlas-spikes/models}

fetch_tools() {
  if [ ! -x "$WASM_OPT" ]; then
    local dl="$HERE/out/tools/dl"; mkdir -p "$dl" "$HERE/out/tools/binaryen"
    local tgz="binaryen-version_${BINARYEN_VERSION}-x86_64-linux.tar.gz"
    curl -sSL -o "$dl/$tgz" "https://github.com/WebAssembly/binaryen/releases/download/version_${BINARYEN_VERSION}/$tgz"
    echo "$BINARYEN_SHA256  $dl/$tgz" | sha256sum -c -
    tar -xzf "$dl/$tgz" -C "$HERE/out/tools/binaryen" --strip-components=1
  fi
  if ! "$WASM_BINDGEN" --version 2>/dev/null | grep -q " $WASM_BINDGEN_VERSION"; then
    cargo install wasm-bindgen-cli --version "$WASM_BINDGEN_VERSION" --locked --target-dir "$HERE/target/wbg-install"
  fi
}

models() {
  "$PY" -I fetch_models.py --cache "$MODELS_CACHE"
  "$PY" -I dump_ids.py --cache "$MODELS_CACHE"
  cargo build --release --bins --locked
  mkdir -p models
  local g="$MODELS_CACHE/ibm-granite__granite-embedding-97m-multilingual-r2/835ad14087e140460703cf0fae09f97d469d65c2"
  local e="$MODELS_CACHE/intfloat__multilingual-e5-small/614241f622f53c4eeff9890bdc4f31cfecc418b3"
  [ -f models/granite-r2-q8_0.gguf ] || ./target/release/convert "$g/model.safetensors" models/granite-r2-q8_0.gguf
  [ -f models/e5-small-q8_0.gguf ] || ./target/release/convert "$e/model.safetensors" models/e5-small-q8_0.gguf
  sha256sum models/*.gguf
}

case "${1:-build}" in
  tools) fetch_tools; exit 0 ;;
  models) models; exit 0 ;;
  build) ;;
  *) echo "usage: $0 [build|tools|models]" >&2; exit 2 ;;
esac

fetch_tools

PROFILE=${PROFILE:-release}
FEATURES=${FEATURES:-}
TARGET_DIR=${TARGET_DIR:-$HERE/target}
OUT=${OUT:-$HERE/out/$PROFILE${FEATURES:+-$FEATURES}}
export CARGO_TARGET_DIR="$TARGET_DIR"
# simd128: WASM SIMD (Safari/iOS 16.4+, Chromium). getrandom: rand/zip need a backend on
# wasm32-unknown-unknown (never called at inference time). remap-path-prefix: no absolute
# local paths inside the binary (reproducible across machines / directories).
export RUSTFLAGS="-C target-feature=+simd128 --cfg getrandom_backend=\"wasm_js\" \
--remap-path-prefix=$HOME/.cargo=/cargo --remap-path-prefix=$HOME/.rustup=/rustup \
--remap-path-prefix=$TARGET_DIR=/target --remap-path-prefix=$HERE=/src"
export SOURCE_DATE_EPOCH=0

if [ "${CLEAN:-0}" = 1 ]; then rm -rf "$TARGET_DIR/wasm32-unknown-unknown"; fi
mkdir -p "$OUT"

t0=$(date +%s.%N)
cargo build --lib --target wasm32-unknown-unknown --profile "$PROFILE" --locked ${FEATURES:+--features "$FEATURES"}
t1=$(date +%s.%N)
RAW="$TARGET_DIR/wasm32-unknown-unknown/$PROFILE/sa_candle_embed.wasm"

"$WASM_BINDGEN" --target web --out-dir "$OUT" --out-name sa_candle_embed "$RAW"
cp "$OUT/sa_candle_embed_bg.wasm" "$OUT/bindgen.wasm"
# Feature set = what rustc 1.98 emits for wasm32-unknown-unknown + simd128 (see REPORT.md).
WASM_FEATURES="--enable-simd --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext \
--enable-mutable-globals --enable-reference-types --enable-multivalue"
if [ "$PROFILE" = release-o3 ]; then OPT=-O3; elif [ "$PROFILE" = release-s ]; then OPT=-Os; else OPT=-Oz; fi
"$WASM_OPT" $OPT $WASM_FEATURES --strip-debug --strip-producers --strip-target-features "$OUT/bindgen.wasm" -o "$OUT/sa_candle_embed_bg.wasm"
t2=$(date +%s.%N)

W="$OUT/sa_candle_embed_bg.wasm"; J="$OUT/sa_candle_embed.js"
raw_cargo=$(stat -c %s "$RAW"); raw_bindgen=$(stat -c %s "$OUT/bindgen.wasm"); raw=$(stat -c %s "$W")
gz=$(gzip -9 -n -c "$W" | wc -c)
br=$(brotli -q 11 -c "$W" | wc -c)
b64gz=$(gzip -9 -n -c "$W" | base64 -w0 | wc -c)
js=$(stat -c %s "$J"); jsgz=$(gzip -9 -n -c "$J" | wc -c)
sha=$(sha256sum "$W" | cut -d' ' -f1)
cat > "$OUT/sizes.json" <<EOF
{"profile":"$PROFILE","features":"$FEATURES","wasmCargo":$raw_cargo,"wasmBindgen":$raw_bindgen,"wasm":$raw,
 "wasmGzip9":$gz,"wasmBrotli11":$br,"wasmBase64Gzip":$b64gz,"glueJs":$js,"glueJsGzip9":$jsgz,
 "cargoSeconds":$(awk "BEGIN{printf \"%.1f\", $t1 - $t0}"),"postSeconds":$(awk "BEGIN{printf \"%.1f\", $t2 - $t1}"),"sha256":"$sha"}
EOF
cat "$OUT/sizes.json"
