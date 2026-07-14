"use strict";

import { BrowserCompiler } from "./compiler-client.js";
import { Pico8Player } from "./player-sdk.js";
import { decodeP8Png, encodeP8Png } from "./p8-png.js";
import {
  loadProject,
  makeProjectArchive,
  mergeProjects,
  projectStorageInfo,
  readProjectArchive,
  saveProject,
} from "./project-store.js";
import {
  PALETTE,
  readFlag,
  readMapCell,
  readMusicCell,
  readSfxInfo,
  readSfxNote,
  readSpritePixel,
  resourceSummary,
  writeFlag,
  writeMapCell,
  writeMusicCell,
  writeSfxInfo,
  writeSfxNote,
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
  assetSecondary: document.querySelector("#asset-secondary"),
  assetSecondaryLabel: document.querySelector("#asset-secondary-label"),
  assetValue: document.querySelector("#asset-value"),
  assetValueLabel: document.querySelector("#asset-value-label"),
  assetInfoLabel: document.querySelector("#asset-info-label"),
  assetInfoIndex: document.querySelector("#asset-info-index"),
  assetInfoValueLabel: document.querySelector("#asset-info-value-label"),
  assetInfoValue: document.querySelector("#asset-info-value"),
  assetCanvas: document.querySelector("#asset-canvas"),
  assetSummary: document.querySelector("#asset-summary"),
  assetDirty: document.querySelector("#asset-dirty-mark"),
  exportCart: document.querySelector("#export-cart"),
  exportPng: document.querySelector("#export-png"),
  exportProject: document.querySelector("#export-project"),
  importProject: document.querySelector("#import-project"),
  projectInput: document.querySelector("#project-input"),
  projectImportMode: document.querySelector("#project-import-mode"),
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
  importedPayload: false,
  busy: false,
};

function persist() {
  // Keep the old key as a recovery/migration path, then write the canonical
  // project record to IndexedDB without blocking editing or compilation.
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ files: state.files, active: state.active })); } catch {}
  void saveProject({ files: state.files, active: state.active }).catch(error => console.warn("project persistence failed", error));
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
  state.importedPayload = false;
  elements.active.textContent = name;
  elements.source.value = state.files[name];
  elements.dirty.textContent = "";
  elements.assetDirty.textContent = "";
  elements.exportCart.disabled = true;
  elements.exportPng.disabled = true;
  elements.exportPng.disabled = true;
  renderFiles();
  renderAssets();
  persist();
}

function setBusy(busy) {
  state.busy = busy;
  for (const button of [elements.compile, elements.run, elements.exportProject, elements.importProject, document.querySelector("#new-file"), document.querySelector("#import-file")]) button.disabled = busy;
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

function drawFlags(payload) {
  const ctx = elements.assetCanvas.getContext("2d");
  const selected = selectedNumber() & 0xff;
  const plane = Number(elements.assetSecondary.value) || 0;
  ctx.clearRect(0, 0, 128, 128);
  for (let tile = 0; tile < 256; tile += 1) {
    const x = tile & 15;
    const y = tile >> 4;
    const value = readFlag(payload, tile, plane);
    ctx.fillStyle = value ? PALETTE[(value + tile) & 15] : "#0b1118";
    ctx.fillRect(x * 8, y * 8, 8, 8);
    if (tile === selected) { ctx.strokeStyle = "#fff"; ctx.strokeRect(x * 8 + 1, y * 8 + 1, 6, 6); }
  }
  ctx.strokeStyle = "rgba(255,255,255,.18)";
  for (let n = 0; n <= 16; n += 1) { ctx.beginPath(); ctx.moveTo(n * 8, 0); ctx.lineTo(n * 8, 128); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, n * 8); ctx.lineTo(128, n * 8); ctx.stroke(); }
}

function drawMusic(payload) {
  const ctx = elements.assetCanvas.getContext("2d");
  const selected = Math.max(0, Math.min(63, selectedNumber()));
  const channel = Math.max(0, Math.min(3, Number(elements.assetSecondary.value) || 0));
  ctx.clearRect(0, 0, 128, 128);
  for (let pattern = 0; pattern < 64; pattern += 1) for (let ch = 0; ch < 4; ch += 1) {
    const value = readMusicCell(payload, pattern, ch);
    ctx.fillStyle = PALETTE[(value + ch * 3) & 15];
    ctx.fillRect(ch * 32, pattern * 2, 32, 2);
    if (pattern === selected && ch === channel) { ctx.strokeStyle = "#fff"; ctx.strokeRect(ch * 32 + 1, pattern * 2 + 1, 30, 1); }
  }
}

