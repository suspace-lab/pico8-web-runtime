#!/usr/bin/env python3
"""Summarize the observed official raw/PXA boundary without running PICO-8."""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--official-dir", type=Path, default=Path("artifacts/code"))
    parser.add_argument("--independent-dir", type=Path, default=Path("artifacts/independent-payloads"))
    parser.add_argument("--json", type=Path, required=True)
    parser.add_argument("--markdown", type=Path, required=True)
    args = parser.parse_args()

    official = []
    for path in sorted(args.official_dir.glob("*.json")):
        if path.name == "verification.json":
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        official.append({
            "cart": path.stem,
            "encoding": data.get("encoding"),
            "decoded_length": data.get("decoded_length"),
            "encoded_length": data.get("encoded_length"),
        })
    raw_lengths = [row["decoded_length"] for row in official if row["encoding"] == "raw"]
    pxa_lengths = [row["decoded_length"] for row in official if row["encoding"] == "pxa"]
    result = {
        "official_samples": official,
        "observed_official_raw_max_code_length": max(raw_lengths),
        "observed_official_pxa_min_code_length": min(pxa_lengths),
        "observed_official_gap": [max(raw_lengths) + 1, min(pxa_lengths) - 1],
        "independent_compiler_threshold": 80,
        "interpretation": "Current official exports bracket the transition between 78 and 88 decoded bytes; the independent compiler's 80-byte choice is an explicit compatibility heuristic, not a proven official cutoff.",
    }
    args.json.parent.mkdir(parents=True, exist_ok=True)
    args.json.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    lines = [
        "# Observed raw/PXA boundary",
        "",
        "| cart | official encoding | decoded code bytes | encoded bytes |",
        "|---|---|---:|---:|",
    ]
    lines += [f"| {row['cart']} | {row['encoding']} | {row['decoded_length']} | {row['encoded_length']} |" for row in official]
    lines += [
        "",
        f"The controlled official exports show raw code through {max(raw_lengths)} bytes and PXA starting at {min(pxa_lengths)} bytes. The evidence therefore brackets, but does not prove, an exact cutoff in [{max(raw_lengths) + 1}, {min(pxa_lengths) - 1}].",
        "The no-CLI compiler uses 80 bytes as an explicit inferred heuristic. A future exact-boundary experiment must add valid official carts one at a time; no new PICO-8 process is launched by this script.",
        "",
    ]
    args.markdown.parent.mkdir(parents=True, exist_ok=True)
    args.markdown.write_text("\n".join(lines), encoding="utf-8")
    print(result["interpretation"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
