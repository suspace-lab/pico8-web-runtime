#!/usr/bin/env python3
"""Tests for the configurable literal-block research model."""

from __future__ import annotations

from pathlib import Path
import sys
import unittest


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from analyze_pxa_literal_boundaries import model_boundaries  # noqa: E402
from decompress_cart_code import extract_p8_lua  # noqa: E402


class PxaLiteralBoundaryModelTests(unittest.TestCase):
    def test_default_model_matches_pinned_shrinko_cycle_shape(self) -> None:
        source = ROOT / "artifacts" / "official-pxa-boundary-v027" / "sources" / "cycle-86.p8"
        code = extract_p8_lua(source)
        self.assertEqual([8, 68], model_boundaries(code)[:2])


if __name__ == "__main__":
    unittest.main()
