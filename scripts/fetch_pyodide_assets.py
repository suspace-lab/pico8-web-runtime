#!/usr/bin/env python3
"""Download or verify the exact Pyodide assets used by the browser compiler.

The default operation is offline verification.  Pass ``--download`` explicitly when
refreshing a pinned version, then review the hashes before changing product code.
"""

from __future__ import annotations

import argparse
import hashlib
import sys
from pathlib import Path
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parent.parent
VERSION = "0.26.2"
OUTPUT_ROOT = ROOT / "public" / "compiler" / "pyodide"
BASE_URL = f"https://cdn.jsdelivr.net/pyodide/v{VERSION}/full/"
GITHUB_BASE = f"https://raw.githubusercontent.com/pyodide/pyodide/{VERSION}/"
ASSETS = {
    "pyodide.js": (BASE_URL + "pyodide.js", "037907919d58ac79dbee2eee57e96507b79fad58260ab847dc6200443915c20f"),
    "pyodide.asm.js": (BASE_URL + "pyodide.asm.js", "704e56d209d8b867c8dd42e754a246db0175e448d59a46530803bdddfdfc78e0"),
    "pyodide.asm.wasm": (BASE_URL + "pyodide.asm.wasm", "8f631d8453672664131b2d4c9c41f3adf5d32e9efda2cb421d3fdf38cab57a21"),
    "python_stdlib.zip": (BASE_URL + "python_stdlib.zip", "0dd443755a0244ae3052f2e0834413d68c43f362c651edd47b785ea9d26e4853"),
    "pyodide-lock.json": (BASE_URL + "pyodide-lock.json", "0cb7ca8faf9c35af92b4d261996ddd51dd9a6c1074ee59279f1570d67af29644"),
}
LICENSE = (GITHUB_BASE + "LICENSE", "1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5")


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def verify(path: Path, expected: str) -> None:
    if not path.exists():
        raise FileNotFoundError(path)
    actual = digest(path.read_bytes())
    if actual != expected:
        raise ValueError(f"hash mismatch for {path}: expected {expected}, got {actual}")
    print(f"ok {path.relative_to(ROOT)} ({path.stat().st_size} bytes) {actual}")


def fetch(url: str, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with urlopen(url, timeout=60) as response:
        path.write_bytes(response.read())


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--download", action="store_true", help="download and overwrite the pinned files")
    args = parser.parse_args()
    version_root = OUTPUT_ROOT / VERSION
    if args.download:
        for name, (url, _) in ASSETS.items():
            print(f"download {url}")
            fetch(url, version_root / name)
        print(f"download {LICENSE[0]}")
        fetch(LICENSE[0], OUTPUT_ROOT / "LICENSE")
    for name, (_, expected) in ASSETS.items():
        verify(version_root / name, expected)
    verify(OUTPUT_ROOT / "LICENSE", LICENSE[1])
    print(f"verified Pyodide {VERSION} assets")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
