#!/usr/bin/env python3
"""No-CLI tests for the deterministic official-boundary fixture generator."""

from __future__ import annotations

from pathlib import Path
import sys
import unittest


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from capture_official_pxa_boundary import (  # noqa: E402
    FAMILIES,
    render_cart,
    source_code_for_length,
)
from decompress_cart_code import extract_p8_lua  # noqa: E402


class OfficialPxaBoundaryFixtureTests(unittest.TestCase):
    def test_generated_code_has_requested_length_and_round_trips_template(self) -> None:
        for family in FAMILIES:
            for length in range(76, 91):
                code = source_code_for_length(length, family)
                self.assertEqual(len(code), length)
                rendered = render_cart(code)
                path = ROOT / "artifacts" / ".test-pxa-boundary-source.p8"
                try:
                    path.write_bytes(rendered)
                    self.assertEqual(extract_p8_lua(path), code)
                finally:
                    path.unlink(missing_ok=True)

    def test_unknown_family_is_rejected(self) -> None:
        with self.assertRaisesRegex(ValueError, "unknown source family"):
            source_code_for_length(80, "unknown")


if __name__ == "__main__":
    unittest.main()
