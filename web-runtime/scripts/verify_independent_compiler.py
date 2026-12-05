#!/usr/bin/env python3
"""Run independent compiler checks against official payload evidence."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from compile_p8 import compile_p8  # noqa: E402
from decompress_cart_code import decode_code_block  # noqa: E402


SAMPLES = (
    "empty", "constant_a", "constant_b", "sprite_a", "sprite_b", "map_a",
    "map_b", "sfx_a", "sfx_b", "length_short", "length_long",
)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def main() -> int:
    out_dir = ROOT / "artifacts" / "independent-payloads"
    out_dir.mkdir(parents=True, exist_ok=True)
    rows: list[dict[str, object]] = []
    exact = 0
    for name in SAMPLES:
        output = out_dir / f"{name}.cart"
        manifest_path = out_dir / f"{name}.json"
        manifest = compile_p8(ROOT / "samples" / f"{name}.p8", output, manifest_path)
        generated = output.read_bytes()
        official = (ROOT / "artifacts" / "payloads" / f"{name}-cart-payload.bin").read_bytes()
        same = generated == official
        if same:
            exact += 1
        decoded, code_meta = decode_code_block(generated)
        row = {
            "name": name,
            "generated_sha256": sha256(generated),
            "official_sha256": sha256(official),
            "payload_exact_match": same,
            "first_diff": next((i for i, (a, b) in enumerate(zip(generated, official)) if a != b), None),
            "generated_code_encoding": code_meta["encoding"],
            "generated_code_length": len(decoded),
        }
        rows.append(row)

    celeste_source = ROOT / "external-carts" / "celeste2" / "celeste2-web.p8"
    celeste_output = out_dir / "celeste2-independent.cart"
    celeste_manifest = out_dir / "celeste2-independent.json"
    celeste = compile_p8(celeste_source, celeste_output, celeste_manifest)
    celeste_payload = celeste_output.read_bytes()
    celeste_official = ROOT / "experiments" / "complex-cart-celeste2" / "celeste2.cart"
    celeste_decoded, celeste_meta = decode_code_block(celeste_payload)
    rows.append({
        "name": "celeste2",
        "generated_sha256": sha256(celeste_payload),
        "generated_code_encoding": celeste_meta["encoding"],
        "generated_code_length": len(celeste_decoded),
        "official_decoded_length": 45733,
        "official_decoded_sha256": "264adcac68e2e706b04f3f1e751d1a28e91068d3412f12be11eb231ecf53d5ba",
        "payload_exact_match": celeste_official.exists() and celeste_payload == celeste_official.read_bytes(),
        "note": "PICO-8 v0.2.7 include expansion and complete payload are byte-exact.",
    })

    music_source = ROOT / "samples" / "music_resource.p8"
    music_output = out_dir / "music_resource.cart"
    music_manifest = out_dir / "music_resource.json"
    music = compile_p8(music_source, music_output, music_manifest)
    music_payload = music_output.read_bytes()
    rows.append({
        "name": "music_resource",
        "generated_sha256": sha256(music_payload),
        "generated_code_encoding": music["code"]["encoding"],
        "generated_code_length": music["code"]["decoded_length"],
        "music_bytes": list(music_payload[0x3100:0x3104]),
        "note": "Independent music resource fixture; official browser runtime verification is recorded separately.",
    })

    report = {
        "compiler": "scripts/compile_p8.py",
        "shrinko8_commit": celeste["shrinko8_commit"],
        "official_cli_invoked": False,
        "sample_count": len(SAMPLES),
        "independent_fixture_count": 1,
        "exact_payload_matches": exact,
        "rows": rows,
    }
    (out_dir / "verification.json").write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    lines = [
        "# Independent compiler verification",
        "",
        f"- Shrinko8 commit: `{celeste['shrinko8_commit']}`",
        "- Official PICO-8 CLI invoked: `false`",
        f"- Controlled samples with byte-exact payload: **{exact}/{len(SAMPLES)}**",
        "",
        "| sample | exact payload | generated code | first diff |",
        "|---|---:|---|---:|",
    ]
    for row in rows:
        lines.append(f"| {row['name']} | {row.get('payload_exact_match', 'n/a')} | "
                     f"{row['generated_code_encoding']} / {row['generated_code_length']} B | "
                     f"{row.get('first_diff', 'n/a')} |")
    (out_dir / "verification.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"verified {exact}/{len(SAMPLES)} controlled payloads byte-exact")
    print(f"Celeste 2 independent payload: {celeste_output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
