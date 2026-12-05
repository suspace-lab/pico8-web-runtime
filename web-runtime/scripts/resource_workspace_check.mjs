#!/usr/bin/env node
import assert from "node:assert/strict";
import { TransactionHistory, floodFill, rasterLine } from "../public/resource-workspace.js";

const diagonal = rasterLine(0, 0, 7, 3);
assert.deepEqual(diagonal[0], [0, 0]);
assert.deepEqual(diagonal.at(-1), [7, 3]);
for (let index = 1; index < diagonal.length; index += 1) {
  assert.ok(Math.abs(diagonal[index][0] - diagonal[index - 1][0]) <= 1);
  assert.ok(Math.abs(diagonal[index][1] - diagonal[index - 1][1]) <= 1);
}

const grid = new Uint8Array([
  1, 1, 0, 0,
  1, 0, 0, 2,
  1, 1, 2, 2,
]);
const changed = floodFill(4, 3, (x, y) => grid[y * 4 + x], (x, y, value) => { grid[y * 4 + x] = value; }, 0, 0, 9);
assert.equal(changed, 5);
assert.deepEqual([...grid], [9, 9, 0, 0, 9, 0, 0, 2, 9, 9, 2, 2]);

const history = new TransactionHistory(2);
history.push({ changes: [{ index: 0 }] });
history.push({ changes: [{ index: 1 }] });
history.push({ changes: [{ index: 2 }] });
assert.equal(history.undoStack.length, 2);
assert.equal(history.undo().changes[0].index, 2);
assert.equal(history.redo().changes[0].index, 2);
history.push({ changes: [{ index: 3 }] });
assert.equal(history.canRedo, false);

const bounded = new TransactionHistory();
for (let index = 0; index < 101; index += 1) bounded.push({ changes: [{ index }] });
assert.equal(bounded.undoStack.length, 100);
assert.equal(bounded.undo().changes[0].index, 100);

console.log("resource-workspace: line interpolation, fill, and bounded history verified");
