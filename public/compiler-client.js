"use strict";

export class BrowserCompiler {
  constructor(workerUrl = "compiler-worker.js") {
    this.worker = new Worker(workerUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    this.worker.addEventListener("message", event => this.onMessage(event.data));
    this.worker.addEventListener("error", event => {
      const error = new Error(event.message || "compiler worker failed");
      this.rejectReady(error);
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
    });
  }

  onMessage(message) {
    if (message.type === "ready") {
      this.resolveReady(message);
      return;
    }
    if (message.type === "error" && message.id == null) {
      this.rejectReady(new Error(message.error));
      return;
    }
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    if (message.type === "error") pending.reject(new Error(message.error));
    else pending.resolve(message);
  }

  async compile(files, main, options = {}) {
    await this.ready;
    const id = this.nextId++;
    const transfer = [];
    const transferableFiles = {};
    for (const [name, value] of Object.entries(files)) {
      const copy = value instanceof ArrayBuffer
        ? value.slice(0)
        : ArrayBuffer.isView(value)
          ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)
          : new Uint8Array(value || []).buffer;
      transferableFiles[name] = copy;
      transfer.push(copy);
    }
    const promise = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.worker.postMessage({ type: "compile", id, files: transferableFiles, main, ...options }, transfer);
    return promise;
  }

  dispose() {
    this.rejectReady(new Error("compiler disposed"));
    for (const pending of this.pending.values()) pending.reject(new Error("compiler disposed"));
    this.pending.clear();
    this.worker.terminate();
  }
}
