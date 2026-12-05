#!/usr/bin/env python3
"""Package and verify the browser compiler's pinned third-party assets.

The generated zip contains the independent Shrinko8 adapter.  The fixed Pyodide
runtime is checked in separately because it is large and is loaded by URL from the
Worker; keeping both inventories in one manifest makes the release auditable and
allows the browser compiler to run without a network connection.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parent.parent
SHRINKO8 = ROOT / "third_party" / "shrinko8"
OUTPUT = ROOT / "public" / "compiler" / "shrinko8-runtime.zip"
MANIFEST = ROOT / "public" / "compiler" / "manifest.json"
PYODIDE_VERSION = "0.26.2"
PYODIDE_ROOT = ROOT / "public" / "compiler" / "pyodide" / PYODIDE_VERSION
PYODIDE_LICENSE = ROOT / "public" / "compiler" / "pyodide" / "LICENSE"
PYODIDE_FILES = (
    "pyodide.js",
    "pyodide.asm.js",
    "pyodide.asm.wasm",
    "python_stdlib.zip",
    "pyodide-lock.json",
)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def file_record(path: Path, relative_to: Path) -> dict[str, object]:
    data = path.read_bytes()
    return {
        "path": str(path.relative_to(relative_to)),
        "size": len(data),
        "sha256": sha256(data),
    }


def build(output: Path = OUTPUT, manifest_path: Path = MANIFEST) -> dict[str, object]:
    if not (SHRINKO8 / ".git").exists() and not (ROOT / ".gitmodules").exists():
        raise RuntimeError("expected pinned third_party/shrinko8 checkout")

    files: list[tuple[Path, str]] = []
    for source in sorted(SHRINKO8.glob("*.py")):
        files.append((source, f"third_party/shrinko8/{source.name}"))
    for name in (
        "compile_p8.py",
        "decompress_cart_code.py",
        "extract_cart_payload.py",
        "official_pxa.py",
        "official_preprocess.py",
    ):
        source = ROOT / "scripts" / name
        files.append((source, f"scripts/{name}"))
    for name in ("LICENSE", "README.md"):
        source = ROOT / "third_party" / "lexaloffle-pxa" / name
        files.append((source, f"third_party/lexaloffle-pxa/{name}"))

    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(output, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for source, archive_name in files:
            archive.write(source, archive_name)

    data = output.read_bytes()
    pyodide_files: list[dict[str, object]] = []
    for name in PYODIDE_FILES:
        path = PYODIDE_ROOT / name
        if not path.exists():
            raise RuntimeError(f"missing pinned Pyodide asset: {path}")
        pyodide_files.append(file_record(path, ROOT))
    if not PYODIDE_LICENSE.exists():
        raise RuntimeError(f"missing Pyodide license: {PYODIDE_LICENSE}")
    result: dict[str, object] = {
        "compiler": "shrinko8-reader+lexaloffle-pxa-port",
        "shrinko8_commit": "5bf57274b35f0533413cd03b12204c8765d14372",
        "adapter": "scripts/compile_p8.py",
        "pxa_reference": {
            "version": "0.2.4c",
            "license": "third_party/lexaloffle-pxa/LICENSE",
            "official_oracle_version": "0.2.7",
        },
        "archive": str(output.relative_to(ROOT)),
        "size": len(data),
        "sha256": sha256(data),
        "files": [name for _, name in files],
        "pyodide": {
            "version": PYODIDE_VERSION,
            "index": f"compiler/pyodide/{PYODIDE_VERSION}/",
            "source": f"https://cdn.jsdelivr.net/pyodide/v{PYODIDE_VERSION}/full/",
            "self_contained": True,
            "license": "public/compiler/pyodide/LICENSE",
            "files": pyodide_files,
        },
    }
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("-o", "--output", type=Path, default=OUTPUT)
    parser.add_argument("--manifest", type=Path, default=MANIFEST)
    args = parser.parse_args()
    result = build(args.output.resolve(), args.manifest.resolve())
    print(f"browser compiler archive: {result['archive']} ({result['size']} bytes)")
    print(f"sha256: {result['sha256']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
