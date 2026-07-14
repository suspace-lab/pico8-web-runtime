#!/usr/bin/env python3
"""Report byte-level differences between two files."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path


def common_prefix(a: bytes, b: bytes) -> int:
    limit = min(len(a), len(b))
    index = 0
    while index < limit and a[index] == b[index]:
        index += 1
    return index


def common_suffix(a: bytes, b: bytes, prefix: int) -> int:
    limit = min(len(a), len(b)) - prefix
    count = 0
    while count < limit and a[len(a) - 1 - count] == b[len(b) - 1 - count]:
        count += 1
    return count


def difference_ranges(a: bytes, b: bytes, prefix: int, suffix: int) -> list[dict]:
    a_end = len(a) - suffix
    b_end = len(b) - suffix
    overlap = min(a_end - prefix, b_end - prefix)
    ranges: list[dict] = []
    index = 0
    while index < overlap:
        if a[prefix + index] == b[prefix + index]:
            index += 1
            continue
        start = index
        while index < overlap and a[prefix + index] != b[prefix + index]:
            index += 1
        ranges.append(
            {
                "kind": "replace",
                "a_start": prefix + start,
                "a_end": prefix + index,
                "b_start": prefix + start,
                "b_end": prefix + index,
                "byte_differences": index - start,
            }
        )
    a_tail = (a_end - prefix) - overlap
    b_tail = (b_end - prefix) - overlap
    if a_tail:
        ranges.append(
            {
                "kind": "a_only",
                "a_start": prefix + overlap,
                "a_end": a_end,
                "b_start": prefix + overlap,
                "b_end": prefix + overlap,
                "byte_differences": a_tail,
            }
        )
    if b_tail:
        ranges.append(
            {
                "kind": "b_only",
                "a_start": prefix + overlap,
                "a_end": prefix + overlap,
                "b_start": prefix + overlap,
                "b_end": b_end,
                "byte_differences": b_tail,
            }
        )
    return ranges


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def summarize_ranges(ranges: list[dict], limit: int) -> tuple[list[dict], int]:
    if len(ranges) <= limit:
        return ranges, 0
    first_count = (limit + 1) // 2
    last_count = limit // 2
    kept = ranges[:first_count]
    if last_count:
        kept += ranges[-last_count:]
    return kept, len(ranges) - len(kept)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Compare two files and report common edges and contiguous differing ranges."
    )
    parser.add_argument("file_a")
    parser.add_argument("file_b")
    parser.add_argument(
        "--max-intervals", type=int, default=200,
        help="maximum differing ranges to emit (default: 200)",
    )
    parser.add_argument(
        "--json", nargs="?", const="-", metavar="PATH",
        help="emit JSON to PATH, or stdout when PATH is omitted",
    )
    args = parser.parse_args()
    if args.max_intervals < 0:
        parser.error("--max-intervals must be non-negative")

    path_a, path_b = Path(args.file_a), Path(args.file_b)
    if not path_a.is_file() or not path_b.is_file():
        parser.error("both inputs must be files")
    a, b = path_a.read_bytes(), path_b.read_bytes()
    prefix = common_prefix(a, b)
    suffix = common_suffix(a, b, prefix)
    all_ranges = difference_ranges(a, b, prefix, suffix)
    emitted, omitted = summarize_ranges(all_ranges, args.max_intervals)
    report = {
        "file_a": {"path": str(path_a.resolve()), "size": len(a), "sha256": digest(a)},
        "file_b": {"path": str(path_b.resolve()), "size": len(b), "sha256": digest(b)},
        "identical": a == b,
        "common_prefix": prefix,
        "common_suffix": suffix,
        "changed_core": {
            "a_start": prefix, "a_end": len(a) - suffix,
            "b_start": prefix, "b_end": len(b) - suffix,
        },
        "byte_differences": sum(item["byte_differences"] for item in all_ranges),
        "interval_count": len(all_ranges),
        "omitted_interval_count": omitted,
        "intervals": emitted,
    }

    if args.json is not None:
        output = json.dumps(report, indent=2) + "\n"
        if args.json == "-":
            print(output, end="")
        else:
            target = Path(args.json)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(output, encoding="utf-8")
        return 0

    print(f"A: {path_a} ({len(a)} bytes, sha256 {digest(a)})")
    print(f"B: {path_b} ({len(b)} bytes, sha256 {digest(b)})")
    print(f"identical: {a == b}")
    print(f"common prefix: {prefix} (0x{prefix:x})")
    print(f"common suffix: {suffix} (0x{suffix:x})")
    print(f"byte differences: {report['byte_differences']}")
    print(f"differing intervals: {len(all_ranges)}")
    for item in emitted:
        print(
            f"  {item['kind']}: "
            f"A[{item['a_start']}:{item['a_end']}] "
            f"B[{item['b_start']}:{item['b_end']}] "
            f"({item['byte_differences']} differing bytes)"
        )
    if omitted:
        print(f"  ... {omitted} intervals omitted (raise --max-intervals)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
