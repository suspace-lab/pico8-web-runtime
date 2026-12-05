#!/usr/bin/env node
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { encodeSfxNote, writeFlag, writeMapCell, writeSpritePixel } from "../public/cart-format.js";
import { createDefaultPayload } from "../public/cart-source.js";
import { PicoRenderer, SCREEN_HEIGHT, SCREEN_WIDTH } from "../public/pico-renderer.js";

const payload = createDefaultPayload();
writeSpritePixel(payload, 0, 0, 8);
writeSpritePixel(payload, 7, 0, 9);
writeSpritePixel(payload, 0, 7, 10);
writeSpritePixel(payload, 7, 7, 11);
writeSpritePixel(payload, 8, 0, 12);
writeMapCell(payload, 0, 0, 1);
writeMapCell(payload, 1, 0, 1);
writeFlag(payload, 1, 1);

const renderer = new PicoRenderer({ payload });
assert.equal(renderer.pixels.length, SCREEN_WIDTH * SCREEN_HEIGHT);
renderer.cls(1).pset(2, 3, 8);
assert.equal(renderer.pget(2, 3), 8);
renderer.camera(10, 20).pset(12, 23, 9);
renderer.camera();
assert.equal(renderer.pget(2, 3), 9);
renderer.clip(4, 4, 4, 4).rectfill(0, 0, 10, 10, 7);
assert.equal(renderer.pget(3, 4), 1);
assert.equal(renderer.pget(4, 4), 7);

renderer.cls(0).clip().spr(0, 10, 10);
assert.equal(renderer.pget(10, 10), 8);
assert.equal(renderer.pget(17, 10), 9);
assert.equal(renderer.pget(10, 17), 10);
renderer.spr(0, 30, 10, 1, 1, true, false);
assert.equal(renderer.pget(30, 10), 9);
renderer.sspr(0, 0, 8, 8, 50, 10, 16, 16);
assert.equal(renderer.pget(50, 10), 8);
assert.equal(renderer.pget(65, 10), 9);

renderer.map(0, 0, 70, 10, 1, 1, 1);
assert.equal(renderer.pget(70, 10), 12);
renderer.tline(80, 10, 87, 10, 1, 0);
assert.equal(renderer.pget(80, 10), 12);
renderer.rect(4, 30, 20, 40, 12).circ(32, 35, 6, 10).circfill(48, 35, 5, 11).ovalfill(56, 30, 72, 40, 9);
renderer.print("pico 8!", 4, 50, 7);
assert.ok(renderer.framebuffer().some(value => value === 7));

renderer.fillp(0xaaaa).rectfill(4, 60, 19, 75, 0xc2);
const patternColours = new Set();
for (let y = 60; y <= 75; y += 1) for (let x = 4; x <= 19; x += 1) patternColours.add(renderer.pget(x, y));
assert.deepEqual([...patternColours].sort((a, b) => a - b), [2, 12]);
renderer.fillp();

renderer.pal(8, 14).pset(100, 100, 8);
assert.equal(renderer.pget(100, 100), 14);
renderer.palt(8, true).spr(0, 110, 110);
assert.equal(renderer.pget(110, 110), 0);

renderer.sset(20, 20, 13).mset(3, 3, 7).fset(7, 2, true);
assert.equal(renderer.sget(20, 20), 13);
assert.equal(renderer.mget(3, 3), 7);
assert.equal(renderer.fget(7, 2), true);
renderer.fset(7, 0xa5);
assert.equal(renderer.fget(7), 0xa5);

const rgba = renderer.rgba();
assert.equal(rgba.length, SCREEN_WIDTH * SCREEN_HEIGHT * 4);
assert.ok(rgba.every((value, index) => index % 4 !== 3 || value === 255));
const rgb565 = renderer.rgb565();
assert.equal(rgb565.length, SCREEN_WIDTH * SCREEN_HEIGHT * 2);
const hash = createHash("sha256").update(renderer.framebuffer()).digest("hex");
assert.equal(hash.length, 64);
assert.throws(() => new PicoRenderer({ payload: new Uint8Array(4) }), /32768/);
void encodeSfxNote; // keep this check's imports strictly ESM-resolved across Node versions
console.log(`pico-renderer: primitives, state, sprites, map, text, fill pattern and RGBA verified (${hash.slice(0, 12)})`);
