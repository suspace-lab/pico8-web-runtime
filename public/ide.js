"use strict";

import { BrowserCompiler } from "./compiler-client.js?v=creator-2";
import { Pico8Player } from "./player-sdk.js?v=creator-2";
import { Pico8RuntimeCore } from "./core/runtime-core.js?v=creator-2";
import { decodeP8Png, encodeP8Png } from "./p8-png.js?v=creator-2";
import { readLabelSection, writeLabelSection, writeResourceSections } from "./cart-source.js?v=creator-2";
import {
  deleteProject as deleteStoredProject,
  duplicateProject as duplicateStoredProject,
  listProjects,
  listProjectSnapshots,
  loadProject,
  makeProjectArchive,
  mergeProjects,
  projectStorageInfo,
  readProjectArchive,
  renameProject as renameStoredProject,
  restoreProjectSnapshot,
  saveProject,
  saveProjectSnapshot,
} from "./project-store.js?v=creator-2";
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
} from "./cart-format.js?v=creator-2";

const STORAGE_KEY = "pico8-web-runtime.ide.project.v1";
const ACTIVE_PROJECT_STORAGE_KEY = "pico8-web-runtime.ide.active-project";
const INPUT_MAPPING_STORAGE_KEY = "pico8-web-runtime.ide.input-mapping";
const DEFAULT_SOURCE = `pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
function _draw()
 cls()
 print("hello from the browser IDE", 12, 58, 7)
end
`;

const PROJECT_TEMPLATES = Object.freeze({
  hello: () => ({ files: { "main.p8": DEFAULT_SOURCE }, active: "main.p8", main: "main.p8" }),
  blank: () => ({ files: { "main.p8": `pico-8 cartridge // http://www.pico-8.com\nversion 42\n\n__lua__\nfunction _update()\nend\n\nfunction _draw()\n cls()\nend\n` }, active: "main.p8", main: "main.p8" }),
  platformer: () => ({ files: { "main.p8": `pico-8 cartridge // http://www.pico-8.com\nversion 42\n\n__lua__\nlocal p={x=60,y=96,dx=0,dy=0}\nfunction _update60()\n p.dx=(btn(1) and 1 or 0)-(btn(0) and 1 or 0)\n if btnp(4) and p.y>=96 then p.dy=-3 end\n p.dy=min(p.dy+.16,3)\n p.x=mid(0,p.x+p.dx,120)\n p.y=min(96,p.y+p.dy)\nend\nfunction _draw()\n cls(12)\n rectfill(0,104,127,127,3)\n rectfill(p.x,p.y,p.x+7,p.y+7,8)\n print("arrows + z",40,8,7)\nend\n` }, active: "main.p8", main: "main.p8" }),
  multifile: () => ({ files: {
    "main.p8": `pico-8 cartridge // http://www.pico-8.com\nversion 42\n\n__lua__\n#include lib/player.lua\nfunction _update() update_player() end\nfunction _draw() cls(1) draw_player() end\n`,
    "lib/player.lua": `local player={x=60,y=60}\nfunction update_player()\n player.x=mid(0,player.x+(btn(1) and 1 or 0)-(btn(0) and 1 or 0),120)\n player.y=mid(0,player.y+(btn(3) and 1 or 0)-(btn(2) and 1 or 0),120)\nend\nfunction draw_player()\n rectfill(player.x,player.y,player.x+7,player.y+7,11)\n print("included from lib/player.lua",10,10,7)\nend\n`,
  }, active: "main.p8", main: "main.p8" }),
});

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
  assetTool: document.querySelector("#asset-tool"),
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
  sfxFields: document.querySelector("#sfx-fields"),
  sfxPitch: document.querySelector("#sfx-pitch"),
  sfxWave: document.querySelector("#sfx-wave"),
  sfxVolume: document.querySelector("#sfx-volume"),
  sfxEffect: document.querySelector("#sfx-effect"),
  musicFlags: document.querySelector("#music-flags"),
  musicLoopStart: document.querySelector("#music-loop-start"),
  musicLoopEnd: document.querySelector("#music-loop-end"),
  musicStop: document.querySelector("#music-stop"),
  previewAudio: document.querySelector("#preview-audio"),
  spriteActions: document.querySelector("#sprite-actions"),
  mapActions: document.querySelector("#map-actions"),
  mapOffsetX: document.querySelector("#map-offset-x"),
  mapOffsetY: document.querySelector("#map-offset-y"),
  animationEnd: document.querySelector("#animation-end"),
  assetCanvas: document.querySelector("#asset-canvas"),
  assetSummary: document.querySelector("#asset-summary"),
  assetDirty: document.querySelector("#asset-dirty-mark"),
  exportCart: document.querySelector("#export-cart"),
  exportPng: document.querySelector("#export-png"),
  exportProject: document.querySelector("#export-project"),
  importProject: document.querySelector("#import-project"),
  projectInput: document.querySelector("#project-input"),
  projectImportMode: document.querySelector("#project-import-mode"),
  projectSelect: document.querySelector("#project-select"),
  snapshotSelect: document.querySelector("#snapshot-select"),
  sourceMetrics: document.querySelector("#source-metrics"),
  autoCompile: document.querySelector("#auto-compile"),
};

function initialProject() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved && saved.files && typeof saved.files === "object") {
      const active = saved.active || Object.keys(saved.files)[0];
      return { files: saved.files, active, main: saved.main || Object.keys(saved.files).find(name => name.toLowerCase().endsWith(".p8")) || active };
    }
  } catch (error) {
    console.warn("ignoring invalid IDE project", error);
  }
  return { files: { "main.p8": DEFAULT_SOURCE }, active: "main.p8", main: "main.p8" };
}

const bootProject = initialProject();
const state = {
  ...bootProject,
  dirty: false,
  compiler: null,
  player: null,
  core: null,
  lastCompile: null,
  assetDirty: false,
  importedPayload: false,
  busy: false,
  compiledSourceFile: null,
  label: readLabelSection(bootProject.files[bootProject.main]),
  projectKey: localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY) || "default",
  hydrated: false,
  userEditedBeforeHydration: false,
  saveTimer: null,
  lastSnapshotAt: 0,
  revision: 0,
  compiledRevision: null,
  compileSequence: 0,
  autoCompileTimer: null,
  spriteClipboard: null,
  animationTimer: null,
};

