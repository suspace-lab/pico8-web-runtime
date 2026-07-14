"use strict";

function asPayload(value) {
  const bytes = value instanceof Uint8Array
    ? new Uint8Array(value)
    : value instanceof ArrayBuffer
      ? new Uint8Array(value.slice(0))
      : new Uint8Array(value || []);
  if (bytes.byteLength !== 0x8000) {
    throw new Error(`PICO-8 payload must be exactly 32768 bytes, got ${bytes.byteLength}`);
  }
  return bytes;
}

function asCartEntry(entry, index) {
  if (entry && typeof entry === "object" && !(entry instanceof Uint8Array) && !(entry instanceof ArrayBuffer)) {
    return {
      bytes: asPayload(entry.payload ?? entry.bytes),
      filename: String(entry.filename || `cart-${index}.p8`).replace(/[\\`\r\n]/g, "_"),
    };
  }
  return {
    bytes: asPayload(entry),
    filename: `cart-${index}.p8`,
  };
}

/**
 * Isolated browser player for one versioned official-export runtime.
 * Switching carts disposes the old iframe and creates a fresh VM.
 */
export class Pico8Player extends EventTarget {
  constructor(container, options = {}) {
    super();
    this.container = typeof container === "string" ? document.querySelector(container) : container;
    if (!this.container) throw new Error("Pico8Player container not found");
    this.shellUrl = options.shellUrl || "index.html";
    this.iframe = null;
    this.instance = null;
    this._messageHandler = event => this._onMessage(event);
    window.addEventListener("message", this._messageHandler);
  }

  _emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  _onMessage(event) {
    if (!this.instance || event.origin !== location.origin) return;
    const message = event.data;
    if (!message || message.type !== "pico8-player-event" || message.instance !== this.instance.id) return;
    this._emit(message.event, message);
  }

  async load(payload, options = {}) {
    return this.loadCarts([{ payload, filename: options.filename || "compiled.p8" }], options);
  }

  /**
   * Load a PICO-8 multicart payload set. The official runtime consumes a
   * contiguous 32 KiB block for each name; this method creates one fresh VM
   * and injects all blocks before the runtime starts.
   */
  async loadCarts(entries, options = {}) {
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > 32) {
      throw new Error("PICO-8 multicart must contain 1..32 payloads");
    }
    const carts = entries.map((entry, index) => asCartEntry(entry, index));
    const names = new Set(carts.map(entry => entry.filename));
    if (names.size !== carts.length) throw new Error("PICO-8 multicart filenames must be unique");
    this.dispose({ keepListener: true });
    const id = `pico8-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const filename = String(options.filename || carts[0].filename).replace(/[\\`\r\n]/g, "_");
    const iframe = document.createElement("iframe");
    iframe.title = options.title || "PICO-8 player";
    iframe.className = options.className || "pico8-player-frame";
    iframe.setAttribute("allow", "autoplay; gamepad; fullscreen");
    iframe.src = `${this.shellUrl}?cart=compiled&transport=message&instance=${encodeURIComponent(id)}`;
    this.container.replaceChildren(iframe);
    this.iframe = iframe;
    this.instance = { id, filename, carts };
    await new Promise((resolve, reject) => {
      iframe.addEventListener("load", () => {
        // Direct same-origin handoff avoids a postMessage race before bootstrap.js
        // is injected by the official shell. The message path remains available for
        // future cross-frame shells.
        iframe.contentWindow.__pico8PendingPayload = { carts, bytes: carts[0].bytes, filename };
        resolve();
      }, { once: true });
      iframe.addEventListener("error", () => reject(new Error("PICO-8 player iframe failed to load")), { once: true });
    });
    this._emit("loaded", {
      filename,
      payloadSize: carts.reduce((total, cart) => total + cart.bytes.byteLength, 0),
      cartCount: carts.length,
      cartNames: carts.map(cart => cart.filename),
    });
    return this;
  }

  start() {
    if (!this.iframe?.contentWindow) throw new Error("player is not loaded");
    if (typeof this.iframe.contentWindow.p8_run_cart === "function") {
      this.iframe.contentWindow.p8_run_cart();
    } else {
      this.iframe.contentWindow.postMessage({ type: "pico8-player-command", command: "start", instance: this.instance.id }, location.origin);
    }
    return this;
  }

  restart() {
    if (!this.iframe?.contentWindow) throw new Error("player is not loaded");
    this.iframe.contentWindow.postMessage({ type: "pico8-player-command", command: "restart", instance: this.instance.id }, location.origin);
    return this;
  }

  setButtons(bitfield) {
    if (!this.iframe?.contentWindow) throw new Error("player is not loaded");
    this.iframe.contentWindow.postMessage({ type: "pico8-player-command", command: "buttons", buttons: [bitfield], instance: this.instance.id }, location.origin);
  }

  dispose(options = {}) {
    if (this.iframe) this.iframe.remove();
    this.iframe = null;
    this.instance = null;
    if (!options.keepListener) window.removeEventListener("message", this._messageHandler);
    this._emit("disposed");
  }
}

export function createPico8Player(container, options) {
  return new Pico8Player(container, options);
}
