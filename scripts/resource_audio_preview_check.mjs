#!/usr/bin/env node
import assert from "node:assert/strict";
import { encodeMusicCell, encodeSfxNote, writeMusicCell, writeSfxNote, writeSfxProperties } from "../public/cart-format.js";
import { createDefaultPayload } from "../public/cart-source.js";
import { buildMusicPatternTimeline, buildSfxTimeline, pitchFrequency } from "../public/resource-audio-preview.js";

const payload = createDefaultPayload();
writeSfxProperties(payload, 5, { speed: 16, loopStart: 4, loopEnd: 12 });
writeSfxNote(payload, 5, 0, encodeSfxNote({ pitch: 24, instrument: 3, volume: 7, effect: 1 }));

const sfx = buildSfxTimeline(payload, 5);
assert.equal(sfx.notes.length, 32);
assert.equal(sfx.audibleNotes, 1);
assert.equal(sfx.noteDuration, 0.125);
assert.equal(sfx.duration, 4);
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
assert.equal(music.duration, 4);
assert.throws(() => buildSfxTimeline(payload, 64), /between 0 and 63/);
assert.equal(buildSfxTimeline(payload, 6).audibleNotes, 0);

console.log("resource-audio-preview: SFX timing and music channel scheduling verified");
