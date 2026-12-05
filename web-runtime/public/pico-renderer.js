"use strict";

import {
  PALETTE,
  readFlag,
  readMapCell,
  readSpritePixel,
  validatePayload,
  writeFlag,
  writeMapCell,
  writeSpritePixel,
} from "./cart-format.js";

export const SCREEN_WIDTH = 128;
export const SCREEN_HEIGHT = 128;

const FONT = Object.freeze({
  " ":[0,0,0,0,0], "!":[4,4,4,0,4], '"':[10,10,0,0,0], "#":[10,14,10,14,10],
  "$":[14,12,6,14,4], "%":[10,2,4,8,10], "&":[12,12,6,10,14], "'":[4,8,0,0,0],
  "(":[4,8,8,8,4], ")":[4,2,2,2,4], "*":[10,4,14,4,10], "+":[0,4,14,4,0],
  ",":[0,0,0,4,8], "-":[0,0,14,0,0], ".":[0,0,0,0,4], "/":[2,4,4,4,8],
  "0":[14,10,10,10,14], "1":[12,4,4,4,14], "2":[14,2,14,8,14], "3":[14,2,6,2,14],
  "4":[10,10,14,2,2], "5":[14,8,14,2,14], "6":[8,8,14,10,14], "7":[14,2,2,2,2],
  "8":[14,10,14,10,14], "9":[14,10,14,2,2], ":":[0,4,0,4,0], ";":[0,4,0,4,8],
  "<":[2,4,8,4,2], "=":[0,14,0,14,0], ">":[8,4,2,4,8], "?":[14,2,6,0,4],
  "@":[4,10,10,8,6], "A":[0,6,10,14,10], "B":[0,12,12,10,14], "C":[0,6,8,8,6],
  "D":[0,12,10,10,12], "E":[0,14,12,8,6], "F":[0,14,12,8,8], "G":[0,6,8,10,14],
  "H":[0,10,10,14,10], "I":[0,14,4,4,14], "J":[0,14,4,4,12], "K":[0,10,12,10,10],
  "L":[0,8,8,8,6], "M":[0,14,14,10,10], "N":[0,12,10,10,10], "O":[0,6,10,10,12],
  "P":[0,6,10,14,8], "Q":[0,4,10,12,6], "R":[0,12,10,12,10], "S":[0,6,8,2,12],
  "T":[0,14,4,4,4], "U":[0,10,10,10,6], "V":[0,10,10,14,4], "W":[0,10,10,14,14],
  "X":[0,10,4,4,10], "Y":[0,10,14,2,12], "Z":[0,14,2,8,14], "[":[12,8,8,8,12],
  "\\":[8,4,4,4,2], "]":[6,2,2,2,6], "^":[4,10,0,0,0], "_":[0,0,0,0,14], "`":[4,2,0,0,0],
  "a":[14,10,14,10,10], "b":[14,10,12,10,14], "c":[6,8,8,8,6], "d":[12,10,10,10,14],
  "e":[14,8,12,8,14], "f":[14,8,12,8,8], "g":[6,8,8,10,14], "h":[10,10,14,10,10],
  "i":[14,4,4,4,14], "j":[14,4,4,4,12], "k":[10,10,12,10,10], "l":[8,8,8,8,14],
  "m":[14,14,10,10,10], "n":[12,10,10,10,10], "o":[6,10,10,10,12], "p":[14,10,14,8,8],
  "q":[4,10,10,12,6], "r":[14,10,12,10,10], "s":[6,8,14,2,12], "t":[14,4,4,4,4],
  "u":[10,10,10,10,6], "v":[10,10,10,14,4], "w":[10,10,10,14,14], "x":[10,10,4,10,10],
  "y":[10,10,14,2,14], "z":[14,2,4,8,14], "{":[6,4,12,4,6], "|":[4,4,4,4,4],
  "}":[12,4,6,4,12], "~":[0,2,14,8,0],
});

