#!/usr/bin/env python3
"""Build and validate a labelled 160x205 PICO-8 PNG cart without the official CLI."""

from __future__ import annotations

import argparse
import binascii
import hashlib
import json
import struct
import subprocess
import tempfile
import zlib
from pathlib import Path

from compile_p8 import compile_p8
from p8_png_check import decode_cart, decode_rgba


WIDTH = 160
HEIGHT = 205
CART_BYTES = 0x8000
LABEL_WIDTH = 128
LABEL_HEIGHT = 128
LABEL_X = 16
LABEL_Y = 24
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
PALETTE = (
    (0x00, 0x00, 0x00), (0x1D, 0x2B, 0x53), (0x7E, 0x25, 0x53), (0x00, 0x87, 0x51),
    (0xAB, 0x52, 0x36), (0x5F, 0x57, 0x4F), (0xC2, 0xC3, 0xC7), (0xFF, 0xF1, 0xE8),
    (0xFF, 0x00, 0x4D), (0xFF, 0xA3, 0x00), (0xFF, 0xEC, 0x27), (0x00, 0xE4, 0x36),
    (0x29, 0xAD, 0xFF), (0x83, 0x76, 0x9C), (0xFF, 0x77, 0xA8), (0xFF, 0xCC, 0xAA),
)

FONT = {
    " ": (0, 0, 0, 0, 0), "-": (0, 0, 7, 0, 0), ".": (0, 0, 0, 0, 2), ":": (0, 2, 0, 2, 0),
    "0": (7, 5, 5, 5, 7), "1": (2, 6, 2, 2, 7), "2": (7, 1, 7, 4, 7), "3": (7, 1, 7, 1, 7),
    "4": (5, 5, 7, 1, 1), "5": (7, 4, 7, 1, 7), "6": (7, 4, 7, 5, 7), "7": (7, 1, 1, 2, 2),
    "8": (7, 5, 7, 5, 7), "9": (7, 5, 7, 1, 7), "A": (2, 5, 7, 5, 5), "B": (6, 5, 6, 5, 6),
    "C": (3, 4, 4, 4, 3), "D": (6, 5, 5, 5, 6), "E": (7, 4, 6, 4, 7), "F": (7, 4, 6, 4, 4),
    "G": (3, 4, 5, 5, 3), "H": (5, 5, 7, 5, 5), "I": (7, 2, 2, 2, 7), "J": (1, 1, 1, 5, 2),
    "K": (5, 5, 6, 5, 5), "L": (4, 4, 4, 4, 7), "M": (5, 7, 7, 5, 5), "N": (5, 7, 7, 7, 5),
    "O": (2, 5, 5, 5, 2), "P": (6, 5, 6, 4, 4), "Q": (2, 5, 5, 3, 1), "R": (6, 5, 6, 5, 5),
    "S": (3, 4, 2, 1, 6), "T": (7, 2, 2, 2, 2), "U": (5, 5, 5, 5, 7), "V": (5, 5, 5, 5, 2),
    "W": (5, 5, 7, 7, 5), "X": (5, 5, 2, 5, 5), "Y": (5, 5, 2, 2, 2), "Z": (7, 1, 2, 4, 7),
    "?": (7, 1, 3, 0, 2),
}


def parse_label(source: str) -> bytes | None:
    """Parse the optional 128x128 indexed ``__label__`` section from .p8 text."""
    lines = source.splitlines()
    try:
        start = lines.index("__label__") + 1
    except ValueError:
        return None
    label = bytearray(LABEL_WIDTH * LABEL_HEIGHT)
    row = 0
    for line in lines[start:]:
        if line.startswith("__") and line.endswith("__"):
            break
        if row >= LABEL_HEIGHT:
            break
        for column, character in enumerate(line.strip()[:LABEL_WIDTH]):
            if character.lower() not in "0123456789abcdef":
                raise ValueError(f"invalid __label__ colour {character!r} at row {row}, column {column}")
            label[row * LABEL_WIDTH + column] = int(character, 16)
        row += 1
    return bytes(label)


def gfx_label(payload: bytes) -> bytes:
    if len(payload) != CART_BYTES:
        raise ValueError(f"expected {CART_BYTES} payload bytes")
    pixels = bytearray(LABEL_WIDTH * LABEL_HEIGHT)
    for index, value in enumerate(payload[:0x2000]):
        pixels[index * 2] = value & 0x0F
        pixels[index * 2 + 1] = value >> 4
    return bytes(pixels)


