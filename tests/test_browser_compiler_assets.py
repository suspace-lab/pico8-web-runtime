from __future__ import annotations

import json
from pathlib import Path
from zipfile import ZipFile
import unittest


ROOT = Path(__file__).resolve().parent.parent
ARCHIVE = ROOT / "public" / "compiler" / "shrinko8-runtime.zip"
MANIFEST = ROOT / "public" / "compiler" / "manifest.json"


class BrowserCompilerAssetTests(unittest.TestCase):
    def test_archive_manifest_and_required_modules(self) -> None:
        self.assertTrue(ARCHIVE.exists())
        manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
        self.assertEqual("shrinko8", manifest["compiler"])
        self.assertEqual("0.26.2", manifest["pyodide"]["version"])
        with ZipFile(ARCHIVE) as archive:
            names = set(archive.namelist())
        for required in (
            "scripts/compile_p8.py",
            "scripts/decompress_cart_code.py",
            "scripts/extract_cart_payload.py",
            "third_party/shrinko8/pico_cart.py",
            "third_party/shrinko8/pico_compress.py",
        ):
            self.assertIn(required, names)
        self.assertEqual(manifest["size"], ARCHIVE.stat().st_size)


if __name__ == "__main__":
    unittest.main()
