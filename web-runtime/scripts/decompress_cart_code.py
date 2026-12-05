#!/usr/bin/env python3
"""Extract and decode the Lua code block from a PICO-8 32 KiB cart payload.

Supports raw Lua, the legacy ``:c:\0`` encoding, and the ``\0pxa`` encoding.
The PXA decoder is a clean Python port of the algorithm used by FAKE-08 at
commit 814991a2571ad3970e386cef48f3b148aa1c27b9, which credits Zepto8's
``src/pico8/code.cpp`` implementation. This script still validates its output
against locally generated official PICO-8 exports; the open-source
implementation is a hypothesis/source reference, not evidence by itself.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import sys

from extract_cart_payload import CART_BYTES, choose_js, parse_export


CODE_OFFSET = 0x4300
CODE_CAPACITY = CART_BYTES - CODE_OFFSET
LEGACY_LUT = b"\n 0123456789abcdefghijklmnopqrstuvwxyz!#%(){}[]<>+=/*:;.,~_"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class BitReader:
    def __init__(self, data: bytes, bit_position: int, bit_limit: int) -> None:
        self.data = data
        self.position = bit_position
        self.limit = bit_limit

    def read(self, count: int) -> int:
        if count < 0 or self.position + count > self.limit:
            raise ValueError(
                f"PXA bitstream truncated at bit {self.position}: requested {count}, "
                f"limit {self.limit}"
            )
        value = 0
        for shift in range(count):
            value |= ((self.data[self.position >> 3] >> (self.position & 7)) & 1) << shift
            self.position += 1
        return value


class MoveToFront:
    def __init__(self) -> None:
        self.state = list(range(256))

    def get(self, index: int) -> int:
        if not 0 <= index < len(self.state):
            raise ValueError(f"PXA move-to-front index outside byte range: {index}")
        value = self.state.pop(index)
        self.state.insert(0, value)
        return value


def decompress_pxa(
    code: bytes,
    *,
    include_operations: bool = False,
) -> tuple[bytes, dict[str, object]]:
    if len(code) < 8 or not code.startswith(b"\x00pxa"):
        raise ValueError("not a complete PXA code block")
    declared_length = int.from_bytes(code[4:6], "big")
    encoded_length = int.from_bytes(code[6:8], "big")
    if encoded_length < 8:
        raise ValueError(f"invalid PXA encoded length: {encoded_length}")
    if encoded_length > len(code):
        raise ValueError(
            f"PXA encoded length {encoded_length} exceeds available code bytes {len(code)}"
        )

    reader = BitReader(code, bit_position=64, bit_limit=encoded_length * 8)
    mtf = MoveToFront()
    output = bytearray()
    literal_runs = 0
    mtf_literals = 0
    back_references = 0
    operations: list[dict[str, object]] = []

    while len(output) < declared_length and reader.position < reader.limit:
        operation_start_bit = reader.position
        output_start = len(output)
        if reader.read(1):
            bit_count = 4
            while reader.read(1):
                bit_count += 1
            index = reader.read(bit_count) + (1 << bit_count) - 16
            value = mtf.get(index)
            if value == 0:
                break
            output.append(value)
            mtf_literals += 1
            if include_operations:
                operations.append({
                    "kind": "mtf_literal",
                    "start_bit": operation_start_bit,
                    "end_bit": reader.position,
                    "bit_length": reader.position - operation_start_bit,
                    "output_start": output_start,
                    "output_length": 1,
                    "mtf_index": index,
                    "value": value,
                })
            continue

        if reader.read(1):
            offset_bits = 5 if reader.read(1) else 10
        else:
            offset_bits = 15
        offset = reader.read(offset_bits) + 1

        if offset_bits == 10 and offset == 1:
            literal_runs += 1
            values = bytearray()
            while True:
                value = reader.read(8)
                if value == 0:
                    break
                output.append(value)
                values.append(value)
            if include_operations:
                operations.append({
                    "kind": "literal_run",
                    "start_bit": operation_start_bit,
                    "end_bit": reader.position,
                    "bit_length": reader.position - operation_start_bit,
                    "output_start": output_start,
                    "output_length": len(values),
                    "values_hex": values.hex(),
                })
            continue

        length = 3
        while True:
            part = reader.read(3)
            length += part
            if part != 7:
                break
        if offset > len(output):
            raise ValueError(
                f"PXA back-reference offset {offset} exceeds output size {len(output)}"
            )
        back_references += 1
        for _ in range(length):
            output.append(output[-offset])
        if include_operations:
            operations.append({
                "kind": "back_reference",
                "start_bit": operation_start_bit,
                "end_bit": reader.position,
                "bit_length": reader.position - operation_start_bit,
                "output_start": output_start,
                "output_length": length,
                "offset": offset,
            })

    if len(output) != declared_length:
        raise ValueError(
            f"PXA decoded length mismatch: declared {declared_length}, got {len(output)}"
        )
    metadata: dict[str, object] = {
        "encoding": "pxa",
        "declared_decoded_length": declared_length,
        "encoded_length": encoded_length,
        "consumed_bits": reader.position,
        "encoded_limit_bits": reader.limit,
        "mtf_literals": mtf_literals,
        "literal_runs": literal_runs,
        "back_references": back_references,
    }
    if include_operations:
        metadata["operations"] = operations
    return bytes(output), metadata


def decompress_legacy(code: bytes) -> tuple[bytes, dict[str, object]]:
    if len(code) < 8 or not code.startswith(b":c:\x00"):
        raise ValueError("not a complete legacy compressed code block")
    declared_length = int.from_bytes(code[4:6], "big")
    output = bytearray()
    position = 8

    while position < len(code) and len(output) < declared_length:
        value = code[position]
        position += 1
        if value == 0:
            if position >= len(code):
                raise ValueError("legacy literal marker at end of code block")
            output.append(code[position])
            position += 1
        elif value < 0x3C:
            output.append(LEGACY_LUT[value - 1])
        else:
            if position >= len(code):
                raise ValueError("legacy back-reference missing second byte")
            next_value = code[position]
            position += 1
            offset = (value - 0x3C) * 16 + (next_value & 0x0F)
            length = (next_value >> 4) + 2
            if offset <= 0 or offset > len(output):
                raise ValueError(
                    f"legacy back-reference offset {offset} exceeds output size {len(output)}"
                )
            for _ in range(length):
                output.append(output[-offset])

    if len(output) != declared_length:
        raise ValueError(
            f"legacy decoded length mismatch: declared {declared_length}, got {len(output)}"
        )
    return bytes(output), {
        "encoding": "legacy_c",
        "declared_decoded_length": declared_length,
        "encoded_length": position,
    }


def decode_code_block(payload: bytes) -> tuple[bytes, dict[str, object]]:
    if len(payload) != CART_BYTES:
        raise ValueError(f"expected one {CART_BYTES}-byte cart block, got {len(payload)}")
    code = payload[CODE_OFFSET:]
    if code.startswith(b"\x00pxa"):
        decoded, metadata = decompress_pxa(code)
    elif code.startswith(b":c:\x00"):
        decoded, metadata = decompress_legacy(code)
    else:
        terminator = code.find(b"\x00")
        if terminator < 0:
            terminator = len(code)
        decoded = code[:terminator]
        metadata = {
            "encoding": "raw",
            "declared_decoded_length": None,
            "encoded_length": len(decoded),
        }
    metadata.update(
        {
            "code_offset": CODE_OFFSET,
            "code_capacity": CODE_CAPACITY,
            "header_hex": code[:8].hex(),
            "decoded_length": len(decoded),
            "decoded_sha256": sha256(decoded),
        }
    )
    return decoded, metadata


def extract_p8_lua(path: Path) -> bytes:
    source = path.read_bytes().replace(b"\r\n", b"\n").replace(b"\r", b"\n")
    lines = source.splitlines(keepends=True)
    try:
        start = next(
            index for index, line in enumerate(lines)
            if line.rstrip(b"\n") == b"__lua__"
        )
    except StopIteration as error:
        raise ValueError(f"no __lua__ section in {path}") from error

    section: list[bytes] = []
    for line in lines[start + 1 :]:
        marker = line.rstrip(b"\n")
        if len(marker) > 4 and marker.startswith(b"__") and marker.endswith(b"__"):
            break
        section.append(line)
    result = b"".join(section)
    # Official payloads omit the section's final line terminator.
    if result.endswith(b"\n"):
        result = result[:-1]
    return result


def load_cart_block(path: Path, mode: str, cart_index: int) -> tuple[bytes, dict[str, object]]:
    if path.is_dir() or path.suffix.lower() == ".js":
        js_path = choose_js(path, mode).resolve()
        names, payload, offsets = parse_export(js_path.read_bytes())
        if len(payload) % CART_BYTES:
            raise ValueError(f"export payload is not {CART_BYTES}-byte aligned")
        block_count = len(payload) // CART_BYTES
        if not 0 <= cart_index < block_count:
            raise ValueError(f"cart index {cart_index} outside 0..{block_count - 1}")
        block = payload[cart_index * CART_BYTES : (cart_index + 1) * CART_BYTES]
        return block, {
            "source_kind": "export_js",
            "source": str(js_path),
            "cart_index": cart_index,
            "cart_name": names[cart_index] if cart_index < len(names) else None,
            "export_offsets": offsets,
        }

    payload = path.resolve().read_bytes()
    if len(payload) % CART_BYTES:
        raise ValueError(
            f"binary input size {len(payload)} is not a multiple of {CART_BYTES} bytes"
        )
    block_count = len(payload) // CART_BYTES
    if not 0 <= cart_index < block_count:
        raise ValueError(f"cart index {cart_index} outside 0..{block_count - 1}")
    block = payload[cart_index * CART_BYTES : (cart_index + 1) * CART_BYTES]
    return block, {
        "source_kind": "binary_payload",
        "source": str(path.resolve()),
        "cart_index": cart_index,
        "cart_name": None,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="32 KiB payload, export JS, or export directory")
    parser.add_argument("-o", "--output", type=Path, required=True, help="decoded Lua output")
    parser.add_argument("--manifest", type=Path, help="JSON manifest path")
    parser.add_argument("--expected-p8", type=Path, help="compare against this .p8 __lua__ section")
    parser.add_argument("--cart-index", type=int, default=0)
    parser.add_argument("--mode", choices=("default", "wasm"), default="wasm")
    args = parser.parse_args()

    try:
        payload, source_metadata = load_cart_block(args.input, args.mode, args.cart_index)
        decoded, code_metadata = decode_code_block(payload)
        expected = extract_p8_lua(args.expected_p8) if args.expected_p8 else None
    except (OSError, UnicodeError, ValueError) as error:
        print(f"decompress_cart_code.py: {error}", file=sys.stderr)
        return 1

    matches_expected = decoded == expected if expected is not None else None
    manifest = {
        **source_metadata,
        **code_metadata,
        "payload_size": len(payload),
        "payload_sha256": sha256(payload),
        "output": str(args.output.resolve()),
        "expected_p8": str(args.expected_p8.resolve()) if args.expected_p8 else None,
        "expected_length": len(expected) if expected is not None else None,
        "expected_sha256": sha256(expected) if expected is not None else None,
        "matches_expected_p8_lua": matches_expected,
        "algorithm_reference": {
            "project": "FAKE-08",
            "commit": "814991a2571ad3970e386cef48f3b148aa1c27b9",
            "path": "source/cart.cpp",
            "upstream_credit": "Zepto8 src/pico8/code.cpp",
        },
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(decoded)
    manifest_path = args.manifest or args.output.with_suffix(".json")
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")

    print(
        f"decoded {code_metadata['encoding']} code: {len(decoded)} bytes "
        f"({code_metadata['decoded_sha256']}) -> {args.output}"
    )
    if matches_expected is not None:
        print(f"matches {args.expected_p8} __lua__: {matches_expected}")
    return 0 if matches_expected is not False else 1


if __name__ == "__main__":
    raise SystemExit(main())
