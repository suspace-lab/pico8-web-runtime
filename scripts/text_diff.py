#!/usr/bin/env python3
"""Produce a real unified text diff for text files or PICO-8 export JS.

``--pico8-js`` turns the generated `_cartdat` array into stable 16-byte hex
rows and records the runtime suffix hash. This avoids one enormous minified JS
line while retaining every cart byte and the runtime identity as text.
"""

from __future__ import annotations

import argparse
import difflib
import hashlib
from pathlib import Path
import sys

from extract_cart_payload import parse_export


def export_lines(path: Path) -> list[str]:
    source = path.read_bytes()
    names, payload, offsets = parse_export(source)
    runtime = source[offsets["runtime_start"] :]
    lines = [
        f"cart_names: {', '.join(names)}\n",
        f"payload_size: {len(payload)}\n",
        f"runtime_size: {len(runtime)}\n",
        f"runtime_sha256: {hashlib.sha256(runtime).hexdigest()}\n",
    ]
    for offset in range(0, len(payload), 16):
        row = " ".join(f"{byte:02x}" for byte in payload[offset : offset + 16])
        lines.append(f"{offset:04x}: {row}\n")
    return lines


def raw_lines(path: Path) -> list[str]:
    return path.read_text(encoding="utf-8-sig").splitlines(keepends=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("left", type=Path)
    parser.add_argument("right", type=Path)
    parser.add_argument("--pico8-js", action="store_true")
    parser.add_argument("--context", type=int, default=3)
    args = parser.parse_args()

    try:
        loader = export_lines if args.pico8_js else raw_lines
        left_lines = loader(args.left)
        right_lines = loader(args.right)
    except (OSError, UnicodeError, ValueError) as error:
        print(f"text_diff.py: {error}", file=sys.stderr)
        return 1

    diff = difflib.unified_diff(
        left_lines,
        right_lines,
        fromfile=args.left.as_posix(),
        tofile=args.right.as_posix(),
        n=args.context,
    )
    sys.stdout.writelines(diff)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
