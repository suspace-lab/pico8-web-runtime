#!/usr/bin/env node
import assert from "node:assert/strict";
import {
  CART_BYTES,
  RESOURCE_BYTES,
  mapOffset,
  readMapCell,
  readSpritePixel,
  resourceSummary,
  spriteOffset,
  validatePayload,
  writeMapCell,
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
assert.equal(readSpritePixel(payload, 0, 0), 8);
assert.equal(readSpritePixel(payload, 1, 0), 15);
assert.equal(readMapCell(payload, 7, 7), 0x2a);
assert.equal(resourceSummary(payload).gfx_nonzero_bytes, 1);
assert.equal(resourceSummary(payload).map_nonzero_bytes, 1);
console.log("cart-format: offsets, nibble writes, map overlap, and summary verified");

