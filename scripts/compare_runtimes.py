#!/usr/bin/env python3
"""Compare cart-specific headers, runtime suffixes, HTML shells, and WASM files.

The report makes runtime-reuse claims reproducible across every exported sample.
WASM-mode JavaScript is canonicalized only by replacing the one generated
``wasmBinaryFile="<sample>.wasm"`` declaration with
``wasmBinaryFile="<name>.wasm"``. HTML is canonicalized only at the generated
``e.src = "<sample>.js";`` assignment.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import re
import sys

from extract_cart_payload import parse_export


WASM_NAME_RE = re.compile(rb'wasmBinaryFile="([^"]+\.wasm)"')
HTML_JS_RE = re.compile(rb'e\.src = "([^"]+\.js)";')


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def one_file(directory: Path, pattern: str) -> Path:
    matches = sorted(directory.glob(pattern))
    if len(matches) != 1:
        raise ValueError(f"expected one {pattern} under {directory}; found {len(matches)}")
    return matches[0]


def canonicalize_once(source: bytes, pattern: re.Pattern[bytes], replacement: bytes) -> tuple[bytes, str]:
    matches = list(pattern.finditer(source))
    if len(matches) != 1:
        raise ValueError(f"expected exactly one match for {pattern.pattern!r}; found {len(matches)}")
    original = matches[0].group(1).decode("utf-8")
    return pattern.sub(replacement, source, count=1), original


def unique(records: list[dict[str, object]], key: str) -> list[object]:
    return sorted({record[key] for record in records})


def render_markdown(report: dict[str, object]) -> str:
    checks = report["checks"]
    lines = [
        "# Cross-cart runtime comparison",
        "",
        f"- Samples: {report['sample_count']}",
        f"- Default runtime suffix identical: **{checks['default_runtime_identical']}**",
        f"- WASM runtime identical after one filename canonicalization: **{checks['wasm_runtime_canonical_identical']}**",
        f"- WASM binary identical: **{checks['wasm_binary_identical']}**",
        f"- HTML shell identical after one JS filename canonicalization: **{checks['html_canonical_identical']}**",
        f"- Default/WASM cart header identical per sample: **{checks['cart_header_identical_between_modes']}**",
        "",
        "Canonicalization rules:",
        "",
        '- WASM JS: `wasmBinaryFile="<sample>.wasm"` → `wasmBinaryFile="<name>.wasm"`.',
        '- HTML: `e.src = "<sample>.js";` → `e.src = "<name>.js";`.',
        "",
        "| Sample | Payload SHA-256 | Default runtime SHA-256 | Canonical WASM runtime SHA-256 | WASM SHA-256 | Canonical HTML SHA-256 |",
        "|---|---|---|---|---|---|",
    ]
    for record in report["samples"]:
        lines.append(
            f"| {record['sample']} | `{record['payload_sha256']}` | "
            f"`{record['default_runtime_sha256']}` | "
            f"`{record['wasm_runtime_canonical_sha256']}` | "
            f"`{record['wasm_sha256']}` | `{record['html_canonical_sha256']}` |"
        )
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=Path("exports"))
    parser.add_argument("--json", dest="json_path", type=Path, required=True)
    parser.add_argument("--markdown", dest="markdown_path", type=Path, required=True)
    args = parser.parse_args()

    try:
        sample_dirs = sorted(
            path for path in args.root.iterdir()
            if path.is_dir() and (path / "default").is_dir() and (path / "wasm").is_dir()
        )
        if not sample_dirs:
            raise ValueError(f"no default+wasm sample directories under {args.root}")

        records: list[dict[str, object]] = []
        for sample_dir in sample_dirs:
            default_js_path = one_file(sample_dir / "default", "*.js")
            wasm_js_path = one_file(sample_dir / "wasm", "*.js")
            html_path = one_file(sample_dir / "wasm", "*.html")
            wasm_path = one_file(sample_dir / "wasm", "*.wasm")

            default_js = default_js_path.read_bytes()
            wasm_js = wasm_js_path.read_bytes()
            html = html_path.read_bytes()
            _, default_payload, default_offsets = parse_export(default_js)
            _, wasm_payload, wasm_offsets = parse_export(wasm_js)
            if default_payload != wasm_payload:
                raise ValueError(f"payload differs between modes for {sample_dir.name}")

            default_header = default_js[: default_offsets["runtime_start"]]
            wasm_header = wasm_js[: wasm_offsets["runtime_start"]]
            default_runtime = default_js[default_offsets["runtime_start"] :]
            wasm_runtime = wasm_js[wasm_offsets["runtime_start"] :]
            canonical_wasm_runtime, wasm_filename = canonicalize_once(
                wasm_runtime,
                WASM_NAME_RE,
                b'wasmBinaryFile="<name>.wasm"',
            )
            canonical_html, html_js_filename = canonicalize_once(
                html,
                HTML_JS_RE,
                b'e.src = "<name>.js";',
            )
            wasm_bytes = wasm_path.read_bytes()
            records.append(
                {
                    "sample": sample_dir.name,
                    "payload_size": len(default_payload),
                    "payload_sha256": digest(default_payload),
                    "cart_header_identical_between_modes": default_header == wasm_header,
                    "cart_header_sha256": digest(default_header),
                    "default_runtime_size": len(default_runtime),
                    "default_runtime_sha256": digest(default_runtime),
                    "wasm_runtime_size": len(wasm_runtime),
                    "wasm_runtime_sha256": digest(wasm_runtime),
                    "wasm_runtime_generated_filename": wasm_filename,
                    "wasm_runtime_canonical_size": len(canonical_wasm_runtime),
                    "wasm_runtime_canonical_sha256": digest(canonical_wasm_runtime),
                    "wasm_size": len(wasm_bytes),
                    "wasm_sha256": digest(wasm_bytes),
                    "html_size": len(html),
                    "html_sha256": digest(html),
                    "html_generated_js_filename": html_js_filename,
                    "html_canonical_size": len(canonical_html),
                    "html_canonical_sha256": digest(canonical_html),
                }
            )
    except (OSError, ValueError, UnicodeError) as error:
        print(f"compare_runtimes.py: {error}", file=sys.stderr)
        return 1

    checks = {
        "default_runtime_identical": len(unique(records, "default_runtime_sha256")) == 1,
        "wasm_runtime_canonical_identical": len(unique(records, "wasm_runtime_canonical_sha256")) == 1,
        "wasm_binary_identical": len(unique(records, "wasm_sha256")) == 1,
        "html_canonical_identical": len(unique(records, "html_canonical_sha256")) == 1,
        "cart_header_identical_between_modes": all(
            bool(record["cart_header_identical_between_modes"]) for record in records
        ),
    }
    report: dict[str, object] = {
        "schema_version": 1,
        "root": args.root.as_posix(),
        "sample_count": len(records),
        "normalization": {
            "wasm_runtime": 'wasmBinaryFile="<sample>.wasm" -> wasmBinaryFile="<name>.wasm"',
            "html": 'e.src = "<sample>.js"; -> e.src = "<name>.js";',
        },
        "checks": checks,
        "unique_values": {
            "default_runtime_sha256": unique(records, "default_runtime_sha256"),
            "default_runtime_size": unique(records, "default_runtime_size"),
            "wasm_runtime_canonical_sha256": unique(records, "wasm_runtime_canonical_sha256"),
            "wasm_runtime_canonical_size": unique(records, "wasm_runtime_canonical_size"),
            "wasm_sha256": unique(records, "wasm_sha256"),
            "wasm_size": unique(records, "wasm_size"),
            "html_canonical_sha256": unique(records, "html_canonical_sha256"),
            "html_canonical_size": unique(records, "html_canonical_size"),
        },
        "samples": records,
    }
    if not all(checks.values()):
        print("compare_runtimes.py: at least one cross-cart invariant failed", file=sys.stderr)
        return 1

    args.json_path.parent.mkdir(parents=True, exist_ok=True)
    args.markdown_path.parent.mkdir(parents=True, exist_ok=True)
    args.json_path.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    args.markdown_path.write_text(render_markdown(report), encoding="utf-8")
    print(f"compared {len(records)} samples -> {args.json_path}, {args.markdown_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
