#!/usr/bin/env python3
"""Extract printable ASCII strings and search literal bytes with offsets."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path


def extract_ascii_strings(data: bytes, minimum: int) -> list[dict]:
    strings: list[dict] = []
    offset = 0
    while offset < len(data):
        if not 0x20 <= data[offset] <= 0x7E:
            offset += 1
            continue
        start = offset
        while offset < len(data) and 0x20 <= data[offset] <= 0x7E:
            offset += 1
        if offset - start >= minimum:
            strings.append(
                {
                    "offset": start,
                    "hex_offset": f"0x{start:x}",
                    "length": offset - start,
                    "text": data[start:offset].decode("ascii"),
                }
            )
    return strings


def literal_offsets(data: bytes, needle: bytes) -> list[int]:
    offsets: list[int] = []
    start = 0
    while True:
        offset = data.find(needle, start)
        if offset < 0:
            return offsets
        offsets.append(offset)
        start = offset + 1


def collect_inputs(raw_paths: list[str]) -> list[Path]:
    files: list[Path] = []
    for raw_path in raw_paths:
        path = Path(raw_path)
        if path.is_file():
            files.append(path)
        elif path.is_dir():
            files.extend(sorted(candidate for candidate in path.rglob("*") if candidate.is_file()))
        else:
            raise ValueError(f"not a file or directory: {path}")
    return files


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Extract printable ASCII strings and report literal search offsets."
    )
    parser.add_argument("paths", nargs="+", help="input files or directories (recursive)")
    parser.add_argument(
        "-n", "--min-length", type=int, default=4,
        help="minimum printable string length (default: 4)",
    )
    parser.add_argument(
        "-s", "--search", action="append", default=[], metavar="TEXT",
        help="search raw bytes for UTF-8 encoded literal TEXT; repeatable",
    )
    parser.add_argument(
        "--json", nargs="?", const="-", metavar="PATH",
        help="write JSON to PATH, or stdout when PATH is omitted",
    )
    args = parser.parse_args()

    if args.min_length < 1:
        parser.error("--min-length must be at least 1")
    if any(term == "" for term in args.search):
        parser.error("--search values must not be empty")
    try:
        paths = collect_inputs(args.paths)
    except ValueError as error:
        parser.error(str(error))

    files = []
    for path in paths:
        data = path.read_bytes()
        searches = []
        for term in args.search:
            needle = term.encode("utf-8")
            offsets = literal_offsets(data, needle)
            searches.append(
                {
                    "term": term,
                    "literal_hex": needle.hex(),
                    "found": bool(offsets),
                    "count": len(offsets),
                    "offsets": [
                        {"offset": offset, "hex_offset": f"0x{offset:x}"}
                        for offset in offsets
                    ],
                }
            )
        files.append(
            {
                "path": str(path),
                "size": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
                "strings": extract_ascii_strings(data, args.min_length),
                "searches": searches,
            }
        )

    report = {
        "schema_version": 1,
        "minimum_length": args.min_length,
        "search_terms": args.search,
        "files": files,
    }
    if args.json is not None:
        output = json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
        if args.json == "-":
            print(output, end="")
        else:
            target = Path(args.json)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(output, encoding="utf-8")
        return 0

    for file_report in files:
        print(f"==> {file_report['path']} ({file_report['size']} bytes) <==")
        for string in file_report["strings"]:
            print(
                f"{string['offset']:10d} {string['hex_offset']:>12} "
                f"{string['length']:8d} {json.dumps(string['text'])}"
            )
        for search_report in file_report["searches"]:
            positions = ", ".join(
                f"{item['offset']} ({item['hex_offset']})"
                for item in search_report["offsets"]
            ) or "not found"
            print(
                f"SEARCH {json.dumps(search_report['term'], ensure_ascii=False)}: "
                f"{search_report['count']} match(es): {positions}"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
