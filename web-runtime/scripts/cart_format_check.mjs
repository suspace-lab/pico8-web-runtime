#!/usr/bin/env node
import assert from "node:assert/strict";
import {
  CART_BYTES,
  decodeMusicCell,
  decodeSfxNote,
  encodeMusicCell,
  encodeSfxNote,
  RESOURCE_BYTES,
  mapOffset,
  readMapCell,
  readFlag,
  readMusicCell,
  readSfxInfo,
  readSfxNote,
  readSfxProperties,
  readSpritePixel,
  resourceSummary,
  spriteOffset,
  validatePayload,
  writeMapCell,
  writeFlag,
  writeMusicCell,
  writeSfxInfo,
  writeSfxNote,
  writeSfxProperties,
  writeSpritePixel,
} from "../public/cart-format.js";

const payload = validatePayload(new Uint8Array(CART_BYTES));
assert.equal(RESOURCE_BYTES, 0x4300);
assert.equal(spriteOffset(0, 0), 0);
assert.equal(spriteOffset(1, 0), 0);
assert.equal(spriteOffset(127, 127), 0x1fff);
assert.equal(mapOffset(7, 7), 0x2000 + 7 * 0x80 + 7);
assert.equal(mapOffset(7, 39), 0x1000 + 7 * 0x80 + 7);
writeSpritePixel(payload, 0, 0, 8);
writeSpritePixel(payload, 1, 0, 15);
writeMapCell(payload, 7, 7, 0x2a);
writeFlag(payload, 3, 0x81, 1);
writeMusicCell(payload, 2, 1, 0x42);
writeSfxNote(payload, 4, 5, 0xabcd);
writeSfxInfo(payload, 4, 2, 0x77);
assert.equal(readSpritePixel(payload, 0, 0), 8);
assert.equal(readSpritePixel(payload, 1, 0), 15);
assert.equal(readMapCell(payload, 7, 7), 0x2a);
writeMapCell(payload, 0, 32, 0xab);
assert.equal(readSpritePixel(payload, 0, 64), 0x0b);
assert.equal(readSpritePixel(payload, 1, 64), 0x0a);
assert.equal(readFlag(payload, 3, 1), 0x81);
assert.equal(payload[0x3083], 0x81);
assert.equal(readMusicCell(payload, 2, 1), 0x42);
assert.deepEqual(decodeMusicCell(0xd2), { sfx: 0x12, disabled: true, flowFlag: true });
assert.equal(encodeMusicCell({ sfx: 0x12, disabled: true, flowFlag: true }), 0xd2);
assert.deepEqual(decodeMusicCell(encodeMusicCell({ sfx: 63, disabled: true, flowFlag: true })), { sfx: 63, disabled: true, flowFlag: true });
assert.throws(() => encodeMusicCell({ sfx: 64 }), /between 0 and 63/);
assert.equal(readSfxNote(payload, 4, 5), 0xabcd);
const semanticNote = { pitch: 37, instrument: 11, volume: 6, effect: 5 };
assert.deepEqual(decodeSfxNote(encodeSfxNote(semanticNote)), { ...semanticNote, customInstrument: true });
assert.deepEqual(decodeSfxNote(encodeSfxNote({ pitch: 63, instrument: 15, volume: 7, effect: 7 })), { pitch: 63, instrument: 15, customInstrument: true, volume: 7, effect: 7 });
assert.throws(() => encodeSfxNote({ pitch: -1 }), /between 0 and 63/);
assert.equal(readSfxInfo(payload, 4, 2), 0x77);
writeSfxProperties(payload, 4, { mode: 1, speed: 12, loopStart: 4, loopEnd: 20 });
assert.deepEqual(readSfxProperties(payload, 4), { mode: 1, speed: 12, loopStart: 4, loopEnd: 20 });
writeSfxProperties(payload, 4, { speed: 255 });
assert.deepEqual(readSfxProperties(payload, 4), { mode: 1, speed: 255, loopStart: 4, loopEnd: 20 });
assert.throws(() => writeSfxProperties(payload, 4, { speed: 256 }), /between 0 and 255/);
assert.equal(resourceSummary(payload).gfx_nonzero_bytes, 2);
assert.equal(resourceSummary(payload).map_nonzero_bytes, 1);
console.log("cart-format: offsets, nibble writes, map overlap, and summary verified");
