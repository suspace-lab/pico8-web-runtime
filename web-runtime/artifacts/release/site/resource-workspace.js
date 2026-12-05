"use strict";

import {
  CART_BYTES,
  PALETTE,
  RESOURCE_BYTES,
  decodeMusicCell,
  decodeSfxNote,
  encodeMusicCell,
  encodeSfxNote,
  readFlag,
  readMapCell,
  readMusicCell,
  readSfxNote,
  readSfxProperties,
  readSpritePixel,
  writeFlag,
  writeMapCell,
  writeMusicCell,
  writeSfxNote,
  writeSfxProperties,
  writeSpritePixel,
} from "./cart-format.js";
import {
  RESOURCE_KINDS,
  RESOURCE_WORKSPACES,
  resourceKindForWorkspace,
  resourceKindLabel,
  resourceWorkspaceForKind,
} from "./core/resource-workspaces.js";

export { RESOURCE_KINDS, RESOURCE_WORKSPACES } from "./core/resource-workspaces.js";

const EXTENDED_PALETTE = Object.freeze([
  "#291814", "#111d35", "#422136", "#125359", "#742f29", "#49333b", "#a28879", "#f3ef7d",
  "#be1250", "#ff6c24", "#a8e72e", "#00b543", "#065ab5", "#754665", "#ff6e59", "#ff9d81",
]);
export const LABEL_PALETTE = Object.freeze([...PALETTE, ...EXTENDED_PALETTE]);

const EFFECT_NAMES = Object.freeze(["None", "Slide", "Vibrato", "Drop", "Fade in", "Fade out", "Arpeggio fast", "Arpeggio slow"]);
const BUILTIN_INSTRUMENTS = Object.freeze(["Triangle", "Tilted saw", "Saw", "Square", "Pulse", "Organ", "Noise", "Phaser"]);
const SFX_STEP_WIDTH = 32;
const SFX_HEADER_HEIGHT = 24;
const SFX_PITCH_HEIGHT = 384;

function clamp(value, min, max) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : min;
}

function canvasPoint(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: clamp(Math.floor((event.clientX - rect.left) * canvas.width / Math.max(1, rect.width)), 0, canvas.width - 1),
    y: clamp(Math.floor((event.clientY - rect.top) * canvas.height / Math.max(1, rect.height)), 0, canvas.height - 1),
  };
}

export function rasterLine(x0, y0, x1, y1) {
  const points = [];
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0);
  const sy = y0 < y1 ? 1 : -1;
  let error = dx + dy;
  while (true) {
    points.push([x, y]);
    if (x === x1 && y === y1) break;
    const doubled = 2 * error;
    if (doubled >= dy) { error += dy; x += sx; }
    if (doubled <= dx) { error += dx; y += sy; }
  }
  return points;
}

export function floodFill(width, height, read, write, startX, startY, replacement) {
  const target = read(startX, startY);
  if (target === replacement) return 0;
  const pending = [[startX, startY]];
  const visited = new Uint8Array(width * height);
  let changed = 0;
  while (pending.length) {
    const [x, y] = pending.pop();
    const offset = y * width + x;
    if (visited[offset] || read(x, y) !== target) continue;
    visited[offset] = 1;
    write(x, y, replacement);
    changed += 1;
    if (x > 0) pending.push([x - 1, y]);
    if (x + 1 < width) pending.push([x + 1, y]);
    if (y > 0) pending.push([x, y - 1]);
    if (y + 1 < height) pending.push([x, y + 1]);
  }
  return changed;
}

export class TransactionHistory {
  constructor(limit = 100) {
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
  }

