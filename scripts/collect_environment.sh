#!/usr/bin/env bash
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${ROOT}/artifacts/environment"
PICO8_APP="${PICO8_APP:-/Applications/PICO-8.app}"
PICO8_BIN="${PICO8_BIN:-${PICO8_APP}/Contents/MacOS/pico8}"
PICO8_DAT="${PICO8_APP}/Contents/MacOS/pico8.dat"
MANUAL="${PICO8_MANUAL:-${HOME}/Downloads/pico-8/pico-8_manual.txt}"

mkdir -p "${OUT_DIR}"

{
  echo "collected_at_utc=$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "working_root=${ROOT}"
  echo "uname=$(uname -a)"
  sw_vers 2>&1
  echo "pico8_app=${PICO8_APP}"
  echo "pico8_bin=${PICO8_BIN}"
  if [[ -f "${PICO8_APP}/Contents/Info.plist" ]]; then
    echo "pico8_bundle_version=$(plutil -extract CFBundleShortVersionString raw "${PICO8_APP}/Contents/Info.plist")"
  fi
  if [[ -f "${PICO8_BIN}" ]]; then
    file "${PICO8_BIN}"
    shasum -a 256 "${PICO8_BIN}"
    stat -f 'pico8_size=%z pico8_mtime=%Sm' -t '%Y-%m-%dT%H:%M:%S%z' "${PICO8_BIN}"
  fi
  if [[ -f "${PICO8_DAT}" ]]; then
    file "${PICO8_DAT}"
    shasum -a 256 "${PICO8_DAT}"
    stat -f 'pico8_dat_size=%z pico8_dat_mtime=%Sm' -t '%Y-%m-%dT%H:%M:%S%z' "${PICO8_DAT}"
  fi
  if [[ -f "${MANUAL}" ]]; then
    echo "manual=${MANUAL}"
    shasum -a 256 "${MANUAL}"
    sed -n '1,10p' "${MANUAL}"
  else
    echo "manual_missing=${MANUAL}"
  fi
} >"${OUT_DIR}/environment.txt"

{
  for tool in file shasum sha256sum strings xxd cmp node npm python3 wasm-objdump wasm2wat wasm-tools; do
    if command -v "${tool}" >/dev/null 2>&1; then
      printf '%s\t%s\n' "${tool}" "$(command -v "${tool}")"
    else
      printf '%s\tMISSING\n' "${tool}"
    fi
  done
} >"${OUT_DIR}/tools.tsv"

if [[ -f "${MANUAL}" ]]; then
  rg -n -i -C 1 \
    'pico8 \[switches\]|-export param_str|stand-alone html player|Use -w to export|Exporting Multiple Cartridges|During runtime, the extra carts|headless mode|single \(lowercase\) string' \
    "${MANUAL}" >"${OUT_DIR}/manual-cli-export-evidence.txt"
fi

echo "wrote ${OUT_DIR}"
