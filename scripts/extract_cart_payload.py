#!/usr/bin/env python3
"""Extract the numeric ``_cartdat`` payload from an official PICO-8 web export.

The script does not guess a cart file format. It parses the literal decimal byte
array that the exporter places before ``var Module`` and records the exact JS
offsets used as evidence. Current v0.2.7 exports contain one 0x8000-byte block
per cart; multi-cart arrays are split only when that invariant holds.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import re
import sys


CART_BYTES = 0x8000
NAME_RE = re.compile(rb"`((?:\\.|[^`])*)`")


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def choose_js(path: Path, mode: str) -> Path:
    if path.is_file():
        return path
    if not path.is_dir():
        raise ValueError(f"input does not exist: {path}")

    preferred = sorted((path / mode).glob("*.js")) if (path / mode).is_dir() else []
    candidates = preferred or sorted(path.glob("*.js")) or sorted(path.rglob("*.js"))
    if len(candidates) != 1:
        rendered = ", ".join(str(item) for item in candidates) or "none"
        raise ValueError(
            f"expected exactly one JS export under {path} for mode {mode!r}; found {rendered}"
        )
    return candidates[0]


def decode_js_name(value: bytes) -> str:
    # Exported local filenames normally need no escaping. Decode the small,
    # deterministic escape subset without executing JavaScript.
    text = value.decode("utf-8")
    return re.sub(r"\\([\\`])", r"\1", text)


def parse_export(source: bytes) -> tuple[list[str], bytes, dict[str, int]]:
    names_decl = b"var _cartname=["
    cart_decl = b"var _cartdat=["
    names_start = source.find(names_decl)
    cart_start = source.find(cart_decl)
    if names_start < 0 or cart_start < 0 or names_start > cart_start:
        raise ValueError("could not find the expected _cartname/_cartdat declarations")

    names_close = source.find(b"];", names_start + len(names_decl))
    if names_close < 0 or names_close > cart_start:
        raise ValueError("unterminated _cartname declaration")
    names_blob = source[names_start + len(names_decl) : names_close]
    names = [decode_js_name(match.group(1)) for match in NAME_RE.finditer(names_blob)]
    if not names:
        raise ValueError("_cartname contains no backtick-quoted names")

    data_start = cart_start + len(cart_decl)
    data_close = source.find(b"];", data_start)
    if data_close < 0:
        raise ValueError("unterminated _cartdat declaration")
    data_text = source[data_start:data_close]
    if re.search(rb"[^0-9,\x09\x0a\x0d\x20]", data_text):
        raise ValueError("_cartdat contains syntax other than decimal bytes, commas, and whitespace")

    tokens = [token.strip() for token in data_text.split(b",") if token.strip()]
    values: list[int] = []
    for index, token in enumerate(tokens):
        value = int(token, 10)
        if not 0 <= value <= 255:
            raise ValueError(f"_cartdat value #{index} is outside byte range: {value}")
        values.append(value)
    payload = bytes(values)

    runtime_start = data_close + 2
    while runtime_start < len(source) and source[runtime_start] in b" \t\r\n":
        runtime_start += 1
    if not source.startswith(b"var Module", runtime_start):
        raise ValueError(
            f"expected runtime to begin with 'var Module' at byte {runtime_start}"
        )

    offsets = {
        "cartname_declaration": names_start,
        "cartdat_declaration": cart_start,
        "cartdat_values_start": data_start,
        "cartdat_values_end": data_close,
        "cartdat_close_end": data_close + 2,
        "runtime_start": runtime_start,
    }
    return names, payload, offsets


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="export JS file or exports/<sample>/ directory")
    parser.add_argument(
        "-o", "--output", type=Path, help="output .bin path (default: artifacts/<stem>-cart-payload.bin)"
    )
    parser.add_argument(
        "--mode", choices=("default", "wasm"), default="wasm", help="preferred subdirectory for directory input"
    )
    parser.add_argument(
        "--manifest", type=Path, help="manifest JSON path (default: next to output)"
    )
    parser.add_argument(
        "--split-dir", type=Path, help="also split a valid multi-cart payload into named 0x8000-byte files"
    )
    return parser


def main() -> int:
    args = build_parser().parse_args()
    try:
        js_path = choose_js(args.input, args.mode).resolve()
        source = js_path.read_bytes()
        names, payload, offsets = parse_export(source)
    except (OSError, ValueError, UnicodeError) as error:
        print(f"extract_cart_payload.py: {error}", file=sys.stderr)
        return 1

    output = args.output or Path("artifacts") / f"{js_path.stem}-cart-payload.bin"
    output = output.resolve()
    manifest_path = (args.manifest or output.with_suffix(".json")).resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(payload)

    block_aligned = len(payload) % CART_BYTES == 0
    block_count = len(payload) // CART_BYTES if block_aligned else None
    manifest: dict[str, object] = {
        "source_js": str(js_path),
        "source_js_size": len(source),
        "source_js_sha256": sha256(source),
        "cart_names": names,
        "payload_size": len(payload),
        "payload_sha256": sha256(payload),
        "cart_block_size": CART_BYTES,
        "cart_block_aligned": block_aligned,
        "cart_block_count": block_count,
        "offsets": offsets,
        "output": str(output),
    }

    if args.split_dir is not None:
        if not block_aligned or block_count != len(names):
            print(
                "extract_cart_payload.py: cannot split: payload block count does not match cart names",
                file=sys.stderr,
            )
            return 1
        split_dir = args.split_dir.resolve()
        split_dir.mkdir(parents=True, exist_ok=True)
        split_outputs = []
        for index, name in enumerate(names):
            safe_name = Path(name).name
            split_path = split_dir / f"{index:02d}-{safe_name}.bin"
            block = payload[index * CART_BYTES : (index + 1) * CART_BYTES]
            split_path.write_bytes(block)
            split_outputs.append(
                {"index": index, "name": name, "path": str(split_path), "sha256": sha256(block)}
            )
        manifest["split_outputs"] = split_outputs

    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(
        f"extracted {len(payload)} bytes ({sha256(payload)}) from {js_path} -> {output}"
    )
    print(f"manifest: {manifest_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
