#!/usr/bin/env node
import assert from "node:assert/strict";
import { writeMapCell, writeSpritePixel } from "../public/cart-format.js";
import { createDefaultPayload } from "../public/cart-source.js";
import { renderPicoScene, PICO_SCENE_OPERATIONS, PICO_SCENE_READ_OPERATIONS } from "../public/pico-scene.js";

const payload = createDefaultPayload();
writeSpritePixel(payload, 0, 0, 8); writeSpritePixel(payload, 7, 7, 11); writeMapCell(payload, 0, 0, 0);
const gfx = renderPicoScene(payload, { preset: "gfx" });
assert.equal(gfx.pget(0, 0), 8); assert.equal(gfx.pget(7, 7), 11);
const scene = renderPicoScene(payload, {
  preset: "map", template: "card", title: "TEST CART", author: "CODEX",
  commands: [{ op: "circfill", args: [64, 64, 12, 9] }, { op: "print", args: ["OK", 60, 61, 7] }],
});
assert.equal(scene.framebuffer().length, 16384);
assert.equal(scene.rgba().length, 65536);
assert.equal(scene.rgb565().length, 32768);
assert.ok(scene.framebuffer().some(value => value === 9));
assert.ok(PICO_SCENE_OPERATIONS.includes("map"));
assert.deepEqual(PICO_SCENE_READ_OPERATIONS, ["pget", "sget", "mget", "fget"]);
const reads = renderPicoScene(payload, { commands: [
  { op: "pset", args: [20, 20, 12] },
  { op: "pset", args: [21, 20, { read: { op: "pget", args: [20, 20] } }] },
  { op: "fset", args: [0, 0, true] },
  { op: "pset", args: [22, 20, { if: { read: { op: "fget", args: [0, 0] } }, then: 11, else: 2 }] },
] });
assert.equal(reads.pget(21, 20), 12);
assert.equal(reads.pget(22, 20), 11);
assert.throws(() => renderPicoScene(payload, { commands: [{ op: "constructor", args: [] }] }), /unsupported/);
assert.throws(() => renderPicoScene(payload, { commands: [{ op: "pset", args: [0, 0, { read: { op: "constructor" } }] }] }), /unsupported scene read/);
assert.throws(() => renderPicoScene(payload, { commands: {} }), /array/);
console.log("pico-scene: gfx/map presets, command list, decoration, RGBA and RGB565 verified");
