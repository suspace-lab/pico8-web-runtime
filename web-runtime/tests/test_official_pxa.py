#!/usr/bin/env python3
"""Golden tests for the official-shape PXA encoder candidate."""

from __future__ import annotations

import json
from pathlib import Path
import sys
import unittest


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from decompress_cart_code import decompress_pxa, extract_p8_lua  # noqa: E402
from official_pxa import (  # noqa: E402
    build_official_hash_lookup,
    compress_official_pxa,
    compress_pxa,
    encode_tiny_rom,
    find_official_match,
    lcp_array,
    official_hash,
    suffix_array,
)


class OfficialShapePxaTests(unittest.TestCase):
    def test_official_hash_formula_and_lookup_order(self) -> None:
        data = b"abcabcabc"
        expected = (7 * ord("a") + 0x5DF * ord("b") + 0xA05 * ord("c")) & 0xFFF
        self.assertEqual(expected, official_hash(data, 0))
        lookup = build_official_hash_lookup(data)
        self.assertEqual((0, 3, 6), lookup[expected])

    def test_official_match_supports_overlap(self) -> None:
        data = b"aaaaaa"
        match = find_official_match(data, 1)
        self.assertIsNotNone(match)
        assert match is not None
        self.assertEqual((5, 1), (match.length, match.offset))
        self.assertEqual((5 * 256) // 10, match.score)

    def test_official_match_uses_oldest_candidate_on_score_tie(self) -> None:
        data = b"abcabcabc"
        match = find_official_match(data, 6)
        self.assertIsNotNone(match)
        assert match is not None
        self.assertEqual((3, 6), (match.length, match.offset))

    def test_official_match_obeys_32767_byte_window(self) -> None:
        data = b"abc" + b"x" * 32768 + b"abc"
        self.assertIsNone(find_official_match(data, len(data) - 3))

    def test_suffix_and_lcp_arrays(self) -> None:
        data = b"banana"
        order = suffix_array(data)
        self.assertEqual([5, 3, 1, 0, 4, 2], order)
        inverse, lcp = lcp_array(data, order)
        self.assertEqual([3, 2, 5, 1, 4, 0], inverse)
        self.assertEqual([0, 1, 3, 0, 0, 2, 0], lcp)

    def test_repeat_oracle_rows_are_byte_exact(self) -> None:
        report_path = ROOT / "artifacts" / "official-pxa-boundary-v027" / "report.json"
        report = json.loads(report_path.read_text(encoding="utf-8"))
        for row in report["rows"]:
            if row["family"] != "repeat":
                continue
            source = Path(ROOT / row["source_path"])
            code = extract_p8_lua(source)
            official = Path(ROOT / row["rom_path"]).read_bytes()
            with self.subTest(name=row["name"]):
                self.assertEqual(official, encode_tiny_rom(code))

    def test_all_official_boundary_rows_are_byte_exact(self) -> None:
        report_path = ROOT / "artifacts" / "official-pxa-boundary-v027" / "report.json"
        report = json.loads(report_path.read_text(encoding="utf-8"))
        for row in report["rows"]:
            source = Path(ROOT / row["source_path"])
            code = extract_p8_lua(source)
            official = Path(ROOT / row["rom_path"]).read_bytes()
            with self.subTest(name=row["name"]):
                self.assertEqual(official, encode_tiny_rom(code))

    def test_official_mixed_oracles_are_byte_exact(self) -> None:
        for artifact_name in ("official-pxa-mixed-v027", "official-pxa-mixed-random-v027"):
            report = json.loads(
                (ROOT / "artifacts" / artifact_name / "report.json").read_text(encoding="utf-8")
            )
            for row in report["rows"]:
                code = extract_p8_lua(Path(ROOT / row["source_path"]))
                official = Path(ROOT / row["rom_path"]).read_bytes()
                with self.subTest(artifact=artifact_name, name=row["name"]):
                    self.assertEqual(official, encode_tiny_rom(code))

    def test_official_compressor_round_trips_raw_block(self) -> None:
        code = extract_p8_lua(
            ROOT / "artifacts" / "official-pxa-boundary-v027" / "sources" / "cycle-86.p8"
        )
        compressed = compress_official_pxa(code)
        decoded, _ = decompress_pxa(compressed)
        self.assertEqual(code, decoded)

    def test_cycle_86_round_trip(self) -> None:
        source = ROOT / "artifacts" / "official-pxa-boundary-v027" / "sources" / "cycle-86.p8"
        code = extract_p8_lua(source)
        compressed = compress_pxa(code)
        decoded, metadata = decompress_pxa(compressed)
        self.assertEqual(code, decoded)
        self.assertEqual(len(compressed), metadata["encoded_length"])


if __name__ == "__main__":
    unittest.main()
