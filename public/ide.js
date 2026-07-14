"use strict";

import { BrowserCompiler } from "./compiler-client.js";
import { Pico8Player } from "./player-sdk.js";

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
  elements.active.textContent = name;
  elements.source.value = state.files[name];
  elements.dirty.textContent = "";
  renderFiles();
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
  setBusy(true);
  try {
    const compiled = state.lastCompile || await compile();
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
    setBusy(false);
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
  elements.dirty.textContent = "●";
  persist();
});
document.querySelector("#new-file").addEventListener("click", addFile);
document.querySelector("#import-file").addEventListener("click", () => document.querySelector("#file-input").click());
document.querySelector("#file-input").addEventListener("change", event => importFile(event.target.files[0]));
document.querySelector("#export-file").addEventListener("click", exportFile);
elements.compile.addEventListener("click", () => compile().catch(() => {}));
elements.run.addEventListener("click", () => run());
elements.restart.addEventListener("click", () => {
  try { state.player?.restart(); setStatus("Restart requested"); } catch (error) { setStatus(error.message, true); }
});

renderFiles();
selectFile(state.active);
state.compiler = new BrowserCompiler("compiler-worker.js");
state.compiler.ready.then(info => setStatus(`Browser compiler ready (Pyodide ${info.pyodide})`)).catch(error => setStatus(`Compiler unavailable: ${error.message}`, true));
state.player = new Pico8Player(elements.player, { shellUrl: "index.html" });
for (const [type, handler] of [["started", event => setStatus(`VM started (${event.detail.filename})`)], ["running", event => setStatus(`Running ${event.detail.filename}`)], ["log", event => { elements.log.textContent = `${elements.log.textContent}${event.detail.message}\n`.slice(-6000); }], ["error", event => setStatus(event.detail.message, true)]]) state.player.addEventListener(type, handler);

window.__pico8Ide = {
  state,
  compile,
  run,
  snapshot: () => ({ active: state.active, source: state.files[state.active], compiled: Boolean(state.lastCompile), status: elements.status.textContent }),
};