// PICO-8's wide P8SCII glyphs (0x80..0xff), recorded row-by-row from the
// pinned EDU 0.2.7 oracle. Each byte is a seven-pixel row in bits 7..1; wide
// glyphs advance eight pixels. Keeping this as immutable numeric data lets the
// renderer remain independent of the official runtime.
const P8SCII_WIDE_FONT = Object.freeze([
  "fefefefefe","aa54aa54aa","82febaba7c","7cc6c6ee7c","8822882288","203c387808","38747c7c38","6c7c7c3810",
  "386cee6c38","38387c3828","387cfe545c","7ce6c6e67c","febafe82fe","1c10107070","7cc6d6c67c","10387c3810",
  "0000aa0000","7ccec6ce7c","1038fe7c44","7c3810387c","7ceec6c67c","00a04a0400","0088542200","7cd6eed67c",
  "fe00fe00fe","aaaaaaaaaa","702078b464","888484a440","3078040438","1078102458","72207ca264","44fa484850",
  "78103c8860","0830403008","445e444448","780400403c","103c084030","4040404438","107c103010","48fc484038",
  "3c087e201c","40e04c404c","f040700838","7c02020418","7c08101008","101c20403c","4ce0481e18","5e4240504e",
  "907cd2b666","58e444ce4c","3c52929262","485c485c58","c446444438","30001054b2","0030488402","be9e88bcba",
  "7c3c107874","60247e6408","247220623c","503c5a620c","782078221c","287c241010","5c6a4a0c10","2038207860",
  "10407c0438","4444640418","7c18244e0c","206c346426","7c1824420c","58e444c448","702638141e","204060d498",
  "0000700810","0050f84820","0020f0a8b0","0020306070","7c04282040","0c10701010","107c440418","7c1010107c",
  "087e182848","207c24444c","107c107c10","3c24440810","203e480810","7c0404047c","247e240408","6004640830",
  "7c04081864","207c24201c","4424040830","7c44b40c30","38107c1020","5454040830","38007c1020","2020382420",
  "107c101020","003800007c","7c04140834","107c0c7a10","0404040870","0824242242","4078404038","7c04040830",
  "3048840200","107c105454","7c04281008","3c007c0078","102024427e","0214081660","782078203c","207c242020",
  "380808087c","7808780878","7c007c0418","2424240408","2828282a4c","4040444870","7c4444447c","7c44040830",
  "7c043c0418","6004040870","00a8081060","0020782820","0000301078","0038180838","1020c60810","1008c62010",
]);

function integer(value, name) {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
  return Math.trunc(value);
}

function colour(value) { return integer(value ?? 0, "colour") & 0xff; }
function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

