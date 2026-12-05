from __future__ import annotations

from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from compile_p8 import compile_p8  # noqa: E402
from decompress_cart_code import decode_code_block, extract_p8_lua  # noqa: E402


class MusicFixtureTests(unittest.TestCase):
    def test_music_section_and_source_code_round_trip_without_cli(self) -> None:
        with tempfile.TemporaryDirectory(prefix="pico8-music-fixture-") as temp:
            output = Path(temp) / "music_resource.cart"
            manifest = compile_p8(ROOT / "samples" / "music_resource.p8", output)
            payload = output.read_bytes()
            self.assertFalse(manifest["official_cli_invoked"])
            self.assertEqual(0x8000, len(payload))
            self.assertEqual([0x92, 0xB4, 0xD6, 0x78], list(payload[0x3100:0x3104]))
            decoded, metadata = decode_code_block(payload)
            self.assertEqual(extract_p8_lua(ROOT / "samples" / "music_resource.p8"), decoded)
            self.assertIn(metadata["encoding"], {"raw", "pxa"})


if __name__ == "__main__":
    unittest.main()
