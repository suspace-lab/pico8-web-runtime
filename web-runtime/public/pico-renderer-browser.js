"use strict";

function requireRenderer(renderer) {
  if (!renderer || typeof renderer.rgba !== "function" || !Number.isInteger(renderer.width) || !Number.isInteger(renderer.height)) {
    throw new TypeError("expected a PicoRenderer-compatible object");
  }
  return renderer;
}

/** Copy a framebuffer to a browser canvas without smoothing or hidden scaling. */
export function drawRendererToCanvas(rendererValue, canvas, { resize = true } = {}) {
  const renderer = requireRenderer(rendererValue);
  if (!canvas || typeof canvas.getContext !== "function") throw new TypeError("canvas must provide getContext()");
  if (resize) { canvas.width = renderer.width; canvas.height = renderer.height; }
  const context = canvas.getContext("2d", { alpha: false, colorSpace: "srgb" });
  context.imageSmoothingEnabled = false;
  context.putImageData(new ImageData(renderer.rgba(), renderer.width, renderer.height), 0, 0);
  return canvas;
}

/** Encode a renderer framebuffer as an ordinary visible PNG, not a cart container. */
export async function encodeRendererPng(rendererValue) {
  const renderer = requireRenderer(rendererValue);
  const canvas = document.createElement("canvas");
  drawRendererToCanvas(renderer, canvas);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("browser could not encode renderer PNG")), "image/png"));
}
