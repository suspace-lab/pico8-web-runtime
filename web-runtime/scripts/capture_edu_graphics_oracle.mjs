#!/usr/bin/env node
"use strict";

import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { oracleManifest, verifyOracleFile } from "./edu-oracle-lib.mjs";

const require = createRequire(import.meta.url);
const PALETTE = [
  [0, 0, 0], [29, 43, 83], [126, 37, 83], [0, 135, 81],
  [171, 82, 54], [95, 87, 79], [194, 195, 199], [255, 241, 232],
  [255, 0, 77], [255, 163, 0], [255, 236, 39], [0, 228, 54],
  [41, 173, 255], [131, 118, 156], [255, 119, 168], [255, 204, 170],
];

function usage(message) {
  if (message) console.error(message);
  console.error("usage: capture_edu_graphics_oracle.mjs --oracle FILE --shell HTML --cart FILE --output FILE");
  process.exit(2);
}

function args(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 2) {
    if (!argv[index]?.startsWith("--") || argv[index + 1] === undefined) usage();
    result[argv[index].slice(2)] = argv[index + 1];
  }
  for (const name of ["oracle", "shell", "cart", "output"]) if (!result[name]) usage(`missing --${name}`);
  return result;
}

function browserExecutable() {
  const configured = process.env.PICO8_ORACLE_CHROME;
  const candidates = [
    configured,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ].filter(Boolean);
  const found = candidates.find(existsSync);
  if (!found) throw new Error("Chrome not found; set PICO8_ORACLE_CHROME");
  return found;
}

function paletteIndices(rgba) {
  const lookup = new Map(PALETTE.map((rgb, index) => [rgb.join(","), index]));
  const indexed = new Uint8Array(rgba.length / 4);
  for (let offset = 0; offset < rgba.length; offset += 4) {
    const key = `${rgba[offset]},${rgba[offset + 1]},${rgba[offset + 2]}`;
    const value = lookup.get(key);
    if (value === undefined || rgba[offset + 3] !== 255) {
      throw new Error(`non-palette canvas pixel at ${offset / 4}: rgba(${key},${rgba[offset + 3]})`);
    }
    indexed[offset / 4] = value;
  }
  return indexed;
}

async function serve(shell, oracle) {
  const server = createServer((request, response) => {
    const path = new URL(request.url, "http://127.0.0.1").pathname;
    if (path === "/" || path === "/index.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(shell);
    } else if (path === "/play/pico8_edu_0207.js") {
      response.writeHead(200, { "content-type": "application/javascript" });
      response.end(oracle);
    } else {
      response.writeHead(404);
      response.end("not found");
    }
  });
  await new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", ok);
  });
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

async function main() {
  const options = args(process.argv.slice(2));
  const oraclePath = resolve(options.oracle);
  const shellPath = resolve(options.shell);
  const cartPath = resolve(options.cart);
  const outputPath = resolve(options.output);
  const verification = verifyOracleFile(oraclePath);
  const shell = readFileSync(shellPath);
  const manifest = oracleManifest();
  const shellDigest = createHash("sha256").update(shell).digest("hex");
  if (shell.length !== manifest.shell_size || shellDigest !== manifest.shell_sha256) {
    throw new Error(`shell verification failed: ${shell.length} bytes, sha256 ${shellDigest}`);
  }
  const oracle = readFileSync(oraclePath);
  const cart = readFileSync(cartPath);
  const { chromium } = require("playwright");
  const local = await serve(shell, oracle);
  let browser;
  const consoleMessages = [];
  try {
    browser = await chromium.launch({ headless: true, executablePath: browserExecutable() });
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    page.on("console", message => consoleMessages.push(`${message.type()}: ${message.text()}`));
    await page.goto(local.url, { waitUntil: "domcontentloaded" });
    await page.click("#p8_start_button");
    await page.waitForFunction(() => window.p8_is_running && typeof window.Module?._mix_0 === "function", null, { timeout: 30_000 });
    await page.locator("#p8_file_chooser").setInputFiles({
      name: cartPath.split("/").pop(), mimeType: "text/plain", buffer: cart,
    });
    await page.waitForFunction(() => window.p8_dropped_cart !== null && window.codo_command === 0, null, { timeout: 30_000 });
    await page.waitForTimeout(1_000);
    await page.locator("#canvas").click();
    await page.evaluate(() => window.p8_give_focus());
    await page.keyboard.type("run");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1_000);
    if (process.env.PICO8_ORACLE_SCREENSHOT) await page.screenshot({ path: process.env.PICO8_ORACLE_SCREENSHOT });
    const canvas = await page.locator("#canvas").evaluate(element => {
      const context = element.getContext("2d");
      const pixels = context.getImageData(0, 0, element.width, element.height).data;
      return { width: element.width, height: element.height, rgba: Array.from(pixels) };
    });
    if (canvas.width !== 128 || canvas.height !== 128) throw new Error(`unexpected canvas ${canvas.width}x${canvas.height}`);
    const indexed = paletteIndices(Uint8Array.from(canvas.rgba));
    const result = {
      schema: "pico8-web-runtime/graphics-oracle/v1",
      target: verification.target,
      oracle_sha256: verification.sha256,
      cart: cartPath.split("/").pop(),
      cart_sha256: createHash("sha256").update(cart).digest("hex"),
      width: canvas.width,
      height: canvas.height,
      framebuffer_sha256: createHash("sha256").update(indexed).digest("hex"),
      framebuffer_base64: Buffer.from(indexed).toString("base64"),
      shell_sha256: shellDigest,
      console_tail: consoleMessages.filter(message => !message.includes("loading url_str:")).slice(-20),
    };
    writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`);
    console.log(`${result.target}: ${result.framebuffer_sha256} -> ${outputPath}`);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolveClose => local.server.close(resolveClose));
  }
}

main().catch(error => {
  console.error(error.stack || error);
  process.exit(1);
});
