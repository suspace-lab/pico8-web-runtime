#!/usr/bin/env python3
"""Sweep the independent compiler around the observed official raw/PXA gap.

This is intentionally a no-CLI experiment. It measures the pinned Shrinko8
compiler's selection rule for valid source bodies whose preprocessed lengths
are 76..90 bytes. It does not pretend to discover the official exporter
cutoff; the official v0.2.7 evidence remains the separate 78/88 bracket.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from compile_p8 import compile_p8  # noqa: E402


def source_for_length(length: int) -> str:
    """Return a syntactically harmless source body of exactly *length* bytes."""
    if length < 3:
        raise ValueError("length must be at least 3")
    full_lines, remainder = divmod(length - 3, 4)
    body = "a=1\n" * full_lines + "a=1"
    return body + (" " * remainder)


def run_sweep(start: int, end: int) -> dict[str, object]:
    rows: list[dict[str, object]] = []
    with tempfile.TemporaryDirectory(prefix="pico8-pxa-boundary-") as temp:
        root = Path(temp)
        for length in range(start, end + 1):
            source = root / f"sample-{length}.p8"
            source.write_text("__lua__\n" + source_for_length(length), encoding="utf-8")
            output = root / f"sample-{length}.cart"
            manifest = compile_p8(source, output)
            selection = manifest["selection"]
            code = manifest["code"]
            rows.append({
                "target_preprocessed_length": length,
                "preprocessed_code_length": manifest["preprocessed_code_length"],
                "encoding": code["encoding"],
                "decoded_length": code["decoded_length"],
                "encoded_length": code["encoded_length"],
                "unforced_raw_encoded_length": selection["unforced_encoded_length"],
                "forced_pxa_encoded_length": selection["forced_pxa_encoded_length"],
                "official_cli_invoked": manifest["official_cli_invoked"],
            })
    return {
        "compiler": "pinned Shrinko8",
        "official_cli_invoked": False,
        "official_observed_raw_max": 78,
        "official_observed_pxa_min": 88,
        "official_observed_gap": [79, 87],
        "independent_rule": "force_pxa or code_length >= 80 or pxa_size < raw_size",
        "rows": rows,
        "interpretation": "This sweep characterizes the independent compiler only; it does not prove the official raw/PXA cutoff or official PXA byte stream.",
    }


def write_outputs(result: dict[str, object], json_path: Path, markdown_path: Path) -> None:
    json_path.parent.mkdir(parents=True, exist_ok=True)
    json_path.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    lines = [
        "# No-CLI raw/PXA boundary sweep",
        "",
        "This sweep uses the pinned Shrinko8 compiler only. It describes the independent",
        "selection rule around the official v0.2.7 evidence gap; it is not an official cutoff.",
        "",
        "| target bytes | observed bytes | encoding | raw wire | forced PXA wire |",
        "|---:|---:|---|---:|---:|",
    ]
    for row in result["rows"]:
        lines.append(
            f"| {row['target_preprocessed_length']} | {row['preprocessed_code_length']} "
            f"| {row['encoding']} | {row['unforced_raw_encoded_length']} "
            f"| {row['forced_pxa_encoded_length']} |"
        )
    lines += [
        "",
        "Official evidence still brackets the exporter transition at [79, 87] decoded bytes.",
        "The independent compiler's 80-byte threshold is therefore a documented heuristic,",
        "not a byte-identity claim.",
        "",
    ]
    markdown_path.parent.mkdir(parents=True, exist_ok=True)
    markdown_path.write_text("\n".join(lines), encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start", type=int, default=76)
    parser.add_argument("--end", type=int, default=90)
    parser.add_argument("--json", type=Path, default=ROOT / "artifacts/pxa-boundary-sweep.json")
    parser.add_argument("--markdown", type=Path, default=ROOT / "artifacts/pxa-boundary-sweep.md")
    args = parser.parse_args()
    if args.start > args.end:
        parser.error("--start must not exceed --end")
    result = run_sweep(args.start, args.end)
    write_outputs(result, args.json, args.markdown)
    print(f"independent boundary sweep: {args.start}..{args.end}; official gap remains [79, 87]")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
