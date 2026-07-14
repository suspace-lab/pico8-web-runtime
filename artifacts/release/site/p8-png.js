"use strict";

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

/** Decode the official 160x205 PICO-8 PNG cart container into its 32 KiB payload. */
export async function decodeP8Png(blob) {
  const pixels = await decodeImage(blob);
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

/**
 * Encode a payload as a valid 160x205 PNG container.  The 32-byte trailer and
 * label pixels are intentionally zeroed; the runtime only needs the first
 * 0x8000 bytes and PICO-8 accepts carts without a label.
 */
export async function encodeP8Png(value) {
  const payload = assertPayload(value);
  const canvas = document.createElement("canvas");
  canvas.width = PNG_WIDTH;
  canvas.height = PNG_HEIGHT;
  const context = canvas.getContext("2d", { willReadFrequently: false, colorSpace: "srgb" });
  const pixels = new Uint8ClampedArray(PNG_WIDTH * PNG_HEIGHT * 4);
  for (let index = 0; index < PNG_WIDTH * PNG_HEIGHT; index += 1) {
    const byte = index < payload.length ? payload[index] : 0;
    const offset = index * 4;
    // Keep channels near opaque white so the file remains a valid, harmless
    // image while preserving each low two-bit lane exactly.
    pixels[offset] = 252 | ((byte >> 4) & 3);
    pixels[offset + 1] = 252 | ((byte >> 2) & 3);
    pixels[offset + 2] = 252 | (byte & 3);
    pixels[offset + 3] = 252 | ((byte >> 6) & 3);
  }
  context.putImageData(new ImageData(pixels, PNG_WIDTH, PNG_HEIGHT), 0, 0);
  const blob = await new Promise((resolve, reject) => canvas.toBlob(valueBlob => {
    if (valueBlob) resolve(valueBlob);
    else reject(new Error("browser could not encode PICO-8 PNG"));
  }, "image/png"));
  return blob;
}

export const P8_PNG_DIMENSIONS = Object.freeze({ width: PNG_WIDTH, height: PNG_HEIGHT });
