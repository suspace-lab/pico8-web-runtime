#!/usr/bin/env node
"use strict";

import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { resourcePayloadFromSource } from "../public/cart-source.js";
import { renderMusicPatternPcm, renderMusicPcm, renderSfxPcm } from "../public/pico-audio-engine.js";

function usage(message) {
  if (message) console.error(message);
  console.error("usage: compare_edu_audio.mjs ORACLE.json CART.p8 (--sfx N | --music-pattern N | --music-sequence N) [--report REPORT.json]");
  process.exit(2);
}

const argv = process.argv.slice(2); if (argv.length < 2) usage();
const oraclePath = resolve(argv.shift()); const cartPath = resolve(argv.shift());
let sfx; let musicPattern; let musicSequence; let reportPath; let channelMask; let gainNumerator; let gainSchedule;
while (argv.length) {
  const option = argv.shift();
  if (option === "--sfx") sfx = Number(argv.shift());
  else if (option === "--music-pattern") musicPattern = Number(argv.shift());
  else if (option === "--music-sequence") musicSequence = Number(argv.shift());
  else if (option === "--report") reportPath = resolve(argv.shift() || usage("missing report path"));
  else if (option === "--channel-mask") channelMask = Number(argv.shift());
  else if (option === "--gain-numerator") gainNumerator = Number(argv.shift());
  else if (option === "--gain-schedule") gainSchedule = String(argv.shift()).split(",").map(Number);
  else usage(`unknown option: ${option}`);
}
if ([sfx, musicPattern, musicSequence].filter(value => value !== undefined).length !== 1) usage("choose exactly one render target");
if (sfx !== undefined && (!Number.isInteger(sfx) || sfx < 0 || sfx > 63)) usage("--sfx must be 0..63");
if (musicPattern !== undefined && (!Number.isInteger(musicPattern) || musicPattern < 0 || musicPattern > 63)) usage("--music-pattern must be 0..63");
if (musicSequence !== undefined && (!Number.isInteger(musicSequence) || musicSequence < 0 || musicSequence > 63)) usage("--music-sequence must be 0..63");

const oracle = JSON.parse(await readFile(oraclePath, "utf8"));
const expectedBytes = Buffer.from(oracle.pcm_base64, "base64");
if (expectedBytes.length !== oracle.frames * 2) throw new Error("oracle PCM byte length mismatch");
const expected = new Int16Array(oracle.frames);
for (let index = 0; index < expected.length; index += 1) expected[index] = expectedBytes.readInt16LE(index * 2);
const payload = resourcePayloadFromSource(await readFile(cartPath, "utf8"));
const rendered = sfx !== undefined
  ? renderSfxPcm(payload, sfx, { sampleRate: oracle.sample_rate, loops: 64 })
  : musicPattern !== undefined
    ? renderMusicPatternPcm(payload, musicPattern, { sampleRate: oracle.sample_rate, loops: 64, channelMask, gainNumerator, gainSchedule })
    : renderMusicPcm(payload, musicSequence, { sampleRate: oracle.sample_rate, loops: 64, flowLoops: 64, patternLimit: 256,
      channelMask, gainNumerator, gainSchedule });
const leading = Number(oracle.capture_latency_frames ?? Math.min(oracle.leading_silence_frames || 0, 184));
const actual = new Int16Array(oracle.frames);
for (let index = leading; index < actual.length && index - leading < rendered.samples.length; index += 1) {
  if (rendered.int16Samples) {
    actual[index] = rendered.int16Samples[index - leading];
    continue;
  }
  const value = Math.max(-1, Math.min(1, rendered.samples[index - leading]));
  actual[index] = value < 0 ? Math.round(value * 32768) : Math.round(value * 32767);
}
const actualBytes = Buffer.alloc(actual.length * 2);
for (let index = 0; index < actual.length; index += 1) actualBytes.writeInt16LE(actual[index], index * 2);
let mismatchCount = 0; let maximumDelta = 0; const firstDifferences = [];
for (let index = 0; index < expected.length; index += 1) {
  if (expected[index] === actual[index]) continue;
  mismatchCount += 1; maximumDelta = Math.max(maximumDelta, Math.abs(expected[index] - actual[index]));
  if (firstDifferences.length < 256) firstDifferences.push({ frame: index, expected: expected[index], actual: actual[index], delta: actual[index] - expected[index] });
}
const report = {
  schema: "pico8-web-runtime/audio-comparison/v1", target: oracle.target,
  oracle_sha256: oracle.oracle_sha256, fixture: oracle.cart, sfx: sfx ?? null, music_pattern: musicPattern ?? null,
  music_sequence: musicSequence ?? null,
  sample_rate: oracle.sample_rate, sample_format: oracle.sample_format, frames: oracle.frames,
  leading_silence_frames: leading,
  expected_sha256: createHash("sha256").update(expectedBytes).digest("hex"),
  actual_sha256: createHash("sha256").update(actualBytes).digest("hex"),
  exact: mismatchCount === 0, mismatch_count: mismatchCount,
  mismatch_ratio: mismatchCount / oracle.frames, maximum_delta: maximumDelta,
  first_differences: firstDifferences,
};
if (reportPath) await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ exact: report.exact, mismatch_count: mismatchCount, maximum_delta: maximumDelta, expected_sha256: report.expected_sha256, actual_sha256: report.actual_sha256 }));
if (!report.exact) process.exitCode = 1;
