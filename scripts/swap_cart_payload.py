#!/usr/bin/env python3
"""Build a payload-swap experiment from two official PICO-8 web exports.

Only the decimal values inside the base export's ``_cartdat`` array are
replaced. The base ``_cartname``, JS runtime suffix, HTML, and WASM companion
remain byte-for-byte those of the base export.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import shutil
import sys

from extract_cart_payload import choose_js, parse_export, sha256


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path, help="base JS file or exports/<sample> directory")
    parser.add_argument("donor", type=Path, help="donor JS file or exports/<sample> directory")
    parser.add_argument("output_dir", type=Path, help="experiment output directory")
    parser.add_argument("--mode", choices=("default", "wasm"), default="wasm")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    try:
        base_js = choose_js(args.base, args.mode).resolve()
        donor_js = choose_js(args.donor, args.mode).resolve()
        base_source = base_js.read_bytes()
        donor_source = donor_js.read_bytes()
        base_names, base_payload, base_offsets = parse_export(base_source)
        donor_names, donor_payload, donor_offsets = parse_export(donor_source)
    except (OSError, ValueError, UnicodeError) as error:
        print(f"swap_cart_payload.py: {error}", file=sys.stderr)
        return 1

    if len(base_payload) != len(donor_payload):
        print(
            f"swap_cart_payload.py: payload sizes differ: {len(base_payload)} vs {len(donor_payload)}",
            file=sys.stderr,
        )
        return 1

    base_values_start = base_offsets["cartdat_values_start"]
    base_values_end = base_offsets["cartdat_values_end"]
    donor_values_start = donor_offsets["cartdat_values_start"]
    donor_values_end = donor_offsets["cartdat_values_end"]
    swapped_source = (
        base_source[:base_values_start]
        + donor_source[donor_values_start:donor_values_end]
        + base_source[base_values_end:]
    )

    try:
        swapped_names, swapped_payload, swapped_offsets = parse_export(swapped_source)
    except ValueError as error:
        print(f"swap_cart_payload.py: generated JS failed validation: {error}", file=sys.stderr)
        return 1
    if swapped_payload != donor_payload:
        print("swap_cart_payload.py: generated payload does not match donor", file=sys.stderr)
        return 1

    output_dir = args.output_dir.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    for source_file in sorted(base_js.parent.iterdir()):
        if source_file.is_file():
            shutil.copy2(source_file, output_dir / source_file.name)
    output_js = output_dir / base_js.name
    output_js.write_bytes(swapped_source)

    base_runtime = base_source[base_offsets["runtime_start"] :]
    swapped_runtime = swapped_source[swapped_offsets["runtime_start"] :]
    runtime_unchanged = base_runtime == swapped_runtime
    manifest = {
        "base_js": str(base_js),
        "base_cart_names_retained": base_names,
        "base_payload_sha256": sha256(base_payload),
        "donor_js": str(donor_js),
        "donor_cart_names": donor_names,
        "donor_payload_sha256": sha256(donor_payload),
        "output_js": str(output_js),
        "output_js_sha256": sha256(swapped_source),
        "output_payload_sha256": sha256(swapped_payload),
        "payload_size": len(swapped_payload),
        "base_runtime_sha256": sha256(base_runtime),
        "output_runtime_sha256": sha256(swapped_runtime),
        "runtime_unchanged": runtime_unchanged,
        "base_offsets": base_offsets,
        "donor_offsets": donor_offsets,
        "output_offsets": swapped_offsets,
        "operation": "replace only bytes between _cartdat=[ and ]; in base JS",
    }
    manifest_path = output_dir / "experiment.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    (output_dir / "README.md").write_text(
        "# Payload swap experiment\n\n"
        f"Base export: `{base_js}`\n\n"
        f"Donor export: `{donor_js}`\n\n"
        "Only the decimal values inside `_cartdat` were replaced. The base name, HTML, "
        "runtime suffix, and WASM file were retained. See `experiment.json` for hashes and offsets.\n",
        encoding="utf-8",
    )

    print(f"wrote payload swap: {output_js}")
    print(f"payload sha256: {sha256(swapped_payload)}")
    print(f"runtime unchanged: {runtime_unchanged} ({sha256(base_runtime)})")
    return 0 if runtime_unchanged else 1


if __name__ == "__main__":
    raise SystemExit(main())
