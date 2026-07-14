"use strict";

import { BrowserCompiler } from "./compiler-client.js";
import { Pico8Player } from "./player-sdk.js";
import {
  PALETTE,
  readMapCell,
  readSpritePixel,
  resourceSummary,
  writeMapCell,
  writeSpritePixel,
} from "./cart-format.js";

const STORAGE_KEY = "pico8-web-runtime.ide.project.v1";
const DEFAULT_SOURCE = `pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
function _draw()
 cls()
 print("hello from the browser IDE", 12, 58, 7)
end
`;

const elements = {
  status: document.querySelector("#status"),
  meta: document.querySelector("#project-meta"),
  files: document.querySelector("#file-list"),
  active: document.querySelector("#active-file"),
  dirty: document.querySelector("#dirty-mark"),
  source: document.querySelector("#source"),
  diagnostics: document.querySelector("#diagnostics"),
  log: document.querySelector("#runtime-log"),
  player: document.querySelector("#player"),
  compile: document.querySelector("#compile"),
  run: document.querySelector("#run"),
  restart: document.querySelector("#restart"),
  assetKind: document.querySelector("#asset-kind"),
  assetIndex: document.querySelector("#asset-index"),
  assetIndexLabel: document.querySelector("#asset-index-label"),
  assetColor: document.querySelector("#asset-color"),
  assetColorLabel: document.querySelector("#asset-color-label"),
  assetCanvas: document.querySelector("#asset-canvas"),
  assetSummary: document.querySelector("#asset-summary"),
  assetDirty: document.querySelector("#asset-dirty-mark"),
  exportCart: document.querySelector("#export-cart"),
};

function initialProject() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved && saved.files && typeof saved.files === "object") {
      return { files: saved.files, active: saved.active || Object.keys(saved.files)[0] };
    }
  } catch (error) {
    console.warn("ignoring invalid IDE project", error);
  }
  return { files: { "main.p8": DEFAULT_SOURCE }, active: "main.p8" };
}

const state = {
  ...initialProject(),
  dirty: false,
  compiler: null,
  player: null,
  lastCompile: null,
  assetDirty: false,
  busy: false,
};

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ files: state.files, active: state.active }));
}

function setStatus(message, error = false) {
  elements.status.textContent = message;
  elements.status.style.color = error ? "#ff9c9c" : "#9fe1ff";
}

function renderFiles() {
  elements.files.replaceChildren();
  for (const name of Object.keys(state.files).sort()) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `file-item${name === state.active ? " active" : ""}`;
    button.textContent = name;
    button.addEventListener("click", () => selectFile(name));
    elements.files.append(button);
  }
  elements.meta.textContent = `${Object.keys(state.files).length} file${Object.keys(state.files).length === 1 ? "" : "s"}`;
}

function selectFile(name) {
  if (!Object.hasOwn(state.files, name)) return;
  state.active = name;
  state.dirty = false;
  state.lastCompile = null;
  state.assetDirty = false;
  elements.active.textContent = name;
  elements.source.value = state.files[name];
  elements.dirty.textContent = "";
  elements.assetDirty.textContent = "";
  elements.exportCart.disabled = true;
  renderFiles();
  renderAssets();
  persist();
}

function setBusy(busy) {
  state.busy = busy;
  for (const button of [elements.compile, elements.run, document.querySelector("#new-file"), document.querySelector("#import-file")]) button.disabled = busy;
}

function showDiagnostic(text, error = false) {
  elements.diagnostics.textContent = text;
  elements.diagnostics.style.color = error ? "#ff9c9c" : "#9fe1b2";
}

function sourceBytes() {
  state.files[state.active] = elements.source.value;
  persist();
  return new TextEncoder().encode(elements.source.value);
}

function selectedNumber() {
  const value = Number(elements.assetIndex.value);
  return Number.isInteger(value) ? value : 0;
}

function drawSprite(payload) {
  const ctx = elements.assetCanvas.getContext("2d");
  const sprite = selectedNumber();
  const spriteX = (sprite & 15) * 8;
  const spriteY = (sprite >> 4) * 8;
  ctx.clearRect(0, 0, 128, 128);
  for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) {
    ctx.fillStyle = PALETTE[readSpritePixel(payload, spriteX + x, spriteY + y)];
    ctx.fillRect(x * 16, y * 16, 16, 16);
  }
  ctx.strokeStyle = "rgba(255,255,255,.15)";
  for (let n = 0; n <= 8; n += 1) {
    ctx.beginPath(); ctx.moveTo(n * 16, 0); ctx.lineTo(n * 16, 128); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, n * 16); ctx.lineTo(128, n * 16); ctx.stroke();
  }
}