const EXTENDED_PALETTE = Object.freeze([
  "#291814", "#111d35", "#422136", "#125359", "#742f29", "#49333b", "#a28879", "#f3ef7d",
  "#be1250", "#ff6c24", "#a8e72e", "#00b543", "#065ab5", "#754665", "#ff6e59", "#ff9d81",
]);
const LABEL_PALETTE = Object.freeze([...PALETTE, ...EXTENDED_PALETTE]);
const PICO8_API = Object.freeze([
  ["cls(col)", "clear screen"], ["pset(x,y,col)", "draw pixel"], ["pget(x,y)", "read pixel"], ["line(x0,y0,x1,y1,col)", "draw line"],
  ["rect/rectfill(...) ", "draw rectangle"], ["circ/circfill(...) ", "draw circle"], ["spr(n,x,y,w,h,fx,fy)", "draw sprite"], ["sspr(...)", "scaled sprite"],
  ["map(celx,cely,sx,sy,cw,ch,layer)", "draw map"], ["mget/mset(x,y)", "map cell"], ["fget/fset(n,f,v)", "sprite flags"], ["pal/palt(...)", "palette"],
  ["print(text,x,y,col)", "draw text"], ["camera(x,y)", "camera offset"], ["clip(x,y,w,h)", "clip region"], ["btn/btnp(i,p)", "input"],
  ["sfx(n,ch,off,len)", "sound effect"], ["music(n,fade,mask)", "music"], ["cartdata(id)", "select save"], ["dget/dset(i,v)", "persistent data"],
  ["peek/poke(addr,...)", "memory"], ["memcpy/memset(...)", "memory block"], ["rnd(x)", "random"], ["time()/t()", "elapsed time"],
  ["add/del/deli/all(...) ", "table helpers"], ["foreach(tbl,fn)", "iterate table"], ["sub/split/tostr/tonum", "string conversion"], ["load(name)", "bundled cart load"],
]);
const API_NAMES = new Set(PICO8_API.map(([signature]) => signature.match(/^[a-z]+/i)?.[0]).filter(Boolean));

function tokenClass(token) {
  if (token.startsWith("--")) return "tok-comment";
  if (token.startsWith('"') || token.startsWith("'")) return "tok-string";
  if (/^\d|^0x/i.test(token)) return "tok-number";
  if (API_NAMES.has(token.toLowerCase())) return "tok-api";
  return "tok-keyword";
}

function renderEditorDecorations() {
  const source = elements.source.value;
  const highlight = document.querySelector("#source-highlight");
  const fragment = document.createDocumentFragment();
  const pattern = /--\[\[[\s\S]*?\]\]|--[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:and|break|do|else|elseif|end|false|for|function|goto|if|in|local|nil|not|or|repeat|return|then|true|until|while)\b|\b(?:cls|pset|pget|line|rect|rectfill|circ|circfill|spr|sspr|map|mget|mset|fget|fset|pal|palt|print|camera|clip|btn|btnp|sfx|music|cartdata|dget|dset|peek|poke|memcpy|memset|rnd|time|t|add|del|deli|all|foreach|sub|split|tostr|tonum|load)\b|\b(?:0x[\da-f]+|\d+(?:\.\d+)?)\b/gi;
  let offset = 0;
  for (const match of source.matchAll(pattern)) {
    fragment.append(document.createTextNode(source.slice(offset, match.index)));
    const span = document.createElement("span");
    span.className = tokenClass(match[0]);
    span.textContent = match[0];
    fragment.append(span);
    offset = match.index + match[0].length;
  }
  fragment.append(document.createTextNode(`${source.slice(offset)}\n`));
  highlight.replaceChildren(fragment);
  document.querySelector("#line-numbers").textContent = Array.from({ length: Math.max(1, source.split("\n").length) }, (_, index) => index + 1).join("\n");
}

function projectValue() { return { files: state.files, active: state.active, main: state.main }; }

async function flushPersist(reason = "autosave") {
  if (state.saveTimer) clearTimeout(state.saveTimer);
  state.saveTimer = null;
  const project = projectValue();
  await saveProject(project, state.projectKey);
  const now = Date.now();
  if (state.dirty && now - state.lastSnapshotAt >= 60000) {
    await saveProjectSnapshot(project, state.projectKey, reason);
    state.lastSnapshotAt = now;
    await renderSnapshots();
  }
  await renderProjectList();
}

function persist(options = {}) {
  if (!state.hydrated && options.markUser !== false) state.userEditedBeforeHydration = true;
  try {
    localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, state.projectKey);
    if (state.projectKey === "default") localStorage.setItem(STORAGE_KEY, JSON.stringify(projectValue()));
  } catch {}
  if (state.saveTimer) clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => {
    void flushPersist(options.reason).catch(error => console.warn("project persistence failed", error));
  }, options.immediate ? 0 : 400);
}

function setStatus(message, error = false) {
  elements.status.textContent = message;
  elements.status.style.color = error ? "#ff9c9c" : "#9fe1ff";
}

function sourceMetrics() {
  const source = elements.source.value;
  const codeSection = /__lua__\s*\n([\s\S]*?)(?=\n__[^\n]+__\s*(?:\n|$)|$)/.exec(source)?.[1] ?? source;
  const characters = [...codeSection].length;
  const bytes = new TextEncoder().encode(codeSection).byteLength;
  const withoutComments = codeSection.replace(/--\[\[[\s\S]*?\]\]|--[^\n]*/g, " ");
  const tokens = withoutComments.match(/(?:0x[\da-f]+|\d+(?:\.\d+)?|[a-z_]\w*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\.\.|[+\-*\/%^#=<>~:;,.(){}\[\]])/gi)?.length || 0;
  elements.sourceMetrics.textContent = `${characters}/65535 chars · ~${tokens}/8192 tokens · ${bytes} UTF-8 bytes`;
  elements.sourceMetrics.className = characters > 65535 || tokens > 8192 ? "error" : characters > 60000 || tokens > 7500 ? "warning" : "";
  return { characters, tokens, bytes };
}

function scheduleAutoCompile() {
  if (state.autoCompileTimer) clearTimeout(state.autoCompileTimer);
  if (!elements.autoCompile.checked || !state.hydrated) return;
  state.autoCompileTimer = setTimeout(() => {
    state.autoCompileTimer = null;
    void compile({ automatic: true }).catch(() => {});
  }, 900);
}

function renderFiles() {
  elements.files.replaceChildren();
  for (const name of Object.keys(state.files).sort()) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `file-item${name === state.active ? " active" : ""}`;
    button.textContent = `${name === state.main ? "▶ " : ""}${name}`;
    button.addEventListener("click", () => selectFile(name));
    elements.files.append(button);
  }
  elements.meta.textContent = `${Object.keys(state.files).length} file${Object.keys(state.files).length === 1 ? "" : "s"}`;
}

function applyProject(project) {
  state.files = project.files;
  state.active = project.active;
  state.main = project.main || project.active;
  state.dirty = false;
  state.lastCompile = null;
  state.compiledSourceFile = null;
  state.importedPayload = false;
  state.assetDirty = false;
  state.revision = 0;
  state.compiledRevision = null;
  state.label = readLabelSection(state.files[state.main]);
  selectFile(state.active, { persistSelection: false });
}

async function renderProjectList() {
  const projects = await listProjects();
  if (!projects.some(project => project.key === state.projectKey)) {
    projects.unshift({ key: state.projectKey, active: state.active, fileCount: Object.keys(state.files).length, updatedAt: null });
  }
  elements.projectSelect.replaceChildren();
  for (const project of projects) {
    const option = document.createElement("option");
    option.value = project.key;
    option.textContent = `${project.key} (${project.fileCount})`;
    option.selected = project.key === state.projectKey;
    elements.projectSelect.append(option);
  }
}

async function renderSnapshots() {
  const snapshots = await listProjectSnapshots(state.projectKey);
  elements.snapshotSelect.replaceChildren();
  if (!snapshots.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "No snapshots";
    elements.snapshotSelect.append(option);
    return;
  }
  for (const snapshot of snapshots) {
    const option = document.createElement("option");
    option.value = snapshot.id;
    option.textContent = `${new Date(snapshot.createdAt).toLocaleString()} · ${snapshot.reason}`;
    elements.snapshotSelect.append(option);
  }
}

async function switchProject(key) {
  if (!key || key === state.projectKey) return;
  await flushPersist("switch-project");
  const project = await loadProject(key);
  if (!project) throw new Error(`project not found: ${key}`);
  state.projectKey = key;
  localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, key);
  applyProject(project);
  await renderProjectList();
  await renderSnapshots();
  setStatus(`Opened project ${key}`);
}

async function createProject() {
  const key = prompt("Project name", "new-game")?.trim();
  if (!key) return;
  if (await loadProject(key)) throw new Error(`project already exists: ${key}`);
  await flushPersist("before-new-project");
  const templateName = document.querySelector("#project-template").value;
  const project = (PROJECT_TEMPLATES[templateName] || PROJECT_TEMPLATES.hello)();
  await saveProject(project, key);
  state.projectKey = key;
  applyProject(project);
  await saveProjectSnapshot(project, key, "project-created");
  await renderProjectList();
  await renderSnapshots();
  setStatus(`Created project ${key}`);
}

async function renameCurrentProject() {
  const target = prompt("Rename project", state.projectKey)?.trim();
  if (!target || target === state.projectKey) return;
  await flushPersist("before-project-rename");
  await renameStoredProject(state.projectKey, target);
  state.projectKey = target;
  localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, target);
  await renderProjectList();
  await renderSnapshots();
  setStatus(`Renamed project to ${target}`);
}

