#!/usr/bin/env python3
"""Summarize per-cart code decompression manifests as JSON and Markdown."""

from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path
import sys


def render_markdown(report: dict[str, object]) -> str:
    lines = [
        "# Cart code decompression verification",
        "",
        f"- Samples: {report['sample_count']}",
        f"- All decoded Lua matches source: **{report['all_match']}**",
        f"- Encodings: `{json.dumps(report['encoding_counts'], sort_keys=True)}`",
        "- PXA implementation reference: FAKE-08 commit `814991a2571ad3970e386cef48f3b148aa1c27b9`, which credits Zepto8.",
        "",
        "| Sample | Encoding | Encoded bytes | Decoded bytes | Decoded SHA-256 | Matches `.p8` Lua |",
        "|---|---|---:|---:|---|---|",
    ]
    for item in report["samples"]:
        lines.append(
            f"| {item['sample']} | {item['encoding']} | {item['encoded_length']} | "
            f"{item['decoded_length']} | `{item['decoded_sha256']}` | "
            f"{item['matches_expected_p8_lua']} |"
        )
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest_dir", type=Path)
    parser.add_argument("--json", dest="json_path", type=Path, required=True)
    parser.add_argument("--markdown", dest="markdown_path", type=Path, required=True)
    args = parser.parse_args()

    try:
        manifests = sorted(
            path for path in args.manifest_dir.glob("*.json")
            if path.resolve() != args.json_path.resolve()
        )
        if not manifests:
            raise ValueError(f"no per-cart JSON manifests under {args.manifest_dir}")
        samples = []
        for path in manifests:
            data = json.loads(path.read_text(encoding="utf-8"))
            samples.append(
                {
                    "sample": path.stem,
                    "manifest": str(path),
                    "encoding": data["encoding"],
                    "encoded_length": data["encoded_length"],
                    "decoded_length": data["decoded_length"],
                    "decoded_sha256": data["decoded_sha256"],
                    "matches_expected_p8_lua": data["matches_expected_p8_lua"],
                }
            )
    except (OSError, ValueError, KeyError, json.JSONDecodeError) as error:
        print(f"summarize_code_verification.py: {error}", file=sys.stderr)
        return 1

    report: dict[str, object] = {
        "schema_version": 1,
        "sample_count": len(samples),
        "all_match": all(item["matches_expected_p8_lua"] is True for item in samples),
        "encoding_counts": dict(sorted(Counter(item["encoding"] for item in samples).items())),
        "samples": samples,
    }
    args.json_path.parent.mkdir(parents=True, exist_ok=True)
    args.markdown_path.parent.mkdir(parents=True, exist_ok=True)
    args.json_path.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    args.markdown_path.write_text(render_markdown(report), encoding="utf-8")
    print(f"summarized {len(samples)} decoded carts -> {args.json_path}, {args.markdown_path}")
    return 0 if report["all_match"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
