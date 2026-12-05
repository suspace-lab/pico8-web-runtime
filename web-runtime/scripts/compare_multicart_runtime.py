#!/usr/bin/env python3
"""Compare an official bundled export with the shared single-cart runtime."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from extract_cart_payload import parse_export  # noqa: E402

WASM_NAME_RE = re.compile(rb'wasmBinaryFile="([^"]+\.wasm)"')
HTML_JS_RE = re.compile(rb'e\.src = "([^"]+\.js)";')


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def canonicalize(source: bytes, pattern: re.Pattern[bytes], replacement: bytes) -> bytes:
    matches = list(pattern.finditer(source))
    if len(matches) != 1:
        raise ValueError(f"expected one generated filename for {pattern.pattern!r}; found {len(matches)}")
    return pattern.sub(replacement, source, count=1)


def one_file(directory: Path, pattern: str) -> Path:
    matches = sorted(directory.glob(pattern))
    if len(matches) != 1:
        raise ValueError(f"expected one {pattern} under {directory}; found {len(matches)}")
    return matches[0]


def build_report(multicart_dir: Path, reference_dir: Path, manifest_path: Path) -> dict[str, object]:
    multi_js_path = one_file(multicart_dir, "*.js")
    multi_html_path = one_file(multicart_dir, "*.html")
    multi_wasm_path = one_file(multicart_dir, "*.wasm")
    ref_js_path = one_file(reference_dir, "*.js")
    ref_html_path = one_file(reference_dir, "*.html")
    ref_wasm_path = one_file(reference_dir, "*.wasm")

    multi_js = multi_js_path.read_bytes()
    ref_js = ref_js_path.read_bytes()
    multi_html = multi_html_path.read_bytes()
    ref_html = ref_html_path.read_bytes()
    multi_wasm = multi_wasm_path.read_bytes()
    ref_wasm = ref_wasm_path.read_bytes()
    multi_names, multi_payload, multi_offsets = parse_export(multi_js)
    ref_names, ref_payload, ref_offsets = parse_export(ref_js)
    multi_runtime = multi_js[multi_offsets["runtime_start"] :]
    ref_runtime = ref_js[ref_offsets["runtime_start"] :]
    multi_runtime_canonical = canonicalize(multi_runtime, WASM_NAME_RE, b'wasmBinaryFile="<name>.wasm"')
    ref_runtime_canonical = canonicalize(ref_runtime, WASM_NAME_RE, b'wasmBinaryFile="<name>.wasm"')
    multi_html_canonical = canonicalize(multi_html, HTML_JS_RE, b'e.src = "<name>.js";')
    ref_html_canonical = canonicalize(ref_html, HTML_JS_RE, b'e.src = "<name>.js";')
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    report: dict[str, object] = {
        "schema_version": 1,
        "official_export": str(multicart_dir.relative_to(ROOT)),
        "reference_export": str(reference_dir.relative_to(ROOT)),
        "payload_manifest": str(manifest_path.relative_to(ROOT)),
        "cart_names": multi_names,
        "cart_block_count": len(multi_payload) // 0x8000,
        "payload_size": len(multi_payload),
        "payload_sha256": digest(multi_payload),
        "manifest_payload_sha256": manifest["payload_sha256"],
        "cart_block_sha256": [digest(multi_payload[i : i + 0x8000]) for i in range(0, len(multi_payload), 0x8000)],
        "checks": {
            "payload_manifest_matches": digest(multi_payload) == manifest["payload_sha256"],
            "two_fixed_cart_blocks": len(multi_payload) == 2 * 0x8000,
            "names_match_manifest": multi_names == manifest["cart_names"],
            "shared_wasm_binary": multi_wasm == ref_wasm,
            "shared_runtime_after_wasm_filename_normalization": multi_runtime_canonical == ref_runtime_canonical,
            "shared_html_after_js_filename_normalization": multi_html_canonical == ref_html_canonical,
            "single_reference_is_one_cart": len(ref_payload) == 0x8000 and len(ref_names) == 1,
        },
        "files": {
            "multicart_js": {"path": str(multi_js_path.relative_to(ROOT)), "size": len(multi_js), "sha256": digest(multi_js)},
            "multicart_html": {"path": str(multi_html_path.relative_to(ROOT)), "size": len(multi_html), "sha256": digest(multi_html)},
            "multicart_wasm": {"path": str(multi_wasm_path.relative_to(ROOT)), "size": len(multi_wasm), "sha256": digest(multi_wasm)},
            "reference_wasm": {"path": str(ref_wasm_path.relative_to(ROOT)), "size": len(ref_wasm), "sha256": digest(ref_wasm)},
        },
        "offsets": multi_offsets,
        "interpretation": "The official bundled export carries a larger cart header/payload, but the WASM and normalized runtime/HTML shell match the single-cart official export."
    }
    return report


def render(report: dict[str, object]) -> str:
    checks = report["checks"]
    lines = [
        "# Official bundled runtime comparison",
        "",
        f"- Official carts: `{', '.join(report['cart_names'])}`",
        f"- Payload: {report['payload_size']} bytes / `{report['payload_sha256']}`",
        "",
        "| Check | Result |",
        "|---|---|",
    ]
    for name, value in checks.items():
        lines.append(f"| `{name}` | **{value}** |")
    lines.extend(["", report["interpretation"], ""])
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--multicart-dir", type=Path, default=ROOT / "exports/multicart_load_main/official-wasm")
    parser.add_argument("--reference-dir", type=Path, default=ROOT / "exports/empty/wasm")
    parser.add_argument("--manifest", type=Path, default=ROOT / "artifacts/payloads/multicart_load_main-cart-payload.json")
    parser.add_argument("--json", type=Path, required=True)
    parser.add_argument("--markdown", type=Path, required=True)
    args = parser.parse_args()
    try:
        report = build_report(args.multicart_dir.resolve(), args.reference_dir.resolve(), args.manifest.resolve())
    except (OSError, ValueError, UnicodeError, KeyError) as error:
        print(f"compare_multicart_runtime.py: {error}", file=sys.stderr)
        return 1
    if not all(report["checks"].values()):
        print("compare_multicart_runtime.py: a bundled runtime invariant failed", file=sys.stderr)
        return 1
    args.json.parent.mkdir(parents=True, exist_ok=True)
    args.markdown.parent.mkdir(parents=True, exist_ok=True)
    args.json.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    args.markdown.write_text(render(report), encoding="utf-8")
    print(f"compared official multicart -> {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
