from __future__ import annotations

import sys
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from decompress_cart_code import (  # noqa: E402
    CODE_OFFSET,
    LEGACY_LUT,
    decode_code_block,
    decompress_pxa,
    extract_p8_lua,
)

OFFICIAL_SAMPLES = (
    "empty", "constant_a", "constant_b", "sprite_a", "sprite_b", "map_a",
    "map_b", "sfx_a", "sfx_b", "length_short", "length_long",
)


class CartCodeDecompressionTests(unittest.TestCase):
    def test_all_official_sample_payloads_match_source_lua(self) -> None:
        payload_dir = ROOT / "artifacts" / "payloads"
        encodings: dict[str, int] = {}
        for name in OFFICIAL_SAMPLES:
            sample = ROOT / "samples" / f"{name}.p8"
            with self.subTest(sample=sample.stem):
                payload = (payload_dir / f"{sample.stem}-cart-payload.bin").read_bytes()
                decoded, metadata = decode_code_block(payload)
                expected = extract_p8_lua(sample)
                self.assertEqual(expected, decoded)
                encoding = str(metadata["encoding"])
                encodings[encoding] = encodings.get(encoding, 0) + 1

        self.assertEqual({"pxa": 5, "raw": 6}, encodings)

    def test_length_long_pxa_header_fields(self) -> None:
        payload = (
            ROOT / "artifacts" / "payloads" / "length_long-cart-payload.bin"
        ).read_bytes()
        decoded, metadata = decode_code_block(payload)
        self.assertEqual("pxa", metadata["encoding"])
        self.assertEqual(2112, metadata["declared_decoded_length"])
        self.assertEqual(332, metadata["encoded_length"])
        self.assertEqual(2112, len(decoded))

    def test_optional_pxa_operation_trace_reconstructs_output_ranges(self) -> None:
        payload = (
            ROOT / "artifacts" / "payloads" / "sfx_a-cart-payload.bin"
        ).read_bytes()
        code = payload[CODE_OFFSET:]
        decoded, metadata = decompress_pxa(code, include_operations=True)
        operations = metadata["operations"]
        self.assertEqual(len(decoded), sum(item["output_length"] for item in operations))
        self.assertEqual(0, operations[0]["output_start"])
        self.assertEqual(64, operations[0]["start_bit"])
        for previous, current in zip(operations, operations[1:]):
            self.assertEqual(
                previous["output_start"] + previous["output_length"],
                current["output_start"],
            )
            self.assertEqual(previous["end_bit"], current["start_bit"])

    def test_rejects_non_cart_sized_payload(self) -> None:
        with self.assertRaisesRegex(ValueError, "32768-byte"):
            decode_code_block(b"\x00pxa")

    def test_legacy_lookup_table_block(self) -> None:
        payload = bytearray(0x8000)
        encoded = bytes(LEGACY_LUT.index(value) + 1 for value in b"abc")
        block = b":c:\x00\x00\x03\x00\x00" + encoded
        payload[CODE_OFFSET : CODE_OFFSET + len(block)] = block
        decoded, metadata = decode_code_block(bytes(payload))
        self.assertEqual(b"abc", decoded)
        self.assertEqual("legacy_c", metadata["encoding"])


if __name__ == "__main__":
    unittest.main()
