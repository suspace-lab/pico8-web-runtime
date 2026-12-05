#!/usr/bin/env python3
"""Reproduce PICO-8 v0.2.7 ``SAVE @URL`` code and sprite parameters."""

from __future__ import annotations

import argparse
import base64
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from compile_p8 import compile_p8
from decompress_cart_code import CART_BYTES, CODE_OFFSET, decode_code_block


PICO_BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-"
PICO_BASE64_ALTCHARS = b"_-"
OFFICIAL_URL_PREFIX = "https://pico-8-edu.com/?c="
OFFICIAL_URL_VISIBLE_LIMIT = 2039
GFX_BYTES = 0x2000
GFX_PIXELS = 128 * 128


def pico_base64_encode(data: bytes) -> str:
    """Encode with the official URL alphabet, retaining RFC 4648 padding."""
    return base64.b64encode(data, altchars=PICO_BASE64_ALTCHARS).decode("ascii")


def pico_base64_decode(text: str) -> bytes:
    return base64.b64decode(text, altchars=PICO_BASE64_ALTCHARS, validate=True)


def unpack_gfx_pixels(payload: bytes) -> list[int]:
    if len(payload) != CART_BYTES:
        raise ValueError(f"expected {CART_BYTES} cart bytes, got {len(payload)}")
    pixels: list[int] = []
    for value in payload[:GFX_BYTES]:
        pixels.extend((value & 0x0F, value >> 4))
    return pixels


def pack_gfx_pixels(pixels: list[int]) -> bytes:
    if len(pixels) != GFX_PIXELS:
        raise ValueError(f"expected {GFX_PIXELS} pixels, got {len(pixels)}")
    return bytes(
        (pixels[index] & 0x0F) | ((pixels[index + 1] & 0x0F) << 4)
        for index in range(0, len(pixels), 2)
    )


def encode_gfx_parameter(payload: bytes) -> str:
    """Encode the official trailing-zero-trimmed sprite RLE parameter."""
    pixels = unpack_gfx_pixels(payload)
    last_nonzero = -1
    for index, color in enumerate(pixels):
        if color:
            last_nonzero = index
    if last_nonzero < 0:
        return ""

    output: list[str] = []
    position = 0
    limit = last_nonzero + 1
    while position < limit:
        color = pixels[position]
        count = 1
        while position + count < limit and count < 67 and pixels[position + count] == color:
            count += 1
        if count <= 3:
            output.append(PICO_BASE64_ALPHABET[((count - 1) << 4) | color])
        else:
            output.append(PICO_BASE64_ALPHABET[0x30 | color])
            output.append(PICO_BASE64_ALPHABET[count - 4])
        position += count
    return "".join(output)


def decode_gfx_parameter(text: str) -> bytes:
    values = {character: index for index, character in enumerate(PICO_BASE64_ALPHABET)}
    pixels: list[int] = []
    position = 0
    while position < len(text):
        try:
            value = values[text[position]]
        except KeyError as error:
            raise ValueError(f"invalid PICO-8 URL gfx character: {text[position]!r}") from error
        position += 1
        color = value & 0x0F
        count = (value >> 4) + 1
        if count == 4:
            if position >= len(text):
                raise ValueError("truncated extended PICO-8 URL gfx run")
            try:
                count += values[text[position]]
            except KeyError as error:
                raise ValueError(f"invalid PICO-8 URL gfx character: {text[position]!r}") from error
            position += 1
        if len(pixels) + count > GFX_PIXELS:
            raise ValueError("PICO-8 URL gfx data exceeds 128x128 pixels")
        pixels.extend([color] * count)
    pixels.extend([0] * (GFX_PIXELS - len(pixels)))
    return pack_gfx_pixels(pixels)


def code_stream_from_payload(payload: bytes) -> bytes:
    _, metadata = decode_code_block(payload)
    length = int(metadata["encoded_length"])
    return payload[CODE_OFFSET:CODE_OFFSET + length]


def payload_to_url(payload: bytes, *, prefix: str = OFFICIAL_URL_PREFIX) -> str:
    code = pico_base64_encode(code_stream_from_payload(payload))
    gfx = encode_gfx_parameter(payload)
    url = prefix + code
    if gfx:
        url += "&g=" + gfx
    if len(url) > OFFICIAL_URL_VISIBLE_LIMIT:
        raise ValueError(
            f"official SAVE @URL limit exceeded: {len(url)} / {OFFICIAL_URL_VISIBLE_LIMIT} chars"
        )
    return url


def decode_url(url: str) -> tuple[bytes, bytes]:
    parameters = parse_qs(urlsplit(url).query, strict_parsing=True, keep_blank_values=True)
    if set(parameters) - {"c", "g"} or len(parameters.get("c", [])) != 1:
        raise ValueError("expected exactly one c parameter and optional g parameter")
    if len(parameters.get("g", [])) > 1:
        raise ValueError("expected at most one g parameter")
    code = pico_base64_decode(parameters["c"][0])
    gfx = decode_gfx_parameter(parameters.get("g", [""])[0])
    return code, gfx


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="input .p8 cart")
    parser.add_argument("--payload", type=Path, help="optional compiled 32 KiB payload output")
    args = parser.parse_args()
    if args.payload:
        compile_p8(args.source, args.payload)
        payload = args.payload.read_bytes()
    else:
        import tempfile
        with tempfile.TemporaryDirectory(prefix="pico8-save-url-") as temp_dir:
            payload_path = Path(temp_dir) / "cart.bin"
            compile_p8(args.source, payload_path)
            payload = payload_path.read_bytes()
    print(payload_to_url(payload))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
