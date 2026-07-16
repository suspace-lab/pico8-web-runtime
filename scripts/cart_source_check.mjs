#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  codeViewFromSource,
  parseP8Document,
  readLabelSection,
  resourcePayloadFromSource,
  resourceSectionsFromPayload,
  writeLabelSection,
  writeCodeView,
  writeResourceSections,
} from "../public/cart-source.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
for (const name of ["empty", "sprite_a", "sprite_b", "map_a", "map_b", "sfx_a", "sfx_b", "music_resource"]) {
  const source = fs.readFileSync(path.join(root, "samples", `${name}.p8`), "utf8");
  const payload = resourcePayloadFromSource(source);
  const expectedPath = name === "music_resource"
    ? path.join(root, "artifacts", "independent-payloads", "music_resource.cart")
    : path.join(root, "artifacts", "payloads", `${name}-cart-payload.bin`);
  const expected = new Uint8Array(fs.readFileSync(expectedPath));
  assert.deepEqual(payload.subarray(0, 0x4300), expected.subarray(0, 0x4300), `${name} resource parse`);
  const rewritten = writeResourceSections(source, expected);
  const reparsed = resourcePayloadFromSource(rewritten);
  assert.deepEqual(reparsed.subarray(0, 0x4300), expected.subarray(0, 0x4300), `${name} resource rewrite`);
  const editedProjection = codeViewFromSource(source).replace("__lua__\n", "__lua__\n-- code projection edit\n");
  const mergedProjection = writeCodeView(source, editedProjection);
  assert.deepEqual(resourcePayloadFromSource(mergedProjection).subarray(0, 0x4300), expected.subarray(0, 0x4300), `${name} code projection preserves resources`);
  assert.equal(parseP8Document(rewritten).sections.filter(section => ["gfx", "map", "gff", "sfx", "music"].includes(section.name)).length, resourceSectionsFromPayload(expected).size);
}

const labelSource = "pico-8 cartridge // http://www.pico-8.com\nversion 42\n__lua__\nprint(1)\n";
const label = readLabelSection(labelSource);
label[0] = 7;
label[127] = 31;
const labelled = writeLabelSection(labelSource, label);
assert.deepEqual(readLabelSection(labelled), label);
assert.match(labelled, /__label__\n7/);
assert.match(labelled, /v\n/);
assert.equal(writeLabelSection(labelled, new Uint8Array(128 * 128)).includes("__label__"), false);

const projectedSource = `${labelSource}__gfx__\n1234\n__sfx__\n01020304abcde\n__label__\n7\n__meta:custom__\nkeep me\n`;
const codeView = codeViewFromSource(projectedSource);
for (const section of ("gfx sfx label").split(" ")) assert.equal(codeView.includes(`__${section}__`), false);
assert.match(codeView, /__lua__\nprint\(1\)/);
assert.match(codeView, /__meta:custom__\nkeep me/);
const editedCodeView = `${codeView.replace("print(1)", "print(2)")}__sfx__\nshould-not-replace-assets\n`;
const mergedCode = writeCodeView(projectedSource, editedCodeView);
const mergedDocument = parseP8Document(mergedCode);
assert.match(codeViewFromSource(mergedCode), /print\(2\)/);
assert.deepEqual(mergedDocument.sections.find(section => section.name === "gfx").lines, ["1234"]);
assert.deepEqual(mergedDocument.sections.find(section => section.name === "sfx").lines, ["01020304abcde"]);
assert.deepEqual(mergedDocument.sections.find(section => section.name === "label").lines, ["7"]);
assert.equal(mergedDocument.sections.filter(section => section.name === "sfx").length, 1);

console.log("cart-source: resource parsing, code projection, and label round-trip verified");
