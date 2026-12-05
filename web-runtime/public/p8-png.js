"use strict";

import { PALETTE } from "./cart-format.js";
import { renderPicoScene } from "./pico-scene.js";

const PNG_WIDTH = 160;
const PNG_HEIGHT = 205;
const CART_BYTES = 0x8000;

function assertPayload(value) {
  const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value || []);
  if (bytes.byteLength !== CART_BYTES) throw new Error(`PICO-8 cart payload must be exactly ${CART_BYTES} bytes`);
  return bytes;
}

async function decodeImage(blob) {
  if (!(blob instanceof Blob)) throw new Error("PICO-8 PNG input must be a Blob or File");
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    await image.decode();
    if (image.naturalWidth !== PNG_WIDTH || image.naturalHeight !== PNG_HEIGHT) {
      throw new Error(`PICO-8 PNG must be ${PNG_WIDTH}x${PNG_HEIGHT}, got ${image.naturalWidth}x${image.naturalHeight}`);
    }
    const canvas = document.createElement("canvas");
    canvas.width = PNG_WIDTH;
    canvas.height = PNG_HEIGHT;
    const context = canvas.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" });
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, PNG_WIDTH, PNG_HEIGHT).data;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function decodeP8PngPixels(pixelsValue) {
  const pixels = pixelsValue instanceof Uint8Array || pixelsValue instanceof Uint8ClampedArray
    ? pixelsValue
    : new Uint8ClampedArray(pixelsValue || []);
  if (pixels.length !== PNG_WIDTH * PNG_HEIGHT * 4) throw new Error(`PICO-8 carrier must contain ${PNG_WIDTH * PNG_HEIGHT * 4} RGBA bytes`);
  const payload = new Uint8Array(CART_BYTES);
  for (let index = 0; index < CART_BYTES; index += 1) {
    const offset = index * 4;
    payload[index] = ((pixels[offset + 2] & 3) << 0)
      | ((pixels[offset + 1] & 3) << 2)
      | ((pixels[offset] & 3) << 4)
      | ((pixels[offset + 3] & 3) << 6);
  }
  return payload;
}

/** Decode the official 160x205 PICO-8 PNG cart container into its 32 KiB payload. */
export async function decodeP8Png(blob) {
  return decodeP8PngPixels(await decodeImage(blob));
}

function parseHexColour(value) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(value || ""));
  if (!match) return [252, 252, 252];
  const colour = Number.parseInt(match[1], 16);
  return [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
}

/**
 * Encode a payload as a valid 160x205 PNG container. An optional 128x128 label
 * is centred in the carrier image while the payload remains lossless in the
 * low two bits of each RGBA channel.
 */
export async function encodeP8Png(value, options = {}) {
  const pixels = encodeP8PngPixels(value, options);
  const canvas = document.createElement("canvas");
  canvas.width = PNG_WIDTH;
  canvas.height = PNG_HEIGHT;
  const context = canvas.getContext("2d", { willReadFrequently: false, colorSpace: "srgb" });
  context.putImageData(new ImageData(pixels, PNG_WIDTH, PNG_HEIGHT), 0, 0);
  const blob = await new Promise((resolve, reject) => canvas.toBlob(valueBlob => {
    if (valueBlob) resolve(valueBlob);
    else reject(new Error("browser could not encode PICO-8 PNG"));
  }, "image/png"));
  return blob;
}

export function encodeP8PngPixels(value, options = {}) {
  const payload = assertPayload(value);
  const label = options.label instanceof Uint8Array && options.label.length === 128 * 128 ? options.label : null;
  const paletteSource = Array.isArray(options.palette) ? options.palette : PALETTE;
  const palette = paletteSource.map(parseHexColour);
  const pixels = new Uint8ClampedArray(PNG_WIDTH * PNG_HEIGHT * 4);
  for (let index = 0; index < PNG_WIDTH * PNG_HEIGHT; index += 1) {
    const byte = index < payload.length ? payload[index] : 0;
    const offset = index * 4;
    const x = index % PNG_WIDTH;
    const y = Math.floor(index / PNG_WIDTH);
    const labelX = x - 16;
    const labelY = y - 24;
    const base = label && labelX >= 0 && labelX < 128 && labelY >= 0 && labelY < 128
      ? (palette[label[labelY * 128 + labelX]] || [24, 24, 32])
      : (label ? [20, 24, 32] : [252, 252, 252]);
    pixels[offset] = (base[0] & 252) | ((byte >> 4) & 3);
    pixels[offset + 1] = (base[1] & 252) | ((byte >> 2) & 3);
    pixels[offset + 2] = (base[2] & 252) | (byte & 3);
    pixels[offset + 3] = 252 | ((byte >> 6) & 3);
  }
  return pixels;
}

export function rendererLabel(renderer) {
  if (!renderer || renderer.width !== 128 || renderer.height !== 128 || typeof renderer.framebuffer !== "function") {
    throw new Error("renderer label must be a 128x128 PicoRenderer-compatible framebuffer");
  }
  const label = renderer.framebuffer();
  if (!(label instanceof Uint8Array) || label.length !== 128 * 128) throw new Error("renderer returned an invalid label framebuffer");
  return label;
}

export async function encodeRendererP8Png(value, renderer, options = {}) {
  return encodeP8Png(value, { ...options, label: rendererLabel(renderer) });
}

export function encodeSceneP8PngPixels(value, scene, options = {}) {
  const payload = assertPayload(value);
  const renderer = renderPicoScene(payload, scene);
  return encodeP8PngPixels(payload, { ...options, label: rendererLabel(renderer) });
}

export async function encodeSceneP8Png(value, scene, options = {}) {
  const payload = assertPayload(value);
  const renderer = renderPicoScene(payload, scene);
  return encodeP8Png(payload, { ...options, label: rendererLabel(renderer) });
}

export const P8_PNG_DIMENSIONS = Object.freeze({ width: PNG_WIDTH, height: PNG_HEIGHT });
