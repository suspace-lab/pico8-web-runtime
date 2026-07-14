"use strict";

// Small, dependency-free project store used by the browser IDE.  The archive is
// JSON on purpose: it is inspectable, deterministic, and does not pretend to be
// a ZIP/PICO-8 cart container.  Source files remain UTF-8 text; an optional
// payload is base64 so imported/edited resource carts can round-trip too.

export const PROJECT_SCHEMA = "pico8-web-runtime.project";
export const PROJECT_VERSION = 2;
export const SUPPORTED_PROJECT_VERSIONS = Object.freeze([1, PROJECT_VERSION]);
export const DEFAULT_PROJECT_KEY = "default";

const DB_NAME = "pico8-web-runtime.ide";
const DB_VERSION = 1;
const STORE_NAME = "projects";
const LEGACY_STORAGE_KEY = "pico8-web-runtime.ide.project.v1";
const MAX_FILES = 64;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_PAYLOAD_BYTES = 0x8000;

function safeName(value, fallback = "main.p8") {
  const name = String(value || fallback).replace(/[\\/\r\n\0]/g, "_").trim();
  if (!name || name === "." || name === ".." || name.length > 128) throw new Error("invalid project filename");
  return name;
}

function asFiles(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("project files must be an object");
  const entries = Object.entries(value);
  if (entries.length < 1 || entries.length > MAX_FILES) throw new Error(`project must contain 1..${MAX_FILES} files`);
  const files = {};
  for (const [rawName, rawSource] of entries) {
    const name = safeName(rawName);
    const source = String(rawSource ?? "");
    if (new TextEncoder().encode(source).byteLength > MAX_FILE_BYTES) throw new Error(`project file too large: ${name}`);
    files[name] = source;
  }
  return files;
}

export function normalizeProject(value) {
  const files = asFiles(value?.files);
  const active = safeName(value?.active || Object.keys(files)[0]);
  if (!Object.hasOwn(files, active)) throw new Error(`active file not found: ${active}`);
  return { files, active };
}

function openDatabase() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB open failed"));
  });
}

function idbRead(key) {
  return openDatabase().then(db => {
    if (!db) return null;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error("IndexedDB read failed"));
      tx.oncomplete = () => db.close();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB read transaction failed"));
    });
  });
}

function idbWrite(key, value) {
  return openDatabase().then(db => {
    if (!db) return false;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => { db.close(); reject(tx.error || new Error("IndexedDB write failed")); };
      tx.onabort = () => { db.close(); reject(tx.error || new Error("IndexedDB write aborted")); };
    });
  });
}

function localRead() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || "null");
    return parsed ? normalizeProject(parsed) : null;
  } catch {
    return null;
  }
}

function localWrite(project) {
  localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(project));
}

export async function loadProject(key = DEFAULT_PROJECT_KEY) {
  try {
    const stored = await idbRead(key);
    if (stored) return normalizeProject(stored);
    const legacy = key === DEFAULT_PROJECT_KEY ? localRead() : null;
    if (legacy) {
      await saveProject(legacy, key);
      return legacy;
    }
  } catch (error) {
    console.warn("IndexedDB project read unavailable; using localStorage", error);
  }
  return null;
}

