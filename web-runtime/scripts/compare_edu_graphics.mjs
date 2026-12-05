#!/usr/bin/env node
"use strict";

import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { resourcePayloadFromSource } from "../public/cart-source.js";
import { renderPicoScene } from "../public/pico-scene.js";

function usage(message) {
  if (message) console.error(message);
  console.error("usage: compare_edu_graphics.mjs ORACLE.json SCENE.json [--report REPORT.json]");
  process.exit(2);
}

const argv = process.argv.slice(2);
if (argv.length < 2) usage();
const oraclePath = resolve(argv.shift());
const scenePath = resolve(argv.shift());
let reportPath;
while (argv.length) {
  const option = argv.shift();
  if (option === "--report") reportPath = resolve(argv.shift() || usage("missing report path"));
  else usage(`unknown option: ${option}`);
}

const oracle = JSON.parse(await readFile(oraclePath, "utf8"));
const scene = JSON.parse(await readFile(scenePath, "utf8"));
const fixturePath = join(dirname(scenePath), oracle.cart);
const payload = resourcePayloadFromSource(await readFile(fixturePath, "utf8"));
const expected = Buffer.from(oracle.framebuffer_base64, "base64");
if (expected.length !== 128 * 128) throw new Error(`oracle framebuffer has ${expected.length} bytes`);
const actual = Buffer.from(renderPicoScene(payload, scene).framebuffer());
const differences = [];
const colourPairs = new Map();
for (let index = 0; index < expected.length; index += 1) {
  if (expected[index] === actual[index]) continue;
  if (differences.length < 256) differences.push({ x: index % 128, y: Math.floor(index / 128), expected: expected[index], actual: actual[index] });
  const key = `${expected[index]}:${actual[index]}`;
  colourPairs.set(key, (colourPairs.get(key) || 0) + 1);
}
const mismatchCount = [...colourPairs.values()].reduce((sum, value) => sum + value, 0);
const report = {
  schema: "pico8-web-runtime/graphics-comparison/v1",
  target: oracle.target,
  oracle_sha256: oracle.oracle_sha256,
  fixture: oracle.cart,
  expected_sha256: createHash("sha256").update(expected).digest("hex"),
  actual_sha256: createHash("sha256").update(actual).digest("hex"),
  exact: mismatchCount === 0,
  mismatch_count: mismatchCount,
  mismatch_ratio: mismatchCount / expected.length,
  colour_pairs: Object.fromEntries([...colourPairs.entries()].sort()),
  first_differences: differences,
};
if (reportPath) await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ exact: report.exact, mismatch_count: mismatchCount, expected_sha256: report.expected_sha256, actual_sha256: report.actual_sha256 }));
if (!report.exact) process.exitCode = 1;
