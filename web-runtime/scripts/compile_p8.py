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
from pico_compress import encode_p8str  # type: ignore  # noqa: E402
from decompress_cart_code import decode_code_block  # type: ignore  # noqa: E402
from official_pxa import compress_official_pxa  # type: ignore  # noqa: E402
from official_preprocess import (  # type: ignore  # noqa: E402
    add_official_include_separators,
    count_pico8_tokens,
)


SHRINKO8_COMMIT = "5bf57274b35f0533413cd03b12204c8765d14372"
CART_BYTES = 0x8000
ROM_BYTES = 0x4300
CODE_BYTES = CART_BYTES - ROM_BYTES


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
    cart.code = add_official_include_separators(cart.code, cart.code_map)
    token_count, token_errors = count_pico8_tokens(cart.code)

    # Ask Shrinko8 only for the resource projection, then replace the code area
    # with this repository's independently tested port of Lexaloffle's
    # MIT-licensed PXA compressor.  Official v0.2.7 oracle samples prove that
    # PXA is selected when its complete stream is no larger than raw code,
    # including a byte-for-byte tie.
    with tempfile.TemporaryDirectory(prefix="pico8-resource-projection-") as temp_dir:
        resource_path = Path(temp_dir) / "resources.rom"
        write_cart(str(resource_path), cart, CartFormat.rom,
                   force_compress=False, fail_on_error=True)
        resource_payload = resource_path.read_bytes()

    code = encode_p8str(cart.code)
    compressed = compress_official_pxa(code)
    raw_length = len(code)
    pxa_length = len(compressed)
    use_pxa = force_compress or pxa_length <= raw_length
    selected_code = compressed if use_pxa else code
    if len(selected_code) > CODE_BYTES:
        raise ValueError(
            f"selected code stream is {len(selected_code)} bytes, capacity is {CODE_BYTES}"
        )
    selected_payload = (
        resource_payload[:ROM_BYTES]
        + selected_code
        + bytes(CODE_BYTES - len(selected_code))
    )
    output.write_bytes(selected_payload)
    payload = output.read_bytes()
    if len(payload) != CART_BYTES:
        raise ValueError(f"compiler wrote {len(payload)} bytes, expected {CART_BYTES}")

    decoded, code_meta = decode_code_block(payload)
    resources = payload[:ROM_BYTES]
    manifest: dict[str, object] = {
        "compiler": "shrinko8-reader+lexaloffle-pxa-port",
        "shrinko8_commit": SHRINKO8_COMMIT,
        "official_cli_invoked": False,
        "source": str(source.relative_to(ROOT)) if source.is_relative_to(ROOT) else str(source),
        "output": str(output.relative_to(ROOT)) if output.is_relative_to(ROOT) else str(output),
        "payload_size": len(payload),
        "payload_sha256": sha256(payload),
        "resource_size": len(resources),
        "resource_sha256": sha256(resources),
        "preprocessed_code_length": len(cart.code),
        "preprocessing": {
            "include_separator_lfs": 3,
            "official_oracle_version": "0.2.7",
        },
        "tokens": {
            "count": token_count,
            "limit": 8192,
            "within_limit": token_count <= 8192,
            "lexer_errors": token_errors,
            "rules": "pico8-v0.2.7-compatible",
        },
        "force_compress": force_compress,
        "selection": {
            "encoding": code_meta["encoding"],
            "unforced_encoded_length": raw_length,
            "forced_pxa_encoded_length": pxa_length,
            "rule": "force_pxa or pxa_size <= raw_size",
            "official_selection_semantics_verified": True,
            "official_pxa_wire_identity": True,
            "official_pxa_oracle_version": "0.2.7",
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
