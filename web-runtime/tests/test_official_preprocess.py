#!/usr/bin/env python3
"""Golden tests for official include separators and token counting."""

from __future__ import annotations

from pathlib import Path
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "third_party" / "shrinko8"))

from compile_p8 import compile_p8  # noqa: E402
from decompress_cart_code import decode_code_block  # noqa: E402
from official_preprocess import count_pico8_tokens  # noqa: E402


class OfficialPreprocessTests(unittest.TestCase):
    def test_celeste_include_expansion_is_byte_exact(self) -> None:
        with tempfile.TemporaryDirectory(prefix="pico8-preprocess-") as temp:
            output = Path(temp) / "celeste2.cart"
            manifest = compile_p8(
                ROOT / "external-carts" / "celeste2" / "celeste2-web.p8",
                output,
            )
            decoded, _ = decode_code_block(output.read_bytes())
            expected = (
                ROOT / "experiments" / "complex-cart-celeste2" / "celeste2-decoded.lua"
            ).read_bytes()
            self.assertEqual(expected, decoded)
            self.assertEqual(45_733, manifest["preprocessed_code_length"])

    def test_official_free_token_classes(self) -> None:
        count, errors = count_pico8_tokens("local a={x=1,y=2};a.x=a:x() end")
        self.assertFalse(errors)
        # local/end, comma, semicolon, closing delimiters, dot and colon are free.
        self.assertEqual(15, count)

    def test_unary_adjacent_negative_number_is_one_token(self) -> None:
        positive, _ = count_pico8_tokens("a=1")
        negative, _ = count_pico8_tokens("a=-1")
        separated, _ = count_pico8_tokens("a=- 1")
        self.assertEqual(positive, negative)
        self.assertEqual(positive + 1, separated)

    def test_each_official_free_token_class(self) -> None:
        cases = {
            "local a=1": "a=1",
            "a,b": "a b",
            "a.b": "a b",
            "a:b": "a b",
            "a;b": "a b",
            "::a::": "a",
            "f(a)": "f(a",
            "a[1]": "a[1",
            "{a=1}": "{a=1",
            "if a then a=1 end": "if a then a=1",
        }
        for source, without_free_token in cases.items():
            with self.subTest(source=source):
                actual, errors = count_pico8_tokens(source)
                expected, expected_errors = count_pico8_tokens(without_free_token)
                self.assertFalse(errors)
                self.assertFalse(expected_errors)
                self.assertEqual(expected, actual)

    def test_unary_tilde_follows_same_adjacent_number_rule(self) -> None:
        positive, _ = count_pico8_tokens("a=1")
        adjacent, _ = count_pico8_tokens("a=~1")
        separated, _ = count_pico8_tokens("a=~ 1")
        self.assertEqual(positive, adjacent)
        self.assertEqual(positive + 1, separated)


if __name__ == "__main__":
    unittest.main()
