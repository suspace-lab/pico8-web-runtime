"use strict";

// Raw cart layout observed in the v0.2.7 official HTML runtime.  The first
// 0x4300 bytes are the resource ROM and the complete payload is always 0x8000
// bytes.  This module intentionally exposes only byte-level, bounds-checked
// helpers; it does not try to parse Lua or PXA code.
export const CART_BYTES = 0x8000;
export const RESOURCE_BYTES = 0x4300;
export const OFFSETS = Object.freeze({
  gfx: 0x0000,
  map: 0x2000,
  flags: 0x3000,
  music: 0x3100,
  sfx: 0x3200,
});

export const MUSIC_BITS = Object.freeze({
  sfx: 0x3f,
  disabled: 0x40,
  flow: 0x80,
});

export const SFX_INFO_FIELDS = Object.freeze({
  mode: 0,
  speed: 1,
  loopStart: 2,
  loopEnd: 3,
});

// PICO-8's standard 16-colour palette, in the order used by pixel data.
export const PALETTE = Object.freeze([
  "#000000", "#1d2b53", "#7e2553", "#008751",
  "#ab5236", "#5f574f", "#c2c3c7", "#fff1e8",
  "#ff004d", "#ffa300", "#ffec27", "#00e436",
  "#29adff", "#83769c", "#ff77a8", "#ffccaa",
]);

function integer(value, name) {
  if (!Number.isInteger(value)) throw new RangeError(`${name} must be an integer`);
  return value;
}

function between(value, min, max, name) {
  integer(value, name);
  if (value < min || value > max) throw new RangeError(`${name} must be between ${min} and ${max}`);
  return value;
}

function byte(value, name) { return between(value, 0, 0xff, name); }

export function validatePayload(value) {
  const payload = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value || []);
  if (payload.byteLength !== CART_BYTES) throw new RangeError(`cart payload must be exactly ${CART_BYTES} bytes`);
  return payload;
}

function payloadView(value) {
  if (!(value instanceof Uint8Array) || value.byteLength !== CART_BYTES) {
    throw new RangeError(`cart payload must be exactly ${CART_BYTES} bytes`);
  }
  return value;
}

export function spriteOffset(x, y) {
  between(x, 0, 127, "sprite x");
  between(y, 0, 127, "sprite y");
  return OFFSETS.gfx + y * 0x40 + (x >> 1);
}

export function readSpritePixel(payload, x, y) {
  const data = payloadView(payload);
  const offset = spriteOffset(x, y);
  const value = data[offset];
  return (x & 1) ? (value >> 4) : (value & 0x0f);
}

export function writeSpritePixel(payload, x, y, colour) {
  const data = payloadView(payload);
  const offset = spriteOffset(x, y);
  const value = between(colour, 0, 15, "sprite colour");
  data[offset] = (x & 1) ? ((data[offset] & 0x0f) | (value << 4)) : ((data[offset] & 0xf0) | value);
  return data;
}

export function mapOffset(x, y) {
  between(x, 0, 127, "map x");
  between(y, 0, 63, "map y");
  // The upper 32 map rows share the second half of sprite memory in PICO-8.
  return (y < 32 ? OFFSETS.map : OFFSETS.gfx + 0x1000) + (y & 31) * 0x80 + x;
}

export function readMapCell(payload, x, y) { return payloadView(payload)[mapOffset(x, y)]; }

export function writeMapCell(payload, x, y, tile) {
  const data = payloadView(payload);
  data[mapOffset(x, y)] = byte(tile, "map tile");
  return data;
}

export function flagOffset(tile, plane = 0) {
  // The 256 flag bytes are stored as two 128-byte source rows. `plane` is the
  // source row/bank, not a second 256-byte flag plane (which would overlap music).
  between(tile, 0, 127, "flag tile");
  between(plane, 0, 1, "flag plane");
  return OFFSETS.flags + plane * 0x80 + tile;
}

export function readFlag(payload, tile, plane = 0) { return payloadView(payload)[flagOffset(tile, plane)]; }

export function writeFlag(payload, tile, value, plane = 0) {
  const data = payloadView(payload);
  data[flagOffset(tile, plane)] = byte(value, "flag value");
  return data;
}

export function musicOffset(pattern, channel) {
  between(pattern, 0, 63, "music pattern");
  between(channel, 0, 3, "music channel");
  return OFFSETS.music + pattern * 4 + channel;
}

export function readMusicCell(payload, pattern, channel) { return payloadView(payload)[musicOffset(pattern, channel)]; }

