#!/bin/sh

# Export all controlled differential carts with the official PICO-8 CLI.
# Existing export directories are updated in place; this script never removes files.

set -u

SCRIPT_DIR=$(CDPATH= cd "$(dirname "$0")" && pwd -P)
ROOT_DIR=$(CDPATH= cd "$SCRIPT_DIR/.." && pwd -P)
PICO8_BIN=${PICO8_BIN:-/Applications/PICO-8.app/Contents/MacOS/pico8}
SDL_VIDEODRIVER_VALUE=${SDL_VIDEODRIVER:-dummy}
SDL_AUDIODRIVER_VALUE=${SDL_AUDIODRIVER:-dummy}
SAMPLES_DIR="$ROOT_DIR/samples"
EXPORTS_DIR=${EXPORTS_DIR:-"$ROOT_DIR/exports"}

if [ ! -x "$PICO8_BIN" ]; then
  printf 'error: PICO-8 executable not found or not executable: %s\n' "$PICO8_BIN" >&2
  printf 'set PICO8_BIN to the official executable path and retry\n' >&2
  exit 2
fi

mkdir -p "$EXPORTS_DIR" || exit 2

overall_status=0

export_one() {
  name=$1
  mode=$2
  input="$SAMPLES_DIR/$name.p8"
  output_dir="$EXPORTS_DIR/$name/$mode"
  output_name="$name.html"

  if [ "$mode" = wasm ]; then
    export_param="-w $output_name"
  else
    export_param="$output_name"
  fi

  if ! mkdir -p "$output_dir"; then
    printf 'error: cannot create export directory: %s\n' "$output_dir" >&2
    return 1
  fi

  printf "cd '%s' && SDL_VIDEODRIVER='%s' SDL_AUDIODRIVER='%s' '%s' '%s' -export '%s'\n" \
    "$output_dir" "$SDL_VIDEODRIVER_VALUE" "$SDL_AUDIODRIVER_VALUE" \
    "$PICO8_BIN" "$input" "$export_param" >"$output_dir/command.txt"
  printf 'exporting %s (%s) -> %s/%s\n' "$input" "$mode" "$output_dir" "$output_name"

  if (cd "$output_dir" && SDL_VIDEODRIVER="$SDL_VIDEODRIVER_VALUE" \
      SDL_AUDIODRIVER="$SDL_AUDIODRIVER_VALUE" "$PICO8_BIN" "$input" -export "$export_param") \
      >"$output_dir/stdout.log" 2>"$output_dir/stderr.log"; then
    exit_status=0
  else
    exit_status=$?
  fi

  printf '%s\n' "$exit_status" >"$output_dir/exit-status.txt"
  return "$exit_status"
}

for name in \
  empty \
  constant_a constant_b \
  sprite_a sprite_b \
  map_a map_b \
  sfx_a sfx_b \
  length_short length_long
do
  input="$SAMPLES_DIR/$name.p8"

  if [ ! -f "$input" ]; then
    printf 'error: missing sample: %s\n' "$input" >&2
    overall_status=1
    continue
  fi

  if ! export_one "$name" default; then
    overall_status=1
  fi
  if ! export_one "$name" wasm; then
    overall_status=1
  fi
done

exit "$overall_status"
