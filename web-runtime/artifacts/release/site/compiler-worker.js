"use strict";

// The worker keeps Python and the compiler off the UI thread.  The default is a
// same-origin, pinned Pyodide bundle.  `compiler-worker.js?pyodide=cdn` is an
// explicit diagnostic fallback for environments that cannot serve the bundle.
const PYODIDE_VERSION = "0.26.2";
const workerUrl = new URL(self.location.href);
const useCdn = workerUrl.searchParams.get("pyodide") === "cdn";
const PYODIDE_INDEX = useCdn
  ? `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`
  : new URL(`./compiler/pyodide/${PYODIDE_VERSION}/`, self.location.href).href;
importScripts(`${PYODIDE_INDEX}pyodide.js`);

let pyodide;
let ready;
let compileQueue = Promise.resolve();

function send(message, transfer = []) {
  self.postMessage(message, transfer);
}

function safeName(name) {
  if (typeof name !== "string" || !name || name.length > 256) {
    throw new Error(`invalid source filename: ${String(name)}`);
  }
  const normalized = name.replaceAll("\\", "/");
  if (normalized.startsWith("/") || normalized.split("/").includes("..")) {
    throw new Error(`unsafe source filename: ${name}`);
  }
  if (normalized.split("/").some(part => !part || part === ".")) {
    throw new Error(`invalid source filename: ${name}`);
  }
  return normalized;
}

async function init() {
  send({ type: "progress", value: 10, message: "loading Pyodide" });
  pyodide = await loadPyodide({ indexURL: PYODIDE_INDEX, fullStdLib: false });
  send({ type: "progress", value: 45, message: "loading compiler archive" });
  const response = await fetch("compiler/shrinko8-runtime.zip", { cache: "no-store" });
  if (!response.ok) throw new Error(`compiler archive HTTP ${response.status}`);
  try { pyodide.FS.mkdir("/compiler"); } catch (_) { /* already exists */ }
  await pyodide.unpackArchive(await response.arrayBuffer(), "zip", { extractDir: "/compiler" });
  await pyodide.runPythonAsync(`
import sys
if "/compiler/scripts" not in sys.path:
    sys.path.insert(0, "/compiler/scripts")
from compile_p8 import compile_p8
`);
  send({
    type: "ready",
    pyodide: PYODIDE_VERSION,
    pyodide_mode: useCdn ? "cdn" : "local",
    pyodide_index: PYODIDE_INDEX,
    value: 100,
  });
}

ready = init().catch(error => {
  send({ type: "error", error: error?.stack || String(error) });
  throw error;
});

async function compile(request) {
  await ready;
  if (!request || typeof request !== "object") throw new Error("compile request must be an object");
  const files = request.files;
  if (!files || typeof files !== "object") throw new Error("compile request needs files");
  const names = Object.keys(files);
  if (names.length === 0 || names.length > 256) throw new Error("source file count must be 1..256");

  const root = "/workspace";
  // A worker is long-lived, so a fixed workspace must be cleared before every
  // request.  Otherwise an include omitted by the next project could resolve
  // against a stale file left behind by an earlier compile.  Keep this inside
  // the worker rather than relying on the UI to serialize or sanitize projects.
  await pyodide.runPythonAsync(`
import shutil
from pathlib import Path
shutil.rmtree("${root}", ignore_errors=True)
Path("${root}").mkdir(parents=True, exist_ok=True)
`);
  const written = [];
  const normalizedNames = new Set();
  let total = 0;
  for (const rawName of names) {
    const name = safeName(rawName);
    if (normalizedNames.has(name)) throw new Error(`duplicate normalized source filename: ${name}`);
    normalizedNames.add(name);
    const bytes = new Uint8Array(files[rawName]);
    if (bytes.byteLength > 2 * 1024 * 1024) throw new Error(`${name} exceeds 2 MiB`);
    total += bytes.byteLength;
    if (total > 8 * 1024 * 1024) throw new Error("project exceeds 8 MiB");
    const path = `${root}/${name}`;
    const parent = path.slice(0, path.lastIndexOf("/"));
    if (parent !== root) pyodide.FS.mkdirTree(parent);
    pyodide.FS.writeFile(path, bytes);
    written.push({ name, path });
  }

  const main = safeName(request.main || names.find(name => name.toLowerCase().endsWith(".p8")) || "");
  if (!written.some(file => file.name === main)) throw new Error(`main file not found: ${main}`);
  const output = `${root}/compiled.cart`;
  pyodide.globals.set("_browser_source", `${root}/${main}`);
  pyodide.globals.set("_browser_output", output);
  pyodide.globals.set("_browser_force_compress", Boolean(request.forceCompress));
  const manifest = await pyodide.runPythonAsync(`
import json
from pathlib import Path
_browser_manifest = compile_p8(
    Path(_browser_source),
    Path(_browser_output),
    force_compress=_browser_force_compress,
)
json.dumps(_browser_manifest, sort_keys=True)
`);
  const payload = pyodide.FS.readFile(output);
  const manifestObject = JSON.parse(manifest);
  send({
    type: "result",
    id: request.id,
    filename: main.split("/").pop(),
    payload,
    manifest: manifestObject,
    official_cli_invoked: false,
  }, [payload.buffer]);
}

function enqueueCompile(request) {
  // BrowserCompiler may issue multiple requests while the user is editing.
  // Serializing them makes workspace cleanup and Pyodide FS mutations atomic
  // from the caller's point of view, while allowing a failed request to leave
  // the queue usable for subsequent compiles.
  compileQueue = compileQueue
    .then(() => compile(request))
    .catch(error => send({
      type: "error",
      id: request?.id,
      error: error?.stack || String(error),
    }));
}

self.onmessage = event => {
  const request = event.data;
  if (!request || request.type !== "compile") return;
  enqueueCompile(request);
};
