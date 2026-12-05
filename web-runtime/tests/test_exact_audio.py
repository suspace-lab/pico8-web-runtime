#!/usr/bin/env python3
from __future__ import annotations

import json
from pathlib import Path
import subprocess
import unittest


ROOT = Path(__file__).resolve().parent.parent
EXACT = ROOT / "artifacts" / "exact-v027"


class ExactAudioEvidenceTests(unittest.TestCase):
    def test_waveform_oracles_have_native_pcm_shape(self) -> None:
        for instrument in range(8):
            with self.subTest(instrument=instrument):
                oracle = json.loads((EXACT / "oracles" / f"audio-waveform-{instrument}.json").read_text())
                self.assertEqual("PICO-8 EDU 0.2.7", oracle["target"])
                self.assertEqual(22050, oracle["sample_rate"])
                self.assertEqual("signed-int16-le", oracle["sample_format"])
                self.assertEqual(184, oracle["leading_silence_frames"])

    def test_official_mixer_stays_native_across_audio_context_rates(self) -> None:
        hashes = set()
        for rate in (11025, 44100, 48000):
            oracle = json.loads((EXACT / "oracles" / f"audio-native-context-{rate}.json").read_text())
            self.assertEqual(22050, oracle["sample_rate"])
            self.assertEqual(rate, oracle["audio_context_sample_rate"])
            hashes.add(oracle["pcm_sha256"])
        self.assertEqual({"99e91daedb0d7ba14aedf02371eb63c401e3db58ef2926cb7dc00f5c37775de8"}, hashes)

    def test_non_native_adapter_is_deterministic_from_native_pcm(self) -> None:
        script = """
import fs from 'node:fs'; import crypto from 'node:crypto';
import { resourcePayloadFromSource } from './public/cart-source.js';
import { renderSfxPcm } from './public/pico-audio-engine.js';
const payload = resourcePayloadFromSource(fs.readFileSync('artifacts/exact-v027/fixtures/audio-waveforms.p8', 'utf8'));
for (const rate of [11025, 44100, 48000]) {
  const pcm = renderSfxPcm(payload, 3, { sampleRate: rate });
  console.log(`${rate}:${pcm.int16Samples.length}:${crypto.createHash('sha256').update(Buffer.from(pcm.int16Samples.buffer)).digest('hex')}`);
}
"""
        result = subprocess.run(["node", "--input-type=module", "--eval", script], cwd=ROOT,
                                check=True, capture_output=True, text=True)
        self.assertEqual([
            "11025:1130:bf24b55344dfe63c3bf969b561696658bce5e657e1bd5cfbff0be9f6c2aab2ff",
            "44100:4520:89f49249d5fa646dfb9329fd9c7ed6957490cd8ab18d07190151f1f677fc8b83",
            "48000:4920:7a49da909067967995b50a9a5242cdc84aa32ddff678a3e51003c1e9a685e53a",
        ], result.stdout.strip().splitlines())

    def test_deterministic_builtin_waveforms_are_sample_exact(self) -> None:
        for instrument in range(8):
            with self.subTest(instrument=instrument):
                result = subprocess.run([
                    "node", str(ROOT / "scripts" / "compare_edu_audio.mjs"),
                    str(EXACT / "oracles" / f"audio-waveform-{instrument}.json"),
                    str(EXACT / "fixtures" / "audio-waveforms.p8"),
                    "--sfx", str(instrument),
                ], check=True, capture_output=True, text=True)
                comparison = json.loads(result.stdout)
                self.assertTrue(comparison["exact"])
                self.assertEqual(0, comparison["mismatch_count"])
                self.assertEqual(comparison["expected_sha256"], comparison["actual_sha256"])

    def test_square_second_pitch_and_volume_is_sample_exact(self) -> None:
        result = subprocess.run([
            "node", str(ROOT / "scripts" / "compare_edu_audio.mjs"),
            str(EXACT / "oracles" / "audio-sfx-a.json"),
            str(ROOT / "samples" / "sfx_a.p8"),
            "--sfx", "0",
        ], check=True, capture_output=True, text=True)
        comparison = json.loads(result.stdout)
        self.assertTrue(comparison["exact"])
        self.assertEqual(0, comparison["mismatch_count"])

    def test_pitch_volume_speed_boundaries_are_sample_exact(self) -> None:
        for sfx in range(8):
            with self.subTest(sfx=sfx):
                result = subprocess.run([
                    "node", str(ROOT / "scripts" / "compare_edu_audio.mjs"),
                    str(EXACT / "oracles" / f"audio-boundary-{sfx}.json"),
                    str(EXACT / "fixtures" / "audio-boundaries.p8"),
                    "--sfx", str(sfx),
                ], check=True, capture_output=True, text=True)
                comparison = json.loads(result.stdout)
                self.assertTrue(comparison["exact"])
                self.assertEqual(0, comparison["mismatch_count"])

    def test_captured_synth_constants_are_versioned(self) -> None:
        oracle = json.loads((EXACT / "oracles" / "audio-boundary-0.json").read_text())
        self.assertEqual([523, 554, 587, 622, 659, 698, 740, 784, 831, 880, 932, 984, 1046],
                         oracle["synth_pitch_table"])
        self.assertEqual(192, oracle["sfx_master_volume"])

    def test_note_transitions_effects_and_loop_are_sample_exact(self) -> None:
        for sfx in range(10):
            with self.subTest(sfx=sfx):
                result = subprocess.run([
                    "node", str(ROOT / "scripts" / "compare_edu_audio.mjs"),
                    str(EXACT / "oracles" / f"audio-transition-{sfx}.json"),
                    str(EXACT / "fixtures" / "audio-transitions.p8"),
                    "--sfx", str(sfx),
                ], check=True, capture_output=True, text=True)
                comparison = json.loads(result.stdout)
                self.assertTrue(comparison["exact"])
                self.assertEqual(0, comparison["mismatch_count"])

    def test_custom_instruments_are_sample_exact(self) -> None:
        for sfx in (8, 9):
            with self.subTest(sfx=sfx):
                result = subprocess.run([
                    "node", str(ROOT / "scripts" / "compare_edu_audio.mjs"),
                    str(EXACT / "oracles" / f"audio-custom-{sfx}.json"),
                    str(EXACT / "fixtures" / "audio-custom.p8"),
                    "--sfx", str(sfx),
                ], check=True, capture_output=True, text=True)
                self.assertTrue(json.loads(result.stdout)["exact"])

    def test_nested_custom_instrument_is_sample_exact(self) -> None:
        result = subprocess.run([
            "node", str(ROOT / "scripts" / "compare_edu_audio.mjs"),
            str(EXACT / "oracles" / "audio-nested-custom.json"),
            str(EXACT / "fixtures" / "audio-nested-custom.p8"), "--sfx", "8",
        ], check=True, capture_output=True, text=True)
        self.assertTrue(json.loads(result.stdout)["exact"])

    def test_music_fade_snapshot_and_channel_mask_are_sample_exact(self) -> None:
        cases = [
            ("audio-music-mask.json", "--channel-mask", "5"),
            ("audio-music-fade.json", "--gain-numerator", "40"),
            ("audio-music-fade-mask.json", "--gain-numerator", "33"),
        ]
        for oracle, option, value in cases:
            with self.subTest(oracle=oracle):
                result = subprocess.run([
                    "node", str(ROOT / "scripts" / "compare_edu_audio.mjs"),
                    str(EXACT / "oracles" / oracle),
                    str(EXACT / "fixtures" / "audio-music-fade-mask.p8"),
                    "--music-pattern", "0", option, value,
                ], check=True, capture_output=True, text=True)
                self.assertTrue(json.loads(result.stdout)["exact"])
        realtime = subprocess.run([
            "node", str(ROOT / "scripts" / "compare_edu_audio.mjs"),
            str(EXACT / "oracles" / "audio-music-fade-realtime.json"),
            str(EXACT / "fixtures" / "audio-music-fade-mask.p8"),
            "--music-pattern", "0", "--gain-schedule",
            "20,20,25,25,29,29,33,33,37,37,42,42,46,46,51,51,0",
        ], check=True, capture_output=True, text=True)
        self.assertTrue(json.loads(realtime.stdout)["exact"])

    def test_music_pattern_and_flow_are_sample_exact(self) -> None:
        cases = [
            ("audio-music-0.json", "audio-music.p8", "--music-pattern", "0"),
            ("audio-music-flow.json", "audio-music-flow.p8", "--music-sequence", "0"),
            ("audio-music-noise.json", "audio-music-noise.p8", "--music-pattern", "0"),
            ("audio-music-mixed.json", "audio-music-mixed.p8", "--music-pattern", "0"),
            ("audio-music-mixed-1.json", "audio-music-mixed.p8", "--music-pattern", "1"),
            ("audio-music-mixed-2.json", "audio-music-mixed.p8", "--music-pattern", "2"),
            ("audio-music-multinoise.json", "audio-music-multinoise.p8", "--music-pattern", "0"),
            ("audio-music-stop.json", "audio-music-stop.p8", "--music-sequence", "0"),
        ]
        for oracle, fixture, option, index in cases:
            with self.subTest(oracle=oracle):
                result = subprocess.run([
                    "node", str(ROOT / "scripts" / "compare_edu_audio.mjs"),
                    str(EXACT / "oracles" / oracle),
                    str(EXACT / "fixtures" / fixture),
                    option, index,
                ], check=True, capture_output=True, text=True)
                self.assertTrue(json.loads(result.stdout)["exact"])

    def test_noise_effects_and_loop_are_sample_exact(self) -> None:
        result = subprocess.run([
            "node", str(ROOT / "scripts" / "compare_edu_audio.mjs"),
            str(EXACT / "oracles" / "audio-noise-transitions.json"),
            str(EXACT / "fixtures" / "audio-noise-transitions.p8"),
            "--sfx", "0",
        ], check=True, capture_output=True, text=True)
        self.assertTrue(json.loads(result.stdout)["exact"])


if __name__ == "__main__":
    unittest.main()
