#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT}"

mkdir -p artifacts/inventory artifacts/payloads artifacts/code artifacts/diffs artifacts/text-diffs

./scripts/inspect_exports.py exports --output-dir artifacts/inventory
./scripts/compare_runtimes.py exports \
  --json artifacts/runtime-comparison.json \
  --markdown artifacts/runtime-comparison.md

samples=(
  empty
  constant_a constant_b
  sprite_a sprite_b
  map_a map_b
  sfx_a sfx_b
  length_short length_long
)

for name in "${samples[@]}"; do
  ./scripts/extract_cart_payload.py "exports/${name}" \
    -o "artifacts/payloads/${name}-cart-payload.bin" \
    --manifest "artifacts/payloads/${name}-cart-payload.json"
done

for name in "${samples[@]}"; do
  ./scripts/decompress_cart_code.py \
    "artifacts/payloads/${name}-cart-payload.bin" \
    -o "artifacts/code/${name}.lua" \
    --manifest "artifacts/code/${name}.json" \
    --expected-p8 "samples/${name}.p8"
done

./scripts/summarize_code_verification.py artifacts/code \
  --json artifacts/code/verification.json \
  --markdown artifacts/code/verification.md

analyze_pair() {
  local label=$1
  local left=$2
  local right=$3

  ./scripts/binary_diff.py \
    "artifacts/payloads/${left}-cart-payload.bin" \
    "artifacts/payloads/${right}-cart-payload.bin" \
    >"artifacts/diffs/${label}-payload.txt"
  ./scripts/binary_diff.py --json "artifacts/diffs/${label}-payload.json" \
    "artifacts/payloads/${left}-cart-payload.bin" \
    "artifacts/payloads/${right}-cart-payload.bin"

  for mode in default wasm; do
    ./scripts/binary_diff.py \
      "exports/${left}/${mode}/${left}.js" \
      "exports/${right}/${mode}/${right}.js" \
      >"artifacts/diffs/${label}-${mode}-js.txt"
    ./scripts/binary_diff.py --json "artifacts/diffs/${label}-${mode}-js.json" \
      "exports/${left}/${mode}/${left}.js" \
      "exports/${right}/${mode}/${right}.js"

    ./scripts/text_diff.py --pico8-js \
      "exports/${left}/${mode}/${left}.js" \
      "exports/${right}/${mode}/${right}.js" \
      >"artifacts/text-diffs/${label}-${mode}-js.diff"
  done

  ./scripts/binary_diff.py \
    "exports/${left}/default/${left}.html" \
    "exports/${right}/default/${right}.html" \
    >"artifacts/diffs/${label}-html.txt"

  ./scripts/text_diff.py \
    "exports/${left}/default/${left}.html" \
    "exports/${right}/default/${right}.html" \
    >"artifacts/text-diffs/${label}-html.diff"

  ./scripts/text_diff.py \
    "samples/${left}.p8" "samples/${right}.p8" \
    >"artifacts/text-diffs/${label}-source.diff"
}

analyze_pair constant constant_a constant_b
analyze_pair sprite sprite_a sprite_b
analyze_pair map map_a map_b
analyze_pair sfx sfx_a sfx_b
analyze_pair length length_short length_long

./scripts/inspect_wasm.mjs --text exports/empty/wasm/empty.wasm >artifacts/wasm-interface.txt
./scripts/inspect_wasm.mjs --json exports/empty/wasm/empty.wasm >artifacts/wasm-interface.json
./scripts/inspect_wasm.mjs --imports exports/empty/wasm/empty.wasm >artifacts/wasm-imports.txt
./scripts/inspect_wasm.mjs --exports exports/empty/wasm/empty.wasm >artifacts/wasm-exports.txt

strings -a -t x exports/empty/wasm/empty.wasm >artifacts/strings.txt
search_args=(
  public/runtime/runtime.js \
  exports/empty/wasm/empty.js \
  exports/constant_a/wasm/constant_a.js \
  exports/constant_b/wasm/constant_b.js \
  exports/constant_a/wasm/constant_a.wasm \
  exports/constant_a/wasm/constant_a.html \
  artifacts/payloads/constant_a-cart-payload.bin \
  artifacts/payloads/constant_b-cart-payload.bin \
  samples/constant_a.p8 samples/constant_b.p8 \
  -n 8 \
  -s secret_value -s 123456 -s 654321 \
  -s _init -s _update -s _draw \
  -s load -s reload -s reset -s cart -s rom \
  -s Module -s FS -s ccall -s cwrap -s wasm -s canvas \
  -s _cartname -s constant_a -s constant_b \
)
./scripts/extract_strings.py "${search_args[@]}" --json artifacts/search-results.json
./scripts/extract_strings.py "${search_args[@]}" >artifacts/search-results.txt

./scripts/format_runtime.py \
  public/runtime/runtime.js artifacts/formatted-runtime.js --force
node --check artifacts/formatted-runtime.js

echo "analysis artifacts refreshed"