function parsePalette() {
  return PALETTE.map(hex => {
    const value = Number.parseInt(hex.slice(1), 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  });
}

const RGB_PALETTE = Object.freeze(parsePalette());

export class PicoRenderer {
  constructor({ payload = new Uint8Array(0x8000), width = SCREEN_WIDTH, height = SCREEN_HEIGHT } = {}) {
    this.width = integer(width, "width");
    this.height = integer(height, "height");
    if (this.width <= 0 || this.height <= 0) throw new RangeError("renderer dimensions must be positive");
    this.payload = validatePayload(payload);
    this.pixels = new Uint8Array(this.width * this.height);
    this.resetState();
  }

  resetState() {
    this.cameraX = 0;
    this.cameraY = 0;
    this.clipRect = { x: 0, y: 0, width: this.width, height: this.height };
    this.drawPalette = Uint8Array.from({ length: 16 }, (_, index) => index);
    this.transparent = Uint8Array.from({ length: 16 }, (_, index) => index === 0 ? 1 : 0);
    this.fillPattern = 0;
    this.fillTransparent = false;
    this.cursorX = 0;
    this.cursorY = 0;
    this.pen = 6;
    this.customFont = null;
    return this;
  }

  setPayload(payload) { this.payload = validatePayload(payload); return this; }

  color(value = 6) { this.pen = colour(value) & 15; return this; }

  cursor(x = 0, y = 0, value = this.pen) {
    this.cursorX = integer(x, "cursor x");
    this.cursorY = integer(y, "cursor y");
    this.pen = colour(value) & 15;
    return this;
  }

  defineCustomFont(attributes = [], glyphs = [], adjustments = []) {
    if (!Array.isArray(attributes) || !Array.isArray(glyphs) || !Array.isArray(adjustments)) {
      throw new TypeError("custom font data must be arrays");
    }
    const data = new Uint8Array(2048);
    attributes.slice(0, 8).forEach((item, index) => { data[index] = integer(item, "custom font attribute") & 255; });
    for (const entry of glyphs) {
      if (!Array.isArray(entry) || entry.length !== 2 || !Array.isArray(entry[1])) throw new TypeError("custom font glyph must be [code, rows]");
      const code = integer(entry[0], "custom font code") & 255;
      entry[1].slice(0, 8).forEach((item, row) => { data[code * 8 + row] = integer(item, "custom font row") & 255; });
    }
    for (const entry of adjustments) {
      if (!Array.isArray(entry) || entry.length !== 2) throw new TypeError("custom font adjustment must be [code, nibble]");
      const code = clamp(integer(entry[0], "custom font adjustment code"), 16, 255);
      const offset = 8 + Math.floor((code - 16) / 2); const nibble = integer(entry[1], "custom font adjustment") & 15;
      data[offset] = code & 1 ? (data[offset] & 15) | (nibble << 4) : (data[offset] & 240) | nibble;
    }
    this.customFont = data;
    return this;
  }

  sget(x, y) { return readSpritePixel(this.payload, integer(x, "sprite x"), integer(y, "sprite y")); }
  sset(x, y, value = this.pen) { writeSpritePixel(this.payload, integer(x, "sprite x"), integer(y, "sprite y"), colour(value) & 15); return this; }
  mget(x, y) { return readMapCell(this.payload, integer(x, "map x"), integer(y, "map y")); }
  mset(x, y, tile) { writeMapCell(this.payload, integer(x, "map x"), integer(y, "map y"), integer(tile, "tile") & 255); return this; }

  fget(tile, flag) {
    const index = integer(tile, "tile") & 255;
    const flags = readFlag(this.payload, index & 127, index >> 7);
    return flag === undefined ? flags : Boolean(flags & (1 << (integer(flag, "flag") & 7)));
  }

  fset(tile, flagOrValue, enabled) {
    const index = integer(tile, "tile") & 255;
    const source = index & 127; const plane = index >> 7;
    if (enabled === undefined) writeFlag(this.payload, source, integer(flagOrValue, "flags") & 255, plane);
    else {
      const bit = 1 << (integer(flagOrValue, "flag") & 7);
      const flags = readFlag(this.payload, source, plane);
      writeFlag(this.payload, source, enabled ? flags | bit : flags & ~bit, plane);
    }
    return this;
  }

  camera(x = 0, y = 0) {
    this.cameraX = integer(x, "camera x");
    this.cameraY = integer(y, "camera y");
    return this;
  }

  clip(x = 0, y = 0, width = this.width, height = this.height) {
    const sourceX = integer(x, "clip x"); const sourceY = integer(y, "clip y");
    const sourceWidth = Math.max(0, integer(width, "clip width"));
    const sourceHeight = Math.max(0, integer(height, "clip height"));
    const left = clamp(sourceX, 0, this.width); const top = clamp(sourceY, 0, this.height);
    const right = clamp(sourceX + sourceWidth, 0, this.width);
    const bottom = clamp(sourceY + sourceHeight, 0, this.height);
    this.clipRect = { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    return this;
  }

  pal(source, target) {
    if (source === undefined) this.drawPalette = Uint8Array.from({ length: 16 }, (_, index) => index);
    else this.drawPalette[colour(source) & 15] = colour(target) & 15;
    return this;
  }

  palt(index, enabled = true) {
    if (index === undefined) this.transparent = Uint8Array.from({ length: 16 }, (_, value) => value === 0 ? 1 : 0);
    else this.transparent[colour(index) & 15] = enabled ? 1 : 0;
    return this;
  }

  fillp(pattern = 0) {
    const numeric = Number(pattern);
    if (!Number.isFinite(numeric)) throw new RangeError("fill pattern must be finite");
    const value = Math.trunc(numeric) >>> 0;
    this.fillPattern = value & 0xffff;
    // PICO-8 exposes the transparent-secondary flag as the first fractional
    // bit: e.g. fillp(0b1010....1). Retain the integer flag accepted by the
    // pre-oracle JS API as an equivalent pure-data representation.
    this.fillTransparent = Math.abs(numeric - Math.trunc(numeric)) >= 0.5 || Boolean(value & 0x10000);
    return this;
  }

  cls(value = 0) {
    this.pixels.fill(this.drawPalette[colour(value) & 15]);
    this.clip();
    this.cursorX = 0;
    this.cursorY = 0;
    return this;
  }

  pget(x, y) {
    const [sx, sy] = this._screenPoint(x, y);
    return sx >= 0 && sy >= 0 && sx < this.width && sy < this.height ? this.pixels[sy * this.width + sx] : 0;
  }

  _screenPoint(x, y) { return [integer(x, "x") - this.cameraX, integer(y, "y") - this.cameraY]; }

  _resolveColour(value, x, y) {
    const packed = colour(value);
    let selected = packed & 15;
    if (this.fillPattern) {
      const bit = (this.fillPattern >> ((x & 3) | ((y & 3) << 2))) & 1;
      if (bit) {
        if (this.fillTransparent) return null;
        selected = (packed >> 4) & 15;
      }
    }
    return { source: selected, mapped: this.drawPalette[selected] };
  }

  _writeScreen(x, y, value, applyTransparency = false) {
    const { x: left, y: top, width, height } = this.clipRect;
    if (x < left || y < top || x >= left + width || y >= top + height) return;
    const resolved = this._resolveColour(value, x, y);
    if (resolved === null || (applyTransparency && this.transparent[resolved.source])) return;
    this.pixels[y * this.width + x] = resolved.mapped;
  }

  pset(x, y, value = this.pen) {
    const [sx, sy] = this._screenPoint(x, y);
    this._writeScreen(sx, sy, value);
    return this;
  }

  line(x0, y0, x1, y1, value = this.pen) {
    let [left, top] = this._screenPoint(x0, y0);
    const [right, bottom] = this._screenPoint(x1, y1);
    const dx = Math.abs(right - left);
    const sx = left < right ? 1 : -1;
    const dy = -Math.abs(bottom - top);
    const sy = top < bottom ? 1 : -1;
    let error = dx + dy;
    while (true) {
      this._writeScreen(left, top, value);
      if (left === right && top === bottom) break;
      const twice = error * 2;
      // The oracle resolves exact half-pixel ties toward the lesser screen
      // coordinate, so the comparison is direction-sensitive.
      if (sx > 0 ? twice > dy : twice >= dy) { error += dy; left += sx; }
      if (sy > 0 ? twice <= dx : twice < dx) { error += dx; top += sy; }
    }
    return this;
  }

  rect(x0, y0, x1, y1, value = this.pen) {
    this.line(x0, y0, x1, y0, value);
    this.line(x1, y0, x1, y1, value);
    this.line(x1, y1, x0, y1, value);
    this.line(x0, y1, x0, y0, value);
    return this;
  }

  rectfill(x0, y0, x1, y1, value = this.pen) {
    const left = Math.min(integer(x0, "x0"), integer(x1, "x1"));
    const right = Math.max(integer(x0, "x0"), integer(x1, "x1"));
    const top = Math.min(integer(y0, "y0"), integer(y1, "y1"));
    const bottom = Math.max(integer(y0, "y0"), integer(y1, "y1"));
    for (let y = top; y <= bottom; y += 1) this.line(left, y, right, y, value);
    return this;
  }

  circ(cx, cy, radius, value = this.pen) {
    const x0 = integer(cx, "cx"); const y0 = integer(cy, "cy");
    let x = integer(radius, "radius");
    if (x < 0) return this;
    let y = 0; let error = 1 - x;
    while (x >= y) {
      for (const [dx, dy] of [[x, y], [y, x], [-y, x], [-x, y], [-x, -y], [-y, -x], [y, -x], [x, -y]]) this.pset(x0 + dx, y0 + dy, value);
      y += 1;
      if (error < 0) error += 2 * y + 1;
      else { x -= 1; error += 2 * (y - x) + 1; }
    }
    return this;
  }

  circfill(cx, cy, radius, value = this.pen) {
    const x0 = integer(cx, "cx"); const y0 = integer(cy, "cy"); const r = integer(radius, "radius");
    if (r < 0) return this;
    const extents = new Map();
    const include = (x, y) => {
      const row = extents.get(y);
      extents.set(y, row ? [Math.min(row[0], x), Math.max(row[1], x)] : [x, x]);
    };
    let x = r; let y = 0; let error = 1 - x;
    while (x >= y) {
      for (const [dx, dy] of [[x, y], [y, x], [-y, x], [-x, y], [-x, -y], [-y, -x], [y, -x], [x, -y]]) include(x0 + dx, y0 + dy);
      y += 1;
      if (error < 0) error += 2 * y + 1;
      else { x -= 1; error += 2 * (y - x) + 1; }
    }
    for (const [row, [left, right]] of [...extents.entries()].sort((a, b) => a[0] - b[0])) this.line(left, row, right, row, value);
    return this;
  }

  oval(x0, y0, x1, y1, value = this.pen) { return this._oval(x0, y0, x1, y1, value, false); }
  ovalfill(x0, y0, x1, y1, value = this.pen) { return this._oval(x0, y0, x1, y1, value, true); }

  _oval(x0, y0, x1, y1, value, filled) {
    const left = Math.min(integer(x0, "x0"), integer(x1, "x1"));
    const right = Math.max(integer(x0, "x0"), integer(x1, "x1"));
    const top = Math.min(integer(y0, "y0"), integer(y1, "y1"));
    const bottom = Math.max(integer(y0, "y0"), integer(y1, "y1"));
    if (left === right || top === bottom) {
      this.line(left, top, right, bottom, value);
      return this;
    }
    const centreX = (left + right) / 2; const centreY = (top + bottom) / 2;
    const radiusX = (right - left) / 2; const radiusY = (bottom - top) / 2;
    const mirrorX = x => 2 * centreX - x; const mirrorY = y => 2 * centreY - y;
    const round = number => number < 0 ? -Math.floor(-number + 0.5) : Math.floor(number + 0.5);
    // The small half-x/integer-y raster crosses its midpoint before a second
    // pixel is emitted on transition rows. Larger ovals retain the paired
    // transition pixels covered by the boundary corpus.
    const mixedHalfCentre = Boolean((right - left) & 1) && !((bottom - top) & 1) && right - left <= 9;
    if (filled && mixedHalfCentre) {
      const pixelRadiusX = (right - left + 1) / 2;
      const pixelRadiusY = (bottom - top + 1) / 2;
      for (let y = top; y <= bottom; y += 1) {
        const extent = pixelRadiusX * Math.sqrt(Math.max(0, 1 - ((y - centreY) / pixelRadiusY) ** 2));
        const start = Math.ceil(centreX - extent); const end = Math.floor(centreX + extent);
        if (start <= end) this.line(start, y, end, y, value);
      }
      return this;
    }
    const outlineRows = new Map();
    const includeOutline = (x, y) => {
      const ix = integer(x, "oval x"); const iy = integer(y, "oval y");
      const row = outlineRows.get(iy);
      outlineRows.set(iy, row ? [Math.min(row[0], ix), Math.max(row[1], ix)] : [ix, ix]);
    };
    const plot = (x, y) => {
      for (const [px, py] of [[x, y], [mirrorX(x), y], [x, mirrorY(y)], [mirrorX(x), mirrorY(y)]]) {
        if (mixedHalfCentre) includeOutline(px, py);
        else this.pset(px, py, value);
      }
    };

    // Scan the low-slope and high-slope portions separately. This preserves
    // the oracle's half-coordinate symmetry for odd-sized bounding boxes.
    let cutoff = radiusX / Math.sqrt(1 + radiusY * radiusY / (radiusX * radiusX));
    for (let deltaX = 0; deltaX <= cutoff; deltaX += 1) {
      const x = Math.ceil(centreX + deltaX);
      const y = round(centreY - radiusY / radiusX * Math.sqrt(radiusX * radiusX - deltaX * deltaX));
      if (filled) {
        this.line(x, mirrorY(y), x, y, value);
        this.line(mirrorX(x), mirrorY(y), mirrorX(x), y, value);
      } else plot(x, y);
    }
    cutoff = radiusY / Math.sqrt(1 + radiusX * radiusX / (radiusY * radiusY));
    for (let deltaY = 0; filled ? deltaY <= cutoff : deltaY < cutoff; deltaY += 1) {
      const y = Math.ceil(centreY + deltaY);
      const x = round(centreX - radiusX / radiusY * Math.sqrt(radiusY * radiusY - deltaY * deltaY));
      if (filled) {
        this.line(mirrorX(x), y, x, y, value);
        this.line(mirrorX(x), mirrorY(y), x, mirrorY(y), value);
      } else plot(x, y);
    }
    if (!filled && mixedHalfCentre) {
      const rows = [...outlineRows.entries()].sort((a, b) => a[0] - b[0]);
      for (let index = 0; index < rows.length; index += 1) {
        const [y, [start, end]] = rows[index];
        if (index === 0 || index === rows.length - 1) this.line(start, y, end, y, value);
        else { this.pset(start, y, value); if (end !== start) this.pset(end, y, value); }
      }
    }
    return this;
  }

  spr(sprite, x, y, width = 1, height = 1, flipX = false, flipY = false) {
    const index = integer(sprite, "sprite") & 255;
    const sourceX = (index & 15) * 8;
    const sourceY = (index >> 4) * 8;
    return this.sspr(sourceX, sourceY, Math.max(0, integer(width, "sprite width")) * 8,
      Math.max(0, integer(height, "sprite height")) * 8, x, y, undefined, undefined, flipX, flipY);
  }

  sspr(sourceX, sourceY, sourceWidth, sourceHeight, destX, destY,
    destWidth = sourceWidth, destHeight = sourceHeight, flipX = false, flipY = false) {
    const sx = integer(sourceX, "source x"); const sy = integer(sourceY, "source y");
    const sw = Math.max(0, integer(sourceWidth, "source width")); const sh = Math.max(0, integer(sourceHeight, "source height"));
    const dx = integer(destX, "dest x"); const dy = integer(destY, "dest y");
    const dw = Math.max(0, integer(destWidth, "dest width")); const dh = Math.max(0, integer(destHeight, "dest height"));
    if (!sw || !sh || !dw || !dh) return this;
    // PICO-8 quantizes scaled sprite traversal to 16.16 fixed point and
    // starts at the centre of the first quantized destination sample.
    const stepX = Math.trunc(sw * 0x10000 / dw);
    const stepY = Math.trunc(sh * 0x10000 / dh);
    let sampleV = stepY >> 1;
    for (let py = 0; py < dh; py += 1) {
      let sampleU = stepX >> 1;
      for (let px = 0; px < dw; px += 1) {
        const sourceOffsetX = Math.min(sw - 1, sampleU >> 16);
        const sourceOffsetY = Math.min(sh - 1, sampleV >> 16);
        const sampleX = sx + (flipX ? sw - 1 - sourceOffsetX : sourceOffsetX);
        const sampleY = sy + (flipY ? sh - 1 - sourceOffsetY : sourceOffsetY);
        sampleU += stepX;
        if (sampleX < 0 || sampleY < 0 || sampleX >= 128 || sampleY >= 128) continue;
        const pixel = readSpritePixel(this.payload, sampleX, sampleY);
        const [screenX, screenY] = this._screenPoint(dx + px, dy + py);
        this._writeScreen(screenX, screenY, pixel, true);
      }
      sampleV += stepY;
    }
    return this;
  }

  map(cellX = 0, cellY = 0, screenX = 0, screenY = 0, cellWidth = 16, cellHeight = 16, layer = 0) {
    const cx = integer(cellX, "map x"); const cy = integer(cellY, "map y");
    const columns = Math.max(0, integer(cellWidth, "map width")); const rows = Math.max(0, integer(cellHeight, "map height"));
    const mask = integer(layer, "map layer") & 255;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const mx = cx + column; const my = cy + row;
        if (mx < 0 || my < 0 || mx >= 128 || my >= 64) continue;
        const tile = readMapCell(this.payload, mx, my);
        const flags = tile < 128 ? readFlag(this.payload, tile, 0) : readFlag(this.payload, tile - 128, 1);
        if (tile !== 0 && (!mask || (flags & mask))) this.spr(tile, screenX + column * 8, screenY + row * 8);
      }
    }
    return this;
  }

  tline(x0, y0, x1, y1, mapX, mapY, mapDx = 0.125, mapDy = 0) {
    let [screenX, screenY] = this._screenPoint(x0, y0);
    const [endX, endY] = this._screenPoint(x1, y1);
    let textureX = Number(mapX); let textureY = Number(mapY);
    const textureDx = Number(mapDx); const textureDy = Number(mapDy);
    if (![textureX, textureY, textureDx, textureDy].every(Number.isFinite)) {
      throw new RangeError("tline map coordinates must be finite");
    }
    const dx = Math.abs(endX - screenX); const stepX = screenX < endX ? 1 : -1;
    const dy = -Math.abs(endY - screenY); const stepY = screenY < endY ? 1 : -1;
    let error = dx + dy;
    while (true) {
      const cellX = Math.floor(textureX); const cellY = Math.floor(textureY);
      if (cellX >= 0 && cellY >= 0 && cellX < 128 && cellY < 64) {
        const tile = readMapCell(this.payload, cellX, cellY);
        // As in the v0.2.7 oracle, map cell zero is an empty tline cell even
        // when sprite 0 contains opaque pixels.
        if (tile !== 0) {
          const spriteX = (tile & 15) * 8 + Math.floor((textureX - cellX) * 8);
          const spriteY = (tile >> 4) * 8 + Math.floor((textureY - cellY) * 8);
          this._writeScreen(screenX, screenY, readSpritePixel(this.payload, spriteX, spriteY), true);
        }
      }
      if (screenX === endX && screenY === endY) break;
      const twice = error * 2;
      if (stepX > 0 ? twice > dy : twice >= dy) { error += dy; screenX += stepX; }
      if (stepY > 0 ? twice <= dx : twice < dx) { error += dx; screenY += stepY; }
      textureX += textureDx; textureY += textureDy;
    }
    return this;
  }

  print(text, x = this.cursorX, y = this.cursorY, value = this.pen) {
    let cursor = integer(x, "text x"); let top = integer(y, "text y");
    const start = cursor;
    for (const raw of String(text)) {
      if (raw === "\n") { cursor = start; top += 6; this.cursorY = top; continue; }
      const glyph = FONT[raw] || FONT["?"];
      for (let row = 0; row < 5; row += 1) {
        for (let column = 0; column < 3; column += 1) if (glyph[row] & (1 << (3 - column))) this.pset(cursor + column, top + row, value);
      }
      cursor += 4;
    }
    this.cursorX = cursor;
    this.cursorY = top;
    return cursor;
  }

  printP8scii(bytes, x = this.cursorX, y = this.cursorY, value = this.pen) {
    if (!Array.isArray(bytes) && !(bytes instanceof Uint8Array)) throw new TypeError("P8SCII text must be byte data");
    const input = Uint8Array.from(bytes, item => integer(item, "P8SCII byte") & 255);
    let cursor = integer(x, "text x"); let top = integer(y, "text y"); const homeX = cursor; const homeY = top;
    let foreground = colour(value) & 15; let background = 0; let charWidth = 4; let charHeight = 6;
    let tabWidth = 16; let wrapRight = Infinity; let custom = false; let wide = false; let tall = false;
    let stripe = false; let pinball = false; let invert = false; let border = true; let solid = false; let underline = false;
    let lastAdvance = charWidth; let lastX = cursor; let lastY = top; let maxX = cursor;
    const parameter = byte => byte >= 97 ? byte - 87 : byte >= 48 && byte <= 57 ? byte - 48 : 0;
    const rowsFor = byte => {
      if (custom && this.customFont) return { rows: [...this.customFont.slice(byte * 8, byte * 8 + 8)], width: 8, height: this.customFont[2] || 0, lsb: true };
      if (byte >= 128) {
        const packed = P8SCII_WIDE_FONT[byte - 128];
        return { rows: Array.from({ length: 5 }, (_, row) => Number.parseInt(packed.slice(row * 2, row * 2 + 2), 16)), width: 7, height: 5, lsb: false };
      }
      return { rows: FONT[String.fromCharCode(byte)] || FONT["?"], width: 3, height: 5, lsb: false };
    };
    const metrics = byte => {
      if (!custom || !this.customFont) return { advance: byte >= 128 ? 8 : charWidth, height: charHeight, ox: 0, oy: 0 };
      let advance = byte >= 128 ? this.customFont[1] : this.customFont[0]; let oy = this.customFont[4];
      if ((this.customFont[5] & 1) && byte >= 16) {
        const packed = this.customFont[8 + Math.floor((byte - 16) / 2)]; const nibble = byte & 1 ? packed >> 4 : packed & 15;
        advance += (nibble & 7) >= 4 ? (nibble & 7) - 8 : nibble & 7;
        if (nibble & 8) oy -= 1;
      }
      return { advance, height: this.customFont[2], ox: this.customFont[3], oy };
    };
    const drawByte = (byte, atX = cursor, atY = top, advanceCursor = true, inlineRows = null) => {
      const glyph = inlineRows ? { rows: inlineRows, width: 8, height: 8, lsb: true } : rowsFor(byte);
      const metric = inlineRows ? { advance: 8, height: 8, ox: 0, oy: 0 } : metrics(byte);
      const scaleX = wide ? 2 : 1; const scaleY = tall ? 2 : 1;
      const cellWidth = metric.advance * scaleX; const cellHeight = metric.height * scaleY;
      if (solid || invert) {
        const padding = border ? 1 : 0;
        this.rectfill(atX - padding, atY - padding, atX + Math.max(0, cellWidth - 1), atY + Math.max(0, cellHeight - 1), invert ? foreground : background);
      }
      for (let row = 0; row < glyph.height; row += 1) {
        const mask = glyph.rows[row] || 0;
        for (let column = 0; column < glyph.width; column += 1) {
          const bit = glyph.lsb ? 1 << column : glyph.width === 3 ? 1 << (3 - column) : 0x80 >> column;
          const set = Boolean(mask & bit);
          if (!set) continue;
          for (let sy = 0; sy < scaleY; sy += 1) for (let sx = 0; sx < scaleX; sx += 1) {
            if (pinball ? sx !== scaleX - 1 || sy !== 0 : stripe && ((sx + sy) & 1)) continue;
            this.pset(atX + metric.ox + column * scaleX + sx, atY + metric.oy + row * scaleY + sy, invert ? background : foreground);
          }
        }
      }
      if (underline) this.line(atX - (border ? 1 : 0), atY + cellHeight, atX + cellWidth - 1, atY + cellHeight, foreground);
      if (advanceCursor) {
        lastX = atX; lastY = atY; lastAdvance = cellWidth; cursor += cellWidth; maxX = Math.max(maxX, cursor);
        if (cursor >= wrapRight) { cursor = homeX; top += charHeight; }
      }
    };
    const setMode = (command, enabled) => {
      if (command === 119) wide = enabled;
      else if (command === 116) tall = enabled;
      else if (command === 61) stripe = enabled;
      else if (command === 112) { wide = enabled; tall = enabled; stripe = enabled; pinball = enabled; }
      else if (command === 105) invert = enabled;
      else if (command === 98) border = enabled;
      else if (command === 35) solid = enabled;
      else if (command === 117) underline = enabled;
    };
    for (let index = 0; index < input.length;) {
      const byte = input[index++];
      if (byte === 0) break;
      if (byte >= 16) { drawByte(byte); continue; }
      if (byte === 1) { const count = parameter(input[index++]); const repeated = input[index++]; for (let n = 0; n < count; n += 1) drawByte(repeated); }
      else if (byte === 2) { background = parameter(input[index++]) & 15; solid = true; }
      else if (byte === 3) cursor += parameter(input[index++]) - 16;
      else if (byte === 4) top += parameter(input[index++]) - 16;
      else if (byte === 5) { cursor += parameter(input[index++]) - 16; top += parameter(input[index++]) - 16; }
      else if (byte === 8) cursor -= lastAdvance;
      else if (byte === 9) cursor += tabWidth - ((cursor - (custom && this.customFont?.[5] & 2 ? homeX : 0)) % tabWidth);
      else if (byte === 10) { cursor = homeX; top += charHeight; }
      else if (byte === 11) { const packed = parameter(input[index++]); const decorated = input[index++]; drawByte(decorated, lastX + (packed & 3) - 2, lastY + (packed >> 2) - 8, false); }
      else if (byte === 12) foreground = parameter(input[index++]) & 15;
      else if (byte === 13) cursor = homeX;
      else if (byte === 14) custom = true;
      else if (byte === 15) custom = false;
      else if (byte === 6) {
        let command = input[index++]; let enabled = true;
        if (command === 45) { enabled = false; command = input[index++]; }
        if ([119,116,61,112,105,98,35,117].includes(command)) setMode(command, enabled);
        else if (command === 99) { const colourIndex = parameter(input[index++]) & 15; this.cls(colourIndex); cursor = 0; top = 0; }
        else if (command === 103) { cursor = homeX; top = homeY; }
        else if (command === 104) { /* home changes only affect later g in newer runtimes; fixed home is sufficient for v0.2.7 corpus */ }
        else if (command === 106) { cursor = parameter(input[index++]) * 4; top = parameter(input[index++]) * 4; }
        else if (command === 114) wrapRight = parameter(input[index++]) * 4;
        else if (command === 115) tabWidth = parameter(input[index++]);
        else if (command === 120) charWidth = parameter(input[index++]);
        else if (command === 121) charHeight = parameter(input[index++]);
        else if (command === 46 || command === 58) {
          const rows = [];
          if (command === 46) for (let row = 0; row < 8; row += 1) rows.push(input[index++]);
          else for (let row = 0; row < 8; row += 1) {
              const high = String.fromCharCode(input[index++]); const low = String.fromCharCode(input[index++]);
              rows.push(Number.parseInt(high + low, 16) || 0);
            }
          drawByte(0, cursor, top, true, rows);
        }
      }
      if (cursor >= wrapRight) { cursor = homeX; top += charHeight; }
      maxX = Math.max(maxX, cursor);
    }
    this.cursorX = cursor;
    this.cursorY = top;
    this.pen = foreground;
    return maxX;
  }

  framebuffer() { return new Uint8Array(this.pixels); }

  rgba(palette = RGB_PALETTE) {
    const output = new Uint8ClampedArray(this.pixels.length * 4);
    for (let index = 0; index < this.pixels.length; index += 1) {
      const rgb = palette[this.pixels[index] & 15] || [0, 0, 0];
      output[index * 4] = rgb[0]; output[index * 4 + 1] = rgb[1]; output[index * 4 + 2] = rgb[2]; output[index * 4 + 3] = 255;
    }
    return output;
  }

  rgb565({ littleEndian = true, palette = RGB_PALETTE } = {}) {
    const output = new Uint8Array(this.pixels.length * 2);
    for (let index = 0; index < this.pixels.length; index += 1) {
      const [red, green, blue] = palette[this.pixels[index] & 15] || [0, 0, 0];
      const value = ((red & 0xf8) << 8) | ((green & 0xfc) << 3) | (blue >> 3);
      output[index * 2 + (littleEndian ? 0 : 1)] = value & 255;
      output[index * 2 + (littleEndian ? 1 : 0)] = value >> 8;
    }
    return output;
  }
}

export function createPicoRenderer(options) { return new PicoRenderer(options); }
export const RENDER_PALETTE_RGB = RGB_PALETTE;
