#!/usr/bin/env python3
"""Build a self-contained static release and verify runtime provenance."""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
DEFAULT_OUTPUT = ROOT / "artifacts" / "release"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def build(output: Path) -> dict[str, object]:
    manifest_path = PUBLIC / "manifest.json"
    source_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    for item in source_manifest["files"]:
        path = ROOT / item["path"]
        if not path.exists(): raise FileNotFoundError(path)
        actual_size = path.stat().st_size
        actual_hash = sha256(path)
        if actual_size != item["size"] or actual_hash != item["sha256"]:
            raise ValueError(f"provenance mismatch for {item['path']}: {actual_size}/{actual_hash}")
    for path in (PUBLIC / "carts").glob("*.cart"):
        if path.stat().st_size != 0x8000: raise ValueError(f"cart is not 32 KiB: {path}")
    if not (PUBLIC / "service-worker.js").exists(): raise ValueError("offline service worker missing")
    site = output / "site"
    site.mkdir(parents=True, exist_ok=True)
    for source in PUBLIC.iterdir():
        target = site / source.name
        if source.is_dir(): shutil.copytree(source, target, dirs_exist_ok=True)
        else: shutil.copy2(source, target)
    files = []
    for path in sorted(site.rglob("*")):
        if path.is_file(): files.append({"path": str(path.relative_to(site)), "size": path.stat().st_size, "sha256": sha256(path)})
    release = {
        "release_format": 1,
        "official_runtime_version": "PICO-8 v0.2.7",
        "official_cli_invoked": False,
        "source_manifest": "public/manifest.json",
        "runtime_files": [item for item in files if item["path"].startswith("runtime/")],
        "cart_files": [item for item in files if item["path"].startswith("carts/")],
        "compiler_archive": next(item for item in files if item["path"] == "compiler/shrinko8-runtime.zip"),
        "pyodide_assets": [item for item in files if item["path"].startswith("compiler/pyodide/")],
        "files": files,
        "offline_scope": "player shell, compiler archive, and pinned Pyodide core are same-origin cached; CDN is only an explicit fallback",
    }
    (output / "release-manifest.json").write_text(json.dumps(release, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return release


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    release = build(args.output)
    print(f"release site: {args.output / 'site'}")
    print(f"release files: {len(release['files'])}; official_cli_invoked: false")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