async function duplicateCurrentProject() {
  const target = prompt("Duplicate project as", `${state.projectKey}-copy`)?.trim();
  if (!target) return;
  await flushPersist("before-project-duplicate");
  await duplicateStoredProject(state.projectKey, target);
  await renderProjectList();
  setStatus(`Duplicated project as ${target}`);
}

async function deleteCurrentProject() {
  if (!confirm(`Delete project “${state.projectKey}”? A final snapshot will be kept in this browser.`)) return;
  await saveProjectSnapshot(projectValue(), state.projectKey, "before-delete");
  await deleteStoredProject(state.projectKey);
  const projects = await listProjects();
  if (projects.length) {
    state.projectKey = projects[0].key;
    applyProject(await loadProject(state.projectKey));
  } else {
    state.projectKey = "default";
    const project = { files: { "main.p8": DEFAULT_SOURCE }, active: "main.p8", main: "main.p8" };
    await saveProject(project, state.projectKey);
    applyProject(project);
  }
  localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, state.projectKey);
  await renderProjectList();
  await renderSnapshots();
  setStatus("Project deleted");
}

async function snapshotCurrentProject() {
  await flushPersist("manual-save");
  await saveProjectSnapshot(projectValue(), state.projectKey, "manual-snapshot");
  state.lastSnapshotAt = Date.now();
  await renderSnapshots();
  setStatus("Project snapshot saved");
}

async function restoreSelectedSnapshot() {
  const id = elements.snapshotSelect.value;
  if (!id || !confirm("Restore this snapshot? The current project will be snapshotted first.")) return;
  await saveProjectSnapshot(projectValue(), state.projectKey, "before-restore");
  const project = await restoreProjectSnapshot(id, state.projectKey);
  applyProject(project);
  await renderSnapshots();
  setStatus("Project snapshot restored");
}

function selectFile(name, options = {}) {
  if (!Object.hasOwn(state.files, name)) return;
  state.active = name;
  elements.active.textContent = name;
  elements.source.value = state.files[name];
  renderEditorDecorations();
  sourceMetrics();
  elements.dirty.textContent = state.dirty ? "●" : "";
  renderFiles();
  renderAssets();
  if (options.persistSelection !== false) persist();
}

function setBusy(busy) {
  state.busy = busy;
  for (const button of [elements.compile, elements.run, elements.exportProject, elements.importProject, document.querySelector("#new-file"), document.querySelector("#import-file")]) button.disabled = busy;
}

function showDiagnostic(text, error = false) {
  elements.diagnostics.textContent = text;
  elements.diagnostics.style.color = error ? "#ff9c9c" : "#9fe1b2";
  const location = diagnosticLocation(text);
  elements.diagnostics.dataset.file = location?.file || "";
  elements.diagnostics.dataset.line = location?.line ? String(location.line) : "";
  elements.diagnostics.title = location ? `Click to open ${location.file}:${location.line}` : "";
  elements.diagnostics.classList.toggle("actionable", Boolean(location));
}

