#!/usr/bin/env python3
"""Verify the PICO-8 PNG low-bit container without Pillow or the official CLI."""

from __future__ import annotations

import argparse
import hashlib
import struct
import zlib
from pathlib import Path

from decompress_cart_code import decode_code_block


WIDTH, HEIGHT, CART_BYTES = 160, 205, 0x8000
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def decode_rgba(path: Path) -> tuple[int, int, bytes]:
    data = path.read_bytes()
    if not data.startswith(PNG_SIGNATURE):
        raise ValueError("not a PNG file")
    pos = len(PNG_SIGNATURE)
    width = height = bit_depth = color_type = None
    compressed = bytearray()
    while pos < len(data):
        length = struct.unpack(">I", data[pos:pos + 4])[0]
        kind = data[pos + 4:pos + 8]
        chunk = data[pos + 8:pos + 8 + length]
        pos += 12 + length
        if kind == b"IHDR":
            width, height, bit_depth, color_type, compression, filt, interlace = struct.unpack(">IIBBBBB", chunk)
            if (bit_depth, color_type, compression, filt, interlace) != (8, 6, 0, 0, 0):
                raise ValueError("only non-interlaced RGBA8 PNGs are supported")
        elif kind == b"IDAT":
            compressed.extend(chunk)
        elif kind == b"IEND":
            break
    if width is None or height is None:
        raise ValueError("PNG has no IHDR")
    raw = zlib.decompress(compressed)
    stride = width * 4
    rows: list[bytes] = []
    previous = bytearray(stride)
    pos = 0
    for _ in range(height):
        filter_type = raw[pos]
        pos += 1
        current = bytearray(raw[pos:pos + stride])
        pos += stride
        for index in range(stride):
            left = current[index - 4] if index >= 4 else 0
            up = previous[index]
            up_left = previous[index - 4] if index >= 4 else 0
            if filter_type == 1:
                current[index] = (current[index] + left) & 0xff
            elif filter_type == 2:
                current[index] = (current[index] + up) & 0xff
            elif filter_type == 3:
                current[index] = (current[index] + ((left + up) // 2)) & 0xff
            elif filter_type == 4:
                estimate = left + up - up_left
                pa, pb, pc = abs(estimate - left), abs(estimate - up), abs(estimate - up_left)
                predictor = left if pa <= pb and pa <= pc else up if pb <= pc else up_left
                current[index] = (current[index] + predictor) & 0xff
            elif filter_type != 0:
                raise ValueError(f"unsupported PNG filter {filter_type}")
        rows.append(bytes(current))
        previous = current
    return width, height, b"".join(rows)


def decode_cart(path: Path) -> bytes:
    width, height, pixels = decode_rgba(path)
    if (width, height) != (WIDTH, HEIGHT):
        raise ValueError(f"expected {WIDTH}x{HEIGHT}, got {width}x{height}")
    return bytes(
        ((pixels[index * 4 + 2] & 3) << 0)
        | ((pixels[index * 4 + 1] & 3) << 2)
        | ((pixels[index * 4] & 3) << 4)
        | ((pixels[index * 4 + 3] & 3) << 6)
        for index in range(CART_BYTES)
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("png", type=Path)
    parser.add_argument("--expected", type=Path)
    parser.add_argument(
        "--expected-semantic",
        type=Path,
        help="compare resources and decoded Lua while allowing a different valid PXA stream",
    )
    args = parser.parse_args()
    payload = decode_cart(args.png)
    if args.expected:
        expected = args.expected.read_bytes()
        if expected != payload:
            raise SystemExit("decoded payload differs from expected 0x8000-byte cart")
    if args.expected_semantic:
        expected = args.expected_semantic.read_bytes()
        decoded, _ = decode_code_block(payload)
        expected_decoded, _ = decode_code_block(expected)
        if payload[:0x4300] != expected[:0x4300] or decoded != expected_decoded:
            raise SystemExit("decoded payload differs semantically from expected cart")
    print(f"png: {args.png} ({WIDTH}x{HEIGHT} RGBA8)")
    print(f"cart_bytes: {len(payload)}")
    print(f"cart_sha256: {hashlib.sha256(payload).hexdigest()}")
    print(f"code_prefix: {payload[0x4300:0x4308].hex()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