def image_label(path: Path) -> bytes:
    width, height, rgba = decode_rgba(path)
    if (width, height) != (LABEL_WIDTH, LABEL_HEIGHT):
        raise ValueError(f"label image must be {LABEL_WIDTH}x{LABEL_HEIGHT}, got {width}x{height}")
    output = bytearray(LABEL_WIDTH * LABEL_HEIGHT)
    for index in range(len(output)):
        rgb = rgba[index * 4:index * 4 + 3]
        output[index] = min(range(len(PALETTE)), key=lambda colour: sum((rgb[channel] - PALETTE[colour][channel]) ** 2 for channel in range(3)))
    return bytes(output)


def render_scene_label(payload: bytes, scene: Path | None = None, preset: str | None = None) -> bytes:
    script = Path(__file__).with_name("render_pico_scene.mjs")
    with tempfile.TemporaryDirectory(prefix="pico8-scene-") as temp_dir:
        cart_path = Path(temp_dir) / "cart.bin"
        label_path = Path(temp_dir) / "label.idx"
        cart_path.write_bytes(payload)
        command = ["node", str(script), str(cart_path), "-o", str(label_path)]
        if scene is not None:
            command.extend(["--scene", str(scene.resolve())])
        if preset is not None:
            command.extend(["--preset", preset])
        subprocess.run(command, check=True, capture_output=True, text=True)
        label = label_path.read_bytes()
    if len(label) != LABEL_WIDTH * LABEL_HEIGHT:
        raise RuntimeError("scene renderer returned an invalid label")
    return label