  clear() { this.undoStack = []; this.redoStack = []; }
  push(entry) {
    if (!entry?.changes?.length) return false;
    this.undoStack.push(entry);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
    return true;
  }
  undo() {
    const entry = this.undoStack.pop();
    if (entry) this.redoStack.push(entry);
    return entry || null;
  }
  redo() {
    const entry = this.redoStack.pop();
    if (entry) this.undoStack.push(entry);
    return entry || null;
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
}

function noteName(pitch) {
  const names = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
  return `${names[pitch % 12]}${Math.floor(pitch / 12)}`;
}

function optionList(count, selected, label = value => String(value)) {
  return Array.from({ length: count }, (_, value) => `<option value="${value}"${value === selected ? " selected" : ""}>${label(value)}</option>`).join("");
}

function paletteButtons(colours, selected) {
  return colours.map((colour, index) => `<button class="resource-swatch${index === selected ? " active" : ""}" data-action="colour" data-value="${index}" style="--swatch:${colour}" aria-label="Colour ${index}: ${colour}" aria-pressed="${index === selected}"><span>${index.toString(16).toUpperCase()}</span></button>`).join("");
}

function createPixelSheet(payload) {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(128, 128);
  for (let y = 0; y < 128; y += 1) for (let x = 0; x < 128; x += 1) {
    const colour = PALETTE[readSpritePixel(payload, x, y)];
    const offset = (y * 128 + x) * 4;
    image.data[offset] = Number.parseInt(colour.slice(1, 3), 16);
    image.data[offset + 1] = Number.parseInt(colour.slice(3, 5), 16);
    image.data[offset + 2] = Number.parseInt(colour.slice(5, 7), 16);
    image.data[offset + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export function createResourceWorkspace({ root, onCommit = () => {}, onPreview = () => {} } = {}) {
  if (!(root instanceof Element)) throw new TypeError("resource workspace root is required");
  root.classList.add("resource-workspace");
  root.tabIndex = 0;
  root.innerHTML = `
    <nav class="resource-tabs" aria-label="Resource workspace">
      ${RESOURCE_WORKSPACES.map(workspace => `<button type="button" data-resource-group="${workspace.id}">${workspace.label}</button>`).join("")}
    </nav>
    <nav class="resource-subtabs" data-role="subtabs" aria-label="Resource editor"></nav>
    <div class="resource-toolbar" role="toolbar" aria-label="Resource tools">
      <div class="resource-tool-group" data-role="tools">
        <button type="button" data-tool="pencil" title="Pencil (B)">Pencil</button>
        <button type="button" data-tool="erase" title="Erase (E)">Erase</button>
        <button type="button" data-tool="fill" title="Fill (F)">Fill</button>
        <button type="button" data-tool="pick" title="Pick colour or value (I)">Pick</button>
        <button type="button" data-tool="pan" title="Pan (H)">Pan</button>
      </div>
      <span class="resource-toolbar-spacer"></span>
      <label data-role="zoom">Zoom <select data-action="zoom"><option value="0.5">50%</option><option value="1">100%</option><option value="2">200%</option><option value="4">400%</option><option value="8">800%</option></select></label>
      <label data-role="grid"><input type="checkbox" data-action="grid" checked> Grid</label>
      <button type="button" class="resource-inspector-toggle" data-action="inspector" aria-controls="resource-inspector" aria-expanded="true">Hide inspector</button>
      <button type="button" data-action="undo" title="Undo (Ctrl/Cmd+Z)">Undo</button>
      <button type="button" data-action="redo" title="Redo (Ctrl/Cmd+Shift+Z)">Redo</button>
    </div>
    <div class="resource-message" data-role="message" aria-live="polite"></div>
    <div class="sfx-browser" data-role="sfx-browser" hidden></div>
    <div class="resource-layout">
      <section class="resource-stage" aria-label="Resource editor">
        <div class="resource-canvas-scroll" data-role="scroll">
          <canvas data-role="primary" tabindex="0" aria-label="Editable resource canvas"></canvas>
        </div>
        <div class="resource-dom-editor" data-role="dom-editor" hidden></div>
      </section>
      <aside class="resource-inspector" id="resource-inspector" aria-label="Resource inspector">
        <canvas class="resource-navigator" data-role="navigator" width="256" height="256" tabindex="0" aria-label="Sprite navigator"></canvas>
        <div data-role="inspector"></div>
      </aside>
    </div>`;

  const elements = {
    primary: root.querySelector('[data-role="primary"]'),
    navigator: root.querySelector('[data-role="navigator"]'),
    scroll: root.querySelector('[data-role="scroll"]'),
    domEditor: root.querySelector('[data-role="dom-editor"]'),
    inspector: root.querySelector('[data-role="inspector"]'),
    message: root.querySelector('[data-role="message"]'),
    tools: root.querySelector('[data-role="tools"]'),
    zoom: root.querySelector('[data-role="zoom"]'),
    grid: root.querySelector('[data-role="grid"]'),
    subtabs: root.querySelector('[data-role="subtabs"]'),
    sfxBrowser: root.querySelector('[data-role="sfx-browser"]'),
  };

  const history = new TransactionHistory(100);
  const selection = { sprite: 0, tile: 0, flag: 0, pattern: 0, sfx: 0, note: 0 };
  const zoom = { sprite: 2, map: 1, flags: 1, music: 1, sfx: 1, label: 4 };
  let payload = null;
  let label = null;
  let documentKey = null;
  let readOnly = true;
  let loadError = "Compile or load a .p8 source to edit resources.";
  let dirty = false;
  let kind = "sprite";
  const lastKindByWorkspace = Object.fromEntries(RESOURCE_WORKSPACES.map(workspace => [workspace.id, workspace.kinds[0]]));
  let tool = "pencil";
  let colour = 8;
  let grid = true;
  let transaction = null;
  let activePointer = null;
  let lastCell = null;
  let panOrigin = null;
  let spriteClipboard = null;
  let animationTimer = null;
  let animationEnd = 0;
  let inspectorCollapsed = false;
  let hoverCell = null;

  function snapshotArrays() {
    return {
      payload: payload ? payload.slice(0, RESOURCE_BYTES) : null,
      label: label ? new Uint8Array(label) : null,
    };
  }

  function beginTransaction(reason) {
    if (transaction || readOnly || !payload || !label) return false;
    transaction = { reason, before: snapshotArrays() };
    return true;
  }

  function commitTransaction(historyAction = null) {
    if (!transaction || !payload || !label) return false;
    const changes = [];
    let payloadChanged = false;
    let labelChanged = false;
    for (let index = 0; index < RESOURCE_BYTES; index += 1) {
      const before = transaction.before.payload[index];
      const after = payload[index];
      if (before !== after) { changes.push({ target: "payload", index, before, after }); payloadChanged = true; }
    }
    for (let index = 0; index < label.length; index += 1) {
      const before = transaction.before.label[index];
      const after = label[index];
      if (before !== after) { changes.push({ target: "label", index, before, after }); labelChanged = true; }
    }
    const entry = { kind, reason: transaction.reason, changes };
    transaction = null;
    if (!changes.length) { render(); return false; }
    if (!historyAction) history.push(entry);
    dirty = true;
    onCommit({ kind, reason: entry.reason, payloadChanged, labelChanged, historyAction, changes: changes.length });
    render();
    return true;
  }

  function transact(reason, change) {
    if (!beginTransaction(reason)) return false;
    change();
    return commitTransaction();
  }

  function applyHistory(entry, direction) {
    if (!entry) return false;
    let payloadChanged = false;
    let labelChanged = false;
    for (const change of entry.changes) {
      const value = direction === "undo" ? change.before : change.after;
      if (change.target === "payload") { payload[change.index] = value; payloadChanged = true; }
      else { label[change.index] = value; labelChanged = true; }
    }
    dirty = true;
    onCommit({ kind: entry.kind, reason: entry.reason, payloadChanged, labelChanged, historyAction: direction, changes: entry.changes.length });
    render();
    return true;
  }

  function undo() { return applyHistory(history.undo(), "undo"); }
  function redo() { return applyHistory(history.redo(), "redo"); }

  function renderSpriteNavigator() {
    const ctx = elements.navigator.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 256, 256);
    ctx.drawImage(createPixelSheet(payload), 0, 0, 256, 256);
    ctx.strokeStyle = "rgba(255,255,255,.18)";
    ctx.lineWidth = 1;
    for (let n = 0; n <= 16; n += 1) {
      ctx.beginPath(); ctx.moveTo(n * 16 + .5, 0); ctx.lineTo(n * 16 + .5, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, n * 16 + .5); ctx.lineTo(256, n * 16 + .5); ctx.stroke();
    }
    const selected = kind === "map" ? selection.tile : kind === "flags" ? selection.flag : selection.sprite;
    ctx.strokeStyle = "#fff1e8";
    ctx.lineWidth = 3;
    ctx.strokeRect((selected & 15) * 16 + 1.5, (selected >> 4) * 16 + 1.5, 13, 13);
  }

  function drawSprite() {
    const canvas = elements.primary;
    canvas.width = 256;
    canvas.height = 256;
    canvas.style.width = `${256 * zoom.sprite}px`;
    canvas.style.height = `${256 * zoom.sprite}px`;
    const ctx = canvas.getContext("2d");
    const baseX = (selection.sprite & 15) * 8;
    const baseY = (selection.sprite >> 4) * 8;
    ctx.clearRect(0, 0, 256, 256);
    for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) {
      ctx.fillStyle = PALETTE[readSpritePixel(payload, baseX + x, baseY + y)];
      ctx.fillRect(x * 32, y * 32, 32, 32);
    }
    if (grid) {
      ctx.strokeStyle = "rgba(255,255,255,.2)";
      for (let n = 0; n <= 8; n += 1) {
        ctx.beginPath(); ctx.moveTo(n * 32 + .5, 0); ctx.lineTo(n * 32 + .5, 256); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, n * 32 + .5); ctx.lineTo(256, n * 32 + .5); ctx.stroke();
      }
    }
  }

  function drawMap() {
    const canvas = elements.primary;
    canvas.width = 1024;
    canvas.height = 512;
    canvas.style.width = `${1024 * zoom.map}px`;
    canvas.style.height = `${512 * zoom.map}px`;
    const ctx = canvas.getContext("2d");
    const sheet = createPixelSheet(payload);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < 64; y += 1) for (let x = 0; x < 128; x += 1) {
      const tile = readMapCell(payload, x, y);
      ctx.drawImage(sheet, (tile & 15) * 8, (tile >> 4) * 8, 8, 8, x * 8, y * 8, 8, 8);
    }
    if (grid && zoom.map >= 1) {
      ctx.strokeStyle = "rgba(255,255,255,.13)";
      ctx.lineWidth = 1;
      for (let x = 0; x <= 128; x += 1) { ctx.beginPath(); ctx.moveTo(x * 8 + .5, 0); ctx.lineTo(x * 8 + .5, 512); ctx.stroke(); }
      for (let y = 0; y <= 64; y += 1) { ctx.beginPath(); ctx.moveTo(0, y * 8 + .5); ctx.lineTo(1024, y * 8 + .5); ctx.stroke(); }
    }
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = "#ffcf6d";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 256); ctx.lineTo(1024, 256); ctx.stroke();
    ctx.restore();
  }

  function drawFlags() {
    const canvas = elements.primary;
    canvas.width = 512;
    canvas.height = 512;
    canvas.style.width = `${512 * zoom.flags}px`;
    canvas.style.height = `${512 * zoom.flags}px`;
    const ctx = canvas.getContext("2d");
    const sheet = createPixelSheet(payload);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#080b10";
    ctx.fillRect(0, 0, 512, 512);
    for (let tile = 0; tile < 256; tile += 1) {
      const x = tile & 15;
      const y = tile >> 4;
      ctx.drawImage(sheet, x * 8, y * 8, 8, 8, x * 32, y * 32, 32, 32);
      const flags = readFlag(payload, tile & 127, tile >> 7);
      for (let bit = 0; bit < 8; bit += 1) {
        ctx.fillStyle = flags & (1 << bit) ? PALETTE[(bit + 8) & 15] : "rgba(0,0,0,.72)";
        ctx.fillRect(x * 32 + bit * 4, y * 32 + 28, 4, 4);
      }
    }
    ctx.strokeStyle = "rgba(255,255,255,.16)";
    for (let n = 0; n <= 16; n += 1) {
      ctx.beginPath(); ctx.moveTo(n * 32 + .5, 0); ctx.lineTo(n * 32 + .5, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, n * 32 + .5); ctx.lineTo(512, n * 32 + .5); ctx.stroke();
    }
    ctx.strokeStyle = "#fff1e8";
    ctx.lineWidth = 3;
    ctx.strokeRect((selection.flag & 15) * 32 + 1.5, (selection.flag >> 4) * 32 + 1.5, 29, 29);
  }

  function sfxHasNotes(sound) {
    for (let step = 0; step < 32; step += 1) {
      if (decodeSfxNote(readSfxNote(payload, sound, step)).volume > 0) return true;
    }
    return false;
  }

  function renderSfxBrowser() {
    const soundLabel = selection.sfx.toString().padStart(2, "0");
    const selector = Array.from({ length: 64 }, (_, sound) => {
      const selected = sound === selection.sfx;
      const populated = sfxHasNotes(sound);
      const description = `SFX ${sound.toString().padStart(2, "0")}${populated ? ", contains notes" : ", empty"}`;
      return `<button type="button" data-action="sfx-select" data-value="${sound}" class="${selected ? "active " : ""}${populated ? "has-notes" : ""}" aria-label="${description}" aria-pressed="${selected}" title="${description} · 0x${sound.toString(16).padStart(2, "0").toUpperCase()}"><span>${sound.toString().padStart(2, "0")}</span></button>`;
    }).join("");
    elements.sfxBrowser.innerHTML = `<div class="sfx-browser-heading"><div><span class="resource-kicker">Sound effect</span><strong>SFX ${soundLabel}</strong><small>Choose a sound, draw its pitch, then edit the selected step.</small></div><div class="resource-audio-actions"><button type="button" data-action="sfx-prev"${selection.sfx === 0 ? " disabled" : ""} aria-label="Previous SFX">←</button><button type="button" data-action="sfx-next"${selection.sfx === 63 ? " disabled" : ""} aria-label="Next SFX">→</button><button type="button" class="primary" data-action="preview">Play SFX</button><button type="button" data-action="stop-preview">Stop</button></div></div><div class="sfx-selector" aria-label="SFX selector">${selector}</div><div class="sfx-grid-help"><span><b>Draw pitch</b> paints and unmutes steps.</span><span><b>Mute</b> silences steps.</span><span><b>Select step</b> changes selection without editing.</span><kbd>Space</kbd><span>plays this SFX.</span></div>`;
  }

  function drawSfx() {
    const canvas = elements.primary;
    canvas.width = SFX_STEP_WIDTH * 32;
    canvas.height = SFX_HEADER_HEIGHT + SFX_PITCH_HEIGHT;
    canvas.style.width = "100%";
    canvas.style.height = `${canvas.height}px`;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#080b10";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const properties = readSfxProperties(payload, selection.sfx);
    if (properties.loopEnd > properties.loopStart) {
      ctx.fillStyle = "rgba(41,173,255,.08)";
      ctx.fillRect(properties.loopStart * SFX_STEP_WIDTH, SFX_HEADER_HEIGHT, (properties.loopEnd - properties.loopStart) * SFX_STEP_WIDTH, SFX_PITCH_HEIGHT);
    }
    for (let step = 0; step < 32; step += 1) {
      const x = step * SFX_STEP_WIDTH;
      ctx.fillStyle = step === selection.note ? "rgba(255,241,232,.16)" : step % 4 === 0 ? "rgba(255,255,255,.035)" : "transparent";
      ctx.fillRect(x, SFX_HEADER_HEIGHT, SFX_STEP_WIDTH, SFX_PITCH_HEIGHT);
      ctx.fillStyle = step === selection.note ? "#fff1e8" : "#78889a";
      ctx.font = "10px ui-monospace,monospace";
      ctx.textAlign = "center";
      ctx.fillText(step.toString().padStart(2, "0"), x + SFX_STEP_WIDTH / 2, 16);
      ctx.strokeStyle = step === selection.note ? "rgba(255,241,232,.7)" : "rgba(255,255,255,.08)";
      ctx.lineWidth = step === selection.note ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, canvas.height); ctx.stroke();
    }
    ctx.strokeStyle = "rgba(255,255,255,.08)";
    ctx.lineWidth = 1;
    for (let pitch = 0; pitch <= 64; pitch += 4) {
      const y = SFX_HEADER_HEIGHT + SFX_PITCH_HEIGHT - pitch * 6 + .5;
      ctx.strokeStyle = pitch % 12 === 0 ? "rgba(121,216,255,.22)" : "rgba(255,255,255,.08)";
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(1024, y); ctx.stroke();
    }
    for (let note = 0; note < 32; note += 1) {
      const value = decodeSfxNote(readSfxNote(payload, selection.sfx, note));
      const x = note * SFX_STEP_WIDTH;
      const y = SFX_HEADER_HEIGHT + (63 - value.pitch) * 6;
      ctx.fillStyle = value.volume ? PALETTE[(value.instrument + 8) & 15] : "#27313e";
      ctx.fillRect(x + 4, y + 1, 24, 5);
      ctx.fillStyle = "rgba(255,255,255,.5)";
      ctx.fillRect(x + 4, canvas.height - 6 - value.volume * 3, 24, Math.max(1, value.volume * 3));
      if (note === selection.note) {
        ctx.strokeStyle = "#fff1e8";
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, 1, SFX_STEP_WIDTH - 2, canvas.height - 2);
      }
    }
  }

  function drawLabel() {
    const canvas = elements.primary;
    canvas.width = 128;
    canvas.height = 128;
    canvas.style.width = `${128 * zoom.label}px`;
    canvas.style.height = `${128 * zoom.label}px`;
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(128, 128);
    for (let index = 0; index < label.length; index += 1) {
      const value = LABEL_PALETTE[label[index]] || LABEL_PALETTE[0];
      image.data[index * 4] = Number.parseInt(value.slice(1, 3), 16);
      image.data[index * 4 + 1] = Number.parseInt(value.slice(3, 5), 16);
      image.data[index * 4 + 2] = Number.parseInt(value.slice(5, 7), 16);
      image.data[index * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    if (grid && zoom.label >= 4) {
      ctx.strokeStyle = "rgba(255,255,255,.2)";
      ctx.lineWidth = 1 / zoom.label;
      for (let n = 0; n <= 128; n += 1) {
        ctx.beginPath(); ctx.moveTo(n, 0); ctx.lineTo(n, 128); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, n); ctx.lineTo(128, n); ctx.stroke();
      }
    }
  }

  function renderMusicEditor() {
    const patternButtons = Array.from({ length: 64 }, (_, pattern) => `<button type="button" data-action="pattern" data-value="${pattern}" class="${pattern === selection.pattern ? "active" : ""}" title="Pattern ${pattern} · 0x${pattern.toString(16).padStart(2, "0").toUpperCase()}"><span>${pattern.toString().padStart(2, "0")}</span></button>`).join("");
    const channelRows = Array.from({ length: 4 }, (_, channel) => {
      const cell = decodeMusicCell(readMusicCell(payload, selection.pattern, channel));
      return `<div class="music-channel-row${cell.disabled ? " disabled" : ""}"><strong>Channel ${channel + 1}</strong><label class="music-enable"><input type="checkbox" data-field="music-enabled" data-channel="${channel}"${cell.disabled ? "" : " checked"}> Use channel</label><label class="music-sfx-field"><span>Sound</span><select data-field="music-sfx" data-channel="${channel}">${optionList(64, cell.sfx, value => `SFX ${value.toString().padStart(2, "0")}`)}</select></label><div class="music-channel-actions"><button type="button" data-action="preview-channel" data-channel="${channel}">Play</button><button type="button" data-action="edit-channel-sfx" data-channel="${channel}">Edit SFX</button></div></div>`;
    }).join("");
    const flow = [0, 1, 2].map(channel => decodeMusicCell(readMusicCell(payload, selection.pattern, channel)).flowFlag);
    elements.domEditor.innerHTML = `<div class="music-editor"><section class="music-pattern-browser"><header><strong>1. Choose a pattern</strong><span>Patterns play in numeric order.</span></header><div class="music-patterns" aria-label="Music patterns">${patternButtons}</div></section><section class="music-pattern-detail"><div class="music-pattern-header"><div><span class="resource-kicker">Selected pattern</span><h3>${selection.pattern.toString().padStart(2, "0")}</h3></div><div class="resource-audio-actions"><button type="button" class="primary" data-action="preview">Play pattern</button><button type="button" data-action="stop-preview">Stop</button></div></div><p class="music-instruction">2. Enable the channels you want, then choose one SFX for each channel.</p><div class="music-channels">${channelRows}</div><div class="music-flow-section"><strong>3. Playback flow</strong><div class="music-flow-grid"><label><input type="checkbox" data-field="music-flow" data-channel="0"${flow[0] ? " checked" : ""}><span><b>Loop start</b><small>Remember this pattern as the loop beginning.</small></span></label><label><input type="checkbox" data-field="music-flow" data-channel="1"${flow[1] ? " checked" : ""}><span><b>Loop back</b><small>After this pattern, jump to the latest loop start.</small></span></label><label><input type="checkbox" data-field="music-flow" data-channel="2"${flow[2] ? " checked" : ""}><span><b>Stop</b><small>Stop music after this pattern finishes.</small></span></label></div></div><p class="resource-help">Play pattern uses the instant browser preview. Run remains the final PICO-8 runtime check.</p></section></div>`;
  }

  function renderInspector() {
    elements.navigator.hidden = !["sprite", "map"].includes(kind);
    if (!elements.navigator.hidden) renderSpriteNavigator();
    if (kind === "sprite") {
      elements.inspector.innerHTML = `<h3>Sprite ${selection.sprite}</h3><label>Index <input type="number" min="0" max="255" value="${selection.sprite}" data-field="sprite-index"></label><div class="resource-palette">${paletteButtons(PALETTE, colour & 15)}</div><div class="resource-actions"><button type="button" data-action="copy-sprite">Copy</button><button type="button" data-action="paste-sprite"${spriteClipboard ? "" : " disabled"}>Paste</button><button type="button" data-action="flip-h">Flip H</button><button type="button" data-action="flip-v">Flip V</button></div><div class="resource-actions"><label>Anim end <input type="number" min="${selection.sprite}" max="255" value="${Math.max(selection.sprite, animationEnd)}" data-field="animation-end"></label><button type="button" data-action="animate">${animationTimer ? "Stop" : "Animate"}</button></div>`;
    } else if (kind === "map") {
      elements.inspector.innerHTML = `<h3>Map brush</h3><label>Sprite <input type="number" min="0" max="255" value="${selection.tile}" data-field="map-tile"></label><p class="resource-coordinate">Coordinate <output data-role="map-coordinate">${hoverCell ? `${hoverCell.x}, ${hoverCell.y}` : "—"}</output></p><p class="resource-callout warning"><strong>Why the map starts with Sprite 0</strong><br>Map memory defaults to value 0, so every untouched cell references Sprite 0. This is correct PICO-8 behaviour. Keep Sprite 0 blank when you want an empty-looking map; Erase writes 0.</p><p class="resource-callout warning">Rows 32–63 share memory with the lower half of the sprite sheet. Editing either view updates the other.</p><p class="resource-help">Drag to paint. Pick reads a tile. Pan drags the viewport.</p>`;
    } else if (kind === "flags") {
      const value = readFlag(payload, selection.flag & 127, selection.flag >> 7);
      elements.inspector.innerHTML = `<h3>Sprite ${selection.flag}</h3><label>Index <input type="number" min="0" max="255" value="${selection.flag}" data-field="flag-index"></label><div class="flag-value">0x${value.toString(16).padStart(2, "0").toUpperCase()}</div><div class="flag-bits">${Array.from({ length: 8 }, (_, bit) => `<button type="button" data-action="flag-bit" data-value="${bit}" class="${value & (1 << bit) ? "active" : ""}" aria-pressed="${Boolean(value & (1 << bit))}"><span>${bit}</span><small>${1 << bit}</small></button>`).join("")}</div>`;
    } else if (kind === "music") {
      elements.inspector.innerHTML = `<h3>Music checklist</h3><ol class="resource-steps"><li>Select a Pattern from 00–63.</li><li>Enable one or more channels.</li><li>Assign an existing SFX to each enabled channel.</li><li>Use Loop start/back only on the patterns that define the loop.</li><li>Press Play pattern to preview without leaving Resources.</li></ol><p class="resource-help">Disabled channels keep their selected SFX value, matching the PICO-8 music byte format.</p>`;
    } else if (kind === "sfx") {
      const note = decodeSfxNote(readSfxNote(payload, selection.sfx, selection.note));
      const properties = readSfxProperties(payload, selection.sfx);
      const loopStatus = properties.loopEnd > properties.loopStart ? `Steps ${properties.loopStart}–${properties.loopEnd - 1}` : "Off";
      elements.inspector.innerHTML = `<div class="resource-inspector-heading sfx-note-heading"><div><span class="resource-kicker">Selected step</span><h3>Step ${selection.note.toString().padStart(2, "0")}</h3></div><div class="sfx-step-nav"><button type="button" data-action="sfx-note-prev"${selection.note === 0 ? " disabled" : ""} aria-label="Previous step">←</button><button type="button" data-action="sfx-note-next"${selection.note === 31 ? " disabled" : ""} aria-label="Next step">→</button></div></div><div class="sfx-note-readout${note.volume === 0 ? " muted" : ""}"><strong>${noteName(note.pitch)}</strong><span>${note.volume === 0 ? "Muted" : `Volume ${note.volume}`} · ${note.instrument < 8 ? BUILTIN_INSTRUMENTS[note.instrument] : `Custom SFX ${note.instrument - 8}`}</span></div><label>Step <input type="number" min="0" max="31" value="${selection.note}" data-field="sfx-note"></label><label>Pitch <input type="range" min="0" max="63" value="${note.pitch}" data-field="sfx-pitch"><output>${noteName(note.pitch)} (${note.pitch})</output></label><label>Instrument <select data-field="sfx-instrument">${optionList(16, note.instrument, value => value < 8 ? `${value}: ${BUILTIN_INSTRUMENTS[value]}` : `Custom SFX ${value - 8}`)}</select></label><label>Volume <input type="range" min="0" max="7" value="${note.volume}" data-field="sfx-volume"><output>${note.volume}</output></label><label>Effect <select data-field="sfx-effect">${optionList(8, note.effect, value => `${value}: ${EFFECT_NAMES[value]}`)}</select></label><div class="resource-actions sfx-note-actions"><button type="button" data-action="sfx-copy-prev"${selection.note === 0 ? " disabled" : ""}>Copy previous</button><button type="button" data-action="sfx-clear-note"${note.volume === 0 ? " disabled" : ""}>Mute step</button></div><div class="resource-divider"></div><div class="sfx-section-heading"><h3>Playback</h3><span>Loop: ${loopStatus}</span></div><label>Speed <input type="number" min="1" max="255" value="${properties.speed}" data-field="sfx-speed"></label><label>Loop start <input type="number" min="0" max="32" value="${properties.loopStart}" data-field="sfx-loop-start"></label><label>Loop end <input type="number" min="0" max="32" value="${properties.loopEnd}" data-field="sfx-loop-end"></label><p class="resource-help">Loop is off when end is not greater than start. Play previews immediately; Compile/Run is not required.</p>`;
    } else {
      elements.inspector.innerHTML = `<h3>Label image</h3><div class="resource-palette label-palette">${paletteButtons(LABEL_PALETTE, colour)}</div><p class="resource-help">The 32-colour label is stored in the main .p8 source and embedded into .p8.png exports.</p>`;
    }
  }

  function renderToolbars() {
    const activeWorkspace = resourceWorkspaceForKind(kind);
    const allowed = {
      sprite: ["pencil", "erase", "fill", "pick"],
      map: ["pencil", "erase", "fill", "pick", "pan"],
      flags: [],
      music: [],
      sfx: ["pencil", "erase", "pick"],
      label: ["pencil", "erase", "fill", "pick", "pan"],
    }[kind];
    if (!allowed.includes(tool) && allowed.length) tool = allowed[0];
    root.classList.toggle("sfx-active", kind === "sfx");
    elements.primary.classList.toggle("select-cursor", kind === "flags");
    elements.primary.setAttribute("aria-label", kind === "sfx" ? "SFX pitch grid: 32 steps by 64 pitches" : "Editable resource canvas");
    elements.tools.hidden = allowed.length === 0;
    const defaultToolLabels = { pencil: "Pencil", erase: "Erase", fill: "Fill", pick: "Pick", pan: "Pan" };
    const defaultToolTitles = { pencil: "Pencil (B)", erase: "Erase (E)", fill: "Fill (F)", pick: "Pick colour or value (I)", pan: "Pan (H)" };
    const sfxToolLabels = { pencil: "Draw pitch", erase: "Mute", pick: "Select step" };
    const sfxToolTitles = { pencil: "Draw pitch and unmute (B)", erase: "Mute steps (E)", pick: "Select a step without editing (I)" };
    for (const button of elements.tools.querySelectorAll("button")) {
      const available = allowed.includes(button.dataset.tool);
      button.textContent = kind === "sfx" && sfxToolLabels[button.dataset.tool] ? sfxToolLabels[button.dataset.tool] : defaultToolLabels[button.dataset.tool];
      button.title = kind === "sfx" && sfxToolTitles[button.dataset.tool] ? sfxToolTitles[button.dataset.tool] : defaultToolTitles[button.dataset.tool];
      button.hidden = !available;
      button.classList.toggle("active", available && button.dataset.tool === tool);
      button.setAttribute("aria-pressed", String(available && button.dataset.tool === tool));
      button.disabled = readOnly && button.dataset.tool !== "pan";
    }
    elements.zoom.hidden = !["sprite", "map", "flags", "label"].includes(kind);
    elements.zoom.querySelector("select").value = String(zoom[kind]);
    elements.grid.hidden = !["sprite", "map", "label"].includes(kind);
    elements.grid.querySelector("input").checked = grid;
    root.querySelector('[data-action="undo"]').disabled = readOnly || !history.canUndo;
    root.querySelector('[data-action="redo"]').disabled = readOnly || !history.canRedo;
    const inspectorToggle = root.querySelector('[data-action="inspector"]');
    inspectorToggle.textContent = inspectorCollapsed ? "Show inspector" : "Hide inspector";
    inspectorToggle.setAttribute("aria-expanded", String(!inspectorCollapsed));
    root.classList.toggle("inspector-collapsed", inspectorCollapsed);
    for (const button of root.querySelectorAll("[data-resource-group]")) {
      const active = button.dataset.resourceGroup === activeWorkspace.id;
      button.classList.toggle("active", active);
      button.setAttribute("aria-current", active ? "page" : "false");
    }
    elements.subtabs.hidden = activeWorkspace.kinds.length < 2;
    elements.subtabs.setAttribute("aria-label", `${activeWorkspace.label} editors`);
    elements.subtabs.innerHTML = activeWorkspace.kinds.map(resourceKind => `<button type="button" data-kind="${resourceKind}" class="${resourceKind === kind ? "active" : ""}" aria-current="${resourceKind === kind ? "page" : "false"}">${resourceKindLabel(resourceKind)}</button>`).join("");
    for (const button of elements.subtabs.querySelectorAll("[data-kind]")) {
      button.classList.toggle("active", button.dataset.kind === kind);
      button.setAttribute("aria-current", button.dataset.kind === kind ? "page" : "false");
    }
  }

  function render() {
    renderToolbars();
    elements.message.classList.toggle("error", Boolean(loadError));
    elements.message.textContent = loadError || `${dirty ? "Resource changes are saved in the main .p8 source." : "Resources are editable before compilation."} ${readOnly ? "Editing is disabled." : ""}`;
    elements.sfxBrowser.hidden = kind !== "sfx" || !payload || !label;
    if (!payload || !label) {
      elements.primary.width = 512;
      elements.primary.height = 320;
      const ctx = elements.primary.getContext("2d");
      ctx.fillStyle = "#080b10"; ctx.fillRect(0, 0, 512, 320);
      ctx.fillStyle = "#9eacbf"; ctx.font = "16px system-ui"; ctx.fillText("No editable resource document", 135, 160);
      elements.inspector.innerHTML = "";
      elements.navigator.hidden = true;
      return;
    }
    elements.domEditor.hidden = kind !== "music";
    elements.scroll.hidden = kind === "music";
    if (kind === "music") renderMusicEditor();
    else if (kind === "sprite") drawSprite();
    else if (kind === "map") drawMap();
    else if (kind === "flags") drawFlags();
    else if (kind === "sfx") { renderSfxBrowser(); drawSfx(); }
    else drawLabel();
    renderInspector();
  }

  function spriteCell(point) { return { x: clamp(Math.floor(point.x / 32), 0, 7), y: clamp(Math.floor(point.y / 32), 0, 7) }; }
  function mapCell(point) { return { x: clamp(Math.floor(point.x / 8), 0, 127), y: clamp(Math.floor(point.y / 8), 0, 63) }; }
  function sfxCell(point) { return { x: clamp(Math.floor(point.x / SFX_STEP_WIDTH), 0, 31), y: clamp(63 - Math.floor((point.y - SFX_HEADER_HEIGHT) / 6), 0, 63) }; }
  function labelCell(point) { return { x: point.x, y: point.y }; }

  function currentCell(point) {
    if (kind === "sprite") return spriteCell(point);
    if (kind === "map") return mapCell(point);
    if (kind === "sfx") return sfxCell(point);
    return labelCell(point);
  }

  function readCell(cell) {
    if (kind === "sprite") return readSpritePixel(payload, (selection.sprite & 15) * 8 + cell.x, (selection.sprite >> 4) * 8 + cell.y);
    if (kind === "map") return readMapCell(payload, cell.x, cell.y);
    if (kind === "sfx") return readSfxNote(payload, selection.sfx, cell.x);
    return label[cell.y * 128 + cell.x];
  }

  function writeCell(cell, erase = false) {
    if (kind === "sprite") writeSpritePixel(payload, (selection.sprite & 15) * 8 + cell.x, (selection.sprite >> 4) * 8 + cell.y, erase ? 0 : colour & 15);
    else if (kind === "map") writeMapCell(payload, cell.x, cell.y, erase ? 0 : selection.tile);
    else if (kind === "sfx") {
      const current = decodeSfxNote(readSfxNote(payload, selection.sfx, cell.x));
      selection.note = cell.x;
      writeSfxNote(payload, selection.sfx, cell.x, encodeSfxNote({ ...current, pitch: cell.y, volume: erase ? 0 : Math.max(1, current.volume || 5) }));
    } else label[cell.y * 128 + cell.x] = erase ? 0 : colour;
  }

  function applyTool(cell) {
    if (tool === "pick") {
      const value = readCell(cell);
      if (kind === "sprite" || kind === "label") colour = kind === "sprite" ? value & 15 : value;
      else if (kind === "map") selection.tile = value;
      else if (kind === "sfx") selection.note = cell.x;
      render();
      return;
    }
    if (tool === "fill") {
      beginTransaction(`Fill ${kind}`);
      if (kind === "sprite") {
        const baseX = (selection.sprite & 15) * 8;
        const baseY = (selection.sprite >> 4) * 8;
        floodFill(8, 8, (x, y) => readSpritePixel(payload, baseX + x, baseY + y), (x, y, value) => writeSpritePixel(payload, baseX + x, baseY + y, value), cell.x, cell.y, colour & 15);
      } else if (kind === "map") floodFill(128, 64, (x, y) => readMapCell(payload, x, y), (x, y, value) => writeMapCell(payload, x, y, value), cell.x, cell.y, selection.tile);
      else if (kind === "label") floodFill(128, 128, (x, y) => label[y * 128 + x], (x, y, value) => { label[y * 128 + x] = value; }, cell.x, cell.y, colour);
      commitTransaction();
      return;
    }
    writeCell(cell, tool === "erase");
  }

  function pointerDown(event) {
    if (event.button !== 0 || readOnly || !payload || kind === "music") return;
    const point = canvasPoint(elements.primary, event);
    if (kind === "flags") {
      selection.flag = clamp(Math.floor(point.y / 32) * 16 + Math.floor(point.x / 32), 0, 255);
      render();
      event.preventDefault();
      return;
    }
    if (kind === "sfx" && point.y < SFX_HEADER_HEIGHT) {
      selection.note = clamp(Math.floor(point.x / SFX_STEP_WIDTH), 0, 31);
      render();
      event.preventDefault();
      return;
    }
    const cell = currentCell(point);
    if (tool === "pan") {
      activePointer = event.pointerId;
      panOrigin = { x: event.clientX, y: event.clientY, left: elements.scroll.scrollLeft, top: elements.scroll.scrollTop };
      try { elements.primary.setPointerCapture?.(event.pointerId); } catch {}
      event.preventDefault();
      return;
    }
    if (tool === "pick" || tool === "fill") { applyTool(cell); event.preventDefault(); return; }
    beginTransaction(`${tool === "erase" ? "Erase" : "Draw"} ${kind}`);
    activePointer = event.pointerId;
    lastCell = cell;
    try { elements.primary.setPointerCapture?.(event.pointerId); } catch {}
    applyTool(cell);
    render();
    event.preventDefault();
  }

  function pointerMove(event) {
    const cell = currentCell(canvasPoint(elements.primary, event));
    if (kind === "map") {
      hoverCell = cell;
      const output = elements.inspector.querySelector('[data-role="map-coordinate"]');
      if (output) output.textContent = `${cell.x}, ${cell.y}`;
    }
    if (event.pointerId !== activePointer) return;
    if (panOrigin) {
      elements.scroll.scrollLeft = panOrigin.left - (event.clientX - panOrigin.x);
      elements.scroll.scrollTop = panOrigin.top - (event.clientY - panOrigin.y);
      event.preventDefault();
      return;
    }
    if (!lastCell || (cell.x === lastCell.x && cell.y === lastCell.y)) return;
    for (const [x, y] of rasterLine(lastCell.x, lastCell.y, cell.x, cell.y)) writeCell({ x, y }, tool === "erase");
    lastCell = cell;
    if (kind === "sprite") drawSprite();
    else if (kind === "map") drawMap();
    else if (kind === "sfx") drawSfx();
    else drawLabel();
    event.preventDefault();
  }

  function pointerUp(event) {
    if (event.pointerId !== activePointer) return;
    try { elements.primary.releasePointerCapture?.(event.pointerId); } catch {}
    activePointer = null;
    lastCell = null;
    if (panOrigin) { panOrigin = null; return; }
    commitTransaction();
  }

  function navigatorPointer(event) {
    if (!payload) return;
    const point = canvasPoint(elements.navigator, event);
    const selected = clamp(Math.floor(point.y / 16) * 16 + Math.floor(point.x / 16), 0, 255);
    if (kind === "sprite") selection.sprite = selected;
    else if (kind === "map") selection.tile = selected;
    else selection.flag = selected;
    render();
  }

  function setSpritePixels(values, index = selection.sprite) {
    const baseX = (index & 15) * 8;
    const baseY = (index >> 4) * 8;
    for (let offset = 0; offset < 64; offset += 1) writeSpritePixel(payload, baseX + (offset & 7), baseY + (offset >> 3), values[offset]);
  }

  function getSpritePixels(index = selection.sprite) {
    const baseX = (index & 15) * 8;
    const baseY = (index >> 4) * 8;
    return Array.from({ length: 64 }, (_, offset) => readSpritePixel(payload, baseX + (offset & 7), baseY + (offset >> 3)));
  }

  function handleAction(action, target) {
    if (action === "undo") return undo();
    if (action === "redo") return redo();
    if (action === "inspector") { inspectorCollapsed = !inspectorCollapsed; return render(); }
    if (action === "colour") { colour = clamp(target.dataset.value, 0, kind === "label" ? 31 : 15); return render(); }
    if (action === "pattern") { selection.pattern = clamp(target.dataset.value, 0, 63); return render(); }
    if (action === "sfx-select") { selection.sfx = clamp(target.dataset.value, 0, 63); return render(); }
    if (action === "sfx-prev" || action === "sfx-next") {
      selection.sfx = clamp(selection.sfx + (action === "sfx-prev" ? -1 : 1), 0, 63);
      return render();
    }
    if (action === "sfx-note-prev" || action === "sfx-note-next") {
      selection.note = clamp(selection.note + (action === "sfx-note-prev" ? -1 : 1), 0, 31);
      return render();
    }
    if (action === "preview") return onPreview({ kind, index: kind === "music" ? selection.pattern : selection.sfx });
    if (action === "preview-channel") {
      const channel = clamp(target.dataset.channel, 0, 3);
      return onPreview({ kind: "sfx", index: decodeMusicCell(readMusicCell(payload, selection.pattern, channel)).sfx });
    }
    if (action === "edit-channel-sfx") {
      const channel = clamp(target.dataset.channel, 0, 3);
      selection.sfx = decodeMusicCell(readMusicCell(payload, selection.pattern, channel)).sfx;
      kind = "sfx";
      lastKindByWorkspace.audio = kind;
      render();
      return;
    }
    if (action === "stop-preview") return onPreview({ kind: "stop", index: 0 });
    if (readOnly || !payload) return;
    if (action === "sfx-copy-prev" && selection.note > 0) {
      return transact("Copy previous SFX step", () => writeSfxNote(payload, selection.sfx, selection.note, readSfxNote(payload, selection.sfx, selection.note - 1)));
    }
    if (action === "sfx-clear-note") {
      return transact("Mute SFX step", () => updateSfxNote("volume", 0));
    }
    if (action === "flag-bit") {
      return transact("Toggle sprite flag", () => {
        const bit = clamp(target.dataset.value, 0, 7);
        const current = readFlag(payload, selection.flag & 127, selection.flag >> 7);
        writeFlag(payload, selection.flag & 127, current ^ (1 << bit), selection.flag >> 7);
      });
    }
    if (action === "copy-sprite") { spriteClipboard = getSpritePixels(); return render(); }
    if (action === "paste-sprite" && spriteClipboard) return transact("Paste sprite", () => setSpritePixels(spriteClipboard));
    if (action === "flip-h" || action === "flip-v") {
      return transact(action === "flip-h" ? "Flip sprite horizontally" : "Flip sprite vertically", () => {
        const source = getSpritePixels();
        const result = new Array(64);
        for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) result[y * 8 + x] = source[(action === "flip-h" ? y : 7 - y) * 8 + (action === "flip-h" ? 7 - x : x)];
        setSpritePixels(result);
      });
    }
    if (action === "animate") {
      if (animationTimer) { clearInterval(animationTimer); animationTimer = null; return render(); }
      const start = selection.sprite;
      const end = Math.max(start, animationEnd);
      let frame = start;
      animationTimer = setInterval(() => { selection.sprite = frame; drawSprite(); renderSpriteNavigator(); frame = frame >= end ? start : frame + 1; }, 150);
      render();
    }
  }

  function updateSfxNote(field, value) {
    const current = decodeSfxNote(readSfxNote(payload, selection.sfx, selection.note));
    const next = { ...current, [field]: clamp(value, field === "pitch" ? 0 : 0, field === "pitch" ? 63 : field === "instrument" ? 15 : 7) };
    writeSfxNote(payload, selection.sfx, selection.note, encodeSfxNote(next));
  }

  function handleField(field, target) {
    if (field === "sprite-index") selection.sprite = clamp(target.value, 0, 255);
    else if (field === "map-tile") selection.tile = clamp(target.value, 0, 255);
    else if (field === "flag-index") selection.flag = clamp(target.value, 0, 255);
    else if (field === "animation-end") animationEnd = clamp(target.value, selection.sprite, 255);
    else if (field === "sfx-index") selection.sfx = clamp(target.value, 0, 63);
    else if (field === "sfx-note") selection.note = clamp(target.value, 0, 31);
    else if (field === "music-sfx" || field === "music-enabled") {
      const channel = clamp(target.dataset.channel, 0, 3);
      transact("Edit music channel", () => {
        const current = decodeMusicCell(readMusicCell(payload, selection.pattern, channel));
        const next = field === "music-sfx" ? { ...current, sfx: clamp(target.value, 0, 63) } : { ...current, disabled: !target.checked };
        writeMusicCell(payload, selection.pattern, channel, encodeMusicCell(next));
      });
      return;
    } else if (field === "music-flow") {
      const channel = clamp(target.dataset.channel, 0, 2);
      transact("Edit music flow", () => {
        const current = decodeMusicCell(readMusicCell(payload, selection.pattern, channel));
        writeMusicCell(payload, selection.pattern, channel, encodeMusicCell({ ...current, flowFlag: target.checked }));
      });
      return;
    } else if (field.startsWith("sfx-") && !["sfx-speed", "sfx-loop-start", "sfx-loop-end"].includes(field)) {
      const key = field.replace("sfx-", "");
      transact(`Edit SFX ${key}`, () => updateSfxNote(key, target.value));
      return;
    } else if (["sfx-speed", "sfx-loop-start", "sfx-loop-end"].includes(field)) {
      const key = field === "sfx-speed" ? "speed" : field === "sfx-loop-start" ? "loopStart" : "loopEnd";
      const max = key === "speed" ? 255 : 32;
      transact(`Edit SFX ${key}`, () => writeSfxProperties(payload, selection.sfx, { [key]: clamp(target.value, key === "speed" ? 1 : 0, max) }));
      return;
    }
    render();
  }

  root.addEventListener("click", event => {
    const workspaceButton = event.target.closest("[data-resource-group]");
    if (workspaceButton) {
      kind = resourceKindForWorkspace(workspaceButton.dataset.resourceGroup, lastKindByWorkspace[workspaceButton.dataset.resourceGroup]);
      render();
      return;
    }
    const kindButton = event.target.closest("[data-kind]");
    if (kindButton) {
      kind = kindButton.dataset.kind;
      lastKindByWorkspace[resourceWorkspaceForKind(kind).id] = kind;
      render();
      return;
    }
    const toolButton = event.target.closest("[data-tool]");
    if (toolButton) { tool = toolButton.dataset.tool; render(); return; }
    const actionTarget = event.target.closest("[data-action]");
    if (actionTarget && actionTarget.tagName === "BUTTON") handleAction(actionTarget.dataset.action, actionTarget);
  });
  root.addEventListener("change", event => {
    const action = event.target.dataset.action;
    if (action === "zoom") { zoom[kind] = Number(event.target.value); render(); return; }
    if (action === "grid") { grid = event.target.checked; render(); return; }
    if (event.target.dataset.field) handleField(event.target.dataset.field, event.target);
  });
  elements.primary.addEventListener("pointerdown", pointerDown);
  elements.primary.addEventListener("pointermove", pointerMove);
  elements.primary.addEventListener("pointerup", pointerUp);
  elements.primary.addEventListener("pointercancel", pointerUp);
  elements.navigator.addEventListener("pointerdown", navigatorPointer);
  root.addEventListener("keydown", event => {
    const modifier = event.metaKey || event.ctrlKey;
    if (modifier && event.key.toLowerCase() === "z") { event.preventDefault(); event.shiftKey ? redo() : undo(); return; }
    if (modifier && event.key.toLowerCase() === "y") { event.preventDefault(); redo(); return; }
    if (/^(input|select|textarea)$/i.test(event.target.tagName)) return;
    const tools = { b: "pencil", e: "erase", f: "fill", i: "pick", h: "pan" };
    if (tools[event.key.toLowerCase()]) { tool = tools[event.key.toLowerCase()]; render(); return; }
    if (kind === "sfx" && event.code === "Space") {
      event.preventDefault();
      onPreview({ kind: "sfx", index: selection.sfx });
      return;
    }
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    if (kind === "sfx") {
      event.preventDefault();
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        selection.note = clamp(selection.note + (event.key === "ArrowLeft" ? -1 : 1), 0, 31);
        render();
      } else {
        if (readOnly || !payload) return;
        const current = decodeSfxNote(readSfxNote(payload, selection.sfx, selection.note));
        transact("Change SFX pitch", () => updateSfxNote("pitch", current.pitch + (event.key === "ArrowUp" ? 1 : -1)));
      }
      return;
    }
    const delta = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" ? -16 : 16;
    if (kind === "sprite") selection.sprite = clamp(selection.sprite + delta, 0, 255);
    else if (kind === "map") selection.tile = clamp(selection.tile + delta, 0, 255);
    else if (kind === "flags") selection.flag = clamp(selection.flag + delta, 0, 255);
    else if (kind === "music") selection.pattern = clamp(selection.pattern + (delta < 0 ? -1 : 1), 0, 63);
    else return;
    event.preventDefault();
    render();
  });

  function load(document = {}) {
    if (document.payload != null && (!(document.payload instanceof Uint8Array) || document.payload.byteLength !== CART_BYTES)) throw new RangeError(`resource payload must be ${CART_BYTES} bytes`);
    if (document.label != null && (!(document.label instanceof Uint8Array) || document.label.byteLength !== 128 * 128)) throw new RangeError("resource label must be 16384 bytes");
    const changedDocument = document.documentKey !== documentKey;
    payload = document.payload || null;
    label = document.label || null;
    documentKey = document.documentKey ?? documentKey;
    readOnly = Boolean(document.readOnly || !payload || !label);
    loadError = document.error || "";
    dirty = Boolean(document.dirty);
    if (changedDocument || document.resetHistory) history.clear();
    if (animationTimer) { clearInterval(animationTimer); animationTimer = null; }
    render();
  }

  function selectKind(nextKind) {
    if (!RESOURCE_KINDS.includes(nextKind)) throw new RangeError(`unknown resource kind: ${nextKind}`);
    kind = nextKind;
    lastKindByWorkspace[resourceWorkspaceForKind(kind).id] = kind;
    render();
  }

  function snapshot() {
    return {
      workspace: resourceWorkspaceForKind(kind).id,
      kind,
      tool,
      colour,
      selection: { ...selection },
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      readOnly,
      error: loadError,
      dirty,
      inspectorCollapsed,
    };
  }

  function destroy() {
    if (animationTimer) clearInterval(animationTimer);
    root.replaceChildren();
  }

  render();
  return { load, render, undo, redo, selectKind, snapshot, resetHistory: () => { history.clear(); render(); }, destroy };
}
