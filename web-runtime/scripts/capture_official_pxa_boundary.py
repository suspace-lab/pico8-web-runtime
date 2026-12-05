#!/usr/bin/env python3
"""Capture an official PICO-8 tiny-ROM raw/PXA boundary matrix.

This is an explicit oracle tool: it invokes a user-supplied, licensed PICO-8
binary and records every generated source, command, log, ROM, hash, and decoded
result.  It is not called by the no-CLI compiler or its normal test suite.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import plistlib
import subprocess
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parent.parent
SCRIPTS = ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS))

from decompress_cart_code import decompress_pxa  # noqa: E402


TEMPLATE = ROOT / "samples" / "pxa_boundary_template.p8"
PLACEHOLDER = b"{{CODE}}"
FAMILIES = ("repeat", "cycle", "mixed", "mixed_random")
CYCLE_ALPHABET = b"0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"


def sha256(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def source_code_for_length(length: int, family: str) -> bytes:
    """Return valid PICO-8 Lua of exactly *length* bytes."""
    if length < 6:
        raise ValueError("code length must be at least 6")
    if family == "repeat":
        comment = b"x" * (length - 6)
    elif family == "cycle":
        count = length - 6
        comment = bytes(CYCLE_ALPHABET[index % len(CYCLE_ALPHABET)] for index in range(count))
    elif family == "mixed":
        count = length - 6
        prefix_length = count // 2
        prefix = bytes(
            CYCLE_ALPHABET[(index * 17 + index * index * 13 + 11) % len(CYCLE_ALPHABET)]
            for index in range(prefix_length)
        )
        comment = prefix + b"x" * (count - prefix_length)
    elif family == "mixed_random":
        count = length - 6
        prefix_length = count // 2
        state = 0x13579B
        prefix_values = bytearray()
        for _ in range(prefix_length):
            state = (state * 1103515245 + 12345) & 0x7FFFFFFF
            prefix_values.append(CYCLE_ALPHABET[state % len(CYCLE_ALPHABET)])
        comment = bytes(prefix_values) + b"x" * (count - prefix_length)
    else:
        raise ValueError(f"unknown source family: {family}")
    code = b"a=1\n--" + comment
    if len(code) != length:
        raise AssertionError(f"generated {len(code)} bytes for requested length {length}")
    return code


def render_cart(code: bytes, template_path: Path = TEMPLATE) -> bytes:
    template = template_path.read_bytes()
    if template.count(PLACEHOLDER) != 1:
        raise ValueError(f"template must contain exactly one {PLACEHOLDER!r} placeholder")
    return template.replace(PLACEHOLDER, code)


def decode_tiny_rom(data: bytes) -> tuple[bytes, dict[str, object]]:
    if data.startswith(b"\x00pxa"):
        decoded, metadata = decompress_pxa(data)
        return decoded, metadata
    return data, {
        "encoding": "raw",
        "declared_decoded_length": None,
        "encoded_length": len(data),
    }


def pico8_version(binary: Path) -> str | None:
    plist = binary.parent.parent / "Info.plist"
    if not plist.is_file():
        return None
    with plist.open("rb") as source:
        values = plistlib.load(source)
    value = values.get("CFBundleShortVersionString") or values.get("CFBundleVersion")
    return str(value) if value is not None else None


def capture_one(
    binary: Path,
    output_dir: Path,
    length: int,
    family: str,
) -> dict[str, object]:
    name = f"{family}-{length}"
    source_code = source_code_for_length(length, family)
    source_path = output_dir / "sources" / f"{name}.p8"
    rom_dir = output_dir / "roms"
    log_dir = output_dir / "logs" / name
    for directory in (source_path.parent, rom_dir, log_dir):
        directory.mkdir(parents=True, exist_ok=True)
    source_path.write_bytes(render_cart(source_code))

    rom_name = f"{name}.p8.rom"
    command = [str(binary), str(source_path), "-export", f"-t {rom_name}"]
    environment = os.environ.copy()
    environment["SDL_VIDEODRIVER"] = "dummy"
    environment["SDL_AUDIODRIVER"] = "dummy"
    (log_dir / "command.json").write_text(
        json.dumps(
            {
                "argv": command,
                "cwd": str(rom_dir),
                "environment": {
                    "SDL_VIDEODRIVER": "dummy",
                    "SDL_AUDIODRIVER": "dummy",
                },
            },
            indent=2,
            sort_keys=True,
        )
        + "\n",
        encoding="utf-8",
    )
    completed = subprocess.run(
        command,
        cwd=rom_dir,
        env=environment,
        capture_output=True,
        check=False,
    )
    (log_dir / "stdout.log").write_bytes(completed.stdout)
    (log_dir / "stderr.log").write_bytes(completed.stderr)
    (log_dir / "exit-status.txt").write_text(f"{completed.returncode}\n", encoding="ascii")
    if completed.returncode:
        raise RuntimeError(f"official export failed for {name}: exit {completed.returncode}")

    rom_path = rom_dir / rom_name
    data = rom_path.read_bytes()
    decoded, metadata = decode_tiny_rom(data)
    if decoded != source_code:
        raise ValueError(f"official tiny ROM decoded bytes differ from generated source for {name}")
    return {
        "name": name,
        "family": family,
        "requested_code_length": length,
        "source_path": str(source_path.relative_to(ROOT)),
        "source_sha256": sha256(source_path.read_bytes()),
        "decoded_code_sha256": sha256(decoded),
        "rom_path": str(rom_path.relative_to(ROOT)),
        "rom_sha256": sha256(data),
        "encoding": metadata["encoding"],
        "encoded_length": metadata["encoded_length"],
        "header_hex": data[:8].hex(),
        "pxa_stats": {
            key: metadata[key]
            for key in ("mtf_literals", "literal_runs", "back_references", "consumed_bits")
            if key in metadata
        },
        "official_cli_invoked": True,
    }


def summarize(rows: list[dict[str, object]]) -> dict[str, object]:
    raw_lengths = sorted({int(row["requested_code_length"]) for row in rows if row["encoding"] == "raw"})
    pxa_lengths = sorted({int(row["requested_code_length"]) for row in rows if row["encoding"] == "pxa"})
    by_length: dict[int, set[str]] = {}
    for row in rows:
        by_length.setdefault(int(row["requested_code_length"]), set()).add(str(row["encoding"]))
    content_dependent = {
        str(length): sorted(encodings)
        for length, encodings in by_length.items()
        if len(encodings) > 1
    }
    return {
        "raw_max": max(raw_lengths) if raw_lengths else None,
        "pxa_min": min(pxa_lengths) if pxa_lengths else None,
        "content_dependent_lengths": content_dependent,
    }


def write_markdown(report: dict[str, object], path: Path) -> None:
    rows = report["rows"]
    lines = [
        "# Official PICO-8 raw/PXA boundary oracle",
        "",
        f"PICO-8 version: `{report['pico8_version']}`  ",
        f"Binary SHA-256: `{report['pico8_binary_sha256']}`",
        "",
        "| family | code bytes | encoding | encoded bytes | ROM SHA-256 |",
        "|---|---:|---|---:|---|",
    ]
    for row in rows:
        lines.append(
            f"| {row['family']} | {row['requested_code_length']} | {row['encoding']} "
            f"| {row['encoded_length']} | `{row['rom_sha256']}` |"
        )
    lines += ["", "Summary:", "", "```json", json.dumps(report["summary"], indent=2, sort_keys=True), "```", ""]
    path.write_text("\n".join(lines), encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--pico8-bin",
        type=Path,
        default=Path("/Applications/PICO-8.app/Contents/MacOS/pico8"),
    )
    parser.add_argument("--start", type=int, default=76)
    parser.add_argument("--end", type=int, default=90)
    parser.add_argument("--length", type=int, action="append", help="capture a sparse exact length; repeat as needed")
    parser.add_argument("--family", action="append", choices=FAMILIES)
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=ROOT / "artifacts" / "official-pxa-boundary-v027",
    )
    args = parser.parse_args()
    if not args.length and args.start > args.end:
        parser.error("--start must not exceed --end")
    binary = args.pico8_bin.resolve()
    if not binary.is_file() or not os.access(binary, os.X_OK):
        parser.error(f"PICO-8 executable not found or not executable: {binary}")
    output_dir = args.output_dir.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    families = args.family or list(FAMILIES)
    lengths = sorted(set(args.length)) if args.length else list(range(args.start, args.end + 1))

    rows: list[dict[str, object]] = []
    for length in lengths:
        for family in families:
            print(f"capturing official tiny ROM: {family} length={length}", flush=True)
            rows.append(capture_one(binary, output_dir, length, family))

    report = {
        "schema": "pico8-web-runtime.official-pxa-boundary",
        "schema_version": 1,
        "pico8_version": pico8_version(binary),
        "pico8_binary": str(binary),
        "pico8_binary_sha256": sha256(binary.read_bytes()),
        "official_cli_invoked": True,
        "template": str(TEMPLATE.relative_to(ROOT)),
        "start": args.start,
        "end": args.end,
        "lengths": lengths,
        "families": families,
        "rows": rows,
        "summary": summarize(rows),
    }
    json_path = output_dir / "report.json"
    markdown_path = output_dir / "report.md"
    json_path.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    write_markdown(report, markdown_path)
    print(json.dumps(report["summary"], sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
