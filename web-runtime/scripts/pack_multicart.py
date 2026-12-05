#!/usr/bin/env python3
"""Pack up to 32 fixed-size cart payloads for the official web runtime."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path


CART_BYTES = 0x8000
MAX_CARTS = 32


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def safe_name(name: str) -> str:
    value = name.replace("\\", "/")
    if not value or value.startswith("/") or ".." in value.split("/"):
        raise ValueError(f"unsafe cart name: {name!r}")
    if any(char in value for char in "`\r\n"):
        raise ValueError(f"unsupported cart name: {name!r}")
    return value


def pack(entries: list[tuple[str, Path]], output: Path, manifest_path: Path | None = None) -> dict[str, object]:
    if not entries or len(entries) > MAX_CARTS:
        raise ValueError(f"cart count must be 1..{MAX_CARTS}")
    names: set[str] = set()
    blocks: list[bytes] = []
    manifest_entries: list[dict[str, object]] = []
    for index, (raw_name, path) in enumerate(entries):
        name = safe_name(raw_name)
        if name in names:
            raise ValueError(f"duplicate cart name: {name}")
        names.add(name)
        payload = path.read_bytes()
        if len(payload) != CART_BYTES:
            raise ValueError(f"{path}: expected {CART_BYTES} bytes, got {len(payload)}")
        blocks.append(payload)
        manifest_entries.append({
            "index": index,
            "name": name,
            "offset": index * CART_BYTES,
            "size": CART_BYTES,
            "sha256": sha256(payload),
        })
    data = b"".join(blocks)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(data)
    manifest: dict[str, object] = {
        "format": "pico8-web-multicart-payload",
        "cart_count": len(entries),
        "payload_size": len(data),
        "payload_sha256": sha256(data),
        "carts": manifest_entries,
    }
    if manifest_path:
        manifest_path.parent.mkdir(parents=True, exist_ok=True)
        manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("entries", nargs="+", metavar="NAME=PAYLOAD")
    parser.add_argument("-o", "--output", type=Path, required=True)
    parser.add_argument("--manifest", type=Path)
    args = parser.parse_args()
    entries: list[tuple[str, Path]] = []
    for value in args.entries:
        if "=" not in value:
            parser.error(f"expected NAME=PAYLOAD: {value}")
        name, path = value.split("=", 1)
        entries.append((name, Path(path)))
    try:
        manifest = pack(entries, args.output.resolve(), args.manifest.resolve() if args.manifest else None)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    print(f"packed {manifest['cart_count']} carts -> {manifest['payload_size']} bytes")
    print(f"payload: {manifest['payload_sha256']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
