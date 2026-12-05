#!/usr/bin/env python3
"""Verify a previously built static release without invoking PICO-8."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
DEFAULT_RELEASE = ROOT / "artifacts" / "release"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify(release_root: Path) -> dict[str, object]:
    manifest_path = release_root / "release-manifest.json"
    site = release_root / "site"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("official_cli_invoked") is not False:
        raise ValueError("release must record official_cli_invoked=false")
    files = manifest.get("files")
    if not isinstance(files, list) or not files:
        raise ValueError("release manifest has no files")
    for item in files:
        path = site / item["path"]
        if not path.is_file():
            raise FileNotFoundError(path)
        if path.stat().st_size != item["size"] or sha256(path) != item["sha256"]:
            raise ValueError(f"release hash/size mismatch: {item['path']}")
    service_worker = (site / "service-worker.js").read_text(encoding="utf-8")
    for marker in (
        'pico8-web-runtime-shell-v32',
        'cache: "reload"',
        '"compiler-state-smoke.html"',
        '"resource-workspace.js"',
        '"resource-audio-preview.js"',
        '"pico-scene.js"',
        '"pico-renderer-browser.js"',
        '"resource-workspace-smoke.html"',
        '"core/project-templates.js"',
        '"core/resource-workspaces.js"',
        '"core/runtime-core.js"',
    ):
        if marker not in service_worker:
            raise ValueError(f"service worker missing release marker: {marker}")
    player_sdk = (site / "player-sdk.js").read_text(encoding="utf-8")
    shell = (site / "index.html").read_text(encoding="utf-8")
    if "embedded=1" not in player_sdk:
        raise ValueError("player SDK does not declare the embedded shell contract")
    if "width:calc(100% - 112px)" not in shell or "margin-left:56px" not in shell:
        raise ValueError("embedded shell does not reserve symmetric space around the game canvas")
    cart_files = manifest.get("cart_files", [])
    for item in cart_files:
        if item["size"] != 0x8000:
            raise ValueError(f"cart is not 32 KiB: {item['path']}")
    return {"status": "ok", "release_files": len(files), "official_cli_invoked": False}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--release", type=Path, default=DEFAULT_RELEASE)
    args = parser.parse_args()
    result = verify(args.release)
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
