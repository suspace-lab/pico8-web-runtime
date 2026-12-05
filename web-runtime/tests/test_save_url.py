#!/usr/bin/env python3
"""Byte-level tests for the SAVE @URL reproduction."""

from __future__ import annotations

from pathlib import Path
import sys
import unittest


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from save_url import (  # noqa: E402
    OFFICIAL_URL_PREFIX,
    code_stream_from_payload,
    decode_url,
    encode_gfx_parameter,
    payload_to_url,
    pico_base64_encode,
)


class SaveUrlTests(unittest.TestCase):
    def test_official_code_stream_base64_retains_padding(self) -> None:
        payload = (ROOT / "artifacts" / "payloads" / "length_long-cart-payload.bin").read_bytes()
        code = code_stream_from_payload(payload)
        encoded = pico_base64_encode(code)
        self.assertEqual(0, len(encoded) % 4)
        self.assertTrue(encoded.endswith(("=", "==")) or len(code) % 3 == 0)

    def test_empty_gfx_is_omitted_and_code_round_trips(self) -> None:
        payload = (ROOT / "artifacts" / "payloads" / "length_long-cart-payload.bin").read_bytes()
        url = payload_to_url(payload)
        self.assertTrue(url.startswith(OFFICIAL_URL_PREFIX))
        self.assertNotIn("&g=", url)
        code, gfx = decode_url(url)
        self.assertEqual(code_stream_from_payload(payload), code)
        self.assertEqual(bytes(0x2000), gfx)

    def test_sprite_gfx_round_trips_exactly(self) -> None:
        payload = (ROOT / "artifacts" / "payloads" / "sprite_b-cart-payload.bin").read_bytes()
        encoded = encode_gfx_parameter(payload)
        self.assertTrue(encoded)
        code, gfx = decode_url(payload_to_url(payload))
        self.assertEqual(code_stream_from_payload(payload), code)
        self.assertEqual(payload[:0x2000], gfx)

    def test_run_lengths_split_at_official_67_pixel_limit(self) -> None:
        payload = bytearray(0x8000)
        for pixel in range(68):
            byte_index = pixel >> 1
            payload[byte_index] |= 1 << (4 * (pixel & 1))
        payload[0x4300:0x4303] = b"a=1"
        encoded = encode_gfx_parameter(bytes(payload))
        self.assertEqual(3, len(encoded))
        _, gfx = decode_url(payload_to_url(bytes(payload)))
        self.assertEqual(bytes(payload[:0x2000]), gfx)


if __name__ == "__main__":
    unittest.main()