function drawMap(payload) {
  const ctx = elements.assetCanvas.getContext("2d");
  const tile = selectedNumber() & 0xff;
  ctx.clearRect(0, 0, 128, 128);
  for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) {
    const value = readMapCell(payload, x, y);
    ctx.fillStyle = PALETTE[(value + (value >> 4)) & 15];
    ctx.fillRect(x * 8, y * 8, 8, 8);
    if (value === tile) { ctx.strokeStyle = "#fff"; ctx.strokeRect(x * 8 + 1, y * 8 + 1, 6, 6); }
  }
  ctx.strokeStyle = "rgba(255,255,255,.18)";
  for (let n = 0; n <= 16; n += 1) {
    ctx.beginPath(); ctx.moveTo(n * 8, 0); ctx.lineTo(n * 8, 128); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, n * 8); ctx.lineTo(128, n * 8); ctx.stroke();
  }
}

function renderAssets() {
  const compiled = state.lastCompile;
  const ctx = elements.assetCanvas.getContext("2d");
  if (!compiled) {
    elements.assetSummary.textContent = "Compile a cart to inspect resources.";
    elements.exportCart.disabled = true;
    ctx.clearRect(0, 0, 128, 128);
    return;
  }
  elements.exportCart.disabled = false;
  const summary = resourceSummary(compiled.payload);
  elements.assetSummary.textContent = `${JSON.stringify(summary, null, 2)}\n` +
    (state.assetDirty ? "Direct resource edits are included in the next Run/export." : "Resource view is read-only until you click the canvas.");
  const kind = elements.assetKind.value;
  elements.assetIndexLabel.firstChild.textContent = kind === "sprite" ? "Sprite " : "Map tile ";
  elements.assetColorLabel.hidden = kind !== "sprite";
  if (kind === "sprite") drawSprite(compiled.payload); else drawMap(compiled.payload);
}

function editAsset(event) {
  if (!state.lastCompile || state.busy) return;
  const rect = elements.assetCanvas.getBoundingClientRect();
  const x = Math.max(0, Math.min(127, Math.floor((event.clientX - rect.left) * 128 / rect.width)));
  const y = Math.max(0, Math.min(127, Math.floor((event.clientY - rect.top) * 128 / rect.height)));
  if (elements.assetKind.value === "sprite") {
    const sprite = selectedNumber();
    writeSpritePixel(state.lastCompile.payload, (sprite & 15) * 8 + Math.floor(x / 16), (sprite >> 4) * 8 + Math.floor(y / 16), Number(elements.assetColor.value));
  } else {
    writeMapCell(state.lastCompile.payload, x >> 3, y >> 3, selectedNumber());
  }
  state.assetDirty = true;
  elements.assetDirty.textContent = "●";
  setStatus("Asset changed — Run uses the edited payload");
  renderAssets();
  window.__pico8Ide.lastCompile = state.lastCompile;
}

