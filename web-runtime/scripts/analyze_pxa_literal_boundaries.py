#!/usr/bin/env python3
"""Model and fit Shrinko8-style PXA literal-block boundary heuristics."""

from __future__ import annotations

import argparse
from collections import deque
import json
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "third_party" / "shrinko8"))

from decompress_cart_code import decompress_pxa, extract_p8_lua  # noqa: E402
from pico_compress import Lz77Entry, get_lz77, update_mtf  # type: ignore  # noqa: E402


def mtf_cost(index: int) -> int:
    mask = 1 << 4
    cost = 6
    while index >= mask:
        mask = (mask << 1) | (1 << 4)
        cost += 2
    if index >= 16:
        cost -= 1
    return cost


def model_boundaries(
    code: bytes,
    *,
    window: int = 32,
    enter_threshold: int = 19,
    exit_threshold: int = 0,
    minimum_match: int = 4,
) -> list[int]:
    """Return enter/exit indices from the configurable rolling-cost model."""
    text = code.decode("latin-1")
    mtf = [chr(index) for index in range(256)]
    costs = [0] * window
    cost_sum = 0
    boundaries: list[int] = []
    in_literal_block = False

    def add_cost(index: int, cost: int) -> None:
        nonlocal cost_sum, in_literal_block
        slot = index % window
        cost_sum -= costs[slot]
        costs[slot] = cost
        cost_sum += cost
        should_enter = not in_literal_block and cost_sum > enter_threshold
        should_exit = in_literal_block and cost_sum < exit_threshold
        if index >= window and (should_enter or should_exit):
            in_literal_block = not in_literal_block
            ordered = costs[slot + 1:] + costs[:slot + 1]
            chooser = max if in_literal_block else min
            best = chooser(range(window), key=lambda offset: sum(ordered[-offset - 1:]))
            boundaries.append(index - best)

    for index, item in get_lz77(text, min_c=minimum_match, fast_c=1):
        if isinstance(item, Lz77Entry):
            cost = (20 - item.count * 8) // item.count
            for offset in range(item.count):
                add_cost(index + offset, cost)
        else:
            mtf_index = mtf.index(item)
            update_mtf(mtf, mtf_index, item)
            add_cost(index, mtf_cost(mtf_index) - 8)
    for index in range(window):
        add_cost(len(text) + index, 0)
    return boundaries


def oracle_literal_boundaries(report_path: Path) -> list[dict[str, object]]:
    report = json.loads(report_path.read_text(encoding="utf-8"))
    rows: list[dict[str, object]] = []
    for row in report["rows"]:
        rom = ROOT / row["rom_path"]
        if not rom.read_bytes().startswith(b"\x00pxa"):
            continue
        _, metadata = decompress_pxa(rom.read_bytes(), include_operations=True)
        operations = metadata["operations"]
        literal = next((item for item in operations if item["kind"] == "literal_run"), None)
        if literal is None:
            continue
        rows.append({
            "name": row["name"],
            "source": ROOT / row["source_path"],
            "expected": [literal["output_start"], literal["output_start"] + literal["output_length"]],
        })
    return rows


def grid_search(reports: list[Path]) -> list[dict[str, object]]:
    oracles = [row for report in reports for row in oracle_literal_boundaries(report)]
    results: list[dict[str, object]] = []
    for window in (16, 24, 26, 28, 30, 32, 36, 40, 48, 52, 64):
        for enter in range(-8, 41):
            for exit_threshold in range(-24, 17):
                exact = 0
                absolute_error = 0
                for oracle in oracles:
                    code = extract_p8_lua(oracle["source"])
                    actual = model_boundaries(
                        code,
                        window=window,
                        enter_threshold=enter,
                        exit_threshold=exit_threshold,
                    )[:2]
                    expected = oracle["expected"]
                    if actual == expected:
                        exact += 1
                    if len(actual) == 2:
                        absolute_error += abs(actual[0] - expected[0]) + abs(actual[1] - expected[1])
                    else:
                        absolute_error += len(code) * 2
                results.append({
                    "window": window,
                    "enter_threshold": enter,
                    "exit_threshold": exit_threshold,
                    "exact": exact,
                    "total": len(oracles),
                    "absolute_error": absolute_error,
                })
    return sorted(results, key=lambda row: (-row["exact"], row["absolute_error"], row["window"], row["enter_threshold"], row["exit_threshold"]))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", type=Path, action="append", required=True)
    parser.add_argument("--top", type=int, default=20)
    parser.add_argument("--json", type=Path)
    args = parser.parse_args()
    results = grid_search([path.resolve() for path in args.report])
    selected = results[:args.top]
    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(selected, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps(selected, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
