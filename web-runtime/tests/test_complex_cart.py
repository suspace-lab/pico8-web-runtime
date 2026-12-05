from __future__ import annotations

from pathlib import Path
import re
import unittest


ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "external-carts" / "celeste2"
EXPERIMENT = ROOT / "experiments" / "complex-cart-celeste2"
INCLUDE_RE = re.compile(r"^\s*#include\s+([^\s]+)\s*$")


def expected_exporter_expansion() -> bytes:
    source = (FIXTURE / "source" / "celeste2.p8").read_text(encoding="utf-8")
    lua_section = source.split("__lua__\n", 1)[1].split("\n__gfx__", 1)[0]
    output: list[str] = []
    for line in lua_section.splitlines(keepends=True):
        match = INCLUDE_RE.match(line.rstrip("\r\n"))
        if match:
            # This three-newline include separator is the behavior observed in
            # the official v0.2.7 export and is independently checked against
            # the PXA-decoded payload below.
            output.append((FIXTURE / match.group(1)).read_text(encoding="utf-8") + "\n\n\n")
        else:
            output.append(line)
    return "".join(output).encode("utf-8")


class ComplexCartTests(unittest.TestCase):
    def test_official_export_decodes_to_exact_include_expansion(self) -> None:
        expected = expected_exporter_expansion()
        decoded = (EXPERIMENT / "celeste2-decoded.lua").read_bytes()
        self.assertEqual(45_733, len(expected))
        self.assertEqual(expected, decoded)

    def test_shared_runtime_files_match_complex_export(self) -> None:
        self.assertEqual(
            (ROOT / "public" / "runtime" / "empty.wasm").read_bytes(),
            (EXPERIMENT / "export" / "celeste2.wasm").read_bytes(),
        )


if __name__ == "__main__":
    unittest.main()
