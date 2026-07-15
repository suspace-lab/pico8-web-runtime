#!/usr/bin/env node
import assert from "node:assert/strict";
import {
  CART_BYTES,
  RESOURCE_BYTES,
  mapOffset,
  readMapCell,
  readFlag,
  readMusicCell,
  readSfxInfo,
  readSfxNote,
  readSpritePixel,
  resourceSummary,
  spriteOffset,
  validatePayload,
  writeMapCell,
  writeFlag,
  writeMusicCell,
  writeSfxInfo,
  writeSfxNote,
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
assert.equal(readFlag(payload, 3, 1), 0x81);
assert.equal(payload[0x3083], 0x81);
assert.equal(readMusicCell(payload, 2, 1), 0x42);
assert.equal(readSfxNote(payload, 4, 5), 0xabcd);
assert.equal(readSfxInfo(payload, 4, 2), 0x77);
assert.equal(resourceSummary(payload).gfx_nonzero_bytes, 1);
assert.equal(resourceSummary(payload).map_nonzero_bytes, 1);
console.log("cart-format: offsets, nibble writes, map overlap, and summary verified");