export function writeMusicCell(payload, pattern, channel, value) {
  const data = payloadView(payload);
  data[musicOffset(pattern, channel)] = byte(value, "music value");
  return data;
}

export function decodeMusicCell(value) {
  const cell = byte(value, "music cell");
  return {
    sfx: cell & MUSIC_BITS.sfx,
    disabled: Boolean(cell & MUSIC_BITS.disabled),
    flowFlag: Boolean(cell & MUSIC_BITS.flow),
  };
}

export function encodeMusicCell({ sfx = 0, disabled = false, flowFlag = false } = {}) {
  return between(sfx, 0, 63, "music sfx")
    | (disabled ? MUSIC_BITS.disabled : 0)
    | (flowFlag ? MUSIC_BITS.flow : 0);
}

export function sfxNoteOffset(sound, note) {
  between(sound, 0, 63, "sfx sound");
  between(note, 0, 31, "sfx note");
  return OFFSETS.sfx + sound * 0x44 + note * 2;
}

export function readSfxNote(payload, sound, note) {
  const data = payloadView(payload);
  const offset = sfxNoteOffset(sound, note);
  return data[offset] | (data[offset + 1] << 8);
}

export function writeSfxNote(payload, sound, note, value) {
  const data = payloadView(payload);
  const offset = sfxNoteOffset(sound, note);
  const word = integer(value, "sfx note") & 0xffff;
  data[offset] = word & 0xff;
  data[offset + 1] = word >> 8;
  return data;
}

export function decodeSfxNote(value) {
  const note = between(value, 0, 0xffff, "sfx note");
  const instrument = ((note >> 6) & 7) | ((note >> 12) & 8);
  return {
    pitch: note & 0x3f,
    instrument,
    customInstrument: instrument >= 8,
    volume: (note >> 9) & 7,
    effect: (note >> 12) & 7,
  };
}

export function encodeSfxNote({ pitch = 0, instrument = 0, volume = 0, effect = 0 } = {}) {
  const wave = between(instrument, 0, 15, "sfx instrument");
  return between(pitch, 0, 63, "sfx pitch")
    | ((wave & 7) << 6)
    | (between(volume, 0, 7, "sfx volume") << 9)
    | (between(effect, 0, 7, "sfx effect") << 12)
    | ((wave & 8) << 12);
}

export function sfxInfoOffset(sound, index) {
  between(sound, 0, 63, "sfx sound");
  between(index, 0, 3, "sfx info index");
  return OFFSETS.sfx + sound * 0x44 + 0x40 + index;
}

export function readSfxInfo(payload, sound, index) { return payloadView(payload)[sfxInfoOffset(sound, index)]; }

export function writeSfxInfo(payload, sound, index, value) {
  const data = payloadView(payload);
  data[sfxInfoOffset(sound, index)] = byte(value, "sfx info value");
  return data;
}

export function readSfxProperties(payload, sound) {
  return {
    mode: readSfxInfo(payload, sound, SFX_INFO_FIELDS.mode),
    speed: readSfxInfo(payload, sound, SFX_INFO_FIELDS.speed),
    loopStart: readSfxInfo(payload, sound, SFX_INFO_FIELDS.loopStart),
    loopEnd: readSfxInfo(payload, sound, SFX_INFO_FIELDS.loopEnd),
  };
}

export function writeSfxProperties(payload, sound, patch = {}) {
  const current = readSfxProperties(payload, sound);
  const next = { ...current, ...patch };
  for (const [name, index] of Object.entries(SFX_INFO_FIELDS)) {
    writeSfxInfo(payload, sound, index, byte(next[name], `sfx ${name}`));
  }
  return payload;
}

export function resourceSummary(payload) {
  const data = payloadView(payload);
  const countNonZero = (start, length) => data.subarray(start, start + length).reduce((n, value) => n + (value !== 0 ? 1 : 0), 0);
  return {
    cart_bytes: data.byteLength,
    resource_bytes: RESOURCE_BYTES,
    code_bytes: CART_BYTES - RESOURCE_BYTES,
    gfx_nonzero_bytes: countNonZero(OFFSETS.gfx, 0x2000),
    map_nonzero_bytes: countNonZero(OFFSETS.map, 0x1000),
    flags_nonzero_bytes: countNonZero(OFFSETS.flags, 0x100),
    music_nonzero_bytes: countNonZero(OFFSETS.music, 0x100),
    sfx_nonzero_bytes: countNonZero(OFFSETS.sfx, 0x1100),
  };
}
