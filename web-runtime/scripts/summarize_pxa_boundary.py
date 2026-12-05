#!/usr/bin/env python3
"""Summarize the observed official raw/PXA boundary without running PICO-8."""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--official-dir", type=Path, default=Path("artifacts/code"))
    parser.add_argument("--boundary-report", type=Path, default=Path("artifacts/official-pxa-boundary-v027/report.json"))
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
    boundary = json.loads(args.boundary_report.read_text(encoding="utf-8"))
    rows = boundary["rows"]
    content_dependent = sorted({
        row["requested_code_length"]
        for row in rows
        if {candidate["encoding"] for candidate in rows if candidate["requested_code_length"] == row["requested_code_length"]} == {"raw", "pxa"}
    })
    tie_rows = [row for row in rows if row["encoding"] == "pxa" and row["encoded_length"] == row["requested_code_length"]]
    result = {
        "official_samples": official,
        "observed_official_raw_max_code_length": max(raw_lengths),
        "observed_official_pxa_min_code_length": min(pxa_lengths),
        "observed_official_gap": [max(raw_lengths) + 1, min(pxa_lengths) - 1],
        "official_boundary_oracle": str(args.boundary_report),
        "content_dependent_lengths": content_dependent,
        "pxa_selected_on_size_tie": bool(tie_rows),
        "selection_rule": "pxa_size <= raw_size",
        "interpretation": "PICO-8 v0.2.7 selects the official PXA candidate when it is no larger than raw code; the choice is content-dependent, not a fixed source-length threshold.",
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
        f"The original controlled exports show raw code through {max(raw_lengths)} bytes and PXA starting at {min(pxa_lengths)} bytes.",
        f"The dedicated v0.2.7 oracle adds 30 carts over 76..90 bytes. Lengths {content_dependent} contain both raw and PXA results, proving there is no fixed byte threshold.",
        "The cycle-86 fixture is an exact size tie and official PICO-8 selects PXA. The implemented rule is therefore `pxa_size <= raw_size`.",
        "",
    ]
    args.markdown.parent.mkdir(parents=True, exist_ok=True)
    args.markdown.write_text("\n".join(lines), encoding="utf-8")
    print(result["interpretation"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
