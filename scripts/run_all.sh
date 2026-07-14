#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT}"

./scripts/collect_environment.sh
./scripts/export_samples.sh
./scripts/export_multicart_load.sh
./scripts/build_prototype.py
./scripts/analyze_exports.sh
python3 scripts/compare_multicart_runtime.py \
  --json artifacts/multicart-load-runtime-comparison.json \
  --markdown artifacts/multicart-load-runtime-comparison.md
python3 -m unittest -v tests/test_decompress_cart_code.py
./scripts/swap_cart_payload.py \
  exports/constant_a exports/constant_b \
  experiments/swapped-a-runtime-b-cart --mode wasm

echo
echo "All non-interactive research stages completed."
echo "Serve with: python3 -m http.server 8123 --bind 127.0.0.1"
echo "Then open:  http://127.0.0.1:8123/public/?cart=a"
