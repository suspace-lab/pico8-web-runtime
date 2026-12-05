#!/usr/bin/env python3
from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from p8_png_check import decode_rgba  # noqa: E402


class RendererCliTests(unittest.TestCase):
    def test_scene_outputs_png_indexed_rgba_and_rgb565(self) -> None:
        with tempfile.TemporaryDirectory(prefix="pico-renderer-cli-") as temp_dir:
            temp = Path(temp_dir)
            cart = temp / "cart.bin"
            scene = temp / "scene.json"
            cart.write_bytes(bytes(0x8000))
            scene.write_text(json.dumps({
                "background": 1,
                "template": "card",
                "title": "CLI",
                "author": "RGB565",
                "commands": [{"op": "circfill", "args": [64, 64, 20, 8]}],
            }), encoding="utf-8")
            outputs = {suffix: temp / f"frame.{suffix}" for suffix in ("png", "idx", "rgba", "rgb565")}
            for output in outputs.values():
                subprocess.run([
                    "node", str(ROOT / "scripts" / "render_pico_scene.mjs"), str(cart),
                    "--scene", str(scene), "-o", str(output),
                ], check=True, capture_output=True, text=True)
            width, height, rgba = decode_rgba(outputs["png"])
            sizes = {suffix: path.stat().st_size for suffix, path in outputs.items()}
        self.assertEqual((128, 128), (width, height))
        self.assertEqual(128 * 128 * 4, len(rgba))
        self.assertEqual(128 * 128, sizes["idx"])
        self.assertEqual(128 * 128 * 4, sizes["rgba"])
        self.assertEqual(128 * 128 * 2, sizes["rgb565"])


if __name__ == "__main__":
    unittest.main()
