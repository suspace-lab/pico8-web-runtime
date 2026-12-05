#!/usr/bin/env bash
set -euo pipefail

# Export the bundled LOAD() fixture with the official PICO-8 CLI.
# SDL dummy drivers keep this headless experiment reproducible on macOS hosts
# where AppKit/audio initialization would otherwise abort before EXPORT runs.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PICO8_BIN="${PICO8_BIN:-/Applications/PICO-8.app/Contents/MacOS/pico8}"
OUT="${EXPORTS_DIR:-${ROOT}/exports}/multicart_load_main/official-wasm"
mkdir -p "${OUT}"

if [[ ! -x "${PICO8_BIN}" ]]; then
  echo "error: PICO-8 executable not found or not executable: ${PICO8_BIN}" >&2
  exit 2
fi

# EXPORT resolves extra carts relative to its working directory. Keep the two
# source files beside the recorded command instead of relying on an absolute
# path that the exporter may reject as an external cart.
cp "${ROOT}/samples/multicart_load_main.p8" "${ROOT}/samples/multicart_load_data.p8" "${OUT}/"
command=("${PICO8_BIN}" "multicart_load_main.p8" -export "-w multicart_load_main.html multicart_load_data.p8")
printf 'SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy cd %s' "${OUT}" > "${OUT}/command.txt"
printf ' %s' "${command[*]}" >> "${OUT}/command.txt"
printf '\n' >> "${OUT}/command.txt"

if (cd "${OUT}" && SDL_VIDEODRIVER="${SDL_VIDEODRIVER:-dummy}" \
    SDL_AUDIODRIVER="${SDL_AUDIODRIVER:-dummy}" "${command[@]}") \
    >"${OUT}/stdout.log" 2>"${OUT}/stderr.log"; then
  rc=0
else
  rc=$?
fi
printf '%s\n' "${rc}" > "${OUT}/exit-status.txt"
if [[ "${rc}" -ne 0 ]]; then
  echo "official multicart export failed with exit ${rc}; see ${OUT}" >&2
  exit "${rc}"
fi

python3 "${ROOT}/scripts/extract_cart_payload.py" \
  "${OUT}/multicart_load_main.js" \
  --mode wasm \
  --output "${ROOT}/artifacts/payloads/multicart_load_main-cart-payload.bin" \
  --manifest "${ROOT}/artifacts/payloads/multicart_load_main-cart-payload.json" \
  --split-dir "${ROOT}/artifacts/payloads/multicart_load_main-cart-payloads"

echo "official bundled export: ${OUT}"
