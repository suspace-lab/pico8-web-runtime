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
        if (Array.isArray(message.carts)) {
          resolve({
            carts: message.carts.map((entry, index) => ({
              bytes: entry.payload instanceof ArrayBuffer
                ? new Uint8Array(entry.payload)
                : new Uint8Array(entry.bytes?.buffer || entry.bytes || entry.payload || []),
              filename: entry.filename || `cart-${index}.p8`,
            })),
          });
          return;
        }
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
      // Runtime diagnostics can be very chatty (especially on large carts).
      // Keep the in-page trace bounded so a long-running IDE session does not
      // turn the DOM into an unbounded log buffer.
      const maxLogChars = 16384;
      if (logElement.textContent.length > maxLogChars) {
        logElement.textContent = logElement.textContent.slice(-maxLogChars);
      }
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
    let carts;
    if (cart === "compiled") {
      const pending = window.__pico8PendingPayload || (params.get("transport") === "message" ? await waitForPayloadMessage() : null);
      if (pending) {
        carts = pending.carts || [{
          bytes: pending.bytes || new Uint8Array(pending.payload || []),
          filename: pending.filename || "compiled.p8",
        }];
      } else {
        const encoded = sessionStorage.getItem("pico8-compiled-cart");
        if (!encoded) throw new Error("no compiled payload in sessionStorage");
        const binary = atob(encoded);
        carts = [{
          bytes: Uint8Array.from(binary, character => character.charCodeAt(0)),
          filename: sessionStorage.getItem("pico8-compiled-cart-name") || "compiled.p8",
        }];
      }
    } else {
      const response = await fetch(`carts/${cart}.cart`, { cache: "no-store" });
      if (!response.ok) throw new Error(`payload HTTP ${response.status}`);
      carts = [{ bytes: new Uint8Array(await response.arrayBuffer()), filename: `${cart}.p8` }];
    }
    // Names are inserted into a generated JavaScript preamble. Keep the local
    // prototype safe even if an uploaded File has unusual punctuation.
    carts = carts.map((entry, index) => ({
      bytes: entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes || []),
      filename: String(entry.filename || `cart-${index}.p8`).replace(/[\\`\r\n]/g, "_"),
    }));
    const cartFilename = carts[0]?.filename || "compiled.p8";
    const runtimeSource = await runtimeResponse.text();
    if (!carts.length || carts.length > 32) throw new Error(`cart count ${carts.length}; expected 1..32`);
    const names = new Set(carts.map(entry => entry.filename));
    if (names.size !== carts.length) throw new Error("cart filenames must be unique");
    carts.forEach((entry, index) => {
      if (entry.bytes.length !== 0x8000) throw new Error(`payload ${index} size ${entry.bytes.length}; expected 32768`);
    });

    const headerSource =
      `var _cartname=[${carts.map(entry => `\`${entry.filename}\``).join(",")}];\n` +
      "var _cdpos=0; var iii=0; var ciii=0;\n" +
      `var _cartdat=[${carts.flatMap(entry => Array.from(entry.bytes)).join(",")}];\n`;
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

    log(`payload ready: ${carts.length} cart(s), ${carts.reduce((total, entry) => total + entry.bytes.length, 0)} bytes, shell audio=${window.pico8_audio_context?.state || "missing"}`);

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
  } else if ((message.command === "pause" || message.command === "resume") && window.Module) {
    const paused = message.command === "pause";
    if (typeof Module.pico8SetPaused === "function") {
      Module.pico8SetPaused(paused);
    } else if (typeof Module.pico8TogglePaused === "function" && Boolean(window.pico8_state?.is_paused) !== paused) {
      Module.pico8TogglePaused();
    }
    // The PICO-8 command is asynchronous and can be ignored while a fresh
    // exported runtime is still entering its main loop.  Emscripten exposes a
    // stable host-loop boundary, so use it as a deterministic lifecycle
    // fallback while retaining the official PICO-8 pause request above.
    if (paused && typeof Module.pauseMainLoop === "function") Module.pauseMainLoop();
    if (!paused && typeof Module.resumeMainLoop === "function") Module.resumeMainLoop();
    window.__pico8HostPaused = paused;
    window.__pico8NotifyParent?.(paused ? "paused" : "resumed", {
      paused,
      pico8Paused: Boolean(window.pico8_state?.is_paused),
    });
  } else if (message.command === "resume-audio") {
    try {
      if (typeof window.p8_create_audio_context === "function") window.p8_create_audio_context();
      const context = window.pico8_audio_context;
      const result = context && typeof context.resume === "function" ? context.resume() : Promise.resolve();
      Promise.resolve(result).then(() => {
        window.__pico8NotifyParent?.("audio", { state: context?.state || "missing" });
      }).catch(error => {
        window.__pico8NotifyParent?.("error", { message: error.stack || String(error) });
      });
    } catch (error) {
      window.__pico8NotifyParent?.("error", { message: error.stack || String(error) });
    }
  } else if (message.command === "toggle-sound" && window.Module && typeof Module.pico8ToggleSound === "function") {
    Module.pico8ToggleSound();
    window.__pico8NotifyParent?.("sound-toggled", {
      enabled: Number(window.pico8_state?.sound_volume || 0) > 0,
    });
  } else if (message.command === "start") {
    const deadline = Date.now() + 10000;
    const startWhenReady = () => {
      if (typeof window.p8_run_cart === "function") {
        window.p8_run_cart();
      } else if (Date.now() < deadline) {
        setTimeout(startWhenReady, 25);
      } else {
        window.__pico8NotifyParent?.("error", { message: "p8_run_cart did not become ready" });
      }
    };
    startWhenReady();
  } else if (message.command === "buttons" && Array.isArray(message.buttons) && Array.isArray(window.pico8_buttons)) {
    window.pico8_buttons[0] = Number(message.buttons[0]) || 0;
  }
});
