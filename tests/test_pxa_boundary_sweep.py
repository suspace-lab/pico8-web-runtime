from __future__ import annotations

from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "third_party" / "shrinko8"))

from pico_cart import read_cart_from_source  # noqa: E402
from sweep_pxa_boundary import source_for_length  # noqa: E402


class PxaBoundarySweepTests(unittest.TestCase):
    def test_generated_bodies_have_requested_preprocessed_lengths(self) -> None:
        for length in range(76, 91):
            cart = read_cart_from_source("__lua__\n" + source_for_length(length))
            self.assertEqual(len(cart.code), length, length)


if __name__ == "__main__":
    unittest.main()
