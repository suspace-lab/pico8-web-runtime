#!/usr/bin/env python3
from __future__ import annotations

from pathlib import Path
import json
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from p8_png import build_p8_png, carrier_rgba, compose_label, encode_rgba_png, gfx_label, image_label, parse_label, render_scene_label  # noqa: E402
from p8_png_check import decode_cart, decode_rgba  # noqa: E402


class P8PngEncoderTests(unittest.TestCase):
    def test_source_label_parser_pads_and_stops_at_next_section(self) -> None:
        label = parse_label("__label__\n0123456789abcdef\n89\n__gfx__\nffff\n")
        self.assertIsNotNone(label)
        assert label is not None
        self.assertEqual(128 * 128, len(label))
        self.assertEqual(list(range(16)), list(label[:16]))
        self.assertEqual([8, 9], list(label[128:130]))
        self.assertEqual(0, label[256])

    def test_labelled_png_round_trips_all_payload_bytes(self) -> None:
        payload = bytes(index & 0xFF for index in range(0x8000))
        label = gfx_label(payload)
        png = build_p8_png(payload, label)
        with tempfile.TemporaryDirectory(prefix="p8-png-test-") as temp_dir:
            path = Path(temp_dir) / "cart.p8.png"
            path.write_bytes(png)
            self.assertEqual(payload, decode_cart(path))
            width, height, rgba = decode_rgba(path)
        self.assertEqual((160, 205), (width, height))
        self.assertEqual(160 * 205 * 4, len(rgba))
        self.assertEqual(160 * 205 * 4, len(carrier_rgba(payload, label)))

    def test_rejects_invalid_payload_and_label_sizes(self) -> None:
        with self.assertRaises(ValueError):
            build_p8_png(b"short")
        with self.assertRaises(ValueError):
            carrier_rgba(bytes(0x8000), b"short")

    def test_scene_renderer_and_label_decoration_are_real_inputs(self) -> None:
        payload = bytes(0x8000)
        with tempfile.TemporaryDirectory(prefix="p8-scene-test-") as temp_dir:
            scene_path = Path(temp_dir) / "scene.json"
            scene_path.write_text(
                '{"preset":"blank","commands":[{"op":"circfill","args":[64,64,12,9]}]}',
                encoding="utf-8",
            )
            label = render_scene_label(payload, scene=scene_path)
        self.assertEqual(128 * 128, len(label))
        self.assertIn(9, label)
        decorated = compose_label(label, template="card", title="TEST CART", author="CODEX")
        self.assertIsNotNone(decorated)
        assert decorated is not None
        self.assertEqual(1, decorated[0])
        self.assertNotEqual(label, decorated)

    def test_no_label_stays_none_without_decoration(self) -> None:
        self.assertIsNone(compose_label(None))
        with self.assertRaises(ValueError):
            compose_label(bytes(128 * 128), template="unknown")

    def test_game_frame_png_is_quantized_to_pico_palette(self) -> None:
        rgba = bytes((0xFF, 0x00, 0x4D, 0xFF)) * (128 * 128)
        with tempfile.TemporaryDirectory(prefix="p8-frame-test-") as temp_dir:
            path = Path(temp_dir) / "frame.png"
            path.write_bytes(encode_rgba_png(rgba, 128, 128))
            label = image_label(path)
        self.assertEqual(bytes([8]) * (128 * 128), label)

    def test_cli_scene_template_round_trips_complete_cart(self) -> None:
        payload = bytes(index & 0xFF for index in range(0x8000))
        with tempfile.TemporaryDirectory(prefix="p8-cli-scene-") as temp_dir:
            temp = Path(temp_dir)
            cart = temp / "cart.bin"; cart.write_bytes(payload)
            scene = temp / "scene.json"; scene.write_text(
                '{"preset":"blank","commands":[{"op":"rectfill","args":[8,8,119,119,12]}]}',
                encoding="utf-8",
            )
            output = temp / "cart.p8.png"; manifest = temp / "cart.json"
            subprocess.run([
                sys.executable, str(ROOT / "scripts" / "p8_png.py"), str(cart), "-o", str(output),
                "--label-scene", str(scene), "--template", "card", "--title", "CART", "--author", "TEST",
                "--manifest", str(manifest),
            ], check=True, capture_output=True, text=True)
            metadata = json.loads(manifest.read_text(encoding="utf-8"))
            decoded = decode_cart(output)
        self.assertEqual(payload, decoded)
        self.assertEqual("scene", metadata["label"])
        self.assertEqual("card", metadata["template"])
        self.assertTrue(metadata["round_trip"])

    def test_cli_compiles_p8_then_renders_map_label(self) -> None:
        source = ROOT / "samples" / "sprite_b.p8"
        expected = (ROOT / "artifacts" / "payloads" / "sprite_b-cart-payload.bin").read_bytes()
        with tempfile.TemporaryDirectory(prefix="p8-cli-source-") as temp_dir:
            output = Path(temp_dir) / "source.p8.png"
            subprocess.run([
                sys.executable, str(ROOT / "scripts" / "p8_png.py"), str(source), "-o", str(output),
                "--label-from-map", "--template", "frame",
            ], check=True, capture_output=True, text=True)
            decoded = decode_cart(output)
        self.assertEqual(expected, decoded)


if __name__ == "__main__":
    unittest.main()
