#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT}"

./scripts/export_complex_cart.sh
./scripts/extract_cart_payload.py \
  experiments/complex-cart-celeste2/export/celeste2.js \
  -o experiments/complex-cart-celeste2/celeste2.cart \
  --manifest experiments/complex-cart-celeste2/celeste2-cart.json
./scripts/decompress_cart_code.py \
  experiments/complex-cart-celeste2/celeste2.cart \
  -o experiments/complex-cart-celeste2/celeste2-decoded.lua \
  --manifest experiments/complex-cart-celeste2/celeste2-code.json
./scripts/build_complex_cart_experiment.py
python3 -m unittest -v tests/test_complex_cart.py

echo "Complex-cart non-interactive stages completed."
echo "Serve repository root and open:"
echo "http://127.0.0.1:8123/experiments/complex-cart-celeste2/player/"
