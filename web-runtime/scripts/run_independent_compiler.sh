#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT}"

python3 -m unittest -v tests/test_compile_p8.py
python3 scripts/verify_independent_compiler.py
python3 scripts/build_independent_celeste2_player.py

echo
echo "Independent compiler verification completed without invoking PICO-8 CLI."
echo "Serve with: python3 -m http.server 8123 --bind 127.0.0.1"
echo "Open: http://127.0.0.1:8123/experiments/complex-cart-celeste2/player-independent/"
