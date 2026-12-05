#!/usr/bin/env node
"use strict";

import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { oracleManifest, verifyOracleFile } from "./edu-oracle-lib.mjs";

const require = createRequire(import.meta.url);

function usage(message) {
  if (message) console.error(message);
  console.error("usage: capture_edu_audio_oracle.mjs --oracle FILE --shell HTML --cart FILE --output FILE [--frames N]");
  process.exit(2);
}

function args(argv) {
  const result = { frames: "4096", command: "run", "settle-ms": "250", realtime: "false", "sample-rate": "22050" };
  for (let index = 0; index < argv.length; index += 2) {
    if (!argv[index]?.startsWith("--") || argv[index + 1] === undefined) usage();
    result[argv[index].slice(2)] = argv[index + 1];
  }
  for (const name of ["oracle", "shell", "cart", "output"]) if (!result[name]) usage(`missing --${name}`);
  result.frames = Number(result.frames);
  if (!Number.isInteger(result.frames) || result.frames < 1 || result.frames > 1_000_000) usage("frames must be 1..1000000");
  result.settleMs = Number(result["settle-ms"]);
  if (!Number.isInteger(result.settleMs) || result.settleMs < 0 || result.settleMs > 10_000) usage("settle-ms must be 0..10000");
  result.sampleRate = Number(result["sample-rate"]);
  if (!Number.isInteger(result.sampleRate) || result.sampleRate < 8000 || result.sampleRate > 192000) usage("sample-rate must be 8000..192000");
  if (result.sfx !== undefined) {
    result.sfx = Number(result.sfx);
    if (!Number.isInteger(result.sfx) || result.sfx < 0 || result.sfx > 63) usage("sfx must be 0..63");
  }
  if (result.music !== undefined) {
    result.music = Number(result.music);
    if (!Number.isInteger(result.music) || result.music < 0 || result.music > 63) usage("music must be 0..63");
  }
  return result;
}

function browserExecutable() {
  const candidates = [
    process.env.PICO8_ORACLE_CHROME,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ].filter(Boolean);
  const found = candidates.find(existsSync);
  if (!found) throw new Error("Chrome not found; set PICO8_ORACLE_CHROME");
  return found;
}

