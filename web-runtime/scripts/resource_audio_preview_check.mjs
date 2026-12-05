#!/usr/bin/env node
import assert from "node:assert/strict";
import { encodeMusicCell, encodeSfxNote, writeMusicCell, writeSfxNote, writeSfxProperties } from "../public/cart-format.js";
import { createDefaultPayload } from "../public/cart-source.js";
import {
  BUILTIN_WAVEFORMS,
  buildMusicSequenceTimeline,
  encodeWav,
  renderMusicPcm,
  renderMusicPatternPcm,
  renderSfxPcm,
  sampleBuiltinWaveform,
} from "../public/pico-audio-engine.js";
import { buildMusicPatternTimeline, buildSfxTimeline, pitchFrequency } from "../public/resource-audio-preview.js";

const payload = createDefaultPayload();
writeSfxProperties(payload, 5, { speed: 16, loopStart: 4, loopEnd: 12 });
writeSfxNote(payload, 5, 0, encodeSfxNote({ pitch: 24, instrument: 3, volume: 7, effect: 1 }));

const sfx = buildSfxTimeline(payload, 5);
assert.equal(sfx.notes.length, 12);
assert.equal(sfx.audibleNotes, 1);
assert.equal(sfx.noteDuration, 16 * 183 / 22050);
assert.equal(sfx.duration, 12 * 16 * 183 / 22050);
assert.deepEqual(sfx.properties, { mode: 0, speed: 16, loopStart: 4, loopEnd: 12 });
assert.equal(sfx.notes[0].pitch, 24);
assert.equal(sfx.notes[0].waveform, "square");
assert.equal(sfx.notes[0].frequency, pitchFrequency(24));

writeMusicCell(payload, 2, 0, encodeMusicCell({ sfx: 5, disabled: false, flowFlag: true }));
writeMusicCell(payload, 2, 1, encodeMusicCell({ sfx: 6, disabled: true }));
const music = buildMusicPatternTimeline(payload, 2);
assert.equal(music.channels.length, 4);
assert.equal(music.voices, 1);
assert.equal(music.channels[0].timeline.sound, 5);
assert.equal(music.channels[0].flowFlag, true);
assert.equal(music.channels[1].timeline, null);
assert.equal(music.duration, 12 * 16 * 183 / 22050);
assert.throws(() => buildSfxTimeline(payload, 64), /between 0 and 63/);
assert.equal(buildSfxTimeline(payload, 6).audibleNotes, 0);

for (let instrument = 0; instrument < BUILTIN_WAVEFORMS.length; instrument += 1) {
  const values = Array.from({ length: 64 }, (_, index) => sampleBuiltinWaveform(instrument, index / 64, { noiseIndex: index, seed: 42 }));
  assert.ok(values.every(Number.isFinite), `waveform ${instrument} must be finite`);
  assert.ok(values.every(value => value >= -1 && value <= 1), `waveform ${instrument} must be normalized`);
  assert.ok(new Set(values.map(value => value.toFixed(6))).size > 1, `waveform ${instrument} must vary`);
}

writeSfxNote(payload, 6, 0, encodeSfxNote({ pitch: 18, instrument: 6, volume: 7, effect: 0 }));
writeSfxProperties(payload, 6, { speed: 4 });
const noiseA = renderSfxPcm(payload, 6, { sampleRate: 8000, seed: 123 });
const noiseB = renderSfxPcm(payload, 6, { sampleRate: 8000, seed: 123 });
const noiseC = renderSfxPcm(payload, 6, { sampleRate: 8000, seed: 124 });
assert.deepEqual(noiseA.samples, noiseB.samples, "same seed must produce deterministic PCM");
assert.notDeepEqual(noiseA.samples, noiseC.samples, "different seeds must alter noise PCM");
assert.equal(noiseA.sampleRate, 8000);
assert.ok(noiseA.samples.some(value => value !== 0));

writeSfxNote(payload, 0, 0, encodeSfxNote({ pitch: 24, instrument: 0, volume: 7, effect: 5 }));
writeSfxProperties(payload, 0, { speed: 8, loopStart: 0, loopEnd: 0 });
writeSfxNote(payload, 7, 0, encodeSfxNote({ pitch: 36, instrument: 8, volume: 6, effect: 0 }));
writeSfxProperties(payload, 7, { speed: 8 });
const custom = renderSfxPcm(payload, 7, { sampleRate: 8000 });
assert.ok(custom.samples.some(value => value !== 0), "custom SFX instrument must render audio");

const musicPcm = renderMusicPatternPcm(payload, 2, { sampleRate: 8000 });
assert.equal(musicPcm.voices, 1);
assert.ok(musicPcm.samples.length > 0);
const wav = encodeWav(musicPcm);
assert.equal(new TextDecoder().decode(wav.subarray(0, 4)), "RIFF");
assert.equal(new TextDecoder().decode(wav.subarray(8, 12)), "WAVE");
assert.equal(wav.length, 44 + musicPcm.samples.length * 2);

for (let pattern = 10; pattern <= 12; pattern += 1) {
  for (let channel = 0; channel < 4; channel += 1) writeMusicCell(payload, pattern, channel, encodeMusicCell({ disabled: true }));
}
writeMusicCell(payload, 10, 0, encodeMusicCell({ sfx: 5, flowFlag: true }));
writeMusicCell(payload, 11, 0, encodeMusicCell({ sfx: 6 }));
writeMusicCell(payload, 11, 1, encodeMusicCell({ disabled: true, flowFlag: true }));
writeMusicCell(payload, 12, 2, encodeMusicCell({ disabled: true, flowFlag: true }));
const songTimeline = buildMusicSequenceTimeline(payload, 10, { flowLoops: 1, patternLimit: 8 });
assert.deepEqual(songTimeline.patterns.map(entry => entry.pattern), [10, 11, 10, 11, 12]);
assert.equal(songTimeline.stopped, true);
assert.equal(songTimeline.truncated, false);
const songPcm = renderMusicPcm(payload, 10, { sampleRate: 8000, flowLoops: 1, patternLimit: 8 });
assert.equal(songPcm.kind, "music");
assert.ok(songPcm.samples.some(value => value !== 0));
assert.equal(songPcm.timeline.patterns.length, 5);

console.log("pico-audio-engine: timelines, 8 waves, deterministic PCM, custom instruments, song flow, mixing and WAV verified");
