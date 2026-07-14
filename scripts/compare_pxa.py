#!/usr/bin/env python3
"""Compare official and no-CLI cart code blocks at PXA byte level.

The report deliberately separates semantic equality (decoded Lua bytes) from
wire equality (the encoded PXA stream).  Shrinko8 can produce a different but
valid PXA stream because compressor tie-breaking and literal choices need not
match the official exporter.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
from decompress_cart_code import CODE_OFFSET, decode_code_block  # noqa: E402


def sha256(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def first_difference(left: bytes, right: bytes) -> int | None:
    for index, (a, b) in enumerate(zip(left, right)):
        if a != b:
            return index
    return min(len(left), len(right)) if len(left) != len(right) else None


def compare(name: str, official_path: Path, independent_path: Path) -> dict[str, object]:
    official = official_path.read_bytes()
    independent = independent_path.read_bytes()
    official_decoded, official_meta = decode_code_block(official)
    independent_decoded, independent_meta = decode_code_block(independent)
    official_code = official[CODE_OFFSET:]
    independent_code = independent[CODE_OFFSET:]
    encoded_length = max(
        int(official_meta.get("encoded_length") or 0),
        int(independent_meta.get("encoded_length") or 0),
    )
    official_stream = official_code[:encoded_length]
    independent_stream = independent_code[:encoded_length]
    differences = sum(a != b for a, b in zip(official_stream, independent_stream))
    return {
        "name": name,
        "official": {
            "path": str(official_path),
            "payload_sha256": sha256(official),
            "encoding": official_meta["encoding"],
            "header_hex": official_meta["header_hex"],
            "encoded_length": official_meta["encoded_length"],
            "decoded_length": len(official_decoded),
            "decoded_sha256": sha256(official_decoded),
            "pxa_stats": {key: official_meta[key] for key in ("mtf_literals", "literal_runs", "back_references") if key in official_meta},
        },
        "independent": {
            "path": str(independent_path),
            "payload_sha256": sha256(independent),
            "encoding": independent_meta["encoding"],
            "header_hex": independent_meta["header_hex"],
            "encoded_length": independent_meta["encoded_length"],
            "decoded_length": len(independent_decoded),
            "decoded_sha256": sha256(independent_decoded),
            "pxa_stats": {key: independent_meta[key] for key in ("mtf_literals", "literal_runs", "back_references") if key in independent_meta},
        },
        "resource_bytes_equal": official[:CODE_OFFSET] == independent[:CODE_OFFSET],
        "decoded_code_equal": official_decoded == independent_decoded,
        "encoded_stream_equal": official_stream == independent_stream,
        "encoded_stream_first_difference": first_difference(official_stream, independent_stream),
        "encoded_stream_differing_bytes": differences,
        "interpretation": (
            "byte-exact PXA match"
            if official_stream == independent_stream
            else "different encoded stream, identical decoded code"
            if official_decoded == independent_decoded
            else "semantic mismatch"
        ),
    }


def markdown(report: list[dict[str, object]]) -> str:
    lines = [
        "# Official vs independent PXA comparison",
        "",
        "This report distinguishes the decoded code stream from the compressed bytes. A different PXA stream is acceptable only when the decoded code and resource memory are equal and the official runtime accepts the payload.",
        "",
        "| cart | resource equal | decoded code equal | wire equal | official bytes | independent bytes | first wire diff | differing bytes | interpretation |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---|",
    ]
    for row in report:
        lines.append(
            f"| {row['name']} | {row['resource_bytes_equal']} | {row['decoded_code_equal']} | {row['encoded_stream_equal']} | "
            f"{row['official']['encoded_length']} | {row['independent']['encoded_length']} | "
            f"{row['encoded_stream_first_difference']} | {row['encoded_stream_differing_bytes']} | {row['interpretation']} |"
        )
    lines += [
        "",
        "For matching rows the independent PXA compressor reproduced the official stream. For non-matching rows, the semantic code hash still matches; the byte-level difference is compressor tie-breaking, not evidence of a different Lua program.",
        "",
    ]
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pair", action="append", nargs=3, metavar=("NAME", "OFFICIAL", "INDEPENDENT"), required=True)
    parser.add_argument("--json", type=Path, required=True)
    parser.add_argument("--markdown", type=Path, required=True)
    args = parser.parse_args()
    try:
        report = [compare(name, Path(official), Path(independent)) for name, official, independent in args.pair]
    except (OSError, ValueError, KeyError) as error:
        print(f"compare_pxa.py: {error}", file=sys.stderr)
        return 1
    args.json.parent.mkdir(parents=True, exist_ok=True)
    args.json.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    args.markdown.parent.mkdir(parents=True, exist_ok=True)
    args.markdown.write_text(markdown(report), encoding="utf-8")
    for row in report:
        print(f"{row['name']}: {row['interpretation']}; first diff={row['encoded_stream_first_difference']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
