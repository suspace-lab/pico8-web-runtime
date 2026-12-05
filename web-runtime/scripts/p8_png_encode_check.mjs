#!/usr/bin/env node
import assert from "node:assert/strict";
import { createDefaultPayload } from "../public/cart-source.js";
import { encodeP8PngPixels, encodeSceneP8PngPixels, decodeP8PngPixels, rendererLabel } from "../public/p8-png.js";
import { PicoRenderer } from "../public/pico-renderer.js";

const payload = createDefaultPayload();
for (let index = 0; index < payload.length; index += 1) payload[index] = index & 255;
const renderer = new PicoRenderer({ payload }).cls(1);
renderer.rectfill(8, 8, 119, 119, 3).circfill(64, 64, 34, 12).print("PICO MEDIA", 46, 61, 7);
const label = rendererLabel(renderer);
const pixels = encodeP8PngPixels(payload, { label });
assert.equal(pixels.length, 160 * 205 * 4);
assert.deepEqual(decodeP8PngPixels(pixels), payload);
const scenePixels = encodeSceneP8PngPixels(payload, {
  preset: "gfx", template: "card", title: "SCENE CART", author: "CODEX",
  commands: [{ op: "circfill", args: [64, 64, 18, 9] }],
});
assert.deepEqual(decodeP8PngPixels(scenePixels), payload);
assert.notDeepEqual(scenePixels, pixels);
const carrierOffset = (24 * 160 + 16) * 4;
assert.equal(pixels[carrierOffset] & 0xfc, 28); // palette colour 1 red component, low bits reserved
assert.throws(() => rendererLabel({ width: 8, height: 8, framebuffer() {} }), /128x128/);
console.log("p8-png: pure RGBA round-trip plus renderer/scene label integration verified");
