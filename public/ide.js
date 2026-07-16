"use strict";

import { BrowserCompiler } from "./compiler-client.js?v=creator-10";
import { Pico8Player } from "./player-sdk.js?v=creator-10";
import { Pico8RuntimeCore } from "./core/runtime-core.js?v=creator-10";
import { createProjectFromTemplate, DEFAULT_PROJECT_SOURCE, listProjectTemplates, projectTemplateInfo } from "./core/project-templates.js?v=creator-10";
import { decodeP8Png, encodeP8Png } from "./p8-png.js?v=creator-10";
import { codeViewFromSource, readLabelSection, resourcePayloadFromSource, writeCodeView, writeLabelSection, writeResourceSections } from "./cart-source.js?v=creator-10";
import { RESOURCE_BYTES } from "./cart-format.js?v=creator-10";
import { createResourceWorkspace, LABEL_PALETTE } from "./resource-workspace.js?v=creator-10";
import { createResourceAudioPreview } from "./resource-audio-preview.js?v=creator-10";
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
} from "./project-store.js?v=creator-10";

const STORAGE_KEY = "pico8-web-runtime.ide.project.v1";
const ACTIVE_PROJECT_STORAGE_KEY = "pico8-web-runtime.ide.active-project";
const INPUT_MAPPING_STORAGE_KEY = "pico8-web-runtime.ide.input-mapping";
const WORKSPACE_STORAGE_KEY = "pico8-web-runtime.ide.workspace";
const DEFAULT_SOURCE = DEFAULT_PROJECT_SOURCE;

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
  resourceRoot: document.querySelector("#resource-workspace"),
  assetDirty: document.querySelector("#asset-dirty-mark"),
  exportCart: document.querySelector("#export-cart"),
  exportPng: document.querySelector("#export-png"),
  exportProject: document.querySelector("#export-project"),
  importProject: document.querySelector("#import-project"),
  projectInput: document.querySelector("#project-input"),
  projectImportMode: document.querySelector("#project-import-mode"),
  projectSelect: document.querySelector("#project-select"),
  snapshotSelect: document.querySelector("#snapshot-select"),
  projectTemplate: document.querySelector("#project-template"),
  newProjectName: document.querySelector("#new-project-name"),
  templatePreview: document.querySelector("#template-preview"),
  newProject: document.querySelector("#new-project"),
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
  label: new Uint8Array(128 * 128),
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
  resourcePayload: null,
  resourceError: "",
  resourceWorkspace: null,
  audioPreview: createResourceAudioPreview(),
  workspace: "code",
};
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

function selectedProjectTemplate() {
  return projectTemplateInfo(elements.projectTemplate.value);
}

function renderProjectTemplateSelection({ updateName = false } = {}) {
  const template = selectedProjectTemplate();
  const fileLabel = `${template.files.length} file${template.files.length === 1 ? "" : "s"}: ${template.files.join(", ")}`;
  elements.templatePreview.textContent = `${template.description} Creates ${fileLabel}. Current project stays unchanged.`;
  elements.newProject.textContent = `Create ${template.label}`;
  elements.newProject.title = `Create a new project from ${template.label}`;
  if (updateName) elements.newProjectName.value = template.suggestedName;
  return template;
}

function renderProjectTemplateCatalog() {
  elements.projectTemplate.replaceChildren();
  for (const template of listProjectTemplates()) {
    const option = document.createElement("option");
    option.value = template.id;
    option.textContent = template.label;
    elements.projectTemplate.append(option);
  }
  renderProjectTemplateSelection({ updateName: true });
}

function setWorkspace(name) {
  const target = ["code", "resources", "run"].includes(name) ? name : "code";
  state.workspace = target;
  for (const button of document.querySelectorAll("[data-workspace-target]")) {
    const active = button.dataset.workspaceTarget === target;
    button.classList.toggle("active", active);
    button.setAttribute("aria-current", active ? "page" : "false");
  }
  for (const panel of document.querySelectorAll("[data-workspace-panel]")) {
    const active = panel.dataset.workspacePanel === target;
    panel.hidden = !active;
    panel.classList.toggle("active", active);
  }
  try { localStorage.setItem(WORKSPACE_STORAGE_KEY, target); } catch {}
  if (target === "resources") state.resourceWorkspace?.render();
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
  reloadResourceDocument({ resetHistory: true });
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
  const template = selectedProjectTemplate();
  const key = elements.newProjectName.value.trim();
  if (!key) {
    elements.newProjectName.focus();
    throw new Error("enter a project name before creating from a template");
  }
  if (await loadProject(key)) throw new Error(`project already exists: ${key}`);
  await flushPersist("before-new-project");
  const project = createProjectFromTemplate(template.id);
  await saveProject(project, key);
  state.projectKey = key;
  localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, key);
  applyProject(project);
  await saveProjectSnapshot(project, key, "project-created");
  await renderProjectList();
  await renderSnapshots();
  setStatus(`Created project ${key} from ${template.label} (${template.files.length} file${template.files.length === 1 ? "" : "s"})`);
}

