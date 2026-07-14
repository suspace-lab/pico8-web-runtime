#!/usr/bin/env python3
"""Tests for the no-CLI .p8 to raw cart compiler."""

from __future__ import annotations

from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from compile_p8 import compile_p8  # noqa: E402
from decompress_cart_code import decode_code_block  # noqa: E402


SAMPLES = (
    "empty", "constant_a", "constant_b", "sprite_a", "sprite_b", "map_a",
    "map_b", "sfx_a", "sfx_b", "length_short", "length_long",
)


class IndependentCompilerTests(unittest.TestCase):
    def test_controlled_samples_have_correct_rom_and_code(self) -> None:
        with tempfile.TemporaryDirectory(prefix="pico8-compiler-tests-") as temp:
            temp_dir = Path(temp)
            for name in SAMPLES:
                output = temp_dir / f"{name}.cart"
                compile_p8(ROOT / "samples" / f"{name}.p8", output)
                generated = output.read_bytes()
                official = (ROOT / "artifacts" / "payloads" / f"{name}-cart-payload.bin").read_bytes()
                self.assertEqual(len(generated), 0x8000, name)
                self.assertEqual(generated[:0x4300], official[:0x4300], name)
                generated_code, _ = decode_code_block(generated)
                expected_code, _ = decode_code_block(official)
                self.assertEqual(generated_code, expected_code, name)

    def test_celeste2_include_expansion_differs_only_in_separator_whitespace(self) -> None:
        with tempfile.TemporaryDirectory(prefix="pico8-compiler-celeste-") as temp:
            output = Path(temp) / "celeste2.cart"
            compile_p8(ROOT / "external-carts" / "celeste2" / "celeste2-web.p8", output)
            generated, metadata = decode_code_block(output.read_bytes())
            expected = (ROOT / "experiments" / "complex-cart-celeste2" / "celeste2-decoded.lua").read_bytes()
            # The official exporter evidence inserts three newlines at each
            # include boundary; Shrinko8 keeps the ordinary one-line source
            # separator. Preserve all other intentional blank lines.
            normalized_expected = expected.replace(b"\n\n\n", b"\n").rstrip(b"\n")
            self.assertEqual(generated.rstrip(b"\n"), normalized_expected)
            self.assertEqual(metadata["encoding"], "pxa")
            self.assertGreater(metadata["decoded_length"], 45000)


if __name__ == "__main__":
    unittest.main()