function exportCart() {
  if (!state.lastCompile) return setStatus("Compile a cart before exporting", true);
  const blob = new Blob([state.lastCompile.payload], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${state.lastCompile.filename.replace(/\.p8$/i, "")}.cart`;
  link.click();
  URL.revokeObjectURL(url);
  setStatus(`Exported ${link.download}`);
}

async function ensureCompiler() {
  if (!state.compiler) state.compiler = new BrowserCompiler("compiler-worker.js");
  return state.compiler.ready;
}

async function compile() {
  if (state.busy) return null;
  setBusy(true);
  try {
    sourceBytes();
    setStatus("Compiling in browser worker…");
    await ensureCompiler();
    const result = await state.compiler.compile(
      Object.fromEntries(Object.entries(state.files).map(([name, source]) => [name, new TextEncoder().encode(source)])),
      state.active,
    );
    state.lastCompile = { payload: new Uint8Array(result.payload), manifest: result.manifest, filename: result.filename };
    state.assetDirty = false;
    showDiagnostic(JSON.stringify({
      official_cli_invoked: result.official_cli_invoked,
      code_encoding: result.manifest.code?.encoding,
      code_bytes: result.manifest.code?.encoded_length,
      cart_bytes: result.payload.byteLength,
      compressed: result.manifest.code?.encoding === "pxa",
      source_files: Object.keys(state.files),
    }, null, 2));
    setStatus(`Compiled ${result.filename} — ${result.payload.byteLength} byte payload`);
    window.__pico8Ide.lastCompile = state.lastCompile;
    renderAssets();
    return state.lastCompile;
  } catch (error) {
    showDiagnostic(error.stack || String(error), true);
    setStatus("Compile failed", true);
    throw error;
  } finally {
    setBusy(false);
  }
}

async function run() {
  if (state.busy) return;
  let ownsBusy = false;
  try {
    const compiled = state.lastCompile || await compile();
    if (!compiled) return;
    setBusy(true);
    ownsBusy = true;
    if (!state.player) state.player = new Pico8Player(elements.player, { shellUrl: "index.html" });
    setStatus("Creating a fresh PICO-8 VM…");
    await state.player.load(compiled.payload, { filename: compiled.filename });
    state.player.start();
    elements.restart.disabled = false;
    setStatus(`Started ${compiled.filename}; waiting for runtime…`);
  } catch (error) {
    showDiagnostic(error.stack || String(error), true);
    setStatus("Run failed", true);
  } finally {
    if (ownsBusy) setBusy(false);
  }
}

function addFile() {
  let name = prompt("New source filename", "lib.p8");
  if (!name) return;
  name = name.replace(/[\\/\r\n]/g, "_");
  if (!name.endsWith(".p8")) name += ".p8";
  if (Object.hasOwn(state.files, name)) return setStatus(`${name} already exists`, true);
  state.files[name] = "__lua__\n";
  selectFile(name);
}

async function importFile(file) {
  if (!file) return;
  const name = file.name.replace(/[\\/\r\n]/g, "_");
  if (!name.toLowerCase().endsWith(".p8")) return setStatus("Only plain .p8 source files are supported", true);
  state.files[name] = await file.text();
  selectFile(name);
  setStatus(`Imported ${name}`);
}

function exportFile() {
  sourceBytes();
  const blob = new Blob([state.files[state.active]], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = state.active;
  link.click();
  URL.revokeObjectURL(url);
  setStatus(`Exported ${state.active}`);
}

elements.source.addEventListener("input", () => {
  state.files[state.active] = elements.source.value;
  state.dirty = true;
  state.lastCompile = null;
  state.assetDirty = false;
  elements.dirty.textContent = "●";
  elements.assetDirty.textContent = "";
  elements.exportCart.disabled = true;
  renderAssets();
  setStatus("Source changed — compile required");
  persist();
});
document.querySelector("#new-file").addEventListener("click", addFile);
document.querySelector("#import-file").addEventListener("click", () => document.querySelector("#file-input").click());
document.querySelector("#file-input").addEventListener("change", event => importFile(event.target.files[0]));
document.querySelector("#export-file").addEventListener("click", exportFile);
elements.exportCart.addEventListener("click", exportCart);
elements.assetKind.addEventListener("change", renderAssets);
elements.assetIndex.addEventListener("input", renderAssets);
elements.assetColor.addEventListener("change", renderAssets);
elements.assetCanvas.addEventListener("click", editAsset);
elements.compile.addEventListener("click", () => compile().catch(() => {}));
elements.run.addEventListener("click", () => run());
elements.restart.addEventListener("click", () => {
  try { state.player?.restart(); setStatus("Restart requested"); } catch (error) { setStatus(error.message, true); }
});

renderFiles();
for (const [index, colour] of PALETTE.entries()) {
  const option = document.createElement("option");
  option.value = String(index);
  option.textContent = `${index}: ${colour}`;
  option.style.backgroundColor = colour;
  elements.assetColor.append(option);
}
selectFile(state.active);
state.compiler = new BrowserCompiler("compiler-worker.js");
state.compiler.ready.then(info => setStatus(`Browser compiler ready (Pyodide ${info.pyodide})`)).catch(error => setStatus(`Compiler unavailable: ${error.message}`, true));
state.player = new Pico8Player(elements.player, { shellUrl: "index.html" });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("service-worker.js", { scope: "./" }).catch(error => console.warn("offline shell unavailable", error));
for (const [type, handler] of [["started", event => setStatus(`VM started (${event.detail.filename})`)], ["running", event => setStatus(`Running ${event.detail.filename}`)], ["log", event => { elements.log.textContent = `${elements.log.textContent}${event.detail.message}\n`.slice(-6000); }], ["error", event => setStatus(event.detail.message, true)]]) state.player.addEventListener(type, handler);

window.__pico8Ide = {
  state,
  compile,
  run,
  snapshot: () => ({ active: state.active, source: state.files[state.active], compiled: Boolean(state.lastCompile), status: elements.status.textContent }),
};
