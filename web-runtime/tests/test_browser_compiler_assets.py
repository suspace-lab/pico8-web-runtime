from __future__ import annotations

import json
import hashlib
from pathlib import Path
from zipfile import ZipFile
import unittest


ROOT = Path(__file__).resolve().parent.parent
ARCHIVE = ROOT / "public" / "compiler" / "shrinko8-runtime.zip"
MANIFEST = ROOT / "public" / "compiler" / "manifest.json"
PYODIDE_ROOT = ROOT / "public" / "compiler" / "pyodide" / "0.26.2"


class BrowserCompilerAssetTests(unittest.TestCase):
    def test_archive_manifest_and_required_modules(self) -> None:
        self.assertTrue(ARCHIVE.exists())
        manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
        self.assertEqual("shrinko8-reader+lexaloffle-pxa-port", manifest["compiler"])
        self.assertEqual("0.26.2", manifest["pyodide"]["version"])
        with ZipFile(ARCHIVE) as archive:
            names = set(archive.namelist())
        for required in (
            "scripts/compile_p8.py",
            "scripts/decompress_cart_code.py",
            "scripts/extract_cart_payload.py",
            "scripts/official_pxa.py",
            "scripts/official_preprocess.py",
            "third_party/lexaloffle-pxa/LICENSE",
            "third_party/shrinko8/pico_cart.py",
            "third_party/shrinko8/pico_compress.py",
        ):
            self.assertIn(required, names)
        self.assertEqual(manifest["size"], ARCHIVE.stat().st_size)

    def test_pinned_pyodide_bundle_is_self_contained_and_hashed(self) -> None:
        manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
        pyodide = manifest["pyodide"]
        self.assertTrue(pyodide["self_contained"])
        self.assertEqual("compiler/pyodide/0.26.2/", pyodide["index"])
        self.assertEqual("public/compiler/pyodide/LICENSE", pyodide["license"])
        self.assertTrue((ROOT / pyodide["license"]).exists())
        expected = {
            "public/compiler/pyodide/0.26.2/pyodide.js",
            "public/compiler/pyodide/0.26.2/pyodide.asm.js",
            "public/compiler/pyodide/0.26.2/pyodide.asm.wasm",
            "public/compiler/pyodide/0.26.2/python_stdlib.zip",
            "public/compiler/pyodide/0.26.2/pyodide-lock.json",
        }
        self.assertEqual({item["path"] for item in pyodide["files"]}, expected)
        for item in pyodide["files"]:
            path = ROOT / item["path"]
            self.assertTrue(path.exists(), path)
            data = path.read_bytes()
            self.assertEqual(item["size"], len(data), path)
            self.assertEqual(item["sha256"], hashlib.sha256(data).hexdigest(), path)


if __name__ == "__main__":
    unittest.main()
