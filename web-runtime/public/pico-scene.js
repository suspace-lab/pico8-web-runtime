"use strict";

import { PicoRenderer } from "./pico-renderer.js";

const DRAW_OPERATIONS = new Set([
  "camera", "clip", "pal", "palt", "fillp", "color", "cursor", "cls",
  "pset", "line", "rect", "rectfill", "circ", "circfill", "oval", "ovalfill",
  "spr", "sspr", "map", "tline", "print", "printP8scii", "defineCustomFont", "sset", "mset", "fset",
]);

const READ_OPERATIONS = new Set(["pget", "sget", "mget", "fget"]);

function sceneObject(value) {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) throw new TypeError("scene must be an object");
  return value;
}

function resolveArg(renderer, value, label) {
  if (Array.isArray(value)) return value.map((item, index) => resolveArg(renderer, item, `${label}[${index}]`));
  if (!value || typeof value !== "object") return value;
  if (Object.hasOwn(value, "read")) {
    const read = value.read;
    if (!read || typeof read !== "object" || Array.isArray(read) || !READ_OPERATIONS.has(read.op)) {
      throw new RangeError(`unsupported scene read operation: ${String(read?.op)}`);
    }
    if (read.args !== undefined && !Array.isArray(read.args)) throw new TypeError(`${label} read args must be an array`);
    return renderer[read.op](...(read.args || []).map((item, index) => resolveArg(renderer, item, `${label}.read[${index}]`)));
  }
  if (Object.hasOwn(value, "if")) {
    if (!Object.hasOwn(value, "then") || !Object.hasOwn(value, "else")) throw new TypeError(`${label} conditional requires then and else`);
    return resolveArg(renderer, resolveArg(renderer, value.if, `${label}.if`) ? value.then : value.else, label);
  }
  throw new TypeError(`${label} must be a literal, read, or conditional expression`);
}

function commandArgs(renderer, command, index) {
  if (!command || typeof command !== "object" || Array.isArray(command)) throw new TypeError(`scene command ${index} must be an object`);
  if (!DRAW_OPERATIONS.has(command.op)) throw new RangeError(`unsupported scene operation: ${String(command.op)}`);
  if (command.args !== undefined && !Array.isArray(command.args)) throw new TypeError(`scene command ${index} args must be an array`);
  return (command.args || []).map((value, argument) => resolveArg(renderer, value, `scene command ${index} argument ${argument}`));
}

function centredX(text) { return Math.max(2, Math.floor((128 - String(text).length * 4) / 2)); }

function decorate(renderer, scene) {
  const template = scene.template || "plain";
  const title = scene.title === undefined ? "" : String(scene.title);
  const author = scene.author === undefined ? "" : String(scene.author);
  if (!title && !author && template === "plain") return;
  if (!new Set(["plain", "card", "frame"]).has(template)) throw new RangeError(`unsupported scene template: ${template}`);
  if (template === "frame") renderer.rect(1, 1, 126, 126, scene.accent ?? 12).rect(3, 3, 124, 124, scene.border ?? 1);
  if (template === "card" || title) {
    renderer.rectfill(0, 0, 127, 10, scene.panel ?? 1);
    if (title) renderer.print(title.slice(0, 31), centredX(title.slice(0, 31)), 3, scene.titleColour ?? 7);
  }
  if (template === "card" || author) {
    renderer.rectfill(0, 117, 127, 127, scene.panel ?? 1);
    if (author) renderer.print(author.slice(0, 31), centredX(author.slice(0, 31)), 120, scene.authorColour ?? 6);
  }
}

/** Render a validated declarative scene into a deterministic 128x128 framebuffer. */
export function renderPicoScene(payload, value = {}) {
  const scene = sceneObject(value);
  const renderer = new PicoRenderer({ payload }).cls(scene.background ?? 0);
  const preset = scene.preset || "blank";
  if (preset === "gfx") renderer.sspr(0, 0, 128, 128, 0, 0, 128, 128);
  else if (preset === "map") {
    const map = scene.map && typeof scene.map === "object" ? scene.map : {};
    renderer.map(map.cellX ?? 0, map.cellY ?? 0, map.screenX ?? 0, map.screenY ?? 0,
      map.cellWidth ?? 16, map.cellHeight ?? 16, map.layer ?? 0);
  } else if (preset !== "blank") throw new RangeError(`unsupported scene preset: ${preset}`);
  const commands = scene.commands ?? [];
  if (!Array.isArray(commands)) throw new TypeError("scene commands must be an array");
  commands.forEach((command, index) => renderer[command.op](...commandArgs(renderer, command, index)));
  renderer.camera().clip().fillp().pal().palt();
  decorate(renderer, scene);
  return renderer;
}

export const PICO_SCENE_OPERATIONS = Object.freeze([...DRAW_OPERATIONS]);
export const PICO_SCENE_READ_OPERATIONS = Object.freeze([...READ_OPERATIONS]);
