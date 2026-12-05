#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { renderPicoScene } from "../public/pico-scene.js";

function usage(message) {
  if (message) console.error(message);
  console.error("usage: render_pico_scene.mjs CART -o OUTPUT.{png,idx,rgba,rgb565} [--scene scene.json | --preset blank|gfx|map] [--title TEXT] [--author TEXT] [--template plain|card|frame]");
  process.exit(message ? 2 : 0);
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u32(value) { return Uint8Array.of(value >>> 24, value >>> 16, value >>> 8, value); }
function chunk(name, data) {
  const kind = new TextEncoder().encode(name);
  const body = new Uint8Array(kind.length + data.length); body.set(kind); body.set(data, kind.length);
  const result = new Uint8Array(12 + data.length);
  result.set(u32(data.length)); result.set(body, 4); result.set(u32(crc32(body)), 8 + data.length);
  return result;
}
function join(parts) { const output = new Uint8Array(parts.reduce((n, part) => n + part.length, 0)); let offset = 0; for (const part of parts) { output.set(part, offset); offset += part.length; } return output; }
function encodePng(width, height, rgba) {
  const stride = width * 4; const raw = new Uint8Array((stride + 1) * height);
  for (let row = 0; row < height; row += 1) raw.set(rgba.subarray(row * stride, (row + 1) * stride), row * (stride + 1) + 1);
  const ihdr = join([u32(width), u32(height), Uint8Array.of(8, 6, 0, 0, 0)]);
  return join([Uint8Array.of(137,80,78,71,13,10,26,10), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", new Uint8Array())]);
}

const args = process.argv.slice(2); if (!args.length) usage();
const input = args.shift(); let output; let scenePath; const patch = {};
while (args.length) {
  const option = args.shift();
  if (option === "-o" || option === "--output") output = args.shift();
  else if (option === "--scene") scenePath = args.shift();
  else if (option === "--preset") patch.preset = args.shift();
  else if (option === "--title") patch.title = args.shift();
  else if (option === "--author") patch.author = args.shift();
  else if (option === "--template") patch.template = args.shift();
  else usage(`unknown option: ${option}`);
}
if (!input || !output) usage("input and output are required");
const payload = new Uint8Array(await readFile(resolve(input)));
let scene = scenePath ? JSON.parse(await readFile(resolve(scenePath), "utf8")) : {};
scene = { ...scene, ...patch };
const renderer = renderPicoScene(payload, scene);
const suffix = output.toLowerCase().split(".").pop();
let bytes;
if (suffix === "png") bytes = encodePng(renderer.width, renderer.height, renderer.rgba());
else if (suffix === "idx") bytes = renderer.framebuffer();
else if (suffix === "rgba") bytes = renderer.rgba();
else if (suffix === "rgb565") bytes = renderer.rgb565();
else usage("output suffix must be .png, .idx, .rgba, or .rgb565");
await writeFile(resolve(output), bytes);
console.log(`scene: ${renderer.width}x${renderer.height} ${suffix} (${bytes.length} bytes) -> ${output}`);
