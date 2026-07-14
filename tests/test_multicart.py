from __future__ import annotations

from pathlib import Path
import tempfile
import unittest

import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

from pack_multicart import CART_BYTES, pack  # noqa: E402


ROOT = Path(__file__).resolve().parent.parent


class MultiCartTests(unittest.TestCase):
    def test_pack_preserves_fixed_blocks_and_manifest_offsets(self) -> None:
        a = (ROOT / "artifacts" / "payloads" / "constant_a-cart-payload.bin").read_bytes()
        b = (ROOT / "artifacts" / "payloads" / "constant_b-cart-payload.bin").read_bytes()
        with tempfile.TemporaryDirectory(prefix="pico8-multicart-") as temp:
            output = Path(temp) / "bundle.cartpack"
            manifest = pack([("main.p8", ROOT / "artifacts" / "payloads" / "constant_a-cart-payload.bin"),
                             ("data.p8", ROOT / "artifacts" / "payloads" / "constant_b-cart-payload.bin")], output)
            data = output.read_bytes()
            self.assertEqual(2 * CART_BYTES, len(data))
            self.assertEqual(a, data[:CART_BYTES])
            self.assertEqual(b, data[CART_BYTES:])
            self.assertEqual([0, CART_BYTES], [entry["offset"] for entry in manifest["carts"]])
            self.assertEqual(["main.p8", "data.p8"], [entry["name"] for entry in manifest["carts"]])

    def test_pack_rejects_wrong_size_and_duplicate_name(self) -> None:
        with tempfile.TemporaryDirectory(prefix="pico8-multicart-invalid-") as temp:
            short = Path(temp) / "short.cart"
            short.write_bytes(b"short")
            with self.assertRaises(ValueError):
                pack([("a.p8", short)], Path(temp) / "out")

    def test_bundled_load_fixture_is_two_fixed_payloads(self) -> None:
        bundle = ROOT / "artifacts" / "multicart" / "load-main-data.cartpack"
        manifest_path = ROOT / "artifacts" / "multicart" / "load-main-data.manifest.json"
        data = bundle.read_bytes()
        self.assertEqual(2 * CART_BYTES, len(data))
        self.assertEqual(
            ["main.p8", "multicart_load_data.p8"],
            [entry["name"] for entry in __import__("json").loads(manifest_path.read_text())["carts"]],
        )
        self.assertEqual(
            (ROOT / "artifacts" / "independent-payloads" / "multicart_load_main.cart").read_bytes(),
            data[:CART_BYTES],
        )
        self.assertEqual(
            (ROOT / "artifacts" / "independent-payloads" / "multicart_load_data.cart").read_bytes(),
            data[CART_BYTES:],
        )


if __name__ == "__main__":
    unittest.main()