async function renameCurrentProject() {
  const target = prompt("Rename project", state.projectKey)?.trim();
  if (!target || target === state.projectKey) return;
  await flushPersist("before-project-rename");
  await renameStoredProject(state.projectKey, target);
  state.projectKey = target;
  localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, target);
  renderAssets();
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

function usesCodeProjection(name) {
  return String(name || "").toLowerCase().endsWith(".p8");
}

function editorSourceFor(name) {
  const source = state.files[name] || "";
  return usesCodeProjection(name) ? codeViewFromSource(source) : source;
}

function commitSourceEditor() {
  const edited = elements.source.value;
  state.files[state.active] = usesCodeProjection(state.active)
    ? writeCodeView(state.files[state.active], edited)
    : edited;
  return state.files[state.active];
}

function selectFile(name, options = {}) {
  if (!Object.hasOwn(state.files, name)) return;
  state.active = name;
  elements.active.textContent = name;
  elements.source.value = editorSourceFor(name);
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
  renderAssets();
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
  const source = commitSourceEditor();
  persist();
  return new TextEncoder().encode(source);
}

function resourceDocumentKey() {
  return `${state.projectKey}:${state.main}`;
}

function reloadResourceDocument({ resetHistory = true } = {}) {
  state.audioPreview.stop();
  try {
    state.label = readLabelSection(state.files[state.main]);
    state.resourcePayload = state.lastCompile?.payload || resourcePayloadFromSource(state.files[state.main]);
    state.resourceError = "";
  } catch (error) {
    state.resourcePayload = null;
    state.resourceError = `Resource source error: ${error.message}`;
  }
  renderAssets({ resetHistory });
}

function renderAssets({ resetHistory = false } = {}) {
  elements.exportCart.disabled = !state.lastCompile || state.busy;
  elements.exportPng.disabled = !state.lastCompile || state.busy;
  elements.assetDirty.textContent = state.assetDirty ? "●" : "";
  state.resourceWorkspace?.load({
    payload: state.resourcePayload,
    label: state.label,
    documentKey: resourceDocumentKey(),
    readOnly: state.busy || !state.resourcePayload,
    error: state.resourceError,
    dirty: state.assetDirty,
    resetHistory,
  });
}

function updateSourceEditorFromMain() {
  if (state.active !== state.main) return;
  const start = elements.source.selectionStart;
  const end = elements.source.selectionEnd;
  elements.source.value = editorSourceFor(state.main);
  elements.source.setSelectionRange(Math.min(start, elements.source.value.length), Math.min(end, elements.source.value.length));
  renderEditorDecorations();
  sourceMetrics();
}

function commitResourceChange(change) {
  if (!state.resourcePayload || !Object.hasOwn(state.files, state.main)) return;
  if (change.payloadChanged) {
    state.files[state.main] = writeResourceSections(state.files[state.main], state.resourcePayload);
    if (state.lastCompile && state.lastCompile.payload !== state.resourcePayload) {
      state.lastCompile.payload.set(state.resourcePayload.subarray(0, RESOURCE_BYTES), 0);
    }
  }
  if (change.labelChanged) state.files[state.main] = writeLabelSection(state.files[state.main], state.label);
  updateSourceEditorFromMain();
  state.dirty = true;
  state.assetDirty = true;
  state.revision += 1;
  state.compiledRevision = state.lastCompile ? state.revision : null;
  elements.dirty.textContent = "●";
  elements.assetDirty.textContent = "●";
  elements.exportCart.disabled = !state.lastCompile;
  elements.exportPng.disabled = !state.lastCompile;
  const action = change.historyAction ? `${change.historyAction === "undo" ? "Undid" : "Redid"} ${change.reason}` : change.reason;
  setStatus(`${action} — saved to ${state.main}${state.lastCompile ? "; Run payload updated" : ""}`);
  if (!state.lastCompile) scheduleAutoCompile();
  persist({ reason: "resource-edit" });
  if (window.__pico8Ide) window.__pico8Ide.lastCompile = state.lastCompile;
}

