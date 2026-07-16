"use strict";

import {
  CART_BYTES,
  RESOURCE_BYTES,
  readFlag,
  readMapCell,
  readMusicCell,
  readSfxInfo,
  readSfxNote,
  readSpritePixel,
  validatePayload,
  writeFlag,
  writeMapCell,
  writeMusicCell,
  writeSfxInfo,
  writeSfxNote,
  writeSpritePixel,
} from "./cart-format.js";

export const RESOURCE_SECTION_NAMES = Object.freeze(["gfx", "map", "gff", "sfx", "music"]);
const RESOURCE_SECTION_SET = new Set(RESOURCE_SECTION_NAMES);
export const CODE_HIDDEN_SECTION_NAMES = Object.freeze([...RESOURCE_SECTION_NAMES, "label"]);
const CODE_HIDDEN_SECTION_SET = new Set(CODE_HIDDEN_SECTION_NAMES);
const SECTION_HEADER = /^__([^\r\n]+)__\s*$/;
const LABEL_PIXELS = 128 * 128;

export function createDefaultPayload() {
  const payload = new Uint8Array(CART_BYTES);
  for (let pattern = 0; pattern < 64; pattern += 1) {
    for (let channel = 0; channel < 4; channel += 1) writeMusicCell(payload, pattern, channel, 0x41 + channel);
  }
  for (let sound = 0; sound < 64; sound += 1) writeSfxInfo(payload, sound, 1, sound === 0 ? 1 : 16);
  return payload;
}

function cleanLines(source) {
  return String(source ?? "").replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
}

export function parseP8Document(source) {
  const preamble = [];
  const sections = [];
  let current = null;
  for (const line of cleanLines(source)) {
    const match = SECTION_HEADER.exec(line);
    if (match) {
      current = { name: match[1].toLowerCase(), header: line.trim(), lines: [] };
      sections.push(current);
    } else if (current) {
      current.lines.push(line);
    } else {
      preamble.push(line);
    }
  }
  while (preamble.at(-1) === "") preamble.pop();
  for (const section of sections) while (section.lines.at(-1) === "") section.lines.pop();
  return { preamble, sections };
}

function serializeP8Document(document) {
  const lines = [...document.preamble];
  for (const section of document.sections) lines.push(section.header || `__${section.name}__`, ...section.lines);
  return `${lines.join("\n").replace(/\n+$/g, "")}\n`;
}

/** Return the Code workspace projection without graphics/audio/label sections. */
export function codeViewFromSource(source) {
  const document = parseP8Document(source);
  return serializeP8Document({
    preamble: document.preamble,
    sections: document.sections.filter(section => !CODE_HIDDEN_SECTION_SET.has(section.name)),
  });
}

/** Merge a Code workspace projection back into the full cart without touching assets. */
export function writeCodeView(source, codeView) {
  const original = parseP8Document(source);
  const edited = parseP8Document(codeView);
  const hidden = original.sections.filter(section => CODE_HIDDEN_SECTION_SET.has(section.name));
  const visible = edited.sections.filter(section => !CODE_HIDDEN_SECTION_SET.has(section.name));
  const sections = [];
  let inserted = false;
  for (const section of visible) {
    sections.push(section);
    if (!inserted && section.name === "lua") {
      sections.push(...hidden);
      inserted = true;
    }
  }
  if (!inserted) sections.push(...hidden);
  return serializeP8Document({ preamble: edited.preamble, sections });
}

function hexNibble(character, context) {
  const value = Number.parseInt(character, 16);
  if (!Number.isInteger(value)) throw new Error(`invalid hexadecimal digit in ${context}: ${character}`);
  return value;
}

function hexByte(text, context) {
  if (!/^[0-9a-f]{1,2}$/i.test(text)) throw new Error(`invalid hexadecimal byte in ${context}: ${text}`);
  return Number.parseInt(text.padEnd(2, "0"), 16);
}

function parseHexBytes(text, context) {
  const clean = text.replaceAll(/\s/g, "");
  const values = [];
  for (let offset = 0; offset < clean.length; offset += 2) {
    values.push(hexByte(clean.slice(offset, offset + 2), context));
  }
  return values;
}

