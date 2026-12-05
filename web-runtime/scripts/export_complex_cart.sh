#!/usr/bin/env bash
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PICO8_BIN="${PICO8_BIN:-/Applications/PICO-8.app/Contents/MacOS/pico8}"
INPUT="${ROOT}/external-carts/celeste2/celeste2-web.p8"
OUTPUT_DIR="${ROOT}/experiments/complex-cart-celeste2/export"
OUTPUT_NAME="celeste2.html"
EXPORT_PARAM="-w ${OUTPUT_NAME}"

if [[ ! -x "${PICO8_BIN}" ]]; then
  echo "error: PICO-8 executable not found: ${PICO8_BIN}" >&2
  exit 2
fi
if [[ ! -f "${INPUT}" ]]; then
  echo "error: external cart fixture missing: ${INPUT}" >&2
  exit 2
fi

mkdir -p "${OUTPUT_DIR}"
printf "cd '%s' && '%s' '%s' -export '%s'\n" \
  "${OUTPUT_DIR}" "${PICO8_BIN}" "${INPUT}" "${EXPORT_PARAM}" \
  >"${OUTPUT_DIR}/command.txt"

if (cd "${OUTPUT_DIR}" && "${PICO8_BIN}" "${INPUT}" -export "${EXPORT_PARAM}") \
    >"${OUTPUT_DIR}/stdout.log" 2>"${OUTPUT_DIR}/stderr.log"; then
  status=0
else
  status=$?
fi
printf '%s\n' "${status}" >"${OUTPUT_DIR}/exit-status.txt"
echo "complex cart export exit ${status}: ${OUTPUT_DIR}"
exit "${status}"
