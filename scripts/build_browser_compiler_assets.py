#!/usr/bin/env python3
"""Package the minimal Python compiler sources for the browser Pyodide worker.

The generated zip intentionally contains only the pinned Shrinko8 Python modules and
the repository's compiler/decompressor adapters.  Pyodide itself remains a browser
dependency so this script does not install or bundle a Python runtime.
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


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def build(output: Path = OUTPUT, manifest_path: Path = MANIFEST) -> dict[str, object]:
    if not (SHRINKO8 / ".git").exists() and not (ROOT / ".gitmodules").exists():
        raise RuntimeError("expected pinned third_party/shrinko8 checkout")

    files: list[tuple[Path, str]] = []
    for source in sorted(SHRINKO8.glob("*.py")):
        files.append((source, f"third_party/shrinko8/{source.name}"))
    for name in ("compile_p8.py", "decompress_cart_code.py", "extract_cart_payload.py"):
        source = ROOT / "scripts" / name
        files.append((source, f"scripts/{name}"))

    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(output, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for source, archive_name in files:
            archive.write(source, archive_name)

    data = output.read_bytes()
    result: dict[str, object] = {
        "compiler": "shrinko8",
        "shrinko8_commit": "5bf57274b35f0533413cd03b12204c8765d14372",
        "adapter": "scripts/compile_p8.py",
        "archive": str(output.relative_to(ROOT)),
        "size": len(data),
        "sha256": sha256(data),
        "files": [name for _, name in files],
        "pyodide": {
            "version": "0.26.2",
            "source": "https://cdn.jsdelivr.net/pyodide/v0.26.2/full/",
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