/** Parse source resource sections into a fresh 32 KiB payload resource image. */
export function resourcePayloadFromSource(source, basePayload = null) {
  const payload = basePayload == null
    ? createDefaultPayload()
    : validatePayload(basePayload);
  payload.set(createDefaultPayload().subarray(0, RESOURCE_BYTES), 0);
  const { sections } = parseP8Document(source);
  for (const section of sections) {
    if (section.name === "gfx") {
      for (let y = 0; y < Math.min(128, section.lines.length); y += 1) {
        const line = section.lines[y].trim();
        for (let x = 0; x < Math.min(128, line.length); x += 1) {
          writeSpritePixel(payload, x, y, hexNibble(line[x], `__gfx__ row ${y}`));
        }
      }
    } else if (section.name === "map") {
      for (let y = 0; y < Math.min(64, section.lines.length); y += 1) {
        const values = parseHexBytes(section.lines[y].trim(), `__map__ row ${y}`);
        for (let x = 0; x < Math.min(128, values.length); x += 1) writeMapCell(payload, x, y, values[x]);
      }
    } else if (section.name === "gff") {
      for (let plane = 0; plane < Math.min(2, section.lines.length); plane += 1) {
        const values = parseHexBytes(section.lines[plane].trim(), `__gff__ row ${plane}`);
        for (let tile = 0; tile < Math.min(128, values.length); tile += 1) writeFlag(payload, tile, values[tile], plane);
      }
    } else if (section.name === "sfx") {
      for (let sound = 0; sound < Math.min(64, section.lines.length); sound += 1) {
        const line = section.lines[sound].trim();
        const info = parseHexBytes(line.slice(0, 8), `__sfx__ ${sound} info`);
        for (let index = 0; index < Math.min(4, info.length); index += 1) writeSfxInfo(payload, sound, index, info[index]);
        const notes = line.slice(8);
        for (let note = 0; note < Math.min(32, Math.ceil(notes.length / 5)); note += 1) {
          const group = notes.slice(note * 5, note * 5 + 5).padEnd(5, "0");
          const [pitchHigh, pitchLow, waveform, volume, effect] = [...group].map(character => hexNibble(character, `__sfx__ ${sound} note ${note}`));
          const value = pitchLow
            | ((pitchHigh & 0x3) << 4)
            | ((waveform & 0x7) << 6)
            | ((volume & 0x7) << 9)
            | ((effect & 0x7) << 12)
            | ((waveform & 0x8) << 12);
          writeSfxNote(payload, sound, note, value);
        }
      }
    } else if (section.name === "music") {
      for (let pattern = 0; pattern < Math.min(64, section.lines.length); pattern += 1) {
        const parts = section.lines[pattern].trim().split(/\s+/);
        if (!parts[0]) continue;
        const flags = hexByte(parts[0], `__music__ ${pattern} flags`);
        const channels = parseHexBytes(parts.slice(1).join(""), `__music__ ${pattern} channels`);
        for (let channel = 0; channel < Math.min(4, channels.length); channel += 1) {
          writeMusicCell(payload, pattern, channel, channels[channel] | (((flags >> channel) & 1) << 7));
        }
      }
    }
  }
  return payload;
}

function lastUsedLine(maxLines, hasData) {
  for (let line = maxLines - 1; line >= 0; line -= 1) if (hasData(line)) return line + 1;
  return 0;
}

function byteHex(value) { return value.toString(16).padStart(2, "0"); }

export function resourceSectionsFromPayload(value) {
  const payload = validatePayload(value);
  const defaults = createDefaultPayload();
  const result = new Map();
  const gfxLines = lastUsedLine(128, y => {
    for (let x = 0; x < 128; x += 1) if (readSpritePixel(payload, x, y) !== 0) return true;
    return false;
  });
  if (gfxLines) result.set("gfx", Array.from({ length: gfxLines }, (_, y) =>
    Array.from({ length: 128 }, (_, x) => readSpritePixel(payload, x, y).toString(16)).join("")));

  const mapLines = lastUsedLine(32, y => {
    for (let x = 0; x < 128; x += 1) if (readMapCell(payload, x, y) !== 0) return true;
    return false;
  });
  if (mapLines) result.set("map", Array.from({ length: mapLines }, (_, y) =>
    Array.from({ length: 128 }, (_, x) => byteHex(readMapCell(payload, x, y))).join("")));

  const gffLines = lastUsedLine(2, plane => {
    for (let tile = 0; tile < 128; tile += 1) if (readFlag(payload, tile, plane) !== 0) return true;
    return false;
  });
  if (gffLines) result.set("gff", Array.from({ length: gffLines }, (_, plane) =>
    Array.from({ length: 128 }, (_, tile) => byteHex(readFlag(payload, tile, plane))).join("")));

  const sfxLines = lastUsedLine(64, sound => {
    for (let index = 0; index < 4; index += 1) if (readSfxInfo(payload, sound, index) !== readSfxInfo(defaults, sound, index)) return true;
    for (let note = 0; note < 32; note += 1) if (readSfxNote(payload, sound, note) !== readSfxNote(defaults, sound, note)) return true;
    return false;
  });
  if (sfxLines) result.set("sfx", Array.from({ length: sfxLines }, (_, sound) => {
    const info = Array.from({ length: 4 }, (_, index) => byteHex(readSfxInfo(payload, sound, index))).join("");
    const notes = Array.from({ length: 32 }, (_, note) => {
      const value = readSfxNote(payload, sound, note);
      return [
        (value >> 4) & 0x3,
        value & 0xf,
        ((value >> 6) & 0x7) | ((value >> 12) & 0x8),
        (value >> 9) & 0x7,
        (value >> 12) & 0x7,
      ].map(part => part.toString(16)).join("");
    }).join("");
    return info + notes;
  }));

  const musicLines = lastUsedLine(64, pattern => {
    for (let channel = 0; channel < 4; channel += 1) if (readMusicCell(payload, pattern, channel) !== readMusicCell(defaults, pattern, channel)) return true;
    return false;
  });
  if (musicLines) result.set("music", Array.from({ length: musicLines }, (_, pattern) => {
    const channels = Array.from({ length: 4 }, (_, channel) => readMusicCell(payload, pattern, channel));
    const flags = channels.reduce((sum, value, channel) => sum | (((value >> 7) & 1) << channel), 0);
    return `${byteHex(flags)} ${channels.map(value => byteHex(value & 0x7f)).join("")}`;
  }));
  return result;
}

