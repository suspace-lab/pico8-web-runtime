#!/usr/bin/env python3
"""Verify an externally supplied PICO-8 EDU runtime without redistributing it."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parent.parent
DEFAULT_MANIFEST = ROOT / "artifacts" / "exact-v027" / "oracle-manifest.json"


class OracleVerificationError(ValueError):
    """The supplied file is not the pinned oracle."""


def load_manifest(path: Path = DEFAULT_MANIFEST) -> dict:
    manifest = json.loads(path.read_text(encoding="utf-8"))
    if manifest.get("redistributed") is not False:
        raise OracleVerificationError("oracle manifest must prohibit redistribution")
    return manifest


def verify_oracle(path: Path, manifest_path: Path = DEFAULT_MANIFEST) -> dict:
    manifest = load_manifest(manifest_path)
    resolved = path.expanduser().resolve(strict=True)
    data = resolved.read_bytes()
    digest = hashlib.sha256(data).hexdigest()

    expected_size = int(manifest["runtime_size"])
    expected_digest = str(manifest["runtime_sha256"])
    errors: list[str] = []
    if len(data) != expected_size:
        errors.append(f"size {len(data)} != {expected_size}")
    if digest != expected_digest:
        errors.append(f"sha256 {digest} != {expected_digest}")
    for marker in manifest.get("required_markers", []):
        if marker.encode("ascii") not in data:
            errors.append(f"missing marker {marker!r}")
    if errors:
        raise OracleVerificationError("; ".join(errors))

    return {
        "target": manifest["target"],
        "path": str(resolved),
        "size": len(data),
        "sha256": digest,
        "redistributed": False,
        "verified": True,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("oracle", type=Path, help="external pico8_edu_0207.js path")
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    args = parser.parse_args(argv)
    try:
        result = verify_oracle(args.oracle, args.manifest)
    except (OSError, KeyError, json.JSONDecodeError, OracleVerificationError) as error:
        print(f"oracle verification failed: {error}", file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