async function serve(shell, oracle) {
  const server = createServer((request, response) => {
    const path = new URL(request.url, "http://127.0.0.1").pathname;
    if (path === "/" || path === "/index.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" }); response.end(shell);
    } else if (path === "/play/pico8_edu_0207.js") {
      response.writeHead(200, { "content-type": "application/javascript" }); response.end(oracle);
    } else { response.writeHead(404); response.end("not found"); }
  });
  await new Promise((ok, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", ok); });
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

function int16Bytes(values) {
  const bytes = Buffer.alloc(values.length * 2);
  values.forEach((value, index) => bytes.writeInt16LE(value, index * 2));
  return bytes;
}

async function main() {
  const options = args(process.argv.slice(2));
  const oraclePath = resolve(options.oracle); const shellPath = resolve(options.shell);
  const cartPath = resolve(options.cart); const outputPath = resolve(options.output);
  const verification = verifyOracleFile(oraclePath); const manifest = oracleManifest();
  const shell = readFileSync(shellPath); const oracle = readFileSync(oraclePath);
  let cart = readFileSync(cartPath);
  if (options.sfx !== undefined) {
    const source = cart.toString("utf8");
    if (!/sfx\(\d+\)/.test(source)) throw new Error("--sfx requires an sfx(N) selector in the cart source");
    cart = Buffer.from(source.replace(/sfx\(\d+\)/, `sfx(${options.sfx})`));
  }
  if (options.music !== undefined) {
    const source = cart.toString("utf8");
    if (!/music\(\d+\)/.test(source)) throw new Error("--music requires a music(N) selector in the cart source");
    cart = Buffer.from(source.replace(/music\(\d+\)/, `music(${options.music})`));
  }
  if (options["music-call"] !== undefined) {
    const source = cart.toString("utf8");
    if (!/music\([^\n)]*\)/.test(source)) throw new Error("--music-call requires a music(...) call in the cart source");
    cart = Buffer.from(source.replace(/music\([^\n)]*\)/, `music(${options["music-call"]})`));
  }
  const shellDigest = createHash("sha256").update(shell).digest("hex");
  if (shell.length !== manifest.shell_size || shellDigest !== manifest.shell_sha256) {
    throw new Error(`shell verification failed: ${shell.length} bytes, sha256 ${shellDigest}`);
  }
  const { chromium } = require("playwright"); const local = await serve(shell, oracle);
  let browser; const consoleMessages = [];
  try {
    browser = await chromium.launch({ headless: true, executablePath: browserExecutable() });
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    page.on("console", message => consoleMessages.push(`${message.type()}: ${message.text()}`));
    await page.addInitScript(sampleRate => {
      class FakeNode {
        connect() { return this; }
        disconnect() {}
        start() {}
        noteOn() {}
      }
      class FakeBuffer {
        constructor(channels, length) { this.channels = Array.from({ length: channels }, () => new Float32Array(length)); }
        getChannelData(channel) { return this.channels[channel]; }
      }
      class FakeAudioContext {
        constructor() { this.sampleRate = sampleRate; this.state = "running"; this.destination = new FakeNode(); this.currentTime = 0; }
        createBuffer(channels, length) { return new FakeBuffer(channels, length); }
        createBufferSource() { return new FakeNode(); }
        createScriptProcessor() { return new FakeNode(); }
        createJavaScriptNode() { return new FakeNode(); }
        createGain() { const node = new FakeNode(); node.gain = { value: 1 }; return node; }
        resume() { this.state = "running"; return Promise.resolve(); }
        close() { this.state = "closed"; return Promise.resolve(); }
      }
      Object.defineProperty(window, "AudioContext", { configurable: true, value: FakeAudioContext });
      Object.defineProperty(window, "webkitAudioContext", { configurable: true, value: FakeAudioContext });
    }, options.sampleRate);
    await page.goto(local.url, { waitUntil: "domcontentloaded" });
    await page.click("#p8_start_button");
    await page.waitForFunction(() => window.p8_is_running && typeof window.Module?._mix_0 === "function", null, { timeout: 30_000 });
    await page.locator("#p8_file_chooser").setInputFiles({ name: cartPath.split("/").pop(), mimeType: "text/plain", buffer: cart });
    await page.waitForFunction(() => window.p8_dropped_cart !== null && window.codo_command === 0, null, { timeout: 30_000 });
    await page.waitForTimeout(1_000);
    await page.locator("#canvas").click(); await page.evaluate(() => window.p8_give_focus());
    await page.keyboard.type(options.command); await page.keyboard.press("Enter");
    if (options.settleMs) await page.waitForTimeout(options.settleMs);
    if (process.env.PICO8_ORACLE_SCREENSHOT) await page.screenshot({ path: process.env.PICO8_ORACLE_SCREENSHOT });
    const captured = await page.evaluate(async ({ frames, realtime }) => {
      const prngStateBefore = [window.Module.getValue(9246 * 4, "i32"), window.Module.getValue(9247 * 4, "i32")];
      const output = [];
      while (output.length < frames) {
        if (realtime && output.length) await new Promise(resolveFrame => requestAnimationFrame(resolveFrame));
        const count = Math.min(realtime ? 368 : 4096, frames - output.length);
        const pointer = window.Module._mix_0(count, count);
        for (let index = 0; index < count; index += 1) output.push(window.Module.getValue(pointer + index * 2, "i16"));
      }
      return {
        samples: output,
        synth_pitch_table: Array.from({ length: 13 }, (_, index) => window.Module.getValue(32000 + index * 4, "i32")),
        sfx_master_volume: window.Module.getValue(599468 * 4, "i32"),
        synth_state_i32: Array.from({ length: 24 }, (_, index) => window.Module.getValue(2931024 + 11556 + index * 4, "i32")),
        prng_state_before: prngStateBefore,
        prng_state_after: [window.Module.getValue(9246 * 4, "i32"), window.Module.getValue(9247 * 4, "i32")],
      };
    }, { frames: options.frames, realtime: options.realtime === "true" });
    const { samples } = captured;
    const pcm = int16Bytes(samples);
    const firstNonzero = samples.findIndex(sample => sample !== 0);
    const result = {
      schema: "pico8-web-runtime/audio-oracle/v1",
      target: verification.target,
      oracle_sha256: verification.sha256,
      shell_sha256: shellDigest,
      cart: cartPath.split("/").pop(),
      command: options.command,
      sfx: options.sfx ?? null,
      music: options.music ?? null,
      cart_sha256: createHash("sha256").update(cart).digest("hex"),
      sample_rate: 22050,
      audio_context_sample_rate: options.sampleRate,
      sample_format: "signed-int16-le",
      channels: 1,
      frames: samples.length,
      leading_silence_frames: firstNonzero < 0 ? samples.length : firstNonzero,
      capture_latency_frames: 184,
      settle_ms: options.settleMs,
      realtime_capture: options.realtime === "true",
      pcm_sha256: createHash("sha256").update(pcm).digest("hex"),
      pcm_base64: pcm.toString("base64"),
      min_sample: Math.min(...samples), max_sample: Math.max(...samples),
      synth_pitch_table: captured.synth_pitch_table,
      sfx_master_volume: captured.sfx_master_volume,
      synth_state_i32: captured.synth_state_i32,
      prng_state_before: captured.prng_state_before,
      prng_state_after: captured.prng_state_after,
      console_tail: consoleMessages.filter(message => !message.includes("loading url_str:")).slice(-20),
    };
    writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`);
    console.log(`${result.target}: ${result.frames} frames ${result.pcm_sha256} -> ${outputPath}`);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolveClose => local.server.close(resolveClose));
  }
}

main().catch(error => { console.error(error.stack || error); process.exit(1); });