/** Replace only resource sections while preserving Lua, label, metadata and unknown sections. */
export function writeResourceSections(source, value) {
  const document = parseP8Document(source);
  const replacements = resourceSectionsFromPayload(value);
  const outputSections = [];
  let emittedResources = false;
  const emitResources = () => {
    if (emittedResources) return;
    for (const name of RESOURCE_SECTION_NAMES) {
      const lines = replacements.get(name);
      if (lines?.length) outputSections.push({ name, header: `__${name}__`, lines });
    }
    emittedResources = true;
  };
  for (const section of document.sections) {
    if (RESOURCE_SECTION_SET.has(section.name)) {
      emitResources();
      continue;
    }
    if (!emittedResources && section.name !== "lua" && (section.name === "label" || section.name.startsWith("meta:"))) emitResources();
    outputSections.push(section);
    if (!emittedResources && section.name === "lua") {
      const nextOriginal = document.sections[document.sections.indexOf(section) + 1];
      if (!nextOriginal || !RESOURCE_SECTION_SET.has(nextOriginal.name)) emitResources();
    }
  }
  emitResources();
  const lines = [...document.preamble];
  for (const section of outputSections) lines.push(section.header || `__${section.name}__`, ...section.lines);
  return `${lines.join("\n").replace(/\n+$/g, "")}\n`;
}

export function readLabelSection(source) {
  const label = new Uint8Array(LABEL_PIXELS);
  const section = parseP8Document(source).sections.find(item => item.name === "label");
  if (!section) return label;
  for (let y = 0; y < Math.min(128, section.lines.length); y += 1) {
    const line = section.lines[y].trim().toLowerCase();
    for (let x = 0; x < Math.min(128, line.length); x += 1) {
      const character = line[x];
      const value = character >= "g" && character <= "v" ? character.charCodeAt(0) - 87 : hexNibble(character, `__label__ row ${y}`);
      label[y * 128 + x] = value;
    }
  }
  return label;
}

export function writeLabelSection(source, value) {
  const label = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value || []);
  if (label.length !== LABEL_PIXELS || label.some(pixel => pixel > 31)) throw new Error("label must contain 16384 colour indices in range 0..31");
  const document = parseP8Document(source);
  const hasPixels = label.some(Boolean);
  const labelLines = hasPixels ? Array.from({ length: 128 }, (_, y) =>
    Array.from(label.subarray(y * 128, y * 128 + 128), pixel => pixel < 16 ? pixel.toString(16) : String.fromCharCode(87 + pixel)).join("")) : null;
  const outputSections = [];
  let inserted = false;
  for (const section of document.sections) {
    if (section.name === "label") {
      if (labelLines && !inserted) outputSections.push({ name: "label", header: "__label__", lines: labelLines });
      inserted = true;
    } else {
      if (!inserted && labelLines && section.name.startsWith("meta:")) {
        outputSections.push({ name: "label", header: "__label__", lines: labelLines });
        inserted = true;
      }
      outputSections.push(section);
    }
  }
  if (!inserted && labelLines) outputSections.push({ name: "label", header: "__label__", lines: labelLines });
  const lines = [...document.preamble];
  for (const section of outputSections) lines.push(section.header || `__${section.name}__`, ...section.lines);
  return `${lines.join("\n").replace(/\n+$/g, "")}\n`;
}