function drawSfx(payload) {
  const ctx = elements.assetCanvas.getContext("2d");
  const sound = Math.max(0, Math.min(63, selectedNumber()));
  const selectedNote = Math.max(0, Math.min(31, Number(elements.assetSecondary.value) || 0));
  ctx.clearRect(0, 0, 128, 128);
  for (let note = 0; note < 32; note += 1) {
    const value = readSfxNote(payload, sound, note);
    const height = Math.max(1, Math.round(((value & 0xffff) / 0xffff) * 120));
    ctx.fillStyle = PALETTE[(note + (value >> 8)) & 15];
    ctx.fillRect(note * 4, 128 - height, 3, height);
    if (note === selectedNote) { ctx.strokeStyle = "#fff"; ctx.strokeRect(note * 4, 1, 3, 126); }
  }
}

function selectionLabel(kind) {
  if (kind === "sprite") return "Sprite ";
  if (kind === "map") return "Map tile ";
  if (kind === "flags") return "Tile ";
  if (kind === "music") return "Pattern ";
  return "Sound ";
}

function renderAssets() {
  const compiled = state.lastCompile;
  const ctx = elements.assetCanvas.getContext("2d");
  if (!compiled) {
    elements.assetSummary.textContent = "Compile a cart to inspect resources.";
    elements.exportCart.disabled = true;
    elements.exportPng.disabled = true;
    ctx.clearRect(0, 0, 128, 128);
    return;
  }
  elements.exportCart.disabled = false;
  elements.exportPng.disabled = false;
  const summary = resourceSummary(compiled.payload);
  const kind = elements.assetKind.value;
  elements.assetIndexLabel.firstChild.textContent = selectionLabel(kind);
  elements.assetColorLabel.hidden = kind !== "sprite";
  elements.assetSecondaryLabel.hidden = !["flags", "music", "sfx"].includes(kind);
  elements.assetValueLabel.hidden = !["flags", "music", "sfx"].includes(kind);
  elements.assetSecondaryLabel.firstChild.textContent = kind === "flags" ? "Plane " : kind === "music" ? "Channel " : "Note ";
  elements.assetSecondary.max = kind === "flags" ? "1" : kind === "music" ? "3" : "31";
  elements.assetValue.max = kind === "sfx" ? "65535" : "255";
  elements.assetInfoLabel.hidden = kind !== "sfx";
  elements.assetInfoValueLabel.hidden = kind !== "sfx";
  if (kind === "flags") elements.assetValue.value = String(readFlag(compiled.payload, selectedNumber() & 0xff, Number(elements.assetSecondary.value) || 0));
  else if (kind === "music") elements.assetValue.value = String(readMusicCell(compiled.payload, selectedNumber() & 63, Number(elements.assetSecondary.value) || 0));
  else if (kind === "sfx") {
    elements.assetValue.value = String(readSfxNote(compiled.payload, selectedNumber() & 63, Number(elements.assetSecondary.value) || 0));
    elements.assetInfoValue.value = String(readSfxInfo(compiled.payload, selectedNumber() & 63, Number(elements.assetInfoIndex.value) || 0));
  }
  const selection = kind === "flags"
    ? `selected flag value: ${readFlag(compiled.payload, selectedNumber() & 0xff, Number(elements.assetSecondary.value) || 0)}`
    : kind === "music"
      ? `selected music value: ${readMusicCell(compiled.payload, selectedNumber() & 63, Number(elements.assetSecondary.value) || 0)}`
      : kind === "sfx"
        ? `selected sfx note: ${readSfxNote(compiled.payload, selectedNumber() & 63, Number(elements.assetSecondary.value) || 0)}; info=${[0, 1, 2, 3].map(index => readSfxInfo(compiled.payload, selectedNumber() & 63, index)).join(",")}`
        : "";
  elements.assetSummary.textContent = `${JSON.stringify(summary, null, 2)}\n${selection}\n` +
    (state.assetDirty ? "Direct resource edits are included in the next Run/export." : "Resource view is read-only until you click the canvas.");
  if (kind === "sprite") drawSprite(compiled.payload);
  else if (kind === "map") drawMap(compiled.payload);
  else if (kind === "flags") drawFlags(compiled.payload);
  else if (kind === "music") drawMusic(compiled.payload);
  else drawSfx(compiled.payload);
}

function applyAssetField() {
  if (!state.lastCompile || state.busy) return;
  const kind = elements.assetKind.value;
  const index = selectedNumber();
  const secondary = Number(elements.assetSecondary.value) || 0;
  const value = Number(elements.assetValue.value) || 0;
  try {
    if (kind === "flags") writeFlag(state.lastCompile.payload, index & 0xff, value, secondary);
    else if (kind === "music") writeMusicCell(state.lastCompile.payload, index & 63, secondary, value);
    else if (kind === "sfx") writeSfxNote(state.lastCompile.payload, index & 63, secondary, value);
    else return;
    state.assetDirty = true;
    elements.assetDirty.textContent = "●";
    setStatus("Asset changed — Run uses the edited payload");
    window.__pico8Ide.lastCompile = state.lastCompile;
    renderAssets();
  } catch (error) { setStatus(error.message, true); }
}