async function previewAudio({ kind, index }) {
  if (kind === "stop") {
    state.audioPreview.stop();
    setStatus("Resource audio preview stopped");
    return;
  }
  if (!state.resourcePayload || !["music", "sfx"].includes(kind)) return;
  try {
    const preview = kind === "music"
      ? await state.audioPreview.playMusicPattern(state.resourcePayload, index & 63)
      : await state.audioPreview.playSfx(state.resourcePayload, index & 63);
    setStatus(`Previewing ${kind === "music" ? `Pattern ${preview.index}` : `SFX ${preview.index}`} locally · ${preview.voices} voice${preview.voices === 1 ? "" : "s"} · ${preview.duration.toFixed(2)}s`);
  } catch (error) {
    setStatus(`Audio preview failed: ${error.message}`, true);
  }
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
    state.importedPayload = !mergeMode && Boolean(result.payload);
    state.assetDirty = false;
    elements.active.textContent = state.active;
    elements.source.value = editorSourceFor(state.active);
    elements.dirty.textContent = "";
    elements.assetDirty.textContent = "";
    renderFiles();
    reloadResourceDocument({ resetHistory: true });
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
    state.resourcePayload = state.lastCompile.payload;
    state.resourceError = "";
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
    setWorkspace("run");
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
    reloadResourceDocument({ resetHistory: true });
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
  reloadResourceDocument({ resetHistory: true });
  selectFile(state.active);
  setStatus(`Deleted ${previous}`);
}

function setMainFile() {
  if (!state.active.toLowerCase().endsWith(".p8")) return setStatus("The main cart must be a .p8 file", true);
  state.main = state.active;
  state.lastCompile = null;
  state.compiledSourceFile = null;
  state.dirty = true;
  state.revision += 1;
  reloadResourceDocument({ resetHistory: true });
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
      elements.source.value = editorSourceFor(sourceName);
      elements.dirty.textContent = "";
      elements.assetDirty.textContent = "";
      renderFiles();
      reloadResourceDocument({ resetHistory: true });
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
  commitSourceEditor();
  state.dirty = true;
  state.lastCompile = null;
  state.importedPayload = false;
  state.compiledSourceFile = null;
  state.revision += 1;
  state.compiledRevision = null;
  elements.dirty.textContent = "●";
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
elements.projectTemplate.addEventListener("change", () => {
  const template = renderProjectTemplateSelection({ updateName: true });
  setStatus(`${template.label} selected — create a new project to apply it; ${state.projectKey} is unchanged`);
});
elements.newProjectName.addEventListener("keydown", event => {
  if (event.key === "Enter") {
    event.preventDefault();
    runProjectAction(createProject);
  }
});
elements.newProject.addEventListener("click", () => runProjectAction(createProject));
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
for (const button of document.querySelectorAll("[data-workspace-target]")) button.addEventListener("click", () => setWorkspace(button.dataset.workspaceTarget));
elements.compile.addEventListener("click", () => compile().catch(() => {}));
elements.autoCompile.addEventListener("change", scheduleAutoCompile);
elements.run.addEventListener("click", () => run());
elements.restart.addEventListener("click", () => {
  try { setWorkspace("run"); state.player?.restart(); setStatus("Restart requested"); } catch (error) { setStatus(error.message, true); }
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

renderProjectTemplateCatalog();
renderFiles();
for (const [signature, description] of PICO8_API) {
  const item = document.createElement("div");
  const code = document.createElement("code");
  code.textContent = signature;
  item.append(code, ` — ${description}`);
  document.querySelector("#api-reference").append(item);
}
state.resourceWorkspace = createResourceWorkspace({
  root: elements.resourceRoot,
  onCommit: commitResourceChange,
  onPreview: request => { void previewAudio(request); },
});
reloadResourceDocument({ resetHistory: true });
selectFile(state.active, { persistSelection: false });
sourceMetrics();
setWorkspace(localStorage.getItem(WORKSPACE_STORAGE_KEY) || "code");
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
  setWorkspace,
  templates: {
    list: listProjectTemplates,
    selected: selectedProjectTemplate,
    create: createProjectFromTemplate,
  },
  resources: state.resourceWorkspace,
  storageInfo: projectStorageInfo,
  snapshot: () => ({ workspace: state.workspace, active: state.active, source: state.files[state.active], editorSource: elements.source.value, compiled: Boolean(state.lastCompile), status: elements.status.textContent, template: selectedProjectTemplate(), resources: state.resourceWorkspace.snapshot(), audioPreview: state.audioPreview.snapshot() }),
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