def compose_label(label: bytes | None, *, template: str = "plain", title: str = "", author: str = "") -> bytes | None:
    if template not in {"plain", "card", "frame"}:
        raise ValueError(f"unsupported label template: {template}")
    if label is None and template == "plain" and not title and not author:
        return None
    pixels = bytearray(label or bytes(LABEL_WIDTH * LABEL_HEIGHT))

    def fill(x0: int, y0: int, x1: int, y1: int, colour: int) -> None:
        for y in range(max(0, y0), min(LABEL_HEIGHT - 1, y1) + 1):
            for x in range(max(0, x0), min(LABEL_WIDTH - 1, x1) + 1):
                pixels[y * LABEL_WIDTH + x] = colour

    def text(value: str, y: int, colour: int) -> None:
        rendered = value.upper()[:31]
        x0 = max(2, (LABEL_WIDTH - len(rendered) * 4) // 2)
        for char_index, character in enumerate(rendered):
            glyph = FONT.get(character, FONT["?"])
            for row, bits in enumerate(glyph):
                for column in range(3):
                    if bits & (1 << (2 - column)):
                        pixels[(y + row) * LABEL_WIDTH + x0 + char_index * 4 + column] = colour

    if template == "frame":
        for offset, colour in ((1, 12), (3, 1)):
            for x in range(offset, LABEL_WIDTH - offset):
                pixels[offset * LABEL_WIDTH + x] = colour
                pixels[(LABEL_HEIGHT - 1 - offset) * LABEL_WIDTH + x] = colour
            for y in range(offset, LABEL_HEIGHT - offset):
                pixels[y * LABEL_WIDTH + offset] = colour
                pixels[y * LABEL_WIDTH + LABEL_WIDTH - 1 - offset] = colour
    if template == "card" or title:
        fill(0, 0, 127, 10, 1)
        if title:
            text(title, 3, 7)
    if template == "card" or author:
        fill(0, 117, 127, 127, 1)
        if author:
            text(author, 120, 6)
    return bytes(pixels)


def carrier_rgba(payload: bytes, label: bytes | None = None) -> bytes:
    if len(payload) != CART_BYTES:
        raise ValueError(f"expected {CART_BYTES} payload bytes, got {len(payload)}")
    if label is not None and len(label) != LABEL_WIDTH * LABEL_HEIGHT:
        raise ValueError(f"expected {LABEL_WIDTH * LABEL_HEIGHT} label pixels")
    output = bytearray(WIDTH * HEIGHT * 4)
    for index in range(WIDTH * HEIGHT):
        byte = payload[index] if index < len(payload) else 0
        x, y = index % WIDTH, index // WIDTH
        lx, ly = x - LABEL_X, y - LABEL_Y
        if label is not None and 0 <= lx < LABEL_WIDTH and 0 <= ly < LABEL_HEIGHT:
            base = PALETTE[label[ly * LABEL_WIDTH + lx] & 0x0F]
        elif label is not None:
            base = (20, 24, 32)
        else:
            base = (252, 252, 252)
        offset = index * 4
        output[offset] = (base[0] & 0xFC) | ((byte >> 4) & 3)
        output[offset + 1] = (base[1] & 0xFC) | ((byte >> 2) & 3)
        output[offset + 2] = (base[2] & 0xFC) | (byte & 3)
        output[offset + 3] = 0xFC | ((byte >> 6) & 3)
    return bytes(output)


def png_chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", binascii.crc32(kind + data) & 0xFFFFFFFF)


def encode_rgba_png(rgba: bytes, width: int, height: int) -> bytes:
    if width <= 0 or height <= 0 or len(rgba) != width * height * 4:
        raise ValueError("invalid RGBA image size")
    stride = width * 4
    scanlines = b"".join(b"\0" + rgba[row * stride:(row + 1) * stride] for row in range(height))
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return PNG_SIGNATURE + png_chunk(b"IHDR", ihdr) + png_chunk(b"IDAT", zlib.compress(scanlines, 9)) + png_chunk(b"IEND", b"")


def encode_png(rgba: bytes) -> bytes:
    return encode_rgba_png(rgba, WIDTH, HEIGHT)


def build_p8_png(payload: bytes, label: bytes | None = None) -> bytes:
    return encode_png(carrier_rgba(payload, label))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="input .p8 source or 32 KiB .cart payload")
    parser.add_argument("-o", "--output", type=Path, required=True, help="output .p8.png")
    labels = parser.add_mutually_exclusive_group()
    labels.add_argument("--label-from-gfx", action="store_true", help="use the 128x128 sprite sheet as the visible label")
    labels.add_argument("--label-from-map", action="store_true", help="render the first 16x16 map cells as the visible label")
    labels.add_argument("--label-image", type=Path, help="use a 128x128 RGBA8 game-frame PNG as the visible label")
    labels.add_argument("--label-scene", type=Path, help="render a declarative scene JSON as the visible label")
    labels.add_argument("--no-label", action="store_true", help="emit a plain carrier even if source has __label__")
    parser.add_argument("--template", choices=("plain", "card", "frame"), default="plain", help="decorate the visible label")
    parser.add_argument("--title", default="", help="overlay a title using the independent 3x5 font")
    parser.add_argument("--author", default="", help="overlay an author using the independent 3x5 font")
    parser.add_argument("--manifest", type=Path, help="write generation metadata")
    args = parser.parse_args()

    source_text: str | None = None
    if args.input.suffix.lower() == ".p8":
        source_text = args.input.read_text(encoding="utf-8")
        with tempfile.TemporaryDirectory(prefix="pico8-png-") as temp_dir:
            payload_path = Path(temp_dir) / "cart.bin"
            compile_manifest = compile_p8(args.input, payload_path)
            payload = payload_path.read_bytes()
    else:
        payload = args.input.read_bytes()
        compile_manifest = None
    if len(payload) != CART_BYTES:
        raise ValueError(f"input payload is {len(payload)} bytes, expected {CART_BYTES}")

    if args.no_label and (args.template != "plain" or args.title or args.author):
        raise ValueError("--no-label cannot be combined with template/title/author decoration")
    if args.no_label:
        label = None
        label_source = "none"
    elif args.label_from_gfx:
        label = gfx_label(payload); label_source = "gfx"
    elif args.label_from_map:
        label = render_scene_label(payload, preset="map"); label_source = "map"
    elif args.label_image:
        label = image_label(args.label_image); label_source = "image"
    elif args.label_scene:
        label = render_scene_label(payload, scene=args.label_scene); label_source = "scene"
    else:
        label = parse_label(source_text or ""); label_source = "source" if label is not None else "none"
    label = compose_label(label, template=args.template, title=args.title, author=args.author)
    png = build_p8_png(payload, label)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(png)
    decoded = decode_cart(args.output)
    if decoded != payload:
        raise RuntimeError("generated PNG failed payload round-trip verification")
    manifest = {
        "format": "p8.png",
        "official_cli_invoked": False,
        "dimensions": [WIDTH, HEIGHT],
        "payload_bytes": len(payload),
        "payload_sha256": hashlib.sha256(payload).hexdigest(),
        "png_bytes": len(png),
        "png_sha256": hashlib.sha256(png).hexdigest(),
        "label": label_source,
        "template": args.template,
        "title": args.title,
        "author": args.author,
        "round_trip": True,
        "compiler": compile_manifest,
    }
    if args.manifest:
        args.manifest.parent.mkdir(parents=True, exist_ok=True)
        args.manifest.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"p8.png: {args.output} ({len(png)} bytes); payload round-trip verified")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
