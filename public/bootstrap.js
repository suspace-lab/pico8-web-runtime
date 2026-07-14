(async function bootstrapSelectedCart() {
  const params = new URLSearchParams(location.search);
  const cart = params.get("cart") || "a";
  const instanceId = params.get("instance") || "";
  const logElement = document.querySelector("#prototype-log");
  const statusElement = document.querySelector("#prototype-status");

  function notifyParent(event, data = {}) {
    if (window.parent === window || !instanceId) return;
    window.parent.postMessage({ type: "pico8-player-event", instance: instanceId, event, ...data }, location.origin);
  }
  window.__pico8NotifyParent = notifyParent;

  function waitForPayloadMessage() {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        window.removeEventListener("message", onMessage);
        reject(new Error("timed out waiting for player payload"));
      }, 10000);
      function onMessage(event) {
        if (event.origin !== location.origin || event.source !== window.parent) return;
        const message = event.data;
        if (!message || message.type !== "pico8-payload" || message.instance !== instanceId) return;
        clearTimeout(timeout);
        window.removeEventListener("message", onMessage);
        const bytes = message.payload instanceof ArrayBuffer
          ? new Uint8Array(message.payload)
          : new Uint8Array(message.payload?.buffer || message.payload || []);
        resolve({ bytes, filename: message.filename || "compiled.p8" });
      }
      window.addEventListener("message", onMessage);
    });
  }

  function log(message) {
    const timestamp = new Date().toISOString().slice(11, 23);
    if (logElement) {
      logElement.textContent += `[${timestamp}] ${message}\n`;
      logElement.scrollTop = logElement.scrollHeight;
    }
    notifyParent("log", { message });
  }

  if (!/^(?:[ab]|compiled)$/.test(cart)) {
    log(`ERROR unsupported cart id: ${cart}`);
    return;
  }

  window.addEventListener("error", (event) => log(`ERROR ${event.message}`));
  window.addEventListener("unhandledrejection", (event) => log(`REJECTION ${event.reason}`));

  try {
    const runtimeResponse = await fetch("runtime/runtime.js");
    if (!runtimeResponse.ok) throw new Error(`runtime HTTP ${runtimeResponse.status}`);
    let bytes;
    let cartFilename;
    if (cart === "compiled") {
      const pending = window.__pico8PendingPayload || (params.get("transport") === "message" ? await waitForPayloadMessage() : null);
      if (pending) {
        bytes = pending.bytes || new Uint8Array(pending.payload || []);
        cartFilename = pending.filename || "compiled.p8";
      } else {
        const encoded = sessionStorage.getItem("pico8-compiled-cart");
        if (!encoded) throw new Error("no compiled payload in sessionStorage");
        const binary = atob(encoded);
        bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
        cartFilename = sessionStorage.getItem("pico8-compiled-cart-name") || "compiled.p8";
      }
    } else {
      const response = await fetch(`carts/${cart}.cart`, { cache: "no-store" });
      if (!response.ok) throw new Error(`payload HTTP ${response.status}`);
      bytes = new Uint8Array(await response.arrayBuffer());
      cartFilename = `${cart}.p8`;
    }
    // The filename is inserted into a generated JavaScript preamble. Keep the
    // local prototype safe even if an uploaded File has unusual punctuation.
    cartFilename = String(cartFilename).replace(/[\\`\r\n]/g, "_");
    const runtimeSource = await runtimeResponse.text();
    if (bytes.length !== 0x8000) throw new Error(`payload size ${bytes.length}; expected 32768`);

    const headerSource =
      `var _cartname=[\`${cartFilename}\`];\n` +
      "var _cdpos=0; var iii=0; var ciii=0;\n" +
      `var _cartdat=[${Array.from(bytes).join(",")}];\n`;
    const combinedUrl = URL.createObjectURL(
      new Blob([headerSource, runtimeSource], { type: "application/javascript" }),
    );
    const moduleConfig = window.Module || {};
    const originalConsoleLog = console.log.bind(console);
    console.log = (...values) => {
      originalConsoleLog(...values);
      const message = values.map(String).join(" ");
      if (/audio_init_webaudio/.test(message)) log(`runtime audio: ${message}`);
    };
    moduleConfig.locateFile = (path) =>
      path.endsWith(".wasm") ? new URL("runtime/empty.wasm", location.href).href : path;
    moduleConfig.print = (...values) => {
      console.log(...values);
      const message = values.map(String).join(" ");
      log(`runtime: ${message}`);
      if (/run_cart current_filename:/.test(message) && statusElement) {
        statusElement.textContent = `Cart ${cartFilename} running`;
        notifyParent("running", { filename: cartFilename });
      }
    };
    moduleConfig.printErr = (...values) => {
      console.warn(...values);
      log(`runtime warning: ${values.map(String).join(" ")}`);
    };
    window.Module = moduleConfig;

    log(`payload ready: Cart ${cart.toUpperCase()}, ${bytes.length} bytes, shell audio=${window.pico8_audio_context?.state || "missing"}`);

    const runtime = document.createElement("script");
    runtime.src = combinedUrl;
    runtime.async = true;
    runtime.addEventListener("load", () => {
      URL.revokeObjectURL(combinedUrl);
      log("shared runtime.js loaded into one combined in-memory script");
      if (statusElement) statusElement.textContent = `Cart ${cart.toUpperCase()} runtime loaded`;
    });
    runtime.addEventListener("error", () => {
      URL.revokeObjectURL(combinedUrl);
      log("ERROR combined runtime script failed to load");
    });
    document.body.appendChild(runtime);
  } catch (error) {
    console.error(error);
    log(`ERROR ${error.stack || error.message || String(error)}`);
    if (statusElement) statusElement.textContent = "load error";
    notifyParent("error", { message: error.stack || error.message || String(error) });
  }
})();

// Host-side Player SDK commands. This is deliberately a small bridge around the
// documented shell controls; it does not depend on an undocumented WASM export.
window.addEventListener("message", event => {
  if (event.origin !== location.origin || event.source !== window.parent) return;
  const message = event.data;
  if (!message || message.type !== "pico8-player-command" || message.instance !== new URLSearchParams(location.search).get("instance")) return;
  if (message.command === "restart" && window.Module && typeof Module.pico8Reset === "function") {
    Module.pico8Reset();
    window.__pico8NotifyParent?.("restarted");
  } else if (message.command === "start" && typeof window.p8_run_cart === "function") {
    window.p8_run_cart();
  } else if (message.command === "buttons" && Array.isArray(message.buttons) && Array.isArray(window.pico8_buttons)) {
    window.pico8_buttons[0] = Number(message.buttons[0]) || 0;
  }
});
