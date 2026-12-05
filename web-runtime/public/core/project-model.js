"use strict";

// Pure project-domain model. This module deliberately has no storage, DOM,
// Worker, Blob, or File dependencies so it can be reused by another UI, a
// service worker, tests, or a non-browser host.

export const PROJECT_SCHEMA = "pico8-web-runtime.project";
export const PROJECT_VERSION = 2;
export const SUPPORTED_PROJECT_VERSIONS = Object.freeze([1, PROJECT_VERSION]);
export const DEFAULT_PROJECT_KEY = "default";
export const PROJECT_LIMITS = Object.freeze({
  maxFiles: 64,
  maxFileBytes: 2 * 1024 * 1024,
  maxPayloadBytes: 0x8000,
  maxSnapshotsPerProject: 20,
});

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function normalizeProjectKey(value) {
  const key = String(value || DEFAULT_PROJECT_KEY).trim();
  if (!key || key.length > 80 || /[\r\n\0]/.test(key)) throw new Error("invalid project name");
  return key;
}

export function normalizeProjectFilename(value, fallback = "main.p8") {
  const name = String(value || fallback).replaceAll("\\", "/").trim();
  const parts = name.split("/");
  if (!name || name.startsWith("/") || name.length > 256 || /[\r\n\0]/.test(name)
      || parts.some(part => !part || part === "." || part === "..")) {
    throw new Error("invalid project filename");
  }
  return name;
}

function normalizeFiles(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("project files must be an object");
  }
  const entries = Object.entries(value);
  if (entries.length < 1 || entries.length > PROJECT_LIMITS.maxFiles) {
    throw new Error(`project must contain 1..${PROJECT_LIMITS.maxFiles} files`);
  }
  const files = {};
  const normalizedNames = new Set();
  for (const [rawName, rawSource] of entries) {
    const name = normalizeProjectFilename(rawName);
    if (normalizedNames.has(name)) throw new Error(`duplicate normalized project filename: ${name}`);
    normalizedNames.add(name);
    const source = String(rawSource ?? "");
    if (new TextEncoder().encode(source).byteLength > PROJECT_LIMITS.maxFileBytes) {
      throw new Error(`project file too large: ${name}`);
    }
    files[name] = source;
  }
  return files;
}

export function normalizeProject(value) {
  const files = normalizeFiles(value?.files);
  const active = normalizeProjectFilename(value?.active || Object.keys(files)[0]);
  if (!Object.hasOwn(files, active)) throw new Error(`active file not found: ${active}`);
  const defaultMain = Object.keys(files).find(name => name.toLowerCase().endsWith(".p8")) || active;
  const main = normalizeProjectFilename(value?.main || defaultMain);
  if (!Object.hasOwn(files, main)) throw new Error(`main file not found: ${main}`);
  return { files, active, main };
}

function bytesToBase64(value) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value || []);
  let output = "";
  for (let offset = 0; offset < bytes.length; offset += 3) {
    const remaining = bytes.length - offset;
    const block = (bytes[offset] << 16)
      | ((remaining > 1 ? bytes[offset + 1] : 0) << 8)
      | (remaining > 2 ? bytes[offset + 2] : 0);
    output += BASE64_ALPHABET[(block >> 18) & 0x3f];
    output += BASE64_ALPHABET[(block >> 12) & 0x3f];
    output += remaining > 1 ? BASE64_ALPHABET[(block >> 6) & 0x3f] : "=";
    output += remaining > 2 ? BASE64_ALPHABET[block & 0x3f] : "=";
  }
  return output;
}

function base64ToBytes(value) {
  const encoded = String(value || "");
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    throw new Error("project payload is not valid base64");
  }
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
  const bytes = new Uint8Array(encoded.length / 4 * 3 - padding);
  let target = 0;
  for (let offset = 0; offset < encoded.length; offset += 4) {
    const a = BASE64_ALPHABET.indexOf(encoded[offset]);
    const b = BASE64_ALPHABET.indexOf(encoded[offset + 1]);
    const c = encoded[offset + 2] === "=" ? 0 : BASE64_ALPHABET.indexOf(encoded[offset + 2]);
    const d = encoded[offset + 3] === "=" ? 0 : BASE64_ALPHABET.indexOf(encoded[offset + 3]);
    const block = (a << 18) | (b << 12) | (c << 6) | d;
    if (target < bytes.length) bytes[target++] = (block >> 16) & 0xff;
    if (target < bytes.length) bytes[target++] = (block >> 8) & 0xff;
    if (target < bytes.length) bytes[target++] = block & 0xff;
  }
  if (bytes.byteLength !== PROJECT_LIMITS.maxPayloadBytes) {
    throw new Error(`project payload must be exactly ${PROJECT_LIMITS.maxPayloadBytes} bytes`);
  }
  return bytes;
}

export function serializeProjectArchive(value, options = {}) {
  const project = normalizeProject(value);
  const payload = options.payload == null ? null : new Uint8Array(options.payload);
  if (payload && payload.byteLength !== PROJECT_LIMITS.maxPayloadBytes) {
    throw new Error("project payload must be exactly 32768 bytes");
  }
  const archive = {
    schema: PROJECT_SCHEMA,
    version: PROJECT_VERSION,
    archiveType: "full-project",
    exportedAt: options.exportedAt || new Date().toISOString(),
    files: project.files,
    active: project.active,
    main: project.main,
    payload: payload ? {
      encoding: "base64",
      filename: normalizeProjectFilename(options.payloadFilename || "compiled.p8"),
      source: String(options.payloadSource || "compiled"),
      bytes: payload.byteLength,
      data: bytesToBase64(payload),
    } : null,
  };
  return `${JSON.stringify(archive, null, 2)}\n`;
}

export function parseProjectArchive(text) {
  let archive;
  try {
    archive = JSON.parse(String(text));
  } catch {
    throw new Error("project archive is not valid JSON");
  }
  if (archive?.schema !== PROJECT_SCHEMA || !SUPPORTED_PROJECT_VERSIONS.includes(archive?.version)) {
    throw new Error("unsupported project archive schema");
  }
  const project = normalizeProject(archive);
  let payload = null;
  let payloadFilename = null;
  if (archive.payload != null) {
    if (archive.payload.encoding !== "base64") throw new Error("unsupported project payload encoding");
    payload = base64ToBytes(archive.payload.data);
    payloadFilename = normalizeProjectFilename(archive.payload.filename || "compiled.p8");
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

/** Merge source trees with an explicit rename, replace, or keep policy. */
export function mergeProjects(baseValue, incomingValue, options = {}) {
  const base = normalizeProject(baseValue);
  const incoming = normalizeProject(incomingValue);
  const conflict = options.conflict || "rename";
  if (!["rename", "replace", "keep"].includes(conflict)) {
    throw new Error("unsupported project merge conflict policy");
  }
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
  const main = options.main === "incoming" && Object.hasOwn(files, incoming.main) ? incoming.main : base.main;
  return { project: normalizeProject({ files, active, main }), conflicts, renames, conflict };
}
