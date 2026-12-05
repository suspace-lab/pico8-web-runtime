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
    const shellUrl = `${this.shellUrl}?cart=compiled&transport=message&embedded=1&instance=${encodeURIComponent(id)}`;
    await new Promise((resolve, reject) => {
      iframe.addEventListener("load", () => {
        // Appending an iframe can expose an initial about:blank load.  Do not
        // resolve the lifecycle promise until the requested shell document is
        // the document that actually finished loading.
        const frameDocument = iframe.contentDocument;
        if (iframe.contentWindow?.location?.href !== new URL(shellUrl, location.href).href
            || !frameDocument
            || frameDocument.readyState !== "complete"
            || frameDocument.title !== "PICO-8 Cartridge") return;
        if (options.showPrototypeControls !== true) frameDocument.querySelector("#prototype-controls")?.setAttribute("hidden", "");
        // Direct same-origin handoff avoids a postMessage race before bootstrap.js
        // is injected by the official shell. The message path remains available for
        // future cross-frame shells.
        iframe.contentWindow.__pico8PendingPayload = { carts, bytes: carts[0].bytes, filename };
        resolve();
      }, { once: true });
      iframe.addEventListener("error", () => reject(new Error("PICO-8 player iframe failed to load")), { once: true });
      iframe.src = shellUrl;
      this.container.replaceChildren(iframe);
    });
    this.iframe = iframe;
    this.instance = { id, filename, carts };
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
    const iframe = this.iframe;
    const instanceId = this.instance.id;
    const deadline = Date.now() + 10000;
    const startWhenReady = () => {
      if (this.iframe !== iframe || !iframe.contentWindow) return;
      if (typeof iframe.contentWindow.p8_run_cart === "function") {
        // Reassert the handoff immediately before boot.  Some embedded webviews
        // replace the frame's global object during shell initialization; keeping
        // the payload here makes repeated load/dispose cycles deterministic.
        iframe.contentWindow.__pico8PendingPayload = {
          carts: this.instance.carts,
          bytes: this.instance.carts[0].bytes,
          filename: this.instance.filename,
        };
        iframe.contentWindow.p8_run_cart();
        this._emit("started", {
          filename: this.instance.filename,
          running: Boolean(iframe.contentWindow.p8_is_running),
        });
        return;
      }
      if (Date.now() < deadline) {
        setTimeout(startWhenReady, 25);
        return;
      }
      iframe.contentWindow.postMessage({
        type: "pico8-player-command",
        command: "start",
        instance: instanceId,
      }, location.origin);
    };
    startWhenReady();
    return this;
  }

  restart() {
    if (!this.iframe?.contentWindow) throw new Error("player is not loaded");
    this.iframe.contentWindow.postMessage({ type: "pico8-player-command", command: "restart", instance: this.instance.id }, location.origin);
    return this;
  }

  pause() {
    if (!this.iframe?.contentWindow) throw new Error("player is not loaded");
    this.iframe.contentWindow.postMessage({ type: "pico8-player-command", command: "pause", instance: this.instance.id }, location.origin);
    return this;
  }

  resume() {
    if (!this.iframe?.contentWindow) throw new Error("player is not loaded");
    this.iframe.contentWindow.postMessage({ type: "pico8-player-command", command: "resume", instance: this.instance.id }, location.origin);
    return this;
  }

  /** Wake the shell-owned WebAudio context from a user gesture when browsers suspend it. */
  resumeAudio() {
    if (!this.iframe?.contentWindow) throw new Error("player is not loaded");
    // Keep the same-origin path synchronous so a caller can invoke this method
    // directly from a click/touch handler without losing transient user activation.
    // The message remains as a cross-frame fallback and for the shell's normal
    // notification path.
    try {
      const frame = this.iframe.contentWindow;
      if (typeof frame.p8_create_audio_context === "function") frame.p8_create_audio_context();
      const context = frame.pico8_audio_context;
      if (context && typeof context.resume === "function") void context.resume();
    } catch (error) {
      this._emit("error", { message: error.stack || error.message || String(error) });
    }
    this.iframe.contentWindow.postMessage({ type: "pico8-player-command", command: "resume-audio", instance: this.instance.id }, location.origin);
    return this;
  }

  toggleSound() {
    if (!this.iframe?.contentWindow) throw new Error("player is not loaded");
    this.iframe.contentWindow.postMessage({ type: "pico8-player-command", command: "toggle-sound", instance: this.instance.id }, location.origin);
    return this;
  }

  setButtons(bitfield) {
    if (!this.iframe?.contentWindow) throw new Error("player is not loaded");
    this.iframe.contentWindow.postMessage({ type: "pico8-player-command", command: "buttons", buttons: [bitfield], instance: this.instance.id }, location.origin);
  }

  stop() {
    this.dispose({ keepListener: true });
    return this;
  }

  async requestFullscreen() {
    if (!this.iframe) throw new Error("player is not loaded");
    const frame = this.iframe.contentWindow;
    if (typeof frame?.Module?.requestFullscreen === "function") {
      frame.Module.requestFullscreen(true, true);
    } else if (typeof this.iframe.requestFullscreen === "function") {
      await this.iframe.requestFullscreen();
    } else {
      throw new Error("fullscreen is unavailable in this browser");
    }
    return this;
  }

  _saveFileSystem() {
    if (!this.iframe?.contentWindow) throw new Error("player is not loaded");
    const frame = this.iframe.contentWindow;
    const fs = frame.FS;
    if (!fs || typeof fs.readdir !== "function") throw new Error("runtime save filesystem is not ready");
    return fs;
  }

  listSaveFiles() {
    const fs = this._saveFileSystem();
    try {
      return fs.readdir("/user_data/cstore").filter(name => name !== "." && name !== "..");
    } catch (error) {
      if (error?.errno === 44) return [];
      throw error;
    }
  }

  async clearSaveFiles() {
    const fs = this._saveFileSystem();
    for (const name of this.listSaveFiles()) fs.unlink(`/user_data/cstore/${name}`);
    if (typeof fs.syncfs === "function") {
      await new Promise((resolve, reject) => fs.syncfs(false, error => error ? reject(error) : resolve()));
    }
    return [];
  }

  dispose(options = {}) {
    if (this.iframe) {
      // Removing a DOM node is not a reliable teardown boundary for an
      // Emscripten/WebAudio runtime. Navigate the old document away first so
      // its main loop, workers, and audio graph can be collected before the
      // next cart is loaded.
      try { this.iframe.src = "about:blank"; } catch {}
      this.iframe.remove();
    }
    this.iframe = null;
    this.instance = null;
    if (!options.keepListener) window.removeEventListener("message", this._messageHandler);
    this._emit("disposed");
  }
}

export function createPico8Player(container, options) {
  return new Pico8Player(container, options);
}
