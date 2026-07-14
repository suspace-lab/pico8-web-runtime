from __future__ import annotations

from pathlib import Path
import json
import unittest


ROOT = Path(__file__).resolve().parent.parent


class PlayerSurfaceTests(unittest.TestCase):
    def test_prototype_build_preserves_multi_instance_bridge_and_music_fixture(self) -> None:
        shell = (ROOT / "public" / "index.html").read_text(encoding="utf-8")
        manifest = json.loads((ROOT / "public" / "manifest.json").read_text(encoding="utf-8"))
        self.assertIn('new URLSearchParams(location.search).get("instance")', shell)
        self.assertEqual(3, manifest["cart_count"])
        self.assertIn("public/carts/music_resource.cart", [entry["path"] for entry in manifest["files"]])

    def test_hot_switch_probe_is_pinned_as_negative_boundary(self) -> None:
        probe = (ROOT / "public" / "hot-switch-reset-smoke.html").read_text(encoding="utf-8")
        service_worker = (ROOT / "public" / "service-worker.js").read_text(encoding="utf-8")
        for marker in ("_cartdat", "_cartname", "Module.pico8Reset", "hot_switch_supported", "fresh_vm_control"):
            self.assertIn(marker, probe)
        self.assertIn('"hot-switch-reset-smoke.html"', service_worker)

    def test_browser_compiler_defaults_to_local_pyodide_with_explicit_cdn_fallback(self) -> None:
        worker = (ROOT / "public" / "compiler-worker.js").read_text(encoding="utf-8")
        service_worker = (ROOT / "public" / "service-worker.js").read_text(encoding="utf-8")
        self.assertIn('searchParams.get("pyodide") === "cdn"', worker)
        self.assertIn('pyodide_mode: useCdn ? "cdn" : "local"', worker)
        for asset in (
            '"compiler.html"',
            '"compiler-smoke.html"',
            '"compiler-performance-smoke.html"',
            '"multicart-load-smoke.html"',
            'compiler/pyodide/0.26.2/pyodide.js',
            'compiler/pyodide/0.26.2/pyodide.asm.wasm',
            'compiler/pyodide/0.26.2/python_stdlib.zip',
        ):
            self.assertIn(asset, service_worker)

    def test_bundled_load_smoke_is_pinned_as_same_vm_positive_boundary(self) -> None:
        smoke = (ROOT / "public" / "multicart-load-smoke.html").read_text(encoding="utf-8")
        evidence = (ROOT / "artifacts" / "browser" / "multicart-load-verification.json").read_text(encoding="utf-8")
        official_evidence = (ROOT / "artifacts" / "browser" / "multicart-load-official-verification.json").read_text(encoding="utf-8")
        for marker in ("loadCarts", "same_document", "same_module", "multicart_load_data.p8"):
            self.assertIn(marker, smoke)
        for marker in ('"status": "ok"', '"same_document": true', '"same_module": true', 'run_cart current_filename: multicart_load_data.p8'):
            self.assertIn(marker, evidence)
            self.assertIn(marker, official_evidence)
        self.assertIn('"payload_origin": "official_cli_export"', official_evidence)


if __name__ == "__main__":
    unittest.main()
