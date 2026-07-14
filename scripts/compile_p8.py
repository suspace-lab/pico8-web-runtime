#!/usr/bin/env python3
"""Compile a text .p8 cart to the 32 KiB ROM consumed by the web runtime.

This deliberately uses the pinned, MIT-licensed Shrinko8 cart reader/writer
and never invokes the official PICO-8 executable.  The output is a raw 0x8000
byte cart image: 0x0000..0x42ff are resources and 0x4300..0x7fff are the
raw/PXA code area consumed by the official browser runtime.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import tempfile
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
SHRINKO8 = ROOT / "third_party" / "shrinko8"
SCRIPTS = ROOT / "scripts"
sys.path.insert(0, str(SHRINKO8))
sys.path.insert(0, str(SCRIPTS))

from pico_cart import CartFormat, read_cart, write_cart  # type: ignore  # noqa: E402
from decompress_cart_code import decode_code_block  # type: ignore  # noqa: E402


SHRINKO8_COMMIT = "5bf57274b35f0533413cd03b12204c8765d14372"
CART_BYTES = 0x8000
ROM_BYTES = 0x4300
# Observed on v0.2.7 controlled exports: 77/78-byte code stays raw while
# 88/96-byte code is emitted as PXA. This remains an explicit, testable
# compatibility heuristic until more boundary carts are captured.
OBSERVED_PXA_THRESHOLD = 80


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def compile_p8(source: Path, output: Path, manifest_path: Path | None = None,
               force_compress: bool = False) -> dict[str, object]:
    """Compile *source* without CLI and write a fixed-size raw cart image."""
    source = source.resolve()
    output = output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)

    # Shrinko8 recursively handles literal #include directives relative to the
    # source path.  No PICO-8 executable, pico8.dat, or generated HTML is used.
    cart = read_cart(str(source), CartFormat.p8)

    # The open-source compressor can produce both representations.  Generate
    # both in a temporary directory, then select one without invoking PICO-8.
    # This captures the observed official behavior for short carts while still
    # choosing PXA when it materially saves space.
    with tempfile.TemporaryDirectory(prefix="pico8-compile-") as temp_dir:
        raw_path = Path(temp_dir) / "raw.rom"
        pxa_path = Path(temp_dir) / "pxa.rom"
        write_cart(str(raw_path), cart, CartFormat.rom,
                   force_compress=False, fail_on_error=True)
        write_cart(str(pxa_path), cart, CartFormat.rom,
                   force_compress=True, fail_on_error=True)
        raw_payload = raw_path.read_bytes()
        pxa_payload = pxa_path.read_bytes()
        _, raw_meta = decode_code_block(raw_payload)
        _, pxa_meta = decode_code_block(pxa_payload)
        raw_length = int(raw_meta["encoded_length"])
        pxa_length = int(pxa_meta["encoded_length"])
        use_pxa = force_compress or len(cart.code) >= OBSERVED_PXA_THRESHOLD or pxa_length < raw_length
        selected_payload = pxa_payload if use_pxa else raw_payload
        output.write_bytes(selected_payload)
    payload = output.read_bytes()
    if len(payload) != CART_BYTES:
        raise ValueError(f"compiler wrote {len(payload)} bytes, expected {CART_BYTES}")

    decoded, code_meta = decode_code_block(payload)
    resources = payload[:ROM_BYTES]
    manifest: dict[str, object] = {
        "compiler": "shrinko8",
        "shrinko8_commit": SHRINKO8_COMMIT,
        "official_cli_invoked": False,
        "source": str(source.relative_to(ROOT)) if source.is_relative_to(ROOT) else str(source),
        "output": str(output.relative_to(ROOT)) if output.is_relative_to(ROOT) else str(output),
        "payload_size": len(payload),
        "payload_sha256": sha256(payload),
        "resource_size": len(resources),
        "resource_sha256": sha256(resources),
        "preprocessed_code_length": len(cart.code),
        "force_compress": force_compress,
        "selection": {
            "encoding": code_meta["encoding"],
            "unforced_encoded_length": raw_length,
            "forced_pxa_encoded_length": pxa_length,
            "observed_pxa_threshold": OBSERVED_PXA_THRESHOLD,
            "rule": "force_pxa or code_length >= 80 or pxa_size < raw_size",
            "inferred_from_v027_samples": True,
        },
        "code": {
            "encoding": code_meta["encoding"],
            "encoded_length": code_meta["encoded_length"],
            "decoded_length": len(decoded),
            "decoded_sha256": sha256(decoded),
        },
    }
    if manifest_path:
        manifest_path = manifest_path.resolve()
        manifest_path.parent.mkdir(parents=True, exist_ok=True)
        manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n",
                                 encoding="utf-8")
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="input .p8")
    parser.add_argument("-o", "--output", type=Path, required=True, help="raw 32 KiB cart")
    parser.add_argument("--manifest", type=Path, help="write JSON diagnostics")
    parser.add_argument("--force-compress", action="store_true",
                        help="use PXA even when raw code would fit")
    args = parser.parse_args()
    try:
        manifest = compile_p8(args.source, args.output, args.manifest, args.force_compress)
    except (OSError, UnicodeError, ValueError, KeyError) as error:
        print(f"compile_p8.py: {error}", file=sys.stderr)
        return 1
    print(f"compiled {manifest['source']} -> {manifest['output']}")
    print(f"payload: {manifest['payload_size']} bytes {manifest['payload_sha256']}")
    print(f"code: {manifest['code']['encoding']} {manifest['code']['decoded_length']} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
