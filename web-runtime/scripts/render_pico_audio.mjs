#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { encodeWav, renderMusicPatternPcm, renderMusicPcm, renderSfxPcm } from "../public/pico-audio-engine.js";

function usage() {
  console.error("usage: render_pico_audio.mjs CART (--sfx N | --music N | --song N) -o OUTPUT.wav [--sample-rate N] [--loops N] [--flow-loops N] [--pattern-limit N]");
  process.exitCode = 2;
}

const args = process.argv.slice(2);
if (!args.length) usage();
const input = args.shift();
let kind = null;
let index = null;
let output = null;
let sampleRate = 22050;
let loops = 0;
let flowLoops = 0;
let patternLimit = 64;
while (args.length) {
  const option = args.shift();
  if (option === "--sfx" || option === "--music" || option === "--song") { kind = option.slice(2); index = Number(args.shift()); }
  else if (option === "-o" || option === "--output") output = args.shift();
  else if (option === "--sample-rate") sampleRate = Number(args.shift());
  else if (option === "--loops") loops = Number(args.shift());
  else if (option === "--flow-loops") flowLoops = Number(args.shift());
  else if (option === "--pattern-limit") patternLimit = Number(args.shift());
  else { console.error(`unknown option: ${option}`); usage(); }
}
if (!input || !kind || !Number.isInteger(index) || !output) usage();
if (process.exitCode) process.exit();

const payload = new Uint8Array(await readFile(resolve(input)));
const options = { sampleRate, loops, flowLoops, patternLimit };
const pcm = kind === "sfx"
  ? renderSfxPcm(payload, index, options)
  : kind === "song"
    ? renderMusicPcm(payload, index, options)
    : renderMusicPatternPcm(payload, index, options);
const wav = encodeWav(pcm);
await writeFile(resolve(output), wav);
console.log(`${kind} ${index}: ${pcm.samples.length} frames @ ${pcm.sampleRate} Hz -> ${output} (${wav.length} bytes)`);
