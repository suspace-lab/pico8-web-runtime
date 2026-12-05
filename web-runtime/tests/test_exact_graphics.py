#!/usr/bin/env python3
from __future__ import annotations

import json
from pathlib import Path
import subprocess
import unittest


ROOT = Path(__file__).resolve().parent.parent
EXACT = ROOT / "artifacts" / "exact-v027"
GRAPHICS_FIXTURES = (
    "graphics-primitives", "graphics-boundaries", "graphics-resources",
    "graphics-font", "graphics-tline", "graphics-state-reads",
    "graphics-resource-boundaries", "graphics-geometry-extremes",
    "graphics-p8scii",
    "graphics-p8scii-controls", "graphics-print-effects", "graphics-custom-font",
)


class ExactGraphicsTests(unittest.TestCase):
    def test_committed_oracles_match_renderer(self) -> None:
        for fixture in GRAPHICS_FIXTURES:
            with self.subTest(fixture=fixture):
                result = subprocess.run([
                    "node", str(ROOT / "scripts" / "compare_edu_graphics.mjs"),
                    str(EXACT / "oracles" / f"{fixture}.json"),
                    str(EXACT / "fixtures" / f"{fixture}.scene.json"),
                ], check=True, capture_output=True, text=True)
                comparison = json.loads(result.stdout)
                self.assertTrue(comparison["exact"])
                self.assertEqual(0, comparison["mismatch_count"])
                self.assertEqual(comparison["expected_sha256"], comparison["actual_sha256"])

    def test_committed_comparison_is_zero_diff(self) -> None:
        for fixture in GRAPHICS_FIXTURES:
            with self.subTest(fixture=fixture):
                comparison = json.loads((EXACT / f"{fixture}-comparison.json").read_text())
                self.assertEqual("PICO-8 EDU 0.2.7", comparison["target"])
                self.assertTrue(comparison["exact"])
                self.assertEqual(0, comparison["mismatch_count"])
                self.assertEqual([], comparison["first_differences"])

    def test_official_runtime_is_not_stored_in_exact_artifacts(self) -> None:
        forbidden_size = 2_002_331
        files = [path for path in EXACT.rglob("*") if path.is_file()]
        self.assertFalse(any(path.stat().st_size == forbidden_size for path in files))
        self.assertFalse(any(path.name == "pico8_edu_0207.js" for path in files))


if __name__ == "__main__":
    unittest.main()
