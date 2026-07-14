#!/usr/bin/env python3
"""Build a no-CLI semantic compatibility matrix from committed evidence."""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from compile_p8 import compile_p8  # noqa: E402
from decompress_cart_code import decode_code_block  # noqa: E402

CONTROLLED = (
    "empty", "constant_a", "constant_b", "sprite_a", "sprite_b",
    "map_a", "map_b", "sfx_a", "sfx_b", "length_short", "length_long",
)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def section_counts(payload: bytes) -> dict[str, int]:
    sections = {
        "gfx": payload[0x0000:0x2000],
        "map": payload[0x2000:0x3000],
        "flags": payload[0x3000:0x3100],
        "music": payload[0x3100:0x3200],
        "sfx": payload[0x3200:0x4300],
    }
    return {name: sum(value != 0 for value in data) for name, data in sections.items()}


def inspect_cart(name: str, source: Path, official_path: Path | None,
                 output_dir: Path) -> dict[str, object]:
    output = output_dir / f"{name}.cart"
    manifest = compile_p8(source, output)
    payload = output.read_bytes()
    decoded, code_meta = decode_code_block(payload)
    row: dict[str, object] = {
        "name": name,
        "source": str(source.relative_to(ROOT)),
        "official_cli_invoked": False,
        "payload_bytes": len(payload),
        "payload_sha256": sha256(payload),
        "resource_sha256": sha256(payload[:0x4300]),
        "code_sha256": sha256(decoded),
        "code_encoding": code_meta["encoding"],
        "code_bytes": len(decoded),
        "resource_nonzero_bytes": section_counts(payload),
        "official_payload_available": bool(official_path and official_path.exists()),
    }
    if official_path and official_path.exists():
        official = official_path.read_bytes()
        expected, expected_meta = decode_code_block(official)
        row.update({
            "resource_match": payload[:0x4300] == official[:0x4300],
            "decoded_code_match": decoded == expected,
            "official_payload_sha256": sha256(official),
            "official_code_encoding": expected_meta["encoding"],
            "wire_byte_exact": payload == official,
        })
    else:
        row.update({"resource_match": None, "decoded_code_match": None, "wire_byte_exact": None})
    return row


def build_report(output_dir: Path) -> dict[str, object]:
    payload_dir = ROOT / "artifacts" / "payloads"
    generated_dir = output_dir / "payloads"
    generated_dir.mkdir(parents=True, exist_ok=True)
    rows = []
    for name in CONTROLLED:
        rows.append(inspect_cart(
            name,
            ROOT / "samples" / f"{name}.p8",
            payload_dir / f"{name}-cart-payload.bin",
            generated_dir,
        ))
    runtime_source = ROOT / "experiments" / "player-runtime-smoke" / "runtime_smoke.p8"
    rows.append(inspect_cart("runtime_smoke", runtime_source, None, generated_dir))
    music_source = ROOT / "samples" / "music_resource.p8"
    music_row = inspect_cart("music_resource", music_source, None, generated_dir)
    music_row["semantic_fixture"] = "public/music-resource-smoke.html"
    rows.append(music_row)
    celeste_source = ROOT / "external-carts" / "celeste2" / "celeste2-web.p8"
    celeste_row = inspect_cart("celeste2", celeste_source, None, generated_dir)
    generated_code, _ = decode_code_block(generated_dir.joinpath("celeste2.cart").read_bytes())
    expected_code = (ROOT / "experiments" / "complex-cart-celeste2" / "celeste2-decoded.lua").read_bytes()
    celeste_row["decoded_code_match"] = generated_code.rstrip(b"\n") == expected_code.replace(b"\n\n\n", b"\n").rstrip(b"\n")
    celeste_row["semantic_fixture"] = "experiments/complex-cart-celeste2/celeste2-decoded.lua"
    rows.append(celeste_row)
    report = {
        "compiler": "pinned Shrinko8",
        "shrinko8_commit": "5bf57274b35f0533413cd03b12204c8765d14372",
        "official_cli_invoked": False,
        "runtime_version": "PICO-8 v0.2.7 official web export",
        "cart_bytes": 0x8000,
        "resource_bytes": 0x4300,
        "controlled_sample_count": len(CONTROLLED),
        "rows": rows,
        "feature_gates": {
            "gfx_and_sprite_nibbles": "covered by sprite_a/sprite_b",
            "map_lower_32_rows": "covered by map_a/map_b",
            "flags_and_labels": "label section present in all controlled carts; resource bytes inspected",
            "sfx": "covered by sfx_a/sfx_b",
            "music": "music_resource compiles and runs through the official runtime with payload-byte and stat(57) log evidence; official exporter golden payload remains unavailable",
            "includes": "Celeste 2 include expansion compiles and runs semantically",
            "token_and_code_length": "covered by length_short/length_long; PXA boundary remains heuristic",
            "input_audio_save": "host-setButtons input and cartdata persistence pass; audible WebAudio remains browser-policy dependent; see artifacts/browser/input-visual-differential-verification.json, artifacts/browser/save-persistence-verification.json, and artifacts/browser/audio-gesture-verification.json",
            "multicart": "two fixed blocks packed and visible through loadCarts()",
        },
        "limitations": [
            "Official PXA byte identity is not promised; decoded Lua and resource equality are the semantic gates.",
            "Music resource transport is covered by the v0.2.7 semantic fixture; official exporter music/PXA golden bytes, audible waveform assertions, and cross-runtime-version sweeps remain pending.",
        ],
    }
    return report


def write_outputs(report: dict[str, object], output_dir: Path) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "compatibility-report.json").write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    lines = [
        "# No-CLI compatibility matrix",
        "",
        f"Compiler: `{report['compiler']}` at `{report['shrinko8_commit']}`; `official_cli_invoked: false`.",
        "",
        "| Fixture | Payload | Encoding | Resource match | Decoded code | Wire exact |",
        "|---|---:|---|---|---|---|",
    ]
    for row in report["rows"]:
        def mark(value: object) -> str:
            return "pending" if value is None else ("yes" if value else "no")
        lines.append(f"| `{row['name']}` | {row['payload_bytes']} | `{row['code_encoding']}` | {mark(row['resource_match'])} | {mark(row['decoded_code_match'])} | {mark(row['wire_byte_exact'])} |")
    lines.extend(["", "## Feature gates", ""])
    for name, value in report["feature_gates"].items():
        lines.append(f"- **{name}**: {value}")
    lines.extend(["", "## Limitations", ""])
    lines.extend(f"- {item}" for item in report["limitations"])
    (output_dir / "compatibility-report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output-dir", type=Path, default=ROOT / "artifacts" / "compatibility")
    args = parser.parse_args()
    report = build_report(args.output_dir)
    write_outputs(report, args.output_dir)
    print(f"compatibility report: {args.output_dir / 'compatibility-report.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
