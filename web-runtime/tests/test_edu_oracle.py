#!/usr/bin/env python3
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from verify_edu_oracle import OracleVerificationError, verify_oracle  # noqa: E402


class EduOracleTests(unittest.TestCase):
    def test_manifest_is_pinned_and_non_redistributing(self) -> None:
        manifest = json.loads((ROOT / "artifacts" / "exact-v027" / "oracle-manifest.json").read_text())
        self.assertEqual("PICO-8 EDU 0.2.7", manifest["target"])
        self.assertEqual(2_002_331, manifest["runtime_size"])
        self.assertEqual(64, len(manifest["runtime_sha256"]))
        self.assertFalse(manifest["redistributed"])

    def test_verifier_accepts_only_manifest_bytes(self) -> None:
        with tempfile.TemporaryDirectory(prefix="pico-edu-oracle-test-") as temp_dir:
            temp = Path(temp_dir)
            oracle = temp / "oracle.js"
            oracle.write_bytes(b"asm marker")
            manifest = temp / "manifest.json"
            manifest.write_text(json.dumps({
                "target": "test oracle",
                "runtime_size": oracle.stat().st_size,
                "runtime_sha256": hashlib.sha256(oracle.read_bytes()).hexdigest(),
                "required_markers": ["asm marker"],
                "redistributed": False,
            }))
            self.assertTrue(verify_oracle(oracle, manifest)["verified"])
            oracle.write_bytes(b"changed")
            with self.assertRaises(OracleVerificationError):
                verify_oracle(oracle, manifest)

    def test_verifier_rejects_redistribution_manifest(self) -> None:
        with tempfile.TemporaryDirectory(prefix="pico-edu-oracle-test-") as temp_dir:
            temp = Path(temp_dir)
            oracle = temp / "oracle.js"
            oracle.write_bytes(b"x")
            manifest = temp / "manifest.json"
            manifest.write_text(json.dumps({"redistributed": True}))
            with self.assertRaises(OracleVerificationError):
                verify_oracle(oracle, manifest)


if __name__ == "__main__":
    unittest.main()