function diagnosticLocation(text) {
  const value = String(text || "");
  const fileMatch = value.match(/(?:^|[\s("'])([\w./-]+\.(?:p8|lua)):(\d+)(?::\d+)?/im);
  if (fileMatch && Object.hasOwn(state.files, fileMatch[1])) return { file: fileMatch[1], line: Number(fileMatch[2]) };
  const lineMatch = value.match(/\bline\s+(\d+)\b/i);
  return lineMatch ? { file: state.main, line: Number(lineMatch[1]) } : null;
}

function goToLine(line, file = state.active) {
  if (file !== state.active && Object.hasOwn(state.files, file)) selectFile(file);
  const target = Math.max(1, Number(line) || 1);
  const lines = elements.source.value.split("\n");
  const actual = Math.min(target, lines.length);
  const offset = lines.slice(0, actual - 1).reduce((total, value) => total + value.length + 1, 0);
  elements.source.focus();
  elements.source.setSelectionRange(Math.min(offset, elements.source.value.length), Math.min(offset, elements.source.value.length));
  setStatus(`Jumped to ${state.active}:${actual}`);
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
  const offsetX = Math.max(0, Math.min(112, Number(elements.mapOffsetX.value) || 0));
  const offsetY = Math.max(0, Math.min(48, Number(elements.mapOffsetY.value) || 0));
  for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) {
    const value = readMapCell(payload, offsetX + x, offsetY + y);
    const spriteX = (value & 15) * 8;
    const spriteY = (value >> 4) * 8;
    for (let py = 0; py < 8; py += 1) for (let px = 0; px < 8; px += 1) {
      ctx.fillStyle = PALETTE[readSpritePixel(payload, spriteX + px, spriteY + py)];
      ctx.fillRect(x * 8 + px, y * 8 + py, 1, 1);
    }
    if (value === tile) { ctx.strokeStyle = "#fff"; ctx.strokeRect(x * 8 + 1, y * 8 + 1, 6, 6); }
  }
  ctx.strokeStyle = "rgba(255,255,255,.18)";
  for (let n = 0; n <= 16; n += 1) {
    ctx.beginPath(); ctx.moveTo(n * 8, 0); ctx.lineTo(n * 8, 128); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, n * 8); ctx.lineTo(128, n * 8); ctx.stroke();
  }
}

function drawLabel() {
  const ctx = elements.assetCanvas.getContext("2d");
  const image = ctx.createImageData(128, 128);
  for (let index = 0; index < state.label.length; index += 1) {
    const colour = LABEL_PALETTE[state.label[index]] || LABEL_PALETTE[0];
    image.data[index * 4] = Number.parseInt(colour.slice(1, 3), 16);
    image.data[index * 4 + 1] = Number.parseInt(colour.slice(3, 5), 16);
    image.data[index * 4 + 2] = Number.parseInt(colour.slice(5, 7), 16);
    image.data[index * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}

function drawFlags(payload) {
  const ctx = elements.assetCanvas.getContext("2d");
  const selected = selectedNumber() & 0xff;
  ctx.clearRect(0, 0, 128, 128);
  for (let tile = 0; tile < 256; tile += 1) {
    const x = tile & 15;
    const y = tile >> 4;
    const value = readFlag(payload, tile & 127, tile >> 7);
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
    const pitch = value & 0x3f;
    const waveform = ((value >> 6) & 7) | ((value >> 12) & 8);
    const volume = (value >> 9) & 7;
    const height = Math.max(1, Math.round((pitch / 63) * 120));
    ctx.fillStyle = PALETTE[(waveform + volume) & 15];
    ctx.fillRect(note * 4, 128 - height, 3, height);
    if (note === selectedNote) { ctx.strokeStyle = "#fff"; ctx.strokeRect(note * 4, 1, 3, 126); }
  }
}

function selectionLabel(kind) {
  if (kind === "sprite") return "Sprite ";
  if (kind === "map") return "Map tile ";
  if (kind === "flags") return "Tile ";
  if (kind === "music") return "Pattern ";
  if (kind === "label") return "Pixel ";
  return "Sound ";
}

function renderAssets() {
  const compiled = state.lastCompile;
  const kind = elements.assetKind.value;
  const ctx = elements.assetCanvas.getContext("2d");
  if (!compiled && kind !== "label") {
    elements.assetSummary.textContent = "Compile a cart to inspect resources.";
    elements.exportCart.disabled = true;
    elements.exportPng.disabled = true;
    ctx.clearRect(0, 0, 128, 128);
    return;
  }
  elements.exportCart.disabled = !compiled;
  elements.exportPng.disabled = !compiled;
  const summary = compiled ? resourceSummary(compiled.payload) : null;
  elements.assetIndexLabel.firstChild.textContent = selectionLabel(kind);
  elements.assetIndex.max = ["music", "sfx"].includes(kind) ? "63" : kind === "label" ? "16383" : "255";
  for (const option of elements.assetColor.options) option.disabled = kind !== "label" && Number(option.value) > 15;
  if (kind !== "label" && Number(elements.assetColor.value) > 15) elements.assetColor.value = "15";
  elements.assetColorLabel.hidden = !["sprite", "label"].includes(kind);
  elements.assetSecondaryLabel.hidden = !["music", "sfx"].includes(kind);
  elements.assetValueLabel.hidden = !["flags", "music", "sfx"].includes(kind);
  elements.assetSecondaryLabel.firstChild.textContent = kind === "music" ? "Channel " : "Note ";
  elements.assetSecondary.max = kind === "music" ? "3" : "31";
  elements.assetValue.max = kind === "sfx" ? "65535" : "255";
  elements.assetInfoLabel.hidden = kind !== "sfx";
  elements.assetInfoValueLabel.hidden = kind !== "sfx";
  elements.sfxFields.hidden = kind !== "sfx";
  elements.musicFlags.hidden = kind !== "music";
  elements.previewAudio.hidden = !["sfx", "music"].includes(kind);
  elements.spriteActions.hidden = kind !== "sprite";
  elements.mapActions.hidden = kind !== "map";
  if (kind === "flags") elements.assetValue.value = String(readFlag(compiled.payload, selectedNumber() & 127, (selectedNumber() & 255) >> 7));
  else if (kind === "music") {
    const pattern = selectedNumber() & 63;
    const channel = Number(elements.assetSecondary.value) || 0;
    elements.assetValue.value = String(readMusicCell(compiled.payload, pattern, channel) & 0x7f);
    elements.musicLoopStart.checked = Boolean(readMusicCell(compiled.payload, pattern, 0) & 0x80);
    elements.musicLoopEnd.checked = Boolean(readMusicCell(compiled.payload, pattern, 1) & 0x80);
    elements.musicStop.checked = Boolean(readMusicCell(compiled.payload, pattern, 2) & 0x80);
  }
  else if (kind === "sfx") {
    const noteValue = readSfxNote(compiled.payload, selectedNumber() & 63, Number(elements.assetSecondary.value) || 0);
    elements.assetValue.value = String(noteValue);
    elements.assetInfoValue.value = String(readSfxInfo(compiled.payload, selectedNumber() & 63, Number(elements.assetInfoIndex.value) || 0));
    elements.sfxPitch.value = String(noteValue & 0x3f);
    elements.sfxWave.value = String(((noteValue >> 6) & 7) | ((noteValue >> 12) & 8));
    elements.sfxVolume.value = String((noteValue >> 9) & 7);
    elements.sfxEffect.value = String((noteValue >> 12) & 7);
  }
  const selection = kind === "label"
    ? "Label edits are stored in the main .p8 source and survive recompilation."
    : kind === "flags"
    ? `selected flag value: ${readFlag(compiled.payload, selectedNumber() & 127, (selectedNumber() & 255) >> 7)}`
    : kind === "music"
      ? `selected music value: ${readMusicCell(compiled.payload, selectedNumber() & 63, Number(elements.assetSecondary.value) || 0)}`
      : kind === "sfx"
        ? `selected sfx note: ${readSfxNote(compiled.payload, selectedNumber() & 63, Number(elements.assetSecondary.value) || 0)}; info=${[0, 1, 2, 3].map(index => readSfxInfo(compiled.payload, selectedNumber() & 63, index)).join(",")}`
        : "";
  elements.assetSummary.textContent = `${summary ? JSON.stringify(summary, null, 2) : "128×128 source label"}\n${selection}\n` +
    (state.assetDirty ? "Direct resource edits are included in the next Run/export." : "Resource view is read-only until you click the canvas.");
  if (kind === "label") drawLabel();
  else if (kind === "sprite") drawSprite(compiled.payload);
  else if (kind === "map") drawMap(compiled.payload);
  else if (kind === "flags") drawFlags(compiled.payload);
  else if (kind === "music") drawMusic(compiled.payload);
  else drawSfx(compiled.payload);
}

function syncResourceSource() {
  const filename = state.compiledSourceFile;
  if (!filename || !state.lastCompile || !Object.hasOwn(state.files, filename)) return;
  state.files[filename] = writeResourceSections(state.files[filename], state.lastCompile.payload);
  if (state.active === filename) {
    const start = elements.source.selectionStart;
    const end = elements.source.selectionEnd;
    elements.source.value = state.files[filename];
    elements.source.setSelectionRange(Math.min(start, elements.source.value.length), Math.min(end, elements.source.value.length));
    renderEditorDecorations();
    sourceMetrics();
  }
  state.dirty = true;
  state.revision += 1;
  state.compiledRevision = state.revision;
  elements.dirty.textContent = "●";
  persist();
}

function syncLabelSource() {
  const filename = state.main;
  if (!filename || !Object.hasOwn(state.files, filename)) return;
  state.files[filename] = writeLabelSection(state.files[filename], state.label);
  if (state.active === filename) {
    const start = elements.source.selectionStart;
    const end = elements.source.selectionEnd;
    elements.source.value = state.files[filename];
    elements.source.setSelectionRange(Math.min(start, elements.source.value.length), Math.min(end, elements.source.value.length));
    renderEditorDecorations();
    sourceMetrics();
  }
  state.dirty = true;
  state.revision += 1;
  state.compiledRevision = state.lastCompile ? state.revision : null;
  elements.dirty.textContent = "●";
  persist();
}

function floodGrid(width, height, read, write, startX, startY, replacement) {
  const target = read(startX, startY);
  if (target === replacement) return;
  const pending = [[startX, startY]];
  const visited = new Uint8Array(width * height);
  while (pending.length) {
    const [x, y] = pending.pop();
    const offset = y * width + x;
    if (visited[offset] || read(x, y) !== target) continue;
    visited[offset] = 1;
    write(x, y, replacement);
    if (x > 0) pending.push([x - 1, y]);
    if (x + 1 < width) pending.push([x + 1, y]);
    if (y > 0) pending.push([x, y - 1]);
    if (y + 1 < height) pending.push([x, y + 1]);
  }
}

function spritePixels(index = selectedNumber()) {
  const baseX = (index & 15) * 8;
  const baseY = (index >> 4) * 8;
  return Array.from({ length: 64 }, (_, offset) => readSpritePixel(state.lastCompile.payload, baseX + (offset & 7), baseY + (offset >> 3)));
}

function writeSpritePixels(pixels, index = selectedNumber()) {
  if (!state.lastCompile || pixels?.length !== 64) return;
  const baseX = (index & 15) * 8;
  const baseY = (index >> 4) * 8;
  for (let offset = 0; offset < 64; offset += 1) writeSpritePixel(state.lastCompile.payload, baseX + (offset & 7), baseY + (offset >> 3), pixels[offset]);
  state.assetDirty = true;
  elements.assetDirty.textContent = "●";
  syncResourceSource();
  renderAssets();
}

function transformSprite(horizontal) {
  const source = spritePixels();
  const result = new Array(64);
  for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) {
    result[y * 8 + x] = source[(horizontal ? y : 7 - y) * 8 + (horizontal ? 7 - x : x)];
  }
  writeSpritePixels(result);
}

function toggleSpriteAnimation() {
  if (state.animationTimer) {
    clearInterval(state.animationTimer);
    state.animationTimer = null;
    document.querySelector("#toggle-animation").textContent = "Animate";
    return;
  }
  const start = selectedNumber() & 255;
  const end = Math.max(start, Math.min(255, Number(elements.animationEnd.value) || start));
  let frame = start;
  document.querySelector("#toggle-animation").textContent = "Stop animation";
  state.animationTimer = setInterval(() => {
    elements.assetIndex.value = String(frame);
    drawSprite(state.lastCompile.payload);
    frame = frame >= end ? start : frame + 1;
  }, 150);
}

function applyAssetField() {
  if (!state.lastCompile || state.busy) return;
  const kind = elements.assetKind.value;
  const index = selectedNumber();
  const secondary = Number(elements.assetSecondary.value) || 0;
  const value = Number(elements.assetValue.value) || 0;
  try {
    if (kind === "flags") writeFlag(state.lastCompile.payload, index & 127, value, (index & 255) >> 7);
    else if (kind === "music") {
      const current = readMusicCell(state.lastCompile.payload, index & 63, secondary);
      writeMusicCell(state.lastCompile.payload, index & 63, secondary, (current & 0x80) | (value & 0x7f));
    }
    else if (kind === "sfx") writeSfxNote(state.lastCompile.payload, index & 63, secondary, value);
    else return;
    state.assetDirty = true;
    elements.assetDirty.textContent = "●";
    setStatus("Asset changed — Run uses the edited payload");
    window.__pico8Ide.lastCompile = state.lastCompile;
    syncResourceSource();
    renderAssets();
  } catch (error) { setStatus(error.message, true); }
}

function applySfxSemanticFields() {
  if (!state.lastCompile || state.busy || elements.assetKind.value !== "sfx") return;
  const pitch = Number(elements.sfxPitch.value) & 0x3f;
  const waveform = Number(elements.sfxWave.value) & 0xf;
  const volume = Number(elements.sfxVolume.value) & 7;
  const effect = Number(elements.sfxEffect.value) & 7;
  const value = pitch | ((waveform & 7) << 6) | (volume << 9) | (effect << 12) | ((waveform & 8) << 12);
  writeSfxNote(state.lastCompile.payload, selectedNumber() & 63, Number(elements.assetSecondary.value) || 0, value);
  elements.assetValue.value = String(value);
  state.assetDirty = true;
  elements.assetDirty.textContent = "●";
  syncResourceSource();
  renderAssets();
}

function applyMusicFlags() {
  if (!state.lastCompile || state.busy || elements.assetKind.value !== "music") return;
  const pattern = selectedNumber() & 63;
  for (const [channel, checked] of [[0, elements.musicLoopStart.checked], [1, elements.musicLoopEnd.checked], [2, elements.musicStop.checked]]) {
    const value = readMusicCell(state.lastCompile.payload, pattern, channel);
    writeMusicCell(state.lastCompile.payload, pattern, channel, (value & 0x7f) | (checked ? 0x80 : 0));
  }
  state.assetDirty = true;
  elements.assetDirty.textContent = "●";
  syncResourceSource();
  renderAssets();
}

async function previewAudio() {
  if (!state.lastCompile || state.busy) return;
  setBusy(true);
  try {
    await ensureCompiler();
    const kind = elements.assetKind.value;
    const index = selectedNumber() & 63;
    const call = kind === "music" ? `music(${index})` : `sfx(${index})`;
    const previewBase = `pico-8 cartridge // http://www.pico-8.com\nversion 42\n__lua__\nfunction _init()\n ${call}\nend\nfunction _draw()\n cls(1)\n print(\"${call}\",44,60,7)\nend\n`;
    const previewSource = writeResourceSections(previewBase, state.lastCompile.payload);
    const result = await state.core.compile({
      files: { "audio-preview.p8": previewSource },
      active: "audio-preview.p8",
      main: "audio-preview.p8",
    });
    await state.core.run(result);
    state.player.resumeAudio();
    document.querySelector("#stop").disabled = false;
    document.querySelector("#fullscreen").disabled = false;
    elements.restart.disabled = false;
    setStatus(`Previewing ${call}`);
  } catch (error) { setStatus(`Audio preview failed: ${error.message}`, true); }
  finally { setBusy(false); }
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
    syncResourceSource();
    renderAssets();
  } catch (error) { setStatus(error.message, true); }
}

function editAsset(event) {
  const kind = elements.assetKind.value;
  if ((!state.lastCompile && kind !== "label") || state.busy) return;
  const rect = elements.assetCanvas.getBoundingClientRect();
  const x = Math.max(0, Math.min(127, Math.floor((event.clientX - rect.left) * 128 / rect.width)));
  const y = Math.max(0, Math.min(127, Math.floor((event.clientY - rect.top) * 128 / rect.height)));
  const tool = elements.assetTool.value;
  if (kind === "label") {
    const replacement = Number(elements.assetColor.value);
    const read = (px, py) => state.label[py * 128 + px];
    const write = (px, py, value) => { state.label[py * 128 + px] = value; };
    if (tool === "pick") elements.assetColor.value = String(read(x, y));
    else if (tool === "fill") floodGrid(128, 128, read, write, x, y, replacement);
    else write(x, y, replacement);
    syncLabelSource();
    state.assetDirty = true;
    elements.assetDirty.textContent = "●";
    renderAssets();
    return;
  }
  if (kind === "sprite") {
    const sprite = selectedNumber();
    const baseX = (sprite & 15) * 8;
    const baseY = (sprite >> 4) * 8;
    const px = Math.floor(x / 16);
    const py = Math.floor(y / 16);
    const read = (sx, sy) => readSpritePixel(state.lastCompile.payload, baseX + sx, baseY + sy);
    const write = (sx, sy, value) => writeSpritePixel(state.lastCompile.payload, baseX + sx, baseY + sy, value);
    if (tool === "pick") elements.assetColor.value = String(read(px, py));
    else if (tool === "fill") floodGrid(8, 8, read, write, px, py, Number(elements.assetColor.value));
    else write(px, py, Number(elements.assetColor.value));
  } else if (kind === "map") {
    const offsetX = Math.max(0, Math.min(112, Number(elements.mapOffsetX.value) || 0));
    const offsetY = Math.max(0, Math.min(48, Number(elements.mapOffsetY.value) || 0));
    const mapX = x >> 3;
    const mapY = y >> 3;
    const read = (mx, my) => readMapCell(state.lastCompile.payload, mx + offsetX, my + offsetY);
    const write = (mx, my, value) => writeMapCell(state.lastCompile.payload, mx + offsetX, my + offsetY, value);
    if (tool === "pick") elements.assetIndex.value = String(read(mapX, mapY));
    else if (tool === "fill") floodGrid(16, 16, read, write, mapX, mapY, selectedNumber());
    else write(mapX, mapY, selectedNumber());
  } else if (kind === "flags") {
    elements.assetIndex.value = String((y >> 3) * 16 + (x >> 3));
    const tile = Number(elements.assetIndex.value) & 255;
    elements.assetValue.value = String(readFlag(state.lastCompile.payload, tile & 127, tile >> 7));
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
  syncResourceSource();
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
    const blob = await encodeP8Png(state.lastCompile.payload, { label: state.label, palette: LABEL_PALETTE });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${state.lastCompile.filename.replace(/\.p8(?:\.png)?$/i, "")}.p8.png`;
    link.click();
    URL.revokeObjectURL(url);
    setStatus(`Exported ${link.download} (payload + editable label)`);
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
    const blob = makeProjectArchive(projectValue(), {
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
    const merged = mergeMode ? mergeProjects(projectValue(), result.project, { conflict }) : null;
    state.files = merged?.project.files || result.project.files;
    state.active = merged?.project.active || result.project.active;
    state.main = merged?.project.main || result.project.main;
    state.dirty = false;
    // An imported payload represents the incoming source tree before merge. It
    // must never masquerade as a compilation of the newly merged project.
    const payload = mergeMode ? null : result.payload;
    state.lastCompile = payload ? {
      payload,
      filename: result.payloadFilename || state.lastCompile?.filename || `${state.active}.p8`,
      manifest: { source_format: "p8proj.json", official_cli_invoked: false, payload_size: payload.byteLength },
    } : null;
    state.compiledSourceFile = payload ? state.main : null;
    state.label = readLabelSection(state.files[state.main]);
    state.importedPayload = !mergeMode && Boolean(result.payload);
    state.assetDirty = false;
    elements.active.textContent = state.active;
    elements.source.value = state.files[state.active];
    elements.dirty.textContent = "";
    elements.assetDirty.textContent = "";
    renderFiles();
    renderAssets();
    persist();
    if (result.payload && mergeMode) showDiagnostic("Project sources were merged. The incoming payload was detached because it does not represent the merged source tree; compile before Run.");
    else if (result.payload) showDiagnostic("Project archive restored source files and a payload-only cart; source/PXA provenance is preserved as metadata only.");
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
  if (!state.player) state.player = new Pico8Player(elements.player, { shellUrl: "index.html" });
  if (!state.core) state.core = new Pico8RuntimeCore({ compiler: state.compiler, player: state.player });
  return state.core.ready();
}

async function compile(options = {}) {
  if (state.busy) return null;
  const revision = state.revision;
  const sequence = ++state.compileSequence;
  setBusy(true);
  try {
    sourceBytes();
    setStatus("Compiling in browser worker…");
    await ensureCompiler();
    const result = await state.core.compile(projectValue());
    if (revision !== state.revision || sequence !== state.compileSequence) {
      setStatus("Discarded an outdated compile result; source has changed");
      return null;
    }
    state.lastCompile = { payload: new Uint8Array(result.payload), manifest: result.manifest, filename: result.filename };
    state.compiledSourceFile = state.main;
    state.compiledRevision = revision;
    state.label = readLabelSection(state.files[state.main]);
    state.importedPayload = false;
    state.assetDirty = false;
    showDiagnostic(JSON.stringify({
      official_cli_invoked: result.official_cli_invoked,
      code_encoding: result.manifest.code?.encoding,
      code_bytes: result.manifest.code?.encoded_length,
      cart_bytes: result.payload.byteLength,
      compressed: result.manifest.code?.encoding === "pxa",
      source_files: Object.keys(state.files),
      revision,
    }, null, 2));
    setStatus(`${options.automatic ? "Auto-compiled" : "Compiled"} ${result.filename} — ${result.payload.byteLength} byte payload`);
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
    setStatus("Creating a fresh PICO-8 VM…");
    await state.core.run(compiled);
    elements.restart.disabled = false;
    document.querySelector("#stop").disabled = false;
    document.querySelector("#fullscreen").disabled = false;
    setStatus(`Started ${compiled.filename}; waiting for runtime…`);
  } catch (error) {
    showDiagnostic(error.stack || String(error), true);
    setStatus("Run failed", true);
  } finally {
    if (ownsBusy) setBusy(false);
  }
}

function addFile() {
  let name = prompt("New source filename (folders are supported)", "lib.lua");
  if (!name) return;
  name = normalizeSourceName(name);
  if (Object.hasOwn(state.files, name)) return setStatus(`${name} already exists`, true);
  state.files[name] = name.toLowerCase().endsWith(".p8") ? "__lua__\n" : "-- included source\n";
  state.dirty = true;
  state.revision += 1;
  selectFile(name);
}

function normalizeSourceName(value) {
  const name = String(value || "").replaceAll("\\", "/").trim();
  const parts = name.split("/");
  if (!name || name.startsWith("/") || /[\r\n\0]/.test(name) || parts.some(part => !part || part === "." || part === "..")) {
    throw new Error("Use a safe relative filename without empty, . or .. path segments");
  }
  return name;
}

function renameCurrentFile() {
  try {
    const requested = prompt("Rename file", state.active);
    if (!requested) return;
    const name = normalizeSourceName(requested);
    if (name === state.active) return;
    if (Object.hasOwn(state.files, name)) throw new Error(`${name} already exists`);
    const previous = state.active;
    state.files[name] = state.files[previous];
    delete state.files[previous];
    state.active = name;
    if (state.main === previous) state.main = name;
    state.dirty = true;
    state.revision += 1;
    state.lastCompile = null;
    state.compiledSourceFile = null;
    selectFile(name);
    setStatus(`Renamed ${previous} to ${name}`);
  } catch (error) { setStatus(error.message, true); }
}

function deleteCurrentFile() {
  if (Object.keys(state.files).length <= 1) return setStatus("A project must contain at least one file", true);
  if (!confirm(`Delete ${state.active}?`)) return;
  const previous = state.active;
  delete state.files[previous];
  if (state.main === previous) state.main = Object.keys(state.files).find(name => name.toLowerCase().endsWith(".p8")) || Object.keys(state.files)[0];
  state.active = state.main;
  state.dirty = true;
  state.revision += 1;
  state.lastCompile = null;
  state.compiledSourceFile = null;
  selectFile(state.active);
  setStatus(`Deleted ${previous}`);
}

function setMainFile() {
  if (!state.active.toLowerCase().endsWith(".p8")) return setStatus("The main cart must be a .p8 file", true);
  state.main = state.active;
  state.label = readLabelSection(state.files[state.main]);
  state.lastCompile = null;
  state.compiledSourceFile = null;
  state.dirty = true;
  state.revision += 1;
  renderFiles();
  persist();
  setStatus(`${state.main} is now the main cart`);
}

async function importFile(file) {
  if (!file) return;
  const name = normalizeSourceName(file.name);
  if (name.toLowerCase().endsWith(".p8.png") || file.type === "image/png") {
    try {
      const payload = await decodeP8Png(file);
      const sourceName = name.replace(/\.p8\.png$/i, ".p8");
      state.active = sourceName;
      state.main = sourceName;
      state.files[sourceName] = `-- imported ${name}; PNG carts do not contain recoverable source text\n`;
      state.lastCompile = {
        payload,
        filename: name,
        manifest: { source_format: "p8.png", official_cli_invoked: false, payload_size: payload.byteLength },
      };
      state.compiledSourceFile = sourceName;
      state.label = new Uint8Array(128 * 128);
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
  state.compiledSourceFile = null;
  state.revision += 1;
  state.compiledRevision = null;
  if (state.active === state.main) try { state.label = readLabelSection(elements.source.value); } catch {}
  elements.dirty.textContent = "●";
  elements.assetDirty.textContent = "";
  elements.exportCart.disabled = true;
  elements.exportPng.disabled = true;
  renderAssets();
  setStatus("Source changed — compile required");
  sourceMetrics();
  renderEditorDecorations();
  scheduleAutoCompile();
  persist();
});
elements.source.addEventListener("scroll", () => {
  document.querySelector("#source-highlight").scrollTop = elements.source.scrollTop;
  document.querySelector("#source-highlight").scrollLeft = elements.source.scrollLeft;
  document.querySelector("#line-numbers").scrollTop = elements.source.scrollTop;
});
elements.source.addEventListener("keydown", event => {
  if (event.key !== "Tab") return;
  event.preventDefault();
  const start = elements.source.selectionStart;
  const end = elements.source.selectionEnd;
  if (!event.shiftKey && start === end) {
    elements.source.setRangeText("  ", start, end, "end");
  } else {
    const lineStart = elements.source.value.lastIndexOf("\n", start - 1) + 1;
    const lineEndIndex = elements.source.value.indexOf("\n", end);
    const lineEnd = lineEndIndex < 0 ? elements.source.value.length : lineEndIndex;
    const block = elements.source.value.slice(lineStart, lineEnd);
    const changed = event.shiftKey ? block.replace(/^ {1,2}/gm, "") : block.replace(/^/gm, "  ");
    elements.source.setRangeText(changed, lineStart, lineEnd, "select");
  }
  elements.source.dispatchEvent(new Event("input", { bubbles: true }));
});

function findNext() {
  const query = document.querySelector("#find-text").value;
  if (!query) return;
  const source = elements.source.value;
  let index = source.indexOf(query, elements.source.selectionEnd);
  if (index < 0) index = source.indexOf(query);
  if (index < 0) return setStatus(`“${query}” not found`, true);
  elements.source.focus();
  elements.source.setSelectionRange(index, index + query.length);
  setStatus(`Found “${query}”`);
}
document.querySelector("#find-next").addEventListener("click", findNext);
document.querySelector("#find-text").addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); findNext(); } });
document.querySelector("#replace-one").addEventListener("click", () => {
  const query = document.querySelector("#find-text").value;
  if (!query) return;
  if (elements.source.value.slice(elements.source.selectionStart, elements.source.selectionEnd) !== query) return findNext();
  elements.source.setRangeText(document.querySelector("#replace-text").value, elements.source.selectionStart, elements.source.selectionEnd, "end");
  elements.source.dispatchEvent(new Event("input", { bubbles: true }));
  findNext();
});
document.querySelector("#replace-all").addEventListener("click", () => {
  const query = document.querySelector("#find-text").value;
  if (!query) return;
  const replacement = document.querySelector("#replace-text").value;
  const count = elements.source.value.split(query).length - 1;
  if (!count) return setStatus(`“${query}” not found`, true);
  elements.source.value = elements.source.value.split(query).join(replacement);
  elements.source.dispatchEvent(new Event("input", { bubbles: true }));
  setStatus(`Replaced ${count} occurrence${count === 1 ? "" : "s"}`);
});
document.querySelector("#goto-line-button").addEventListener("click", () => {
  goToLine(document.querySelector("#goto-line").value);
});
elements.diagnostics.addEventListener("click", () => {
  if (!elements.diagnostics.dataset.line) return;
  goToLine(elements.diagnostics.dataset.line, elements.diagnostics.dataset.file || state.main);
});
const runProjectAction = action => { void action().catch(error => setStatus(error.message, true)); };
elements.projectSelect.addEventListener("change", () => runProjectAction(() => switchProject(elements.projectSelect.value)));
document.querySelector("#new-project").addEventListener("click", () => runProjectAction(createProject));
document.querySelector("#rename-project").addEventListener("click", () => runProjectAction(renameCurrentProject));
document.querySelector("#duplicate-project").addEventListener("click", () => runProjectAction(duplicateCurrentProject));
document.querySelector("#delete-project").addEventListener("click", () => runProjectAction(deleteCurrentProject));
document.querySelector("#snapshot-project").addEventListener("click", () => runProjectAction(snapshotCurrentProject));
document.querySelector("#restore-snapshot").addEventListener("click", () => runProjectAction(restoreSelectedSnapshot));
document.querySelector("#new-file").addEventListener("click", addFile);
document.querySelector("#rename-file").addEventListener("click", renameCurrentFile);
document.querySelector("#delete-file").addEventListener("click", deleteCurrentFile);
document.querySelector("#set-main-file").addEventListener("click", setMainFile);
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
for (const input of [elements.sfxPitch, elements.sfxWave, elements.sfxVolume, elements.sfxEffect]) input.addEventListener("input", applySfxSemanticFields);
for (const input of [elements.musicLoopStart, elements.musicLoopEnd, elements.musicStop]) input.addEventListener("change", applyMusicFlags);
elements.previewAudio.addEventListener("click", () => { void previewAudio(); });
elements.assetCanvas.addEventListener("click", editAsset);
document.querySelector("#copy-sprite").addEventListener("click", () => { state.spriteClipboard = spritePixels(); setStatus("Sprite copied"); });
document.querySelector("#paste-sprite").addEventListener("click", () => state.spriteClipboard ? writeSpritePixels(state.spriteClipboard) : setStatus("Copy a sprite first", true));
document.querySelector("#flip-sprite-h").addEventListener("click", () => transformSprite(true));
document.querySelector("#flip-sprite-v").addEventListener("click", () => transformSprite(false));
document.querySelector("#toggle-animation").addEventListener("click", toggleSpriteAnimation);
elements.mapOffsetX.addEventListener("input", renderAssets);
elements.mapOffsetY.addEventListener("input", renderAssets);
elements.compile.addEventListener("click", () => compile().catch(() => {}));
elements.autoCompile.addEventListener("change", scheduleAutoCompile);
elements.run.addEventListener("click", () => run());
elements.restart.addEventListener("click", () => {
  try { state.player?.restart(); setStatus("Restart requested"); } catch (error) { setStatus(error.message, true); }
});
document.querySelector("#stop").addEventListener("click", () => {
  state.player?.stop();
  document.querySelector("#stop").disabled = true;
  document.querySelector("#fullscreen").disabled = true;
  elements.restart.disabled = true;
  setStatus("Player stopped");
});
document.querySelector("#fullscreen").addEventListener("click", () => {
  void state.player?.requestFullscreen().catch(error => setStatus(error.message, true));
});
document.querySelector("#clear-log").addEventListener("click", () => { elements.log.textContent = ""; });

let buttonState = 0;
function setVirtualButton(index, pressed) {
  const mask = 1 << index;
  buttonState = pressed ? buttonState | mask : buttonState & ~mask;
  try { state.player?.setButtons(buttonState); } catch {}
  document.querySelector(`[data-pico-button="${index}"]`)?.classList.toggle("active", pressed);
}

for (const button of document.querySelectorAll("[data-pico-button]")) {
  const index = Number(button.dataset.picoButton);
  button.addEventListener("pointerdown", event => { event.preventDefault(); button.setPointerCapture(event.pointerId); setVirtualButton(index, true); });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) button.addEventListener(type, () => setVirtualButton(index, false));
}

const keyInputs = [...document.querySelectorAll("[data-key-button]")];
try {
  const saved = JSON.parse(localStorage.getItem(INPUT_MAPPING_STORAGE_KEY) || "null");
  if (Array.isArray(saved)) keyInputs.forEach(input => { if (saved[Number(input.dataset.keyButton)]) input.value = saved[Number(input.dataset.keyButton)]; });
} catch {}
const saveInputMapping = () => localStorage.setItem(INPUT_MAPPING_STORAGE_KEY, JSON.stringify(keyInputs.map(input => input.value.trim())));
keyInputs.forEach(input => input.addEventListener("change", saveInputMapping));

function mappedButton(code) {
  const input = keyInputs.find(item => item.value.trim() === code);
  return input ? Number(input.dataset.keyButton) : -1;
}
for (const type of ["keydown", "keyup"]) window.addEventListener(type, event => {
  if (/^(?:INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")) return;
  const index = mappedButton(event.code);
  if (index < 0) return;
  event.preventDefault();
  setVirtualButton(index, type === "keydown");
});

document.querySelector("#refresh-saves").addEventListener("click", () => {
  try {
    const files = state.player?.listSaveFiles() || [];
    document.querySelector("#save-status").textContent = files.length ? `Save files: ${files.join(", ")}` : "Save files: none";
  } catch (error) { setStatus(error.message, true); }
});
document.querySelector("#clear-saves").addEventListener("click", () => {
  if (!confirm("Clear all PICO-8 cartdata saves for this runtime origin?")) return;
  void state.player?.clearSaveFiles().then(() => {
    document.querySelector("#save-status").textContent = "Save files: none";
    setStatus("Save data cleared");
  }).catch(error => setStatus(error.message, true));
});

renderFiles();
for (const [signature, description] of PICO8_API) {
  const item = document.createElement("div");
  const code = document.createElement("code");
  code.textContent = signature;
  item.append(code, ` — ${description}`);
  document.querySelector("#api-reference").append(item);
}
for (const [index, colour] of LABEL_PALETTE.entries()) {
  const option = document.createElement("option");
  option.value = String(index);
  option.textContent = `${index}: ${colour}`;
  option.style.backgroundColor = colour;
  elements.assetColor.append(option);
}
selectFile(state.active, { persistSelection: false });
sourceMetrics();
state.compiler = new BrowserCompiler("compiler-worker.js");
state.player = new Pico8Player(elements.player, { shellUrl: "index.html" });
state.core = new Pico8RuntimeCore({ compiler: state.compiler, player: state.player });
state.core.ready().then(info => setStatus(`Browser compiler ready (Pyodide ${info.pyodide})`)).catch(error => setStatus(`Compiler unavailable: ${error.message}`, true));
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

// Hydrate IndexedDB after first paint. If the user edits before the read
// finishes, their in-memory revision wins and is saved instead of being
// overwritten by an older asynchronous record.
void (async () => {
  try {
    const projects = await listProjects();
    if (projects.length && !projects.some(project => project.key === state.projectKey)) state.projectKey = projects[0].key;
    const project = await loadProject(state.projectKey);
    state.hydrated = true;
    if (project && !state.userEditedBeforeHydration) applyProject(project);
    else await flushPersist("initial-hydration");
    await renderProjectList();
    await renderSnapshots();
    setStatus(`Project ${state.projectKey} restored from ${projectStorageInfo().backend}`);
  } catch (error) {
    state.hydrated = true;
    console.warn("project hydration failed", error);
    setStatus(`Project storage unavailable: ${error.message}`, true);
  }
})();