function applySfxInfoField() {
  if (!state.lastCompile || state.busy || elements.assetKind.value !== "sfx") return;
  try {
    writeSfxInfo(
      state.lastCompile.payload,
      selectedNumber() & 63,
      Number(elements.assetInfoIndex.value) || 0,
      Number(elements.assetInfoValue.value) || 0,
    );
    state.assetDirty = true;
    elements.assetDirty.textContent = "●";
    setStatus("Asset changed — Run uses the edited payload");
    window.__pico8Ide.lastCompile = state.lastCompile;
    renderAssets();
  } catch (error) { setStatus(error.message, true); }
}

function editAsset(event) {
  if (!state.lastCompile || state.busy) return;
  const rect = elements.assetCanvas.getBoundingClientRect();
  const x = Math.max(0, Math.min(127, Math.floor((event.clientX - rect.left) * 128 / rect.width)));
  const y = Math.max(0, Math.min(127, Math.floor((event.clientY - rect.top) * 128 / rect.height)));
  if (elements.assetKind.value === "sprite") {
    const sprite = selectedNumber();
    writeSpritePixel(state.lastCompile.payload, (sprite & 15) * 8 + Math.floor(x / 16), (sprite >> 4) * 8 + Math.floor(y / 16), Number(elements.assetColor.value));
  } else if (elements.assetKind.value === "map") {
    writeMapCell(state.lastCompile.payload, x >> 3, y >> 3, selectedNumber());
  } else if (elements.assetKind.value === "flags") {
    elements.assetIndex.value = String((y >> 3) * 16 + (x >> 3));
    elements.assetValue.value = String(readFlag(state.lastCompile.payload, Number(elements.assetIndex.value), Number(elements.assetSecondary.value) || 0));
    renderAssets();
    return;
  } else if (elements.assetKind.value === "music") {
    const pattern = Math.max(0, Math.min(63, Math.floor(y / 2)));
    const channel = Math.max(0, Math.min(3, Math.floor(x / 32)));
    elements.assetIndex.value = String(pattern);
    elements.assetSecondary.value = String(channel);
    elements.assetValue.value = String(readMusicCell(state.lastCompile.payload, pattern, channel));
    renderAssets();
    return;
  } else {
    const sound = selectedNumber() & 63;
    const note = Math.max(0, Math.min(31, Math.floor(x / 4)));
    elements.assetSecondary.value = String(note);
    elements.assetValue.value = String(readSfxNote(state.lastCompile.payload, sound, note));
    renderAssets();
    return;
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

async function exportPng() {
  if (!state.lastCompile) return setStatus("Compile or import a cart before exporting", true);
  try {
    const blob = await encodeP8Png(state.lastCompile.payload);
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${state.lastCompile.filename.replace(/\.p8(?:\.png)?$/i, "")}.p8.png`;
    link.click();
    URL.revokeObjectURL(url);
    setStatus(`Exported ${link.download} (payload + blank label/trailer)`);
  } catch (error) {
    setStatus(`PNG export failed: ${error.message}`, true);
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
  return filename;
}

function exportProject() {
  try {
    sourceBytes();
    const blob = makeProjectArchive({ files: state.files, active: state.active }, {
      payload: state.lastCompile?.payload,
      payloadFilename: state.lastCompile?.filename,
      payloadSource: state.importedPayload ? "p8.png" : state.assetDirty ? "resource-edit" : "compiled",
    });
    const filename = downloadBlob(blob, `${state.active.replace(/\.p8$/i, "") || "project"}.p8proj.json`);
    setStatus(`Exported project archive ${filename}`);
  } catch (error) {
    setStatus(`Project export failed: ${error.message}`, true);
  }
}

async function importProject(file) {
  if (!file) return;
  try {
    const result = await readProjectArchive(file);
    const mode = elements.projectImportMode?.value || "replace";
    const mergeMode = mode.startsWith("merge-");
    const conflict = mode === "merge-replace" ? "replace" : mode === "merge-keep" ? "keep" : "rename";
    const merged = mergeMode ? mergeProjects({ files: state.files, active: state.active }, result.project, { conflict }) : null;
    state.files = merged?.project.files || result.project.files;
    state.active = merged?.project.active || result.project.active;
    state.dirty = false;
    const payload = result.payload || (mergeMode ? state.lastCompile?.payload : null);
    state.lastCompile = payload ? {
      payload,
      filename: result.payloadFilename || state.lastCompile?.filename || `${state.active}.p8`,
      manifest: { source_format: "p8proj.json", official_cli_invoked: false, payload_size: payload.byteLength },
    } : null;
    state.importedPayload = Boolean(result.payload) || (mergeMode && state.importedPayload);
    state.assetDirty = false;
    elements.active.textContent = state.active;
    elements.source.value = state.files[state.active];
    elements.dirty.textContent = "";
    elements.assetDirty.textContent = "";
    renderFiles();
    renderAssets();
    persist();
    if (result.payload) showDiagnostic("Project archive restored source files and a payload-only cart; source/PXA provenance is preserved as metadata only.");
    else if (mergeMode && state.lastCompile) showDiagnostic("Project archive merged source files; the current compiled payload was retained because the incoming archive had none.");
    else showDiagnostic("Project archive restored source files; compile before Run.");
    const migration = result.migratedFromVersion ? ` (migrated v${result.migratedFromVersion}→v${result.archiveVersion + 1})` : "";
    const mergeSummary = merged?.conflicts.length ? `; ${merged.conflicts.length} conflict(s), ${merged.renames.length} renamed` : "";
    setStatus(`Imported project ${file.name}${migration}${mergeMode ? ` [${conflict}]${mergeSummary}` : ""}`);
  } catch (error) {
    setStatus(`Project import failed: ${error.message}`, true);
  } finally {
    if (elements.projectInput) elements.projectInput.value = "";
  }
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
    state.importedPayload = false;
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
  if (name.toLowerCase().endsWith(".p8.png") || file.type === "image/png") {
    try {
      const payload = await decodeP8Png(file);
      const sourceName = name.replace(/\.p8\.png$/i, ".p8");
      state.active = sourceName;
      state.files[sourceName] = `-- imported ${name}; PNG carts do not contain recoverable source text\n`;
      state.lastCompile = {
        payload,
        filename: name,
        manifest: { source_format: "p8.png", official_cli_invoked: false, payload_size: payload.byteLength },
      };
      state.importedPayload = true;
      state.dirty = false;
      state.assetDirty = false;
      elements.active.textContent = sourceName;
      elements.source.value = state.files[sourceName];
      elements.dirty.textContent = "";
      elements.assetDirty.textContent = "";
      renderFiles();
      renderAssets();
      persist();
      showDiagnostic("Imported .p8.png payload; source text is not recoverable from the PNG container.");
      setStatus(`Imported ${name} — payload ready to Run/export`);
    } catch (error) {
      setStatus(`PNG import failed: ${error.message}`, true);
    }
    return;
  }
  if (!name.toLowerCase().endsWith(".p8")) return setStatus("Only .p8 source or .p8.png cart files are supported", true);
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
  state.importedPayload = false;
  state.assetDirty = false;
  elements.dirty.textContent = "●";
  elements.assetDirty.textContent = "";
  elements.exportCart.disabled = true;
  elements.exportPng.disabled = true;
  renderAssets();
  setStatus("Source changed — compile required");
  persist();
});
document.querySelector("#new-file").addEventListener("click", addFile);
document.querySelector("#import-file").addEventListener("click", () => document.querySelector("#file-input").click());
document.querySelector("#file-input").addEventListener("change", event => importFile(event.target.files[0]));
document.querySelector("#export-file").addEventListener("click", exportFile);
elements.exportCart.addEventListener("click", exportCart);
elements.exportPng.addEventListener("click", () => { void exportPng(); });
elements.exportProject.addEventListener("click", exportProject);
elements.importProject.addEventListener("click", () => elements.projectInput.click());
elements.projectInput.addEventListener("change", event => { void importProject(event.target.files[0]); });
elements.assetKind.addEventListener("change", renderAssets);
elements.assetIndex.addEventListener("input", renderAssets);
elements.assetColor.addEventListener("change", renderAssets);
elements.assetSecondary.addEventListener("input", applyAssetField);
elements.assetValue.addEventListener("input", applyAssetField);
elements.assetInfoIndex.addEventListener("input", renderAssets);
elements.assetInfoValue.addEventListener("input", applySfxInfoField);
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
  exportProject,
  importProject,
  storageInfo: projectStorageInfo,
  snapshot: () => ({ active: state.active, source: state.files[state.active], compiled: Boolean(state.lastCompile), status: elements.status.textContent }),
};

// Hydrate IndexedDB after the first paint.  The synchronous localStorage read
// above keeps the IDE usable during migration and provides an offline fallback.
void loadProject().then(project => {
  if (!project) return;
  state.files = project.files;
  state.active = project.active;
  selectFile(state.active);
  setStatus(`Project restored from ${projectStorageInfo().backend}`);
}).catch(error => console.warn("project hydration failed", error));