export async function saveProject(value, key = DEFAULT_PROJECT_KEY) {
  const project = normalizeProject(value);
  const record = { ...project, updatedAt: new Date().toISOString() };
  try {
    const stored = await idbWrite(key, record);
    if (!stored || key === DEFAULT_PROJECT_KEY) localWrite(project);
  } catch (error) {
    console.warn("IndexedDB project write unavailable; using localStorage", error);
    localWrite(project);
  }
  return project;
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(String(value || ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  if (bytes.byteLength !== MAX_PAYLOAD_BYTES) throw new Error(`project payload must be exactly ${MAX_PAYLOAD_BYTES} bytes`);
  return bytes;
}

export function makeProjectArchive(value, options = {}) {
  const project = normalizeProject(value);
  const payload = options.payload == null ? null : new Uint8Array(options.payload);
  if (payload && payload.byteLength !== MAX_PAYLOAD_BYTES) throw new Error("project payload must be exactly 32768 bytes");
  const archive = {
    schema: PROJECT_SCHEMA,
    version: PROJECT_VERSION,
    archiveType: "full-project",
    exportedAt: new Date().toISOString(),
    files: project.files,
    active: project.active,
    payload: payload ? {
      encoding: "base64",
      filename: safeName(options.payloadFilename || "compiled.p8"),
      source: String(options.payloadSource || "compiled"),
      bytes: payload.byteLength,
      data: bytesToBase64(payload),
    } : null,
  };
  const json = `${JSON.stringify(archive, null, 2)}\n`;
  return new Blob([json], { type: "application/json" });
}

export async function readProjectArchive(file) {
  const text = await file.text();
  let archive;
  try { archive = JSON.parse(text); } catch { throw new Error("project archive is not valid JSON"); }
  if (archive?.schema !== PROJECT_SCHEMA || !SUPPORTED_PROJECT_VERSIONS.includes(archive?.version)) throw new Error("unsupported project archive schema");
  const project = normalizeProject(archive);
  let payload = null;
  let payloadFilename = null;
  if (archive.payload != null) {
    if (archive.payload.encoding !== "base64") throw new Error("unsupported project payload encoding");
    payload = base64ToBytes(archive.payload.data);
    payloadFilename = safeName(archive.payload.filename || "compiled.p8");
  }
  return {
    project,
    payload,
    payloadFilename,
    payloadSource: archive.payload?.source || null,
    archiveVersion: archive.version,
    migratedFromVersion: archive.version === PROJECT_VERSION ? null : archive.version,
  };
}

function uniqueImportedName(name, files) {
  const match = /^(.*?)(\.[^.]*)?$/.exec(name);
  const stem = match?.[1] || name;
  const extension = match?.[2] || "";
  let index = 1;
  let candidate = `${stem}.imported${extension}`;
  while (Object.hasOwn(files, candidate)) candidate = `${stem}.imported${index++}${extension}`;
  return candidate;
}

/**
 * Merge source files from an imported project into the current project.
 *
 * `conflict` is one of `rename` (default), `replace`, or `keep`.
 * The result is normalized and includes an audit list of collisions/renames.
 */
export function mergeProjects(baseValue, incomingValue, options = {}) {
  const base = normalizeProject(baseValue);
  const incoming = normalizeProject(incomingValue);
  const conflict = options.conflict || "rename";
  if (!["rename", "replace", "keep"].includes(conflict)) throw new Error("unsupported project merge conflict policy");
  const files = { ...base.files };
  const conflicts = [];
  const renames = [];
  for (const [name, source] of Object.entries(incoming.files)) {
    if (!Object.hasOwn(files, name)) {
      files[name] = source;
      continue;
    }
    if (files[name] === source) continue;
    conflicts.push(name);
    if (conflict === "replace") {
      files[name] = source;
    } else if (conflict === "rename") {
      const importedName = uniqueImportedName(name, files);
      files[importedName] = source;
      renames.push({ from: name, to: importedName });
    }
  }
  const active = options.active === "incoming" && Object.hasOwn(files, incoming.active)
    ? incoming.active
    : base.active;
  return { project: normalizeProject({ files, active }), conflicts, renames, conflict };
}

export function projectStorageInfo() {
  return {
    backend: typeof indexedDB === "undefined" ? "localStorage" : "IndexedDB+localStorage-migration",
    schema: PROJECT_SCHEMA,
    version: PROJECT_VERSION,
    maxFiles: MAX_FILES,
    maxFileBytes: MAX_FILE_BYTES,
    maxPayloadBytes: MAX_PAYLOAD_BYTES,
  };
}
